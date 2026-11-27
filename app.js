(function () {
  'use strict';

  var STORAGE_KEY = 'vlu_lsdcsvn_hk261_state_v1';
  var PRACTICE_ROUND_SIZE = 40;
  var MAX_SCORE = 10;
  var BANK_PAGE_SIZE = 40;
  var MAX_EXAM_HISTORY = 25;
  var AUTO_ADVANCE_DELAY_MS = 800;

  /* ========================================================================
     1. Pure Utility Functions (Verbatim Safe & Vietnamese Search)
     ======================================================================== */

  function fisherYatesShuffle(list) {
    var arr = list.slice();
    for (var i = arr.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }

  function normalizeVietnamese(str) {
    return String(str == null ? '' : str)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[đĐ]/g, 'd')
      .toLowerCase();
  }

  function getSearchTokens(query) {
    var norm = normalizeVietnamese(query).trim();
    if (!norm) return [];
    return norm.split(/\s+/).filter(Boolean);
  }

  /**
   * Builds a normalized string alongside exact [start, end) character spans
   * in the original string so highlighting NEVER mutates a single character.
   */
  function buildNormalizedMap(original) {
    var str = String(original == null ? '' : original);
    var normChars = [];
    var spans = [];

    for (var i = 0; i < str.length; i++) {
      var ch = str[i];
      var code = ch.charCodeAt(0);
      // Combining diacritical mark in decomposed input: attach to previous base span
      if (code >= 0x0300 && code <= 0x036f) {
        if (spans.length > 0) {
          spans[spans.length - 1][1] = i + 1;
        }
        continue;
      }

      var mapped = ch
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[đĐ]/g, 'd')
        .toLowerCase();

      for (var k = 0; k < mapped.length; k++) {
        normChars.push(mapped[k]);
        spans.push([i, i + 1]);
      }
    }

    return {
      norm: normChars.join(''),
      spans: spans
    };
  }

  /**
   * Renders exact originalText into container, wrapping matched tokens in <mark>
   * while guaranteeing container.textContent === originalText.
   */
  function renderVerbatimText(container, originalText, queryTokens) {
    var text = String(originalText == null ? '' : originalText);
    container.textContent = '';

    if (!queryTokens || queryTokens.length === 0 || !text) {
      container.textContent = text;
      return;
    }

    var map = buildNormalizedMap(text);
    var ranges = [];

    for (var t = 0; t < queryTokens.length; t++) {
      var token = queryTokens[t];
      if (!token) continue;
      var pos = 0;
      while (pos <= map.norm.length - token.length) {
        var found = map.norm.indexOf(token, pos);
        if (found === -1) break;
        var origStart = map.spans[found][0];
        var origEnd = map.spans[found + token.length - 1][1];
        ranges.push([origStart, origEnd]);
        pos = found + token.length;
      }
    }

    if (ranges.length === 0) {
      container.textContent = text;
      return;
    }

    ranges.sort(function (a, b) {
      return a[0] - b[0] || a[1] - b[1];
    });

    var merged = [ranges[0]];
    for (var r = 1; r < ranges.length; r++) {
      var prev = merged[merged.length - 1];
      var curr = ranges[r];
      if (curr[0] <= prev[1]) {
        if (curr[1] > prev[1]) prev[1] = curr[1];
      } else {
        merged.push(curr);
      }
    }

    var cursor = 0;
    var frag = document.createDocumentFragment();
    for (var m = 0; m < merged.length; m++) {
      var start = merged[m][0];
      var end = merged[m][1];
      if (start > cursor) {
        frag.appendChild(document.createTextNode(text.slice(cursor, start)));
      }
      var mark = document.createElement('mark');
      mark.appendChild(document.createTextNode(text.slice(start, end)));
      frag.appendChild(mark);
      cursor = end;
    }
    if (cursor < text.length) {
      frag.appendChild(document.createTextNode(text.slice(cursor)));
    }
    container.appendChild(frag);
  }

  function getSortedOptionKeys(optionsObj) {
    if (!optionsObj || typeof optionsObj !== 'object') return [];
    return Object.keys(optionsObj).sort(function (a, b) {
      return a.localeCompare(b, 'en', { sensitivity: 'base' });
    });
  }

  function resolveCorrectKey(q) {
    if (!q || !q.options) return '';
    if (Object.prototype.hasOwnProperty.call(q.options, q.answer)) {
      return q.answer;
    }
    var trimmed = String(q.answer == null ? '' : q.answer).trim();
    if (Object.prototype.hasOwnProperty.call(q.options, trimmed)) {
      return trimmed;
    }
    var upper = trimmed.toUpperCase();
    var keys = Object.keys(q.options);
    for (var i = 0; i < keys.length; i++) {
      if (keys[i].trim().toUpperCase() === upper) return keys[i];
    }
    return trimmed;
  }

  function buildDisplayOptions(q, shouldShuffle) {
    var origKeys = getSortedOptionKeys(q.options);
    var correctOrigKey = resolveCorrectKey(q);
    var baseItems = origKeys.map(function (k) {
      return {
        origKey: k,
        text: q.options[k]
      };
    });

    var ordered = shouldShuffle && baseItems.length > 1
      ? fisherYatesShuffle(baseItems)
      : baseItems;

    var correctDisplayKey = '';
    var items = ordered.map(function (item, idx) {
      var displayKey = origKeys[idx] || String.fromCharCode(65 + idx);
      if (item.origKey === correctOrigKey) {
        correctDisplayKey = displayKey;
      }
      return {
        displayKey: displayKey,
        origKey: item.origKey,
        text: item.text
      };
    });

    return {
      items: items,
      correctOrigKey: correctOrigKey,
      correctDisplayKey: correctDisplayKey,
      isShuffled: Boolean(shouldShuffle)
    };
  }

  function formatPdfReference(q) {
    var ans = String(q.answer == null ? '' : q.answer);
    if (q.page !== undefined && q.page !== null && q.page !== '') {
      return 'Đáp án gốc PDF: ' + ans + ' — Trang ' + q.page;
    }
    return 'Đáp án gốc PDF: ' + ans;
  }

  function formatDuration(totalSeconds) {
    var secs = Math.max(0, Math.floor(totalSeconds));
    var h = Math.floor(secs / 3600);
    var m = Math.floor((secs % 3600) / 60);
    var s = secs % 60;
    var mm = String(m).padStart(2, '0');
    var ss = String(s).padStart(2, '0');
    if (h > 0) {
      return String(h).padStart(2, '0') + ':' + mm + ':' + ss;
    }
    return mm + ':' + ss;
  }

  function formatDurationHuman(totalSeconds) {
    var secs = Math.max(0, Math.floor(totalSeconds));
    var m = Math.floor(secs / 60);
    var s = secs % 60;
    if (m === 0) return s + ' giây';
    if (s === 0) return m + ' phút';
    return m + ' phút ' + s + ' giây';
  }

  function formatDateTime(ts) {
    try {
      var d = new Date(ts);
      var dd = String(d.getDate()).padStart(2, '0');
      var mm = String(d.getMonth() + 1).padStart(2, '0');
      var hh = String(d.getHours()).padStart(2, '0');
      var min = String(d.getMinutes()).padStart(2, '0');
      return dd + '/' + mm + '/' + d.getFullYear() + ' • ' + hh + ':' + min;
    } catch (e) {
      return '';
    }
  }

  function createCheckIcon() {
    var span = document.createElement('span');
    span.className = 'option-status-icon';
    span.setAttribute('aria-hidden', 'true');
    span.innerHTML = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>';
    return span;
  }

  function createCrossIcon() {
    var span = document.createElement('span');
    span.className = 'option-status-icon';
    span.setAttribute('aria-hidden', 'true');
    span.innerHTML = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>';
    return span;
  }

  /* ========================================================================
     2. Application State & Persistence
     ======================================================================== */

  var quizMeta = {};
  var allQuestions = [];
  var chaptersList = [];
  var chapterNameMap = new Map();
  var searchIndexMap = new Map();

  function getDefaultPersistentState() {
    var prefersDark = false;
    try {
      prefersDark = Boolean(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    } catch (e) {}

    return {
      stats: {
        totalAnswered: 0,
        totalCorrect: 0,
        totalWrong: 0,
        currentStreak: 0,
        bestStreak: 0
      },
      starredIds: new Set(),
      wrongIds: new Set(),
      examHistory: [],
      settings: {
        theme: prefersDark ? 'dark' : 'light',
        randomOrder: true,
        shuffleOptions: true,
        autoAdvance: false,
        activeFilter: 'all',
        activeMode: 'practice',
        bankSubMode: 'flashcard',
        showBankAnswers: true,
        flashcardShowOptions: false,
        examCount: '40',
        examTime: 30
      }
    };
  }

  var state = getDefaultPersistentState();

  function loadPersistedState() {
    var defaults = getDefaultPersistentState();
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaults;
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return defaults;

      var s = defaults;
      if (parsed.stats && typeof parsed.stats === 'object') {
        s.stats.totalAnswered = Number(parsed.stats.totalAnswered) || 0;
        s.stats.totalCorrect = Number(parsed.stats.totalCorrect) || 0;
        s.stats.totalWrong = Number(parsed.stats.totalWrong) || 0;
        s.stats.currentStreak = Number(parsed.stats.currentStreak) || 0;
        s.stats.bestStreak = Number(parsed.stats.bestStreak) || 0;
      }
      if (Array.isArray(parsed.starredIds)) {
        s.starredIds = new Set(parsed.starredIds);
      }
      if (Array.isArray(parsed.wrongIds)) {
        s.wrongIds = new Set(parsed.wrongIds);
      }
      if (Array.isArray(parsed.examHistory)) {
        s.examHistory = parsed.examHistory.slice(0, MAX_EXAM_HISTORY);
      }
      if (parsed.settings && typeof parsed.settings === 'object') {
        var ps = parsed.settings;
        if (ps.theme === 'dark' || ps.theme === 'light') s.settings.theme = ps.theme;
        // Fixed defaults: always random questions, always shuffle options A/B/C/D, manual advance
        s.settings.randomOrder = true;
        s.settings.shuffleOptions = true;
        s.settings.autoAdvance = false;
        if (ps.activeFilter === 'all' || ps.activeFilter === 'starred' || ps.activeFilter === 'wrong') {
          s.settings.activeFilter = ps.activeFilter;
        }
        if (ps.activeMode === 'practice' || ps.activeMode === 'exam' || ps.activeMode === 'bank') {
          s.settings.activeMode = ps.activeMode;
        }
        if (ps.bankSubMode === 'flashcard' || ps.bankSubMode === 'list') {
          s.settings.bankSubMode = ps.bankSubMode;
        }
        if (typeof ps.showBankAnswers === 'boolean') s.settings.showBankAnswers = ps.showBankAnswers;
        if (typeof ps.flashcardShowOptions === 'boolean') s.settings.flashcardShowOptions = ps.flashcardShowOptions;
        s.settings.examCount = '40';
        if (typeof ps.examTime === 'number' && !isNaN(ps.examTime)) s.settings.examTime = ps.examTime;
      }
      return s;
    } catch (e) {
      return defaults;
    }
  }

  function saveState() {
    try {
      var payload = {
        stats: state.stats,
        starredIds: Array.from(state.starredIds),
        wrongIds: Array.from(state.wrongIds),
        examHistory: state.examHistory.slice(0, MAX_EXAM_HISTORY),
        settings: state.settings
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch (e) {
      // Gracefully continue in-memory if storage is blocked
    }
  }

  /* ========================================================================
     3. Runtime Mode States
     ======================================================================== */

  var practice = {
    deck: [],
    index: 0,
    completed: false,
    records: new Map(), // deckIdx -> { displayOptions, chosenDisplayKey, isCorrect, autoRemovedWrong }
    roundCorrect: 0,
    roundWrong: 0,
    roundWrongIds: new Set(),
    autoAdvanceTimer: null
  };

  var exam = {
    phase: 'setup', // 'setup' | 'active' | 'result'
    sourceLabel: 'Tất cả',
    questions: [], // { question, displayOptions }
    answers: new Map(), // examIdx -> displayKey
    flags: new Set(), // examIdx
    currentIdx: 0,
    timeLimitSec: 1800,
    remainingSec: 1800,
    elapsedSec: 0,
    startedAt: 0,
    timerId: null,
    result: null,
    reviewFilter: 'all' // 'all' | 'wrong' | 'flagged'
  };

  var bank = {
    fcDeck: [],
    fcIndex: 0,
    fcFlipped: false,
    searchQuery: '',
    visibleLimit: BANK_PAGE_SIZE,
    revealedIds: new Set()
  };

  var confirmCallback = null;

  /* ========================================================================
     4. DOM References
     ======================================================================== */

  var dom = {
    appTitle: document.getElementById('appTitle'),
    appSubtitle: document.getElementById('appSubtitle'),
    modeTabs: Array.prototype.slice.call(document.querySelectorAll('.mode-tab')),
    btnOpenStats: document.getElementById('btnOpenStats'),
    headerStreakVal: document.getElementById('headerStreakVal'),
    headerAccuracyVal: document.getElementById('headerAccuracyVal'),
    btnToggleTheme: document.getElementById('btnToggleTheme'),

    controlRibbon: document.getElementById('controlRibbon'),
    filterBar: document.getElementById('filterBar'),

    dataErrorState: document.getElementById('dataErrorState'),
    dataErrorMessage: document.getElementById('dataErrorMessage'),

    // Views
    viewPractice: document.getElementById('viewPractice'),
    viewExam: document.getElementById('viewExam'),
    viewBank: document.getElementById('viewBank'),

    // Practice
    practiceEmptyState: document.getElementById('practiceEmptyState'),
    practiceEmptyTitle: document.getElementById('practiceEmptyTitle'),
    practiceEmptyDesc: document.getElementById('practiceEmptyDesc'),
    btnPracticeBackAll: document.getElementById('btnPracticeBackAll'),
    practiceCompleteState: document.getElementById('practiceCompleteState'),
    completeGradeBadge: document.getElementById('completeGradeBadge'),
    completeScoreVal: document.getElementById('completeScoreVal'),
    practiceCompleteSub: document.getElementById('practiceCompleteSub'),
    completeScore: document.getElementById('completeScore'),
    completeCorrect: document.getElementById('completeCorrect'),
    completeWrong: document.getElementById('completeWrong'),
    completeRate: document.getElementById('completeRate'),
    btnPracticeRestart: document.getElementById('btnPracticeRestart'),
    practiceRestartLabel: document.getElementById('practiceRestartLabel'),
    btnPracticeReviewRoundWrong: document.getElementById('btnPracticeReviewRoundWrong'),
    btnPracticeBackToQuestions: document.getElementById('btnPracticeBackToQuestions'),
    practiceActiveStage: document.getElementById('practiceActiveStage'),
    practiceCounter: document.getElementById('practiceCounter'),
    practiceRoundCorrect: document.getElementById('practiceRoundCorrect'),
    practiceRoundWrong: document.getElementById('practiceRoundWrong'),
    practiceRoundScore: document.getElementById('practiceRoundScore'),
    btnPracticeFinish: document.getElementById('btnPracticeFinish'),
    btnPracticeReshuffle: document.getElementById('btnPracticeReshuffle'),
    practiceProgressFill: document.getElementById('practiceProgressFill'),
    practiceMetaChips: document.getElementById('practiceMetaChips'),
    btnPracticeRemoveWrong: document.getElementById('btnPracticeRemoveWrong'),
    btnPracticeStar: document.getElementById('btnPracticeStar'),
    practiceQuestionText: document.getElementById('practiceQuestionText'),
    practiceOptionsList: document.getElementById('practiceOptionsList'),
    practiceFeedback: document.getElementById('practiceFeedback'),
    practiceFeedbackStatus: document.getElementById('practiceFeedbackStatus'),
    practiceRemovedWrongNote: document.getElementById('practiceRemovedWrongNote'),
    autoAdvanceBar: document.getElementById('autoAdvanceBar'),
    autoAdvanceFill: document.getElementById('autoAdvanceFill'),
    btnPracticePrev: document.getElementById('btnPracticePrev'),
    practiceRemainingHint: document.getElementById('practiceRemainingHint'),
    btnPracticeNext: document.getElementById('btnPracticeNext'),
    practiceNextLabel: document.getElementById('practiceNextLabel'),

    // Exam Setup
    examSetupView: document.getElementById('examSetupView'),
    examSourcePill: document.getElementById('examSourcePill'),
    examTimeChoices: document.getElementById('examTimeChoices'),
    examSetupNotice: document.getElementById('examSetupNotice'),
    examSetupSummary: document.getElementById('examSetupSummary'),
    btnStartExam: document.getElementById('btnStartExam'),
    examHistoryCount: document.getElementById('examHistoryCount'),
    examHistoryList: document.getElementById('examHistoryList'),

    // Exam Active
    examActiveView: document.getElementById('examActiveView'),
    examActiveSource: document.getElementById('examActiveSource'),
    examAnsweredCounter: document.getElementById('examAnsweredCounter'),
    examTimerBadge: document.getElementById('examTimerBadge'),
    examTimerDisplay: document.getElementById('examTimerDisplay'),
    btnOpenExamDrawer: document.getElementById('btnOpenExamDrawer'),
    btnExamAbortPrompt: document.getElementById('btnExamAbortPrompt'),
    btnExamSubmitPrompt: document.getElementById('btnExamSubmitPrompt'),
    examMetaChips: document.getElementById('examMetaChips'),
    btnExamFlag: document.getElementById('btnExamFlag'),
    btnExamStar: document.getElementById('btnExamStar'),
    examQuestionText: document.getElementById('examQuestionText'),
    examOptionsList: document.getElementById('examOptionsList'),
    btnExamPrev: document.getElementById('btnExamPrev'),
    examProgressText: document.getElementById('examProgressText'),
    btnExamNext: document.getElementById('btnExamNext'),
    examNextLabel: document.getElementById('examNextLabel'),
    examNavBackdrop: document.getElementById('examNavBackdrop'),
    examNavPanel: document.getElementById('examNavPanel'),
    btnCloseExamDrawer: document.getElementById('btnCloseExamDrawer'),
    examNavStats: document.getElementById('examNavStats'),
    examNavGrid: document.getElementById('examNavGrid'),
    btnExamSubmitSidebar: document.getElementById('btnExamSubmitSidebar'),

    // Exam Result
    examResultView: document.getElementById('examResultView'),
    resultScoreRing: document.getElementById('resultScoreRing'),
    resultScore10: document.getElementById('resultScore10'),
    resultGradeBadge: document.getElementById('resultGradeBadge'),
    resultTimeTaken: document.getElementById('resultTimeTaken'),
    resultHeadline: document.getElementById('resultHeadline'),
    resultCorrectTotal: document.getElementById('resultCorrectTotal'),
    resultPercent: document.getElementById('resultPercent'),
    resultWrongCount: document.getElementById('resultWrongCount'),
    resultUnansweredCount: document.getElementById('resultUnansweredCount'),
    btnExamRetake: document.getElementById('btnExamRetake'),
    btnExamPracticeWrong: document.getElementById('btnExamPracticeWrong'),
    btnExamBackSetup: document.getElementById('btnExamBackSetup'),
    examReviewFilters: document.getElementById('examReviewFilters'),
    reviewTabAll: document.getElementById('reviewTabAll'),
    reviewTabWrong: document.getElementById('reviewTabWrong'),
    reviewTabFlagged: document.getElementById('reviewTabFlagged'),
    examReviewList: document.getElementById('examReviewList'),

    // Bank & Flashcard
    subtabFlashcard: document.getElementById('subtabFlashcard'),
    subtabList: document.getElementById('subtabList'),
    bankFlashcardTools: document.getElementById('bankFlashcardTools'),
    bankListTools: document.getElementById('bankListTools'),
    toggleFlashcardOptions: document.getElementById('toggleFlashcardOptions'),
    btnFlashcardShuffle: document.getElementById('btnFlashcardShuffle'),
    toggleBankShowAnswers: document.getElementById('toggleBankShowAnswers'),
    bankFlashcardView: document.getElementById('bankFlashcardView'),
    flashcardEmptyState: document.getElementById('flashcardEmptyState'),
    btnFlashcardBackAll: document.getElementById('btnFlashcardBackAll'),
    flashcardActiveStage: document.getElementById('flashcardActiveStage'),
    fcCounter: document.getElementById('fcCounter'),
    fcProgressFill: document.getElementById('fcProgressFill'),
    flashcardCard: document.getElementById('flashcardCard'),
    fcFrontMeta: document.getElementById('fcFrontMeta'),
    btnFcStarFront: document.getElementById('btnFcStarFront'),
    fcQuestionText: document.getElementById('fcQuestionText'),
    fcFrontOptions: document.getElementById('fcFrontOptions'),
    fcPdfRef: document.getElementById('fcPdfRef'),
    btnFcStarBack: document.getElementById('btnFcStarBack'),
    fcCorrectAnswerBox: document.getElementById('fcCorrectAnswerBox'),
    fcBackOptionsList: document.getElementById('fcBackOptionsList'),
    btnFcPrev: document.getElementById('btnFcPrev'),
    btnFcFlip: document.getElementById('btnFcFlip'),
    btnFcToggleWrong: document.getElementById('btnFcToggleWrong'),
    fcToggleWrongText: document.getElementById('fcToggleWrongText'),
    btnFcNext: document.getElementById('btnFcNext'),

    bankListView: document.getElementById('bankListView'),
    bankSearchInput: document.getElementById('bankSearchInput'),
    btnClearSearch: document.getElementById('btnClearSearch'),
    bankSearchCount: document.getElementById('bankSearchCount'),
    bankListContainer: document.getElementById('bankListContainer'),
    bankLoadMoreWrap: document.getElementById('bankLoadMoreWrap'),
    btnBankLoadMore: document.getElementById('btnBankLoadMore'),
    btnBankShowAll: document.getElementById('btnBankShowAll'),

    // Modals & Toast
    statsModal: document.getElementById('statsModal'),
    btnCloseStatsModal: document.getElementById('btnCloseStatsModal'),
    statsModalGrid: document.getElementById('statsModalGrid'),
    statsModalHistory: document.getElementById('statsModalHistory'),
    btnRequestResetData: document.getElementById('btnRequestResetData'),

    confirmModal: document.getElementById('confirmModal'),
    btnCloseConfirmModal: document.getElementById('btnCloseConfirmModal'),
    confirmModalTitle: document.getElementById('confirmModalTitle'),
    confirmModalMessage: document.getElementById('confirmModalMessage'),
    confirmModalExtra: document.getElementById('confirmModalExtra'),
    btnConfirmCancel: document.getElementById('btnConfirmCancel'),
    btnConfirmOk: document.getElementById('btnConfirmOk'),

    toastContainer: document.getElementById('toastContainer')
  };

  /* ========================================================================
     5. Data Loading & Indexing
     ======================================================================== */

  function loadQuizData() {
    if (window.QUIZ_DATA && Array.isArray(window.QUIZ_DATA.questions)) {
      return Promise.resolve(window.QUIZ_DATA);
    }

    return fetch('./data/questions.json')
      .then(function (resp) {
        if (!resp.ok) {
          throw new Error('HTTP ' + resp.status);
        }
        return resp.json();
      })
      .then(function (json) {
        if (!json || !Array.isArray(json.questions)) {
          throw new Error('Định dạng JSON không hợp lệ');
        }
        return json;
      });
  }

  function processLoadedData(data) {
    quizMeta = data.meta && typeof data.meta === 'object' ? data.meta : {};
    allQuestions = data.questions.filter(function (q) {
      return q && typeof q === 'object' && q.options && typeof q.options === 'object';
    });

    // Build real chapter counts from actual questions array
    var metaChapterNames = new Map();
    if (Array.isArray(quizMeta.chapters)) {
      quizMeta.chapters.forEach(function (ch) {
        if (ch && ch.id !== undefined && ch.name) {
          metaChapterNames.set(Number(ch.id), String(ch.name));
        }
      });
    }

    var countByChapter = new Map();
    allQuestions.forEach(function (q) {
      var chId = Number(q.chapter);
      if (!isNaN(chId)) {
        countByChapter.set(chId, (countByChapter.get(chId) || 0) + 1);
      }
    });

    chaptersList = Array.from(countByChapter.keys())
      .sort(function (a, b) { return a - b; })
      .map(function (chId) {
        var name = metaChapterNames.get(chId) || ('Chương ' + chId);
        chapterNameMap.set(chId, name);
        return {
          id: chId,
          name: name,
          count: countByChapter.get(chId)
        };
      });

    // Build normalized search index without ever mutating original question data
    searchIndexMap.clear();
    allQuestions.forEach(function (q) {
      var parts = [
        q.question,
        q.code,
        '#' + q.id,
        String(q.id),
        q.page != null ? ('trang ' + q.page) : '',
        getChapterLabel(q.chapter)
      ];
      var keys = getSortedOptionKeys(q.options);
      for (var i = 0; i < keys.length; i++) {
        parts.push(q.options[keys[i]]);
      }
      searchIndexMap.set(q.id, normalizeVietnamese(parts.join(' ')));
    });

    // Update compact header subtitle
    var total = allQuestions.length;
    dom.appSubtitle.textContent = total + ' câu hỏi • 40 câu / lượt (10 điểm)';
  }

  function getChapterLabel(chapterId) {
    var num = Number(chapterId);
    if (chapterNameMap.has(num)) return chapterNameMap.get(num);
    return chapterId != null ? ('Chương ' + chapterId) : 'Khác';
  }

  function getFilterLabel(filterKey) {
    if (filterKey === 'all') return 'Tất cả';
    if (filterKey === 'starred') return 'Câu đã đánh dấu';
    if (filterKey === 'wrong') return 'Câu từng làm sai';
    if (filterKey.indexOf('ch:') === 0) {
      var chId = Number(filterKey.slice(3));
      return getChapterLabel(chId);
    }
    return 'Tất cả';
  }

  function getFilteredQuestions(filterKey) {
    var key = filterKey || state.settings.activeFilter;
    if (key === 'all') return allQuestions.slice();
    if (key === 'starred') {
      return allQuestions.filter(function (q) { return state.starredIds.has(q.id); });
    }
    if (key === 'wrong') {
      return allQuestions.filter(function (q) { return state.wrongIds.has(q.id); });
    }
    if (key.indexOf('ch:') === 0) {
      var chId = Number(key.slice(3));
      return allQuestions.filter(function (q) { return Number(q.chapter) === chId; });
    }
    return allQuestions.slice();
  }

  function validateActiveFilter() {
    var f = state.settings.activeFilter;
    if (f === 'all' || f === 'starred' || f === 'wrong') return;
    state.settings.activeFilter = 'all';
  }

  /* ========================================================================
     6. Toast, Theme, Header Stats & Modals
     ======================================================================== */

  function showToast(message) {
    var el = document.createElement('div');
    el.className = 'toast';
    el.textContent = message;
    dom.toastContainer.appendChild(el);
    setTimeout(function () {
      el.style.opacity = '0';
      el.style.transform = 'translateY(8px)';
      el.style.transition = 'opacity 180ms ease, transform 180ms ease';
      setTimeout(function () {
        if (el.parentNode) el.parentNode.removeChild(el);
      }, 200);
    }, 2400);
  }

  function applyTheme(theme) {
    state.settings.theme = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', state.settings.theme);
    saveState();
  }

  function updateHeaderStats() {
    var st = state.stats;
    dom.headerStreakVal.textContent = String(st.currentStreak);
    var acc = st.totalAnswered > 0
      ? Math.round((st.totalCorrect / st.totalAnswered) * 100)
      : 0;
    dom.headerAccuracyVal.textContent = acc + '%';
  }

  function buildMetaChips(container, q, extra) {
    container.textContent = '';

    if (extra && extra.label) {
      var lblChip = document.createElement('span');
      lblChip.className = 'meta-chip meta-chip--chapter';
      lblChip.textContent = extra.label;
      container.appendChild(lblChip);
    } else if (q.id !== undefined && q.id !== null) {
      var idChip = document.createElement('span');
      idChip.className = 'meta-chip';
      idChip.textContent = 'Câu #' + q.id;
      container.appendChild(idChip);
    }

    if (extra && extra.showWrongBadge && state.wrongIds.has(q.id)) {
      var wChip = document.createElement('span');
      wChip.className = 'meta-chip meta-chip--wrong';
      wChip.textContent = 'Từng sai';
      container.appendChild(wChip);
    }
  }

  function renderFilterBar() {
    dom.filterBar.textContent = '';

    var starredCount = allQuestions.reduce(function (acc, q) {
      return acc + (state.starredIds.has(q.id) ? 1 : 0);
    }, 0);
    var wrongCount = allQuestions.reduce(function (acc, q) {
      return acc + (state.wrongIds.has(q.id) ? 1 : 0);
    }, 0);

    var items = [
      { key: 'all', label: 'Tất cả', count: allQuestions.length, cls: '' },
      { key: 'starred', label: '⭐ Đánh dấu', count: starredCount, cls: 'filter-pill--star' },
      { key: 'wrong', label: '❌ Câu sai', count: wrongCount, cls: 'filter-pill--wrong' }
    ];

    items.forEach(function (item) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'filter-pill' +
        (item.cls ? ' ' + item.cls : '') +
        (state.settings.activeFilter === item.key ? ' is-active' : '');
      btn.setAttribute('data-filter', item.key);
      btn.setAttribute('aria-pressed', state.settings.activeFilter === item.key ? 'true' : 'false');

      var labelSpan = document.createElement('span');
      labelSpan.textContent = item.label;
      var countSpan = document.createElement('span');
      countSpan.className = 'pill-count';
      countSpan.textContent = String(item.count);

      btn.appendChild(labelSpan);
      btn.appendChild(countSpan);
      dom.filterBar.appendChild(btn);
    });
  }

  function syncSettingsToggles() {
    dom.toggleBankShowAnswers.checked = state.settings.showBankAnswers;
    dom.toggleFlashcardOptions.checked = state.settings.flashcardShowOptions;
  }

  function openConfirmModal(opts) {
    dom.confirmModalTitle.textContent = opts.title || 'Xác nhận';
    dom.confirmModalMessage.textContent = opts.message || '';
    dom.btnConfirmOk.textContent = opts.okLabel || 'Xác nhận';
    dom.btnConfirmOk.className = 'btn ' + (opts.danger ? 'btn-danger' : 'btn-primary');

    if (opts.extraItems && opts.extraItems.length) {
      dom.confirmModalExtra.textContent = '';
      opts.extraItems.forEach(function (it) {
        var box = document.createElement('div');
        box.className = 'confirm-extra-item';
        var sp = document.createElement('span');
        sp.textContent = it.label;
        var st = document.createElement('strong');
        st.textContent = String(it.value);
        box.appendChild(sp);
        box.appendChild(st);
        dom.confirmModalExtra.appendChild(box);
      });
      dom.confirmModalExtra.classList.remove('is-hidden');
    } else {
      dom.confirmModalExtra.classList.add('is-hidden');
    }

    confirmCallback = typeof opts.onConfirm === 'function' ? opts.onConfirm : null;
    dom.confirmModal.classList.remove('is-hidden');
    dom.btnConfirmOk.focus();
  }

  function closeConfirmModal() {
    dom.confirmModal.classList.add('is-hidden');
    confirmCallback = null;
  }

  function renderHistoryItems(container, list) {
    container.textContent = '';
    if (!list || list.length === 0) {
      var empty = document.createElement('div');
      empty.className = 'history-empty';
      empty.textContent = 'Chưa có lượt thi thử nào được lưu.';
      container.appendChild(empty);
      return;
    }

    list.forEach(function (entry) {
      var row = document.createElement('div');
      row.className = 'history-item';

      var left = document.createElement('div');
      left.className = 'history-item-left';

      var title = document.createElement('div');
      title.className = 'history-item-title';
      title.textContent = entry.sourceLabel + ' • ' + entry.correct + '/' + entry.total + ' câu đúng';

      var meta = document.createElement('div');
      meta.className = 'history-item-meta';
      meta.textContent = formatDateTime(entry.timestamp) + ' • Thời gian: ' + formatDurationHuman(entry.durationSec);

      left.appendChild(title);
      left.appendChild(meta);

      var badge = document.createElement('span');
      var scoreNum = Number(entry.score10) || 0;
      badge.className = 'history-score-badge' + (scoreNum >= 8 ? '' : scoreNum >= 5 ? ' is-mid' : ' is-low');
      badge.textContent = scoreNum.toFixed(2) + ' đ';

      row.appendChild(left);
      row.appendChild(badge);
      container.appendChild(row);
    });
  }

  function openStatsModal() {
    var st = state.stats;
    var acc = st.totalAnswered > 0 ? Math.round((st.totalCorrect / st.totalAnswered) * 100) : 0;
    var starredCount = allQuestions.filter(function (q) { return state.starredIds.has(q.id); }).length;
    var wrongCount = allQuestions.filter(function (q) { return state.wrongIds.has(q.id); }).length;

    var tiles = [
      { label: 'Tổng lượt trả lời', val: st.totalAnswered },
      { label: 'Trả lời đúng', val: st.totalCorrect },
      { label: 'Tỷ lệ chính xác', val: acc + '%' },
      { label: 'Chuỗi đúng hiện tại', val: st.currentStreak + ' 🔥' },
      { label: 'Kỷ lục chuỗi đúng', val: st.bestStreak },
      { label: 'Đánh dấu ⭐ / Sai ❌', val: starredCount + ' / ' + wrongCount }
    ];

    dom.statsModalGrid.textContent = '';
    tiles.forEach(function (t) {
      var div = document.createElement('div');
      div.className = 'stat-tile';
      var sp = document.createElement('span');
      sp.textContent = t.label;
      var strong = document.createElement('strong');
      strong.textContent = String(t.val);
      div.appendChild(sp);
      div.appendChild(strong);
      dom.statsModalGrid.appendChild(div);
    });

    renderHistoryItems(dom.statsModalHistory, state.examHistory.slice(0, 6));
    dom.statsModal.classList.remove('is-hidden');
  }

  function closeStatsModal() {
    dom.statsModal.classList.add('is-hidden');
  }

  function isAnyModalOpen() {
    return !dom.statsModal.classList.contains('is-hidden') ||
      !dom.confirmModal.classList.contains('is-hidden');
  }

  /* ========================================================================
     7. Star / Wrong Persistence Actions
     ======================================================================== */

  function toggleStar(questionId) {
    var starred;
    if (state.starredIds.has(questionId)) {
      state.starredIds.delete(questionId);
      starred = false;
    } else {
      state.starredIds.add(questionId);
      starred = true;
    }
    saveState();
    renderFilterBar();
    return starred;
  }

  function removeWrongId(questionId, silent) {
    if (!state.wrongIds.has(questionId)) return false;
    state.wrongIds.delete(questionId);
    saveState();
    renderFilterBar();
    if (!silent) {
      showToast('Đã gỡ khỏi danh sách câu sai');
    }
    return true;
  }

  function toggleWrongId(questionId) {
    var nowWrong;
    if (state.wrongIds.has(questionId)) {
      state.wrongIds.delete(questionId);
      nowWrong = false;
    } else {
      state.wrongIds.add(questionId);
      nowWrong = true;
    }
    saveState();
    renderFilterBar();
    return nowWrong;
  }

  function recordAnswerStats(questionId, isCorrect, allowAutoRemoveWrong) {
    state.stats.totalAnswered += 1;
    var autoRemoved = false;

    if (isCorrect) {
      state.stats.totalCorrect += 1;
      state.stats.currentStreak += 1;
      if (state.stats.currentStreak > state.stats.bestStreak) {
        state.stats.bestStreak = state.stats.currentStreak;
      }
      if (allowAutoRemoveWrong && state.wrongIds.has(questionId)) {
        state.wrongIds.delete(questionId);
        autoRemoved = true;
      }
    } else {
      state.stats.totalWrong += 1;
      state.stats.currentStreak = 0;
      state.wrongIds.add(questionId);
    }

    saveState();
    updateHeaderStats();
    renderFilterBar();
    return autoRemoved;
  }

  /* ========================================================================
     8. Mode & Filter Switching
     ======================================================================== */

  function switchMode(newMode, skipGuard) {
    if (newMode === state.settings.activeMode && !skipGuard) return;

    if (!skipGuard && state.settings.activeMode === 'exam' && exam.phase === 'active') {
      openConfirmModal({
        title: 'Thoát bài thi đang làm?',
        message: 'Bài thi thử hiện tại đang tính giờ và chưa nộp. Nếu rời đi, tiến độ bài thi này sẽ không được lưu.',
        okLabel: 'Thoát & chuyển chế độ',
        danger: true,
        onConfirm: function () {
          stopExamTimer();
          exam.phase = 'setup';
          closeExamDrawer();
          switchMode(newMode, true);
        }
      });
      return;
    }

    clearAutoAdvanceTimer();
    state.settings.activeMode = newMode;
    saveState();

    dom.modeTabs.forEach(function (tab) {
      var active = tab.getAttribute('data-mode') === newMode;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', active ? 'true' : 'false');
    });

    dom.viewPractice.classList.toggle('is-hidden', newMode !== 'practice');
    dom.viewExam.classList.toggle('is-hidden', newMode !== 'exam');
    dom.viewBank.classList.toggle('is-hidden', newMode !== 'bank');

    // Hide global filter ribbon only during an active timed exam
    var hideRibbon = newMode === 'exam' && exam.phase === 'active';
    dom.controlRibbon.classList.toggle('is-hidden', hideRibbon);

    if (newMode === 'practice') {
      renderPracticeView();
    } else if (newMode === 'exam') {
      renderExamView();
    } else if (newMode === 'bank') {
      renderBankView();
    }
  }

  function applyFilter(filterKey) {
    clearAutoAdvanceTimer();
    state.settings.activeFilter = filterKey;
    saveState();
    renderFilterBar();

    // Rebuild decks for Practice & Flashcard, reset Bank list limit, refresh Exam setup
    initPracticeDeck(false);
    initFlashcardDeck(false);
    bank.visibleLimit = BANK_PAGE_SIZE;

    if (state.settings.activeMode === 'practice') {
      renderPracticeView();
    } else if (state.settings.activeMode === 'exam') {
      renderExamSetup();
    } else if (state.settings.activeMode === 'bank') {
      renderBankView();
    }
  }

  /* ========================================================================
     9. PRACTICE MODE (Non-repeating Random Queue)
     ======================================================================== */

  function clearAutoAdvanceTimer() {
    if (practice.autoAdvanceTimer) {
      clearTimeout(practice.autoAdvanceTimer);
      practice.autoAdvanceTimer = null;
    }
    dom.autoAdvanceBar.classList.add('is-hidden');
    dom.autoAdvanceFill.classList.remove('is-running');
  }

  function initPracticeDeck(notifyReshuffle, customQuestions) {
    clearAutoAdvanceTimer();
    var isCustom = Array.isArray(customQuestions);
    var pool = isCustom ? customQuestions.slice() : getFilteredQuestions();
    var ordered = state.settings.randomOrder ? fisherYatesShuffle(pool) : pool;
    practice.deck = isCustom ? ordered : ordered.slice(0, PRACTICE_ROUND_SIZE);
    practice.index = 0;
    practice.completed = false;
    practice.records = new Map();
    practice.roundCorrect = 0;
    practice.roundWrong = 0;
    practice.roundWrongIds = new Set();

    if (notifyReshuffle && practice.deck.length > 0) {
      var ptsPerQ = (MAX_SCORE / practice.deck.length).toFixed(2);
      showToast(state.settings.randomOrder
        ? 'Đã rút ' + practice.deck.length + ' câu ngẫu nhiên mới (10 điểm • ' + ptsPerQ + ' đ/câu)'
        : 'Đã bắt đầu lượt ' + practice.deck.length + ' câu (10 điểm • ' + ptsPerQ + ' đ/câu)');
    }
  }

  function ensurePracticeRecord(deckIdx) {
    var existing = practice.records.get(deckIdx);
    if (existing) return existing;
    var q = practice.deck[deckIdx];
    var rec = {
      displayOptions: buildDisplayOptions(q, state.settings.shuffleOptions),
      chosenDisplayKey: null,
      isCorrect: null,
      autoRemovedWrong: false
    };
    practice.records.set(deckIdx, rec);
    return rec;
  }

  function renderPracticeView() {
    if (practice.deck.length === 0) {
      dom.practiceActiveStage.classList.add('is-hidden');
      dom.practiceCompleteState.classList.add('is-hidden');
      dom.practiceEmptyState.classList.remove('is-hidden');

      if (state.settings.activeFilter === 'starred') {
        dom.practiceEmptyTitle.textContent = 'Chưa có câu hỏi nào được đánh dấu sao';
        dom.practiceEmptyDesc.textContent = 'Nhấn biểu tượng ngôi sao (hoặc phím S) ở bất kỳ câu hỏi nào để lưu lại ôn tập sau.';
      } else if (state.settings.activeFilter === 'wrong') {
        dom.practiceEmptyTitle.textContent = 'Tuyệt vời! Chưa có câu nào trong danh sách sai';
        dom.practiceEmptyDesc.textContent = 'Các câu bạn trả lời nhầm sẽ tự động được gom vào đây để ôn lại trọng tâm.';
      } else {
        dom.practiceEmptyTitle.textContent = 'Không tìm thấy câu hỏi trong mục này';
        dom.practiceEmptyDesc.textContent = 'Hãy chọn bộ lọc khác hoặc quay về toàn bộ ngân hàng câu hỏi.';
      }
      return;
    }

    dom.practiceEmptyState.classList.add('is-hidden');

    if (practice.completed) {
      dom.practiceActiveStage.classList.add('is-hidden');
      dom.practiceCompleteState.classList.remove('is-hidden');

      var total = practice.deck.length;
      var score10 = total > 0 ? (practice.roundCorrect / total) * MAX_SCORE : 0;
      var ptsPerQ = total > 0 ? MAX_SCORE / total : 0;
      var rate = total > 0 ? (practice.roundCorrect / total) * 100 : 0;
      var unanswered = Math.max(0, total - (practice.roundCorrect + practice.roundWrong));

      var gradeLabel = 'Cần ôn tập thêm';
      dom.completeGradeBadge.classList.remove('is-good', 'is-mid');
      if (score10 >= 9) {
        gradeLabel = 'Xuất sắc';
        dom.completeGradeBadge.classList.add('is-good');
      } else if (score10 >= 8) {
        gradeLabel = 'Giỏi';
        dom.completeGradeBadge.classList.add('is-good');
      } else if (score10 >= 6.5) {
        gradeLabel = 'Khá';
        dom.completeGradeBadge.classList.add('is-mid');
      } else if (score10 >= 5) {
        gradeLabel = 'Trung bình';
        dom.completeGradeBadge.classList.add('is-mid');
      }

      dom.completeGradeBadge.textContent = gradeLabel + ' • ' + ptsPerQ.toFixed(2) + ' đ/câu';
      dom.completeScoreVal.textContent = score10.toFixed(2);
      dom.practiceCompleteSub.textContent = 'Bạn làm đúng ' + practice.roundCorrect + '/' + total + ' câu' +
        (unanswered > 0 ? ' (chưa làm ' + unanswered + ' câu)' : '') +
        ' trong mục "' + getFilterLabel(state.settings.activeFilter) + '" — mỗi câu đúng tính ' + ptsPerQ.toFixed(2) + ' điểm.';
      dom.completeScore.textContent = score10.toFixed(2) + ' / 10';
      dom.completeCorrect.textContent = practice.roundCorrect + ' / ' + total;
      dom.completeWrong.textContent = String(practice.roundWrong);
      dom.completeRate.textContent = rate.toFixed(1) + '%';

      var nextRoundSize = Math.min(PRACTICE_ROUND_SIZE, getFilteredQuestions().length || PRACTICE_ROUND_SIZE);
      dom.practiceRestartLabel.textContent = 'Làm lượt ' + nextRoundSize + ' câu mới';

      if (practice.roundWrongIds.size > 0) {
        dom.btnPracticeReviewRoundWrong.classList.remove('is-hidden');
        dom.btnPracticeReviewRoundWrong.textContent = 'Ôn lại ' + practice.roundWrongIds.size + ' câu sai trong lượt này';
      } else {
        dom.btnPracticeReviewRoundWrong.classList.add('is-hidden');
      }
      return;
    }

    dom.practiceCompleteState.classList.add('is-hidden');
    dom.practiceActiveStage.classList.remove('is-hidden');

    var q = practice.deck[practice.index];
    var rec = ensurePracticeRecord(practice.index);
    var totalCount = practice.deck.length;
    var answered = rec.chosenDisplayKey !== null;
    var currentScore10 = totalCount > 0 ? (practice.roundCorrect / totalCount) * MAX_SCORE : 0;
    var currentPtsPerQ = totalCount > 0 ? MAX_SCORE / totalCount : 0;

    dom.practiceCounter.textContent = 'Câu ' + (practice.index + 1) + ' / ' + totalCount;
    dom.practiceRoundCorrect.textContent = '✓ ' + practice.roundCorrect;
    dom.practiceRoundWrong.textContent = '✗ ' + practice.roundWrong;
    dom.practiceRoundScore.textContent = 'Điểm: ' + currentScore10.toFixed(2) + ' / 10';
    dom.practiceRoundScore.title = 'Thang 10 điểm (' + currentPtsPerQ.toFixed(2) + ' điểm / câu đúng) • Đúng ' + practice.roundCorrect + '/' + totalCount + ' câu';
    dom.practiceProgressFill.style.width = (((practice.index + 1) / totalCount) * 100).toFixed(2) + '%';

    buildMetaChips(dom.practiceMetaChips, q, { label: 'Câu ' + (practice.index + 1) + ' / ' + totalCount });

    // Star & Remove-from-wrong buttons
    var isStarred = state.starredIds.has(q.id);
    dom.btnPracticeStar.classList.toggle('is-starred', isStarred);
    dom.btnPracticeStar.setAttribute('aria-pressed', isStarred ? 'true' : 'false');
    dom.btnPracticeRemoveWrong.classList.toggle('is-hidden', !state.wrongIds.has(q.id));

    // Verbatim Question text
    dom.practiceQuestionText.textContent = q.question;

    // Render Options
    dom.practiceOptionsList.textContent = '';
    var dOpts = rec.displayOptions;

    dOpts.items.forEach(function (item) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'option-btn';
      btn.setAttribute('data-display-key', item.displayKey);

      if (answered) {
        btn.disabled = true;
        var isThisCorrect = item.displayKey === dOpts.correctDisplayKey;
        var isThisChosen = item.displayKey === rec.chosenDisplayKey;
        if (isThisCorrect) {
          btn.classList.add('is-correct');
        } else if (isThisChosen) {
          btn.classList.add('is-wrong');
        } else {
          btn.classList.add('is-dimmed');
        }
      }

      var letter = document.createElement('span');
      letter.className = 'option-letter';
      letter.textContent = item.displayKey;

      var content = document.createElement('span');
      content.className = 'option-content';

      var optText = document.createElement('span');
      optText.className = 'option-text';
      // 100% VERBATIM option text
      optText.textContent = item.text;
      content.appendChild(optText);

      btn.appendChild(letter);
      btn.appendChild(content);

      if (answered) {
        if (item.displayKey === dOpts.correctDisplayKey) {
          btn.appendChild(createCheckIcon());
        } else if (item.displayKey === rec.chosenDisplayKey) {
          btn.appendChild(createCrossIcon());
        }
      }

      btn.addEventListener('click', function () {
        handlePracticeSelect(item.displayKey);
      });

      dom.practiceOptionsList.appendChild(btn);
    });

    // Feedback panel
    if (answered) {
      dom.practiceFeedback.classList.remove('is-hidden', 'is-correct', 'is-wrong');
      dom.practiceFeedback.classList.add(rec.isCorrect ? 'is-correct' : 'is-wrong');

      if (rec.isCorrect) {
        dom.practiceFeedbackStatus.textContent = '✓ Chính xác! (+' + currentPtsPerQ.toFixed(2) + ' điểm) — Đáp án đúng là ' + dOpts.correctDisplayKey + '.';
      } else {
        dom.practiceFeedbackStatus.textContent = '✗ Chưa chính xác — Bạn chọn ' + rec.chosenDisplayKey + ', đáp án đúng là ' + dOpts.correctDisplayKey + '.';
      }

      dom.practiceRemovedWrongNote.classList.toggle('is-hidden', !rec.autoRemovedWrong);
    } else {
      dom.practiceFeedback.classList.add('is-hidden');
      dom.autoAdvanceBar.classList.add('is-hidden');
    }

    // Footer buttons
    dom.btnPracticePrev.disabled = practice.index === 0;
    var remaining = totalCount - (practice.index + 1);
    dom.practiceRemainingHint.textContent = remaining > 0
      ? 'Còn ' + remaining + ' câu trong lượt (' + currentPtsPerQ.toFixed(2) + ' đ/câu)'
      : 'Câu cuối của lượt (' + currentPtsPerQ.toFixed(2) + ' đ/câu)';
    dom.practiceNextLabel.textContent = remaining > 0 ? 'Câu tiếp theo' : 'Hoàn thành & Chấm điểm';
  }

  function handlePracticeSelect(displayKey) {
    if (practice.completed || practice.deck.length === 0) return;
    var rec = ensurePracticeRecord(practice.index);
    if (rec.chosenDisplayKey !== null) return;

    var q = practice.deck[practice.index];
    var isCorrect = displayKey === rec.displayOptions.correctDisplayKey;

    rec.chosenDisplayKey = displayKey;
    rec.isCorrect = isCorrect;

    if (isCorrect) {
      practice.roundCorrect += 1;
    } else {
      practice.roundWrong += 1;
      practice.roundWrongIds.add(q.id);
    }

    var allowAutoRemove = state.settings.activeFilter === 'wrong';
    rec.autoRemovedWrong = recordAnswerStats(q.id, isCorrect, allowAutoRemove);

    renderPracticeView();

    if (rec.autoRemovedWrong) {
      showToast('Đã gỡ khỏi danh sách câu sai ✓');
    }

    if (isCorrect && state.settings.autoAdvance) {
      clearAutoAdvanceTimer();
      dom.autoAdvanceBar.classList.remove('is-hidden');
      // Force reflow so animation restarts cleanly
      void dom.autoAdvanceFill.offsetWidth;
      dom.autoAdvanceFill.classList.add('is-running');
      practice.autoAdvanceTimer = setTimeout(function () {
        practice.autoAdvanceTimer = null;
        goPracticeNext();
      }, AUTO_ADVANCE_DELAY_MS);
    }
  }

  function goPracticePrev() {
    clearAutoAdvanceTimer();
    if (practice.completed) {
      practice.completed = false;
      practice.index = Math.max(0, practice.deck.length - 1);
      renderPracticeView();
      return;
    }
    if (practice.index > 0) {
      practice.index -= 1;
      renderPracticeView();
    }
  }

  function goPracticeNext() {
    clearAutoAdvanceTimer();
    if (practice.completed || practice.deck.length === 0) return;
    if (practice.index < practice.deck.length - 1) {
      practice.index += 1;
      renderPracticeView();
    } else {
      practice.completed = true;
      renderPracticeView();
    }
  }

  /* ========================================================================
     10. EXAM MODE (Setup -> Timed Exam -> Score & Breakdown Review)
     ======================================================================== */

  function renderExamView() {
    dom.examSetupView.classList.toggle('is-hidden', exam.phase !== 'setup');
    dom.examActiveView.classList.toggle('is-hidden', exam.phase !== 'active');
    dom.examResultView.classList.toggle('is-hidden', exam.phase !== 'result');

    var hideRibbon = state.settings.activeMode === 'exam' && exam.phase === 'active';
    dom.controlRibbon.classList.toggle('is-hidden', hideRibbon);

    if (exam.phase === 'setup') {
      renderExamSetup();
    } else if (exam.phase === 'active') {
      renderExamActive();
    } else if (exam.phase === 'result') {
      renderExamResult();
    }
  }

  function getResolvedExamCount(poolLength) {
    return Math.min(PRACTICE_ROUND_SIZE, poolLength);
  }

  function renderExamSetup() {
    var pool = getFilteredQuestions();
    var filterLabel = getFilterLabel(state.settings.activeFilter);
    dom.examSourcePill.textContent = 'Nguồn: ' + filterLabel + ' (' + pool.length + ' câu)';

    var timeBtns = Array.prototype.slice.call(dom.examTimeChoices.querySelectorAll('.choice-pill'));
    timeBtns.forEach(function (btn) {
      var t = Number(btn.getAttribute('data-exam-time'));
      btn.classList.toggle('is-selected', state.settings.examTime === t);
    });

    if (pool.length === 0) {
      dom.examSetupNotice.textContent = 'Mục "' + filterLabel + '" hiện có 0 câu hỏi. Vui lòng chọn nguồn khác phía trên.';
      dom.examSetupNotice.classList.remove('is-hidden');
      dom.btnStartExam.disabled = true;
      dom.examSetupSummary.textContent = 'Chưa đủ câu hỏi để tạo đề.';
    } else {
      dom.examSetupNotice.classList.add('is-hidden');
      dom.btnStartExam.disabled = false;
      var targetCount = getResolvedExamCount(pool.length);
      var examPtsPerQ = targetCount > 0 ? (MAX_SCORE / targetCount).toFixed(2) : '0.00';
      var timeText = state.settings.examTime > 0 ? (state.settings.examTime + ' phút') : 'Không giới hạn thời gian';
      dom.examSetupSummary.textContent = 'Đề thi gồm ' + targetCount + ' câu ngẫu nhiên (10 điểm • ' + examPtsPerQ + ' đ/câu) • ' + timeText + '.';
    }

    dom.examHistoryCount.textContent = state.examHistory.length + ' lượt';
    renderHistoryItems(dom.examHistoryList, state.examHistory.slice(0, 8));
  }

  function startExam() {
    var pool = getFilteredQuestions();
    if (pool.length === 0) return;

    var count = getResolvedExamCount(pool.length);
    var picked = fisherYatesShuffle(pool).slice(0, count);

    exam.phase = 'active';
    exam.sourceLabel = getFilterLabel(state.settings.activeFilter);
    exam.questions = picked.map(function (q) {
      return {
        question: q,
        displayOptions: buildDisplayOptions(q, state.settings.shuffleOptions)
      };
    });
    exam.answers = new Map();
    exam.flags = new Set();
    exam.currentIdx = 0;
    exam.timeLimitSec = Math.max(0, Number(state.settings.examTime) || 0) * 60;
    exam.remainingSec = exam.timeLimitSec;
    exam.elapsedSec = 0;
    exam.startedAt = Date.now();
    exam.result = null;
    exam.reviewFilter = 'all';

    startExamTimer();
    renderExamView();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function stopExamTimer() {
    if (exam.timerId) {
      clearInterval(exam.timerId);
      exam.timerId = null;
    }
  }

  function updateExamTimerUI() {
    dom.examTimerBadge.classList.remove('is-warning', 'is-danger');
    if (exam.timeLimitSec > 0) {
      dom.examTimerDisplay.textContent = formatDuration(exam.remainingSec);
      if (exam.remainingSec <= 60) {
        dom.examTimerBadge.classList.add('is-danger');
      } else if (exam.remainingSec <= 300) {
        dom.examTimerBadge.classList.add('is-warning');
      }
    } else {
      dom.examTimerDisplay.textContent = formatDuration(exam.elapsedSec);
    }
  }

  function startExamTimer() {
    stopExamTimer();
    updateExamTimerUI();
    exam.timerId = setInterval(function () {
      exam.elapsedSec += 1;
      if (exam.timeLimitSec > 0) {
        exam.remainingSec = Math.max(0, exam.timeLimitSec - exam.elapsedSec);
        updateExamTimerUI();
        if (exam.remainingSec <= 0) {
          stopExamTimer();
          showToast('Hết giờ làm bài! Hệ thống tự động nộp bài.');
          submitExam();
        }
      } else {
        updateExamTimerUI();
      }
    }, 1000);
  }

  function openExamDrawer() {
    dom.examNavPanel.classList.add('is-open');
    dom.examNavBackdrop.classList.remove('is-hidden');
  }

  function closeExamDrawer() {
    dom.examNavPanel.classList.remove('is-open');
    dom.examNavBackdrop.classList.add('is-hidden');
  }

  function renderExamActive() {
    var total = exam.questions.length;
    if (total === 0) return;

    var entry = exam.questions[exam.currentIdx];
    var q = entry.question;
    var dOpts = entry.displayOptions;
    var chosen = exam.answers.get(exam.currentIdx) || null;
    var isFlagged = exam.flags.has(exam.currentIdx);
    var isStarred = state.starredIds.has(q.id);

    dom.examActiveSource.textContent = exam.sourceLabel;
    dom.examAnsweredCounter.textContent = 'Đã làm: ' + exam.answers.size + ' / ' + total;
    dom.examProgressText.textContent = 'Câu ' + (exam.currentIdx + 1) + ' / ' + total;
    updateExamTimerUI();

    // Header chips (compact, no chapter/code clutter)
    dom.examMetaChips.textContent = '';
    var numChip = document.createElement('span');
    numChip.className = 'meta-chip meta-chip--chapter';
    numChip.textContent = 'Câu ' + (exam.currentIdx + 1) + ' / ' + total;
    dom.examMetaChips.appendChild(numChip);

    dom.btnExamFlag.classList.toggle('is-flagged', isFlagged);
    dom.btnExamFlag.setAttribute('aria-pressed', isFlagged ? 'true' : 'false');
    dom.btnExamStar.classList.toggle('is-starred', isStarred);
    dom.btnExamStar.setAttribute('aria-pressed', isStarred ? 'true' : 'false');

    // Verbatim question
    dom.examQuestionText.textContent = q.question;

    // Options
    dom.examOptionsList.textContent = '';
    dOpts.items.forEach(function (item) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'option-btn' + (chosen === item.displayKey ? ' is-selected' : '');
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', chosen === item.displayKey ? 'true' : 'false');

      var letter = document.createElement('span');
      letter.className = 'option-letter';
      letter.textContent = item.displayKey;

      var content = document.createElement('span');
      content.className = 'option-content';

      var optText = document.createElement('span');
      optText.className = 'option-text';
      optText.textContent = item.text; // 100% verbatim
      content.appendChild(optText);

      btn.appendChild(letter);
      btn.appendChild(content);

      btn.addEventListener('click', function () {
        exam.answers.set(exam.currentIdx, item.displayKey);
        renderExamActive();
      });

      dom.examOptionsList.appendChild(btn);
    });

    // Prev / Next
    dom.btnExamPrev.disabled = exam.currentIdx === 0;
    dom.examNextLabel.textContent = exam.currentIdx < total - 1 ? 'Câu tiếp theo' : 'Nộp bài';

    renderExamNavigator();
  }

  function renderExamNavigator() {
    var total = exam.questions.length;
    var answeredCount = exam.answers.size;
    var unansweredCount = total - answeredCount;
    var flaggedCount = exam.flags.size;

    dom.examNavStats.textContent = 'Đã làm: ' + answeredCount + ' • Trống: ' + unansweredCount + ' • Cờ: ' + flaggedCount;

    dom.examNavGrid.textContent = '';
    var frag = document.createDocumentFragment();
    for (var i = 0; i < total; i++) {
      (function (idx) {
        var cell = document.createElement('button');
        cell.type = 'button';
        cell.className = 'nav-cell';
        if (idx === exam.currentIdx) cell.classList.add('is-current');
        else if (exam.answers.has(idx)) cell.classList.add('is-answered');
        if (exam.flags.has(idx)) cell.classList.add('is-flagged');

        cell.textContent = String(idx + 1);
        cell.setAttribute('aria-label', 'Tới câu ' + (idx + 1));
        cell.addEventListener('click', function () {
          exam.currentIdx = idx;
          renderExamActive();
          closeExamDrawer();
        });
        frag.appendChild(cell);
      })(i);
    }
    dom.examNavGrid.appendChild(frag);
  }

  function promptSubmitExam() {
    var total = exam.questions.length;
    var answeredCount = exam.answers.size;
    var unansweredCount = total - answeredCount;
    var flaggedCount = exam.flags.size;

    var msg = unansweredCount > 0
      ? 'Bạn vẫn còn ' + unansweredCount + ' câu chưa chọn đáp án. Bạn có chắc chắn muốn nộp bài ngay bây giờ?'
      : 'Bạn đã trả lời đầy đủ tất cả câu hỏi. Xác nhận nộp bài để xem điểm và phân tích kết quả?';

    openConfirmModal({
      title: 'Xác nhận nộp bài thi',
      message: msg,
      okLabel: 'Nộp bài ngay',
      danger: false,
      extraItems: [
        { label: 'Đã làm', value: answeredCount + '/' + total },
        { label: 'Chưa làm', value: unansweredCount },
        { label: 'Gắn cờ', value: flaggedCount }
      ],
      onConfirm: function () {
        submitExam();
      }
    });
  }

  function submitExam() {
    stopExamTimer();
    closeExamDrawer();
    closeConfirmModal();

    var total = exam.questions.length;
    var correct = 0;
    var wrong = 0;
    var unanswered = 0;
    var chapterMap = new Map();
    var reviewItems = [];
    var newWrongCount = 0;

    exam.questions.forEach(function (entry, idx) {
      var q = entry.question;
      var dOpts = entry.displayOptions;
      var chosen = exam.answers.get(idx) || null;
      var isFlagged = exam.flags.has(idx);
      var status = 'unanswered';
      var isCorrect = false;

      if (chosen === null) {
        unanswered += 1;
        status = 'unanswered';
      } else if (chosen === dOpts.correctDisplayKey) {
        correct += 1;
        isCorrect = true;
        status = 'correct';
        state.stats.totalAnswered += 1;
        state.stats.totalCorrect += 1;
        state.stats.currentStreak += 1;
        if (state.stats.currentStreak > state.stats.bestStreak) {
          state.stats.bestStreak = state.stats.currentStreak;
        }
      } else {
        wrong += 1;
        status = 'wrong';
        state.stats.totalAnswered += 1;
        state.stats.totalWrong += 1;
        state.stats.currentStreak = 0;
        state.wrongIds.add(q.id);
        newWrongCount += 1;
      }

      var chId = Number(q.chapter);
      if (!chapterMap.has(chId)) {
        chapterMap.set(chId, {
          id: chId,
          name: getChapterLabel(chId),
          correct: 0,
          total: 0
        });
      }
      var chStat = chapterMap.get(chId);
      chStat.total += 1;
      if (isCorrect) chStat.correct += 1;

      reviewItems.push({
        examIndex: idx,
        question: q,
        displayOptions: dOpts,
        chosenDisplayKey: chosen,
        isFlagged: isFlagged,
        status: status
      });
    });

    var score10 = total > 0 ? (correct / total) * 10 : 0;
    var percent = total > 0 ? (correct / total) * 100 : 0;
    var chapterBreakdown = Array.from(chapterMap.values()).sort(function (a, b) {
      return a.id - b.id;
    });

    var durationSec = exam.elapsedSec > 0
      ? exam.elapsedSec
      : Math.max(1, Math.round((Date.now() - exam.startedAt) / 1000));

    exam.result = {
      total: total,
      correct: correct,
      wrong: wrong,
      unanswered: unanswered,
      score10: score10,
      percent: percent,
      durationSec: durationSec,
      sourceLabel: exam.sourceLabel,
      chapterBreakdown: chapterBreakdown,
      reviewItems: reviewItems,
      hasWrong: wrong > 0 || newWrongCount > 0
    };

    state.examHistory.unshift({
      timestamp: Date.now(),
      sourceLabel: exam.sourceLabel,
      score10: Number(score10.toFixed(2)),
      correct: correct,
      total: total,
      durationSec: durationSec
    });
    if (state.examHistory.length > MAX_EXAM_HISTORY) {
      state.examHistory = state.examHistory.slice(0, MAX_EXAM_HISTORY);
    }

    saveState();
    updateHeaderStats();
    renderFilterBar();

    exam.phase = 'result';
    exam.reviewFilter = 'all';
    renderExamView();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function renderExamResult() {
    var res = exam.result;
    if (!res) return;

    // Score ring animation (circumference = 2 * PI * 52 = 326.73)
    var circumference = 326.73;
    var offset = circumference * (1 - (res.percent / 100));
    dom.resultScoreRing.classList.remove('is-good', 'is-mid', 'is-low');
    dom.resultGradeBadge.classList.remove('is-good', 'is-mid');

    var gradeText = 'Cần ôn tập thêm';
    var headline = 'Hãy ôn kỹ lại các câu sai nhé!';
    if (res.score10 >= 9) {
      gradeText = 'Xuất sắc';
      headline = 'Phong độ tuyệt vời — sẵn sàng thi cuối kỳ!';
      dom.resultScoreRing.classList.add('is-good');
      dom.resultGradeBadge.classList.add('is-good');
    } else if (res.score10 >= 8) {
      gradeText = 'Giỏi';
      headline = 'Kết quả rất tốt — tiếp tục duy trì nhé!';
      dom.resultScoreRing.classList.add('is-good');
      dom.resultGradeBadge.classList.add('is-good');
    } else if (res.score10 >= 6.5) {
      gradeText = 'Khá';
      headline = 'Nền tảng khá vững — rà soát thêm các câu nhầm.';
      dom.resultScoreRing.classList.add('is-mid');
      dom.resultGradeBadge.classList.add('is-mid');
    } else if (res.score10 >= 5) {
      gradeText = 'Trung bình';
      headline = 'Đã đạt mức trung bình — nên luyện thêm các chương yếu.';
      dom.resultScoreRing.classList.add('is-mid');
      dom.resultGradeBadge.classList.add('is-mid');
    } else {
      dom.resultScoreRing.classList.add('is-low');
    }

    dom.resultScore10.textContent = res.score10.toFixed(2);
    dom.resultScoreRing.style.strokeDashoffset = offset.toFixed(2);
    dom.resultGradeBadge.textContent = gradeText;
    dom.resultTimeTaken.textContent = res.sourceLabel + ' • Thời gian: ' + formatDurationHuman(res.durationSec);
    dom.resultHeadline.textContent = headline;
    dom.resultCorrectTotal.textContent = res.correct + ' / ' + res.total;
    dom.resultPercent.textContent = res.percent.toFixed(1) + '%';
    dom.resultWrongCount.textContent = String(res.wrong);
    dom.resultUnansweredCount.textContent = String(res.unanswered);

    dom.btnExamPracticeWrong.classList.toggle('is-hidden', state.wrongIds.size === 0);

    // Review filter tab counts
    var wrongOrEmptyCount = res.reviewItems.filter(function (it) { return it.status !== 'correct'; }).length;
    var flaggedCount = res.reviewItems.filter(function (it) { return it.isFlagged; }).length;
    dom.reviewTabAll.textContent = 'Tất cả (' + res.total + ')';
    dom.reviewTabWrong.textContent = 'Chỉ câu sai (' + wrongOrEmptyCount + ')';
    dom.reviewTabFlagged.textContent = 'Chỉ câu gắn cờ (' + flaggedCount + ')';

    renderExamReviewList();
  }

  function renderExamReviewList() {
    var res = exam.result;
    if (!res) return;

    var tabs = Array.prototype.slice.call(dom.examReviewFilters.querySelectorAll('.review-tab'));
    tabs.forEach(function (t) {
      t.classList.toggle('is-active', t.getAttribute('data-review-filter') === exam.reviewFilter);
    });

    var filtered = res.reviewItems.filter(function (it) {
      if (exam.reviewFilter === 'wrong') return it.status !== 'correct';
      if (exam.reviewFilter === 'flagged') return it.isFlagged;
      return true;
    });

    dom.examReviewList.textContent = '';

    if (filtered.length === 0) {
      var empty = document.createElement('div');
      empty.className = 'history-empty';
      empty.textContent = exam.reviewFilter === 'wrong'
        ? 'Không có câu sai nào trong bài thi này!'
        : 'Không có câu nào được gắn cờ trong bài thi này.';
      dom.examReviewList.appendChild(empty);
      return;
    }

    var frag = document.createDocumentFragment();
    filtered.forEach(function (item) {
      var q = item.question;
      var dOpts = item.displayOptions;

      var card = document.createElement('article');
      card.className = 'review-card is-' + item.status;

      // Top bar
      var top = document.createElement('div');
      top.className = 'review-card-top';

      var chips = document.createElement('div');
      chips.className = 'meta-chips';

      var idxChip = document.createElement('span');
      idxChip.className = 'meta-chip';
      idxChip.textContent = 'Câu ' + (item.examIndex + 1);
      chips.appendChild(idxChip);

      var verdict = document.createElement('span');
      verdict.className = 'review-verdict ' + (
        item.status === 'correct' ? 'review-verdict--ok'
          : item.status === 'wrong' ? 'review-verdict--bad'
          : 'review-verdict--empty'
      );
      verdict.textContent = item.status === 'correct'
        ? '✓ Đúng'
        : item.status === 'wrong'
        ? '✗ Sai'
        : '• Bỏ trống';
      chips.appendChild(verdict);

      if (item.isFlagged) {
        var fChip = document.createElement('span');
        fChip.className = 'meta-chip';
        fChip.textContent = '🚩 Gắn cờ';
        chips.appendChild(fChip);
      }

      var starBtn = document.createElement('button');
      starBtn.type = 'button';
      starBtn.className = 'star-btn' + (state.starredIds.has(q.id) ? ' is-starred' : '');
      starBtn.setAttribute('aria-label', 'Đánh dấu sao câu hỏi');
      starBtn.innerHTML = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon></svg>';
      starBtn.addEventListener('click', function () {
        var nowStarred = toggleStar(q.id);
        starBtn.classList.toggle('is-starred', nowStarred);
      });

      top.appendChild(chips);
      top.appendChild(starBtn);
      card.appendChild(top);

      // Verbatim Question
      var qEl = document.createElement('div');
      qEl.className = 'review-question';
      qEl.textContent = q.question;
      card.appendChild(qEl);

      // Options
      var optsWrap = document.createElement('div');
      optsWrap.className = 'review-options';

      dOpts.items.forEach(function (opt) {
        var isCorrect = opt.displayKey === dOpts.correctDisplayKey;
        var isChosen = opt.displayKey === item.chosenDisplayKey;

        var row = document.createElement('div');
        row.className = 'review-opt' +
          (isCorrect ? ' is-correct' : '') +
          (!isCorrect && isChosen ? ' is-chosen-wrong' : '');

        var kSpan = document.createElement('span');
        kSpan.className = 'review-opt-key';
        kSpan.textContent = opt.displayKey + '.';

        var tSpan = document.createElement('span');
        tSpan.className = 'review-opt-text';
        tSpan.textContent = opt.text; // 100% verbatim

        row.appendChild(kSpan);
        row.appendChild(tSpan);

        var tags = document.createElement('span');
        tags.className = 'review-opt-tags';
        if (isCorrect) {
          var cTag = document.createElement('span');
          cTag.className = 'mini-tag mini-tag--correct';
          cTag.textContent = 'Đáp án đúng';
          tags.appendChild(cTag);
        }
        if (isChosen && !isCorrect) {
          var wTag = document.createElement('span');
          wTag.className = 'mini-tag mini-tag--wrong';
          wTag.textContent = 'Bạn chọn';
          tags.appendChild(wTag);
        }
        if (tags.childNodes.length > 0) {
          row.appendChild(tags);
        }

        optsWrap.appendChild(row);
      });
      card.appendChild(optsWrap);

      frag.appendChild(card);
    });

    dom.examReviewList.appendChild(frag);
  }

  /* ========================================================================
     11. BANK & FLASHCARD MODE
     ======================================================================== */

  function initFlashcardDeck(forceShuffle) {
    var pool = getFilteredQuestions();
    bank.fcDeck = (forceShuffle || state.settings.randomOrder)
      ? fisherYatesShuffle(pool)
      : pool;
    bank.fcIndex = 0;
    bank.fcFlipped = false;
  }

  function switchBankSubMode(subMode) {
    state.settings.bankSubMode = subMode === 'list' ? 'list' : 'flashcard';
    saveState();
    renderBankView();
  }

  function renderBankView() {
    var isFc = state.settings.bankSubMode === 'flashcard';
    dom.subtabFlashcard.classList.toggle('is-active', isFc);
    dom.subtabFlashcard.setAttribute('aria-selected', isFc ? 'true' : 'false');
    dom.subtabList.classList.toggle('is-active', !isFc);
    dom.subtabList.setAttribute('aria-selected', !isFc ? 'true' : 'false');

    dom.bankFlashcardTools.classList.toggle('is-hidden', !isFc);
    dom.bankListTools.classList.toggle('is-hidden', isFc);
    dom.bankFlashcardView.classList.toggle('is-hidden', !isFc);
    dom.bankListView.classList.toggle('is-hidden', isFc);

    if (isFc) {
      renderFlashcard(false);
    } else {
      renderBankList();
    }
  }

  function renderFlashcard(instantUnflip) {
    if (bank.fcDeck.length === 0) {
      dom.flashcardActiveStage.classList.add('is-hidden');
      dom.flashcardEmptyState.classList.remove('is-hidden');
      return;
    }

    dom.flashcardEmptyState.classList.add('is-hidden');
    dom.flashcardActiveStage.classList.remove('is-hidden');

    if (instantUnflip && dom.flashcardCard.classList.contains('is-flipped')) {
      dom.flashcardCard.style.transition = 'none';
      dom.flashcardCard.classList.remove('is-flipped');
      void dom.flashcardCard.offsetWidth;
      dom.flashcardCard.style.transition = '';
    } else {
      dom.flashcardCard.classList.toggle('is-flipped', bank.fcFlipped);
    }

    var total = bank.fcDeck.length;
    var q = bank.fcDeck[bank.fcIndex];
    var correctKey = resolveCorrectKey(q);
    var keys = getSortedOptionKeys(q.options);
    var isStarred = state.starredIds.has(q.id);
    var isWrong = state.wrongIds.has(q.id);

    dom.fcCounter.textContent = 'Thẻ ' + (bank.fcIndex + 1) + ' / ' + total;
    dom.fcProgressFill.style.width = (((bank.fcIndex + 1) / total) * 100).toFixed(2) + '%';

    buildMetaChips(dom.fcFrontMeta, q, { showPage: true, showWrongBadge: true });

    dom.btnFcStarFront.classList.toggle('is-starred', isStarred);
    dom.btnFcStarBack.classList.toggle('is-starred', isStarred);

    // Front: Verbatim Question
    dom.fcQuestionText.textContent = q.question;

    // Optional Front Options preview
    if (state.settings.flashcardShowOptions) {
      dom.fcFrontOptions.classList.remove('is-hidden');
      dom.fcFrontOptions.textContent = '';
      keys.forEach(function (k) {
        var row = document.createElement('div');
        row.className = 'fc-front-opt';
        var ks = document.createElement('strong');
        ks.textContent = k + '.';
        var ts = document.createElement('span');
        ts.textContent = q.options[k]; // verbatim
        row.appendChild(ks);
        row.appendChild(ts);
        dom.fcFrontOptions.appendChild(row);
      });
    } else {
      dom.fcFrontOptions.classList.add('is-hidden');
    }

    // Back: Verbatim Correct Answer + All Original Options
    dom.fcPdfRef.textContent = 'Đáp án đúng';
    dom.fcCorrectAnswerBox.textContent = '';
    var ansKeySpan = document.createElement('span');
    ansKeySpan.textContent = correctKey + '. ';
    var ansTextSpan = document.createElement('span');
    ansTextSpan.textContent = q.options[correctKey] != null ? q.options[correctKey] : '';
    dom.fcCorrectAnswerBox.appendChild(ansKeySpan);
    dom.fcCorrectAnswerBox.appendChild(ansTextSpan);

    dom.fcBackOptionsList.textContent = '';
    keys.forEach(function (k) {
      var row = document.createElement('div');
      row.className = 'fc-back-opt' + (k === correctKey ? ' is-correct' : '');
      var ks = document.createElement('span');
      ks.className = 'fc-back-opt-key';
      ks.textContent = k + '.';
      var ts = document.createElement('span');
      ts.className = 'fc-back-opt-text';
      ts.textContent = q.options[k]; // verbatim
      row.appendChild(ks);
      row.appendChild(ts);
      dom.fcBackOptionsList.appendChild(row);
    });

    dom.btnFcPrev.disabled = bank.fcIndex === 0;
    dom.btnFcNext.disabled = bank.fcIndex >= total - 1;
    dom.fcToggleWrongText.textContent = isWrong ? '✓ Gỡ khỏi câu sai' : 'Đánh dấu cần ôn';
  }

  function flipFlashcard() {
    if (bank.fcDeck.length === 0) return;
    bank.fcFlipped = !bank.fcFlipped;
    dom.flashcardCard.classList.toggle('is-flipped', bank.fcFlipped);
  }

  function stepFlashcard(delta) {
    if (bank.fcDeck.length === 0) return;
    var nextIdx = bank.fcIndex + delta;
    if (nextIdx < 0 || nextIdx >= bank.fcDeck.length) return;
    bank.fcIndex = nextIdx;
    bank.fcFlipped = false;
    renderFlashcard(true);
  }

  function renderBankList() {
    var pool = getFilteredQuestions();
    var tokens = getSearchTokens(bank.searchQuery);

    dom.btnClearSearch.classList.toggle('is-hidden', bank.searchQuery.length === 0);

    var matches = pool;
    if (tokens.length > 0) {
      matches = pool.filter(function (q) {
        var idxText = searchIndexMap.get(q.id) || '';
        for (var i = 0; i < tokens.length; i++) {
          if (idxText.indexOf(tokens[i]) === -1) return false;
        }
        return true;
      });
    }

    var totalMatches = matches.length;
    var slice = matches.slice(0, bank.visibleLimit);

    dom.bankSearchCount.textContent = totalMatches === pool.length
      ? 'Hiển thị ' + slice.length + ' / ' + totalMatches + ' câu hỏi (' + getFilterLabel(state.settings.activeFilter) + ')'
      : 'Tìm thấy ' + totalMatches + ' câu khớp (đang hiển thị ' + slice.length + ')';

    dom.bankListContainer.textContent = '';

    if (totalMatches === 0) {
      var empty = document.createElement('div');
      empty.className = 'state-card';
      var h = document.createElement('h2');
      h.textContent = 'Không tìm thấy câu hỏi phù hợp';
      var p = document.createElement('p');
      p.textContent = tokens.length > 0
        ? 'Thử tìm với từ khóa ngắn hơn hoặc xóa bộ lọc chương hiện tại.'
        : 'Chưa có câu hỏi nào trong mục lọc này.';
      empty.appendChild(h);
      empty.appendChild(p);
      dom.bankListContainer.appendChild(empty);
      dom.bankLoadMoreWrap.classList.add('is-hidden');
      return;
    }

    var frag = document.createDocumentFragment();
    var globalShow = state.settings.showBankAnswers;

    slice.forEach(function (q) {
      var isRevealed = globalShow || bank.revealedIds.has(q.id);
      var correctKey = resolveCorrectKey(q);
      var keys = getSortedOptionKeys(q.options);

      var card = document.createElement('article');
      card.className = 'bank-card';

      // Header
      var header = document.createElement('div');
      header.className = 'bank-card-header';

      var chips = document.createElement('div');
      chips.className = 'meta-chips';
      buildMetaChips(chips, q, { showPage: true, showWrongBadge: true });

      var actions = document.createElement('div');
      actions.className = 'card-header-actions';

      if (state.wrongIds.has(q.id)) {
        var rmBtn = document.createElement('button');
        rmBtn.type = 'button';
        rmBtn.className = 'chip-action-btn';
        rmBtn.textContent = '✓ Gỡ câu sai';
        rmBtn.addEventListener('click', function () {
          removeWrongId(q.id);
          renderBankList();
        });
        actions.appendChild(rmBtn);
      }

      var starBtn = document.createElement('button');
      starBtn.type = 'button';
      starBtn.className = 'star-btn' + (state.starredIds.has(q.id) ? ' is-starred' : '');
      starBtn.setAttribute('aria-label', 'Đánh dấu sao câu hỏi');
      starBtn.innerHTML = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon></svg>';
      starBtn.addEventListener('click', function () {
        var nowStarred = toggleStar(q.id);
        starBtn.classList.toggle('is-starred', nowStarred);
        if (state.settings.activeFilter === 'starred') {
          renderBankList();
        }
      });
      actions.appendChild(starBtn);

      header.appendChild(chips);
      header.appendChild(actions);
      card.appendChild(header);

      // Verbatim Question (with non-mutating search mark highlight)
      var qEl = document.createElement('div');
      qEl.className = 'bank-card-question';
      renderVerbatimText(qEl, q.question, tokens);
      card.appendChild(qEl);

      // Options
      var optsGrid = document.createElement('div');
      optsGrid.className = 'bank-options';

      keys.forEach(function (k) {
        var optDiv = document.createElement('div');
        optDiv.className = 'bank-opt' + (isRevealed && k === correctKey ? ' is-revealed-correct' : '');

        var kSpan = document.createElement('span');
        kSpan.className = 'bank-opt-key';
        kSpan.textContent = k + '.';

        var tSpan = document.createElement('span');
        tSpan.className = 'bank-opt-text';
        renderVerbatimText(tSpan, q.options[k], tokens);

        optDiv.appendChild(kSpan);
        optDiv.appendChild(tSpan);
        optsGrid.appendChild(optDiv);
      });
      card.appendChild(optsGrid);

      // Footer (only render if answers are globally hidden)
      if (!globalShow) {
        var footer = document.createElement('div');
        footer.className = 'bank-card-footer';

        var hint = document.createElement('span');
        hint.className = 'text-muted';
        hint.style.fontSize = '0.8rem';
        hint.textContent = isRevealed ? 'Đang hiện đáp án đúng' : 'Đáp án đang ẩn';
        footer.appendChild(hint);

        var revealBtn = document.createElement('button');
        revealBtn.type = 'button';
        revealBtn.className = 'btn btn-ghost btn-sm';
        revealBtn.textContent = isRevealed ? 'Ẩn đáp án' : 'Xem đáp án';
        revealBtn.addEventListener('click', function () {
          if (bank.revealedIds.has(q.id)) {
            bank.revealedIds.delete(q.id);
          } else {
            bank.revealedIds.add(q.id);
          }
          renderBankList();
        });
        footer.appendChild(revealBtn);
        card.appendChild(footer);
      }
      frag.appendChild(card);
    });

    dom.bankListContainer.appendChild(frag);

    if (slice.length < totalMatches) {
      dom.bankLoadMoreWrap.classList.remove('is-hidden');
      var remaining = totalMatches - slice.length;
      dom.btnBankLoadMore.textContent = 'Xem thêm ' + Math.min(BANK_PAGE_SIZE, remaining) + ' câu';
      dom.btnBankShowAll.textContent = 'Hiển thị tất cả (' + totalMatches + ' câu)';
    } else {
      dom.bankLoadMoreWrap.classList.add('is-hidden');
    }
  }

  /* ========================================================================
     12. Keyboard Shortcuts
     ======================================================================== */

  function handleGlobalKeydown(e) {
    if (e.key === 'Escape') {
      if (!dom.confirmModal.classList.contains('is-hidden')) {
        closeConfirmModal();
        return;
      }
      if (!dom.statsModal.classList.contains('is-hidden')) {
        closeStatsModal();
        return;
      }
      if (dom.examNavPanel.classList.contains('is-open')) {
        closeExamDrawer();
        return;
      }
      return;
    }

    if (isAnyModalOpen()) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;

    var tag = e.target && e.target.tagName ? e.target.tagName.toUpperCase() : '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    var key = e.key;
    var lower = key.toLowerCase();

    // PRACTICE MODE SHORTCUTS
    if (state.settings.activeMode === 'practice' && practice.deck.length > 0 && !practice.completed) {
      var rec = ensurePracticeRecord(practice.index);
      var dOpts = rec.displayOptions;
      var q = practice.deck[practice.index];

      // A-E or 1-5 select option
      if (rec.chosenDisplayKey === null) {
        var optIdx = -1;
        if (lower >= '1' && lower <= '9') {
          optIdx = Number(lower) - 1;
        } else if (lower.length === 1 && lower >= 'a' && lower <= 'z') {
          var upper = lower.toUpperCase();
          optIdx = dOpts.items.findIndex(function (it) {
            return it.displayKey.toUpperCase() === upper;
          });
        }

        if (optIdx >= 0 && optIdx < dOpts.items.length) {
          e.preventDefault();
          handlePracticeSelect(dOpts.items[optIdx].displayKey);
          return;
        }
      }

      if (lower === 's') {
        e.preventDefault();
        toggleStar(q.id);
        renderPracticeView();
        return;
      }

      if (key === 'ArrowLeft') {
        e.preventDefault();
        goPracticePrev();
        return;
      }

      if (key === 'ArrowRight') {
        e.preventDefault();
        goPracticeNext();
        return;
      }

      if (key === 'Enter' || key === ' ') {
        if (e.target && e.target.closest && e.target.closest('.app-header, .control-ribbon')) {
          return;
        }
        var isOnOptionBtn = e.target && e.target.classList && e.target.classList.contains('option-btn');
        if (rec.chosenDisplayKey === null && isOnOptionBtn) {
          return; // Let native click pick the focused option
        }
        e.preventDefault();
        goPracticeNext();
        return;
      }
    }

    // ACTIVE EXAM SHORTCUTS
    if (state.settings.activeMode === 'exam' && exam.phase === 'active' && exam.questions.length > 0) {
      var entry = exam.questions[exam.currentIdx];
      var examOpts = entry.displayOptions;

      var examOptIdx = -1;
      if (lower >= '1' && lower <= '9') {
        examOptIdx = Number(lower) - 1;
      } else if (lower.length === 1 && lower >= 'a' && lower <= 'z') {
        var examUpper = lower.toUpperCase();
        examOptIdx = examOpts.items.findIndex(function (it) {
          return it.displayKey.toUpperCase() === examUpper;
        });
      }

      if (examOptIdx >= 0 && examOptIdx < examOpts.items.length) {
        e.preventDefault();
        exam.answers.set(exam.currentIdx, examOpts.items[examOptIdx].displayKey);
        renderExamActive();
        return;
      }

      if (lower === 'f') {
        e.preventDefault();
        if (exam.flags.has(exam.currentIdx)) exam.flags.delete(exam.currentIdx);
        else exam.flags.add(exam.currentIdx);
        renderExamActive();
        return;
      }

      if (lower === 's') {
        e.preventDefault();
        toggleStar(entry.question.id);
        renderExamActive();
        return;
      }

      if (key === 'ArrowLeft' && exam.currentIdx > 0) {
        e.preventDefault();
        exam.currentIdx -= 1;
        renderExamActive();
        return;
      }

      if (key === 'ArrowRight' && exam.currentIdx < exam.questions.length - 1) {
        e.preventDefault();
        exam.currentIdx += 1;
        renderExamActive();
        return;
      }
    }

    // FLASHCARD SHORTCUTS
    if (state.settings.activeMode === 'bank' && state.settings.bankSubMode === 'flashcard' && bank.fcDeck.length > 0) {
      if (key === ' ' || key === 'Enter') {
        var focusedBtn = e.target && e.target.tagName === 'BUTTON';
        if (focusedBtn && e.target !== dom.flashcardCard) return;
        e.preventDefault();
        flipFlashcard();
        return;
      }
      if (key === 'ArrowLeft') {
        e.preventDefault();
        stepFlashcard(-1);
        return;
      }
      if (key === 'ArrowRight') {
        e.preventDefault();
        stepFlashcard(1);
        return;
      }
      if (lower === 's') {
        e.preventDefault();
        var fcQ = bank.fcDeck[bank.fcIndex];
        toggleStar(fcQ.id);
        renderFlashcard(false);
        return;
      }
    }
  }

  /* ========================================================================
     13. Event Wiring
     ======================================================================== */

  function bindEvents() {
    // Mode tabs
    dom.modeTabs.forEach(function (tab) {
      tab.addEventListener('click', function () {
        switchMode(tab.getAttribute('data-mode'));
      });
    });

    // Theme toggle
    dom.btnToggleTheme.addEventListener('click', function () {
      applyTheme(state.settings.theme === 'dark' ? 'light' : 'dark');
    });

    // Filter bar delegation
    dom.filterBar.addEventListener('click', function (e) {
      var btn = e.target.closest('.filter-pill');
      if (!btn) return;
      var key = btn.getAttribute('data-filter');
      if (key) applyFilter(key);
    });

    // Practice buttons
    dom.btnPracticeBackAll.addEventListener('click', function () { applyFilter('all'); });
    dom.btnPracticeFinish.addEventListener('click', function () {
      if (practice.deck.length === 0) return;
      clearAutoAdvanceTimer();
      practice.completed = true;
      renderPracticeView();
    });
    dom.btnPracticeReshuffle.addEventListener('click', function () {
      initPracticeDeck(true);
      renderPracticeView();
    });
    dom.btnPracticeRestart.addEventListener('click', function () {
      initPracticeDeck(true);
      renderPracticeView();
    });
    dom.btnPracticeBackToQuestions.addEventListener('click', function () {
      if (practice.deck.length === 0) return;
      practice.completed = false;
      renderPracticeView();
    });
    dom.btnPracticeReviewRoundWrong.addEventListener('click', function () {
      var wrongSubset = practice.deck.filter(function (q) {
        return practice.roundWrongIds.has(q.id);
      });
      if (wrongSubset.length > 0) {
        initPracticeDeck(false, wrongSubset);
        renderPracticeView();
        showToast('Đang ôn lại ' + wrongSubset.length + ' câu sai trong lượt vừa rồi');
      }
    });
    dom.btnPracticePrev.addEventListener('click', goPracticePrev);
    dom.btnPracticeNext.addEventListener('click', goPracticeNext);
    dom.btnPracticeStar.addEventListener('click', function () {
      if (practice.deck.length === 0 || practice.completed) return;
      var q = practice.deck[practice.index];
      toggleStar(q.id);
      renderPracticeView();
    });
    dom.btnPracticeRemoveWrong.addEventListener('click', function () {
      if (practice.deck.length === 0 || practice.completed) return;
      var q = practice.deck[practice.index];
      removeWrongId(q.id);
      renderPracticeView();
    });

    // Exam Setup buttons
    dom.examTimeChoices.addEventListener('click', function (e) {
      var btn = e.target.closest('.choice-pill');
      if (!btn) return;
      state.settings.examTime = Number(btn.getAttribute('data-exam-time')) || 0;
      saveState();
      renderExamSetup();
    });

    dom.btnStartExam.addEventListener('click', startExam);

    // Exam Active buttons
    dom.btnExamPrev.addEventListener('click', function () {
      if (exam.currentIdx > 0) {
        exam.currentIdx -= 1;
        renderExamActive();
      }
    });
    dom.btnExamNext.addEventListener('click', function () {
      if (exam.currentIdx < exam.questions.length - 1) {
        exam.currentIdx += 1;
        renderExamActive();
      } else {
        promptSubmitExam();
      }
    });
    dom.btnExamFlag.addEventListener('click', function () {
      if (exam.flags.has(exam.currentIdx)) exam.flags.delete(exam.currentIdx);
      else exam.flags.add(exam.currentIdx);
      renderExamActive();
    });
    dom.btnExamStar.addEventListener('click', function () {
      var entry = exam.questions[exam.currentIdx];
      if (!entry) return;
      toggleStar(entry.question.id);
      renderExamActive();
    });
    dom.btnExamSubmitPrompt.addEventListener('click', promptSubmitExam);
    dom.btnExamSubmitSidebar.addEventListener('click', promptSubmitExam);
    dom.btnExamAbortPrompt.addEventListener('click', function () {
      openConfirmModal({
        title: 'Thoát bài thi hiện tại?',
        message: 'Tiến độ bài thi này sẽ không được chấm điểm hay lưu vào lịch sử.',
        okLabel: 'Thoát bài thi',
        danger: true,
        onConfirm: function () {
          stopExamTimer();
          closeExamDrawer();
          exam.phase = 'setup';
          renderExamView();
        }
      });
    });
    dom.btnOpenExamDrawer.addEventListener('click', openExamDrawer);
    dom.btnCloseExamDrawer.addEventListener('click', closeExamDrawer);
    dom.examNavBackdrop.addEventListener('click', closeExamDrawer);

    // Exam Result buttons
    dom.btnExamRetake.addEventListener('click', startExam);
    dom.btnExamBackSetup.addEventListener('click', function () {
      exam.phase = 'setup';
      renderExamView();
    });
    dom.btnExamPracticeWrong.addEventListener('click', function () {
      exam.phase = 'setup';
      state.settings.activeFilter = 'wrong';
      saveState();
      renderFilterBar();
      initPracticeDeck(false);
      switchMode('practice', true);
    });
    dom.examReviewFilters.addEventListener('click', function (e) {
      var btn = e.target.closest('.review-tab');
      if (!btn) return;
      exam.reviewFilter = btn.getAttribute('data-review-filter') || 'all';
      renderExamReviewList();
    });

    // Bank & Flashcard buttons
    dom.subtabFlashcard.addEventListener('click', function () { switchBankSubMode('flashcard'); });
    dom.subtabList.addEventListener('click', function () { switchBankSubMode('list'); });

    dom.toggleFlashcardOptions.addEventListener('change', function () {
      state.settings.flashcardShowOptions = dom.toggleFlashcardOptions.checked;
      saveState();
      renderFlashcard(false);
    });

    dom.btnFlashcardShuffle.addEventListener('click', function () {
      initFlashcardDeck(true);
      renderFlashcard(true);
      showToast('Đã trộn lại bộ thẻ Flashcard');
    });

    dom.btnFlashcardBackAll.addEventListener('click', function () { applyFilter('all'); });

    dom.flashcardCard.addEventListener('click', function (e) {
      if (e.target.closest('button')) return;
      flipFlashcard();
    });
    dom.btnFcFlip.addEventListener('click', flipFlashcard);
    dom.btnFcPrev.addEventListener('click', function () { stepFlashcard(-1); });
    dom.btnFcNext.addEventListener('click', function () { stepFlashcard(1); });

    function handleFcStar(e) {
      e.stopPropagation();
      if (bank.fcDeck.length === 0) return;
      toggleStar(bank.fcDeck[bank.fcIndex].id);
      renderFlashcard(false);
    }
    dom.btnFcStarFront.addEventListener('click', handleFcStar);
    dom.btnFcStarBack.addEventListener('click', handleFcStar);

    dom.btnFcToggleWrong.addEventListener('click', function () {
      if (bank.fcDeck.length === 0) return;
      var q = bank.fcDeck[bank.fcIndex];
      var added = toggleWrongId(q.id);
      renderFlashcard(false);
      showToast(added ? 'Đã thêm vào danh sách câu cần ôn lại' : 'Đã gỡ khỏi danh sách câu sai');
    });

    dom.toggleBankShowAnswers.addEventListener('change', function () {
      state.settings.showBankAnswers = dom.toggleBankShowAnswers.checked;
      saveState();
      renderBankList();
    });

    dom.bankSearchInput.addEventListener('input', function () {
      bank.searchQuery = dom.bankSearchInput.value;
      bank.visibleLimit = BANK_PAGE_SIZE;
      renderBankList();
    });

    dom.btnClearSearch.addEventListener('click', function () {
      bank.searchQuery = '';
      dom.bankSearchInput.value = '';
      bank.visibleLimit = BANK_PAGE_SIZE;
      renderBankList();
      dom.bankSearchInput.focus();
    });

    dom.btnBankLoadMore.addEventListener('click', function () {
      bank.visibleLimit += BANK_PAGE_SIZE;
      renderBankList();
    });

    dom.btnBankShowAll.addEventListener('click', function () {
      bank.visibleLimit = allQuestions.length + 1000;
      renderBankList();
    });

    // Stats & Confirm Modals
    dom.btnOpenStats.addEventListener('click', openStatsModal);
    dom.btnCloseStatsModal.addEventListener('click', closeStatsModal);
    dom.statsModal.addEventListener('click', function (e) {
      if (e.target === dom.statsModal) closeStatsModal();
    });

    dom.btnRequestResetData.addEventListener('click', function () {
      closeStatsModal();
      openConfirmModal({
        title: 'Đặt lại toàn bộ dữ liệu học?',
        message: 'Hành động này sẽ xóa vĩnh viễn toàn bộ thống kê trả lời, chuỗi streak, danh sách câu đánh dấu sao, câu từng làm sai và lịch sử bài thi thử trên trình duyệt này.',
        okLabel: 'Xóa & Đặt lại',
        danger: true,
        onConfirm: function () {
          var keepTheme = state.settings.theme;
          state = getDefaultPersistentState();
          state.settings.theme = keepTheme;
          saveState();
          updateHeaderStats();
          syncSettingsToggles();
          renderFilterBar();
          initPracticeDeck(false);
          initFlashcardDeck(false);
          if (exam.phase === 'active') {
            stopExamTimer();
            exam.phase = 'setup';
          }
          switchMode(state.settings.activeMode, true);
          showToast('Đã đặt lại toàn bộ dữ liệu học tập');
        }
      });
    });

    dom.btnCloseConfirmModal.addEventListener('click', closeConfirmModal);
    dom.btnConfirmCancel.addEventListener('click', closeConfirmModal);
    dom.confirmModal.addEventListener('click', function (e) {
      if (e.target === dom.confirmModal) closeConfirmModal();
    });
    dom.btnConfirmOk.addEventListener('click', function () {
      var cb = confirmCallback;
      closeConfirmModal();
      if (cb) cb();
    });

    // Global keyboard shortcuts
    document.addEventListener('keydown', handleGlobalKeydown);
  }

  /* ========================================================================
     14. Bootstrap
     ======================================================================== */

  function bootstrap() {
    state = loadPersistedState();
    applyTheme(state.settings.theme);
    syncSettingsToggles();
    bindEvents();

    loadQuizData()
      .then(function (data) {
        processLoadedData(data);
        if (allQuestions.length === 0) {
          throw new Error('Danh sách câu hỏi trống.');
        }

        validateActiveFilter();
        updateHeaderStats();
        renderFilterBar();
        initPracticeDeck(false);
        initFlashcardDeck(false);
        switchMode(state.settings.activeMode, true);
      })
      .catch(function (err) {
        dom.controlRibbon.classList.add('is-hidden');
        dom.viewPractice.classList.add('is-hidden');
        dom.viewExam.classList.add('is-hidden');
        dom.viewBank.classList.add('is-hidden');
        dom.dataErrorState.classList.remove('is-hidden');
        if (err && err.message) {
          dom.dataErrorMessage.textContent = 'Lỗi khi nạp dữ liệu: ' + err.message + '. Kiểm tra lại tệp ./data/questions.js.';
        }
      });
  }

  bootstrap();
})();
