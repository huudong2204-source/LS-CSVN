(function () {
  'use strict';

  const STORAGE_KEY = 'vlu_lsdcsvn_hk261_state_v1';
  const BANK_PAGE_SIZE = 30;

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

  const $ = id => document.getElementById(id);
  const navItems = [
    ['home', 'Trang chủ', 'home'], ['wrong', 'Câu sai', 'alert'], ['saved', 'Đã lưu', 'bookmark'],
    ['bank', 'Tra cứu', 'search'], ['history', 'Lịch sử', 'chart']
  ];
  const chapterTopics = [
    'Đảng ra đời và lãnh đạo đấu tranh giành chính quyền (1930–1945)',
    'Đảng lãnh đạo kháng chiến, giải phóng dân tộc và thống nhất đất nước (1945–1975)',
    'Đảng lãnh đạo xây dựng chủ nghĩa xã hội và tiến hành công cuộc đổi mới (từ 1975)'
  ];
  const chapterColors = ['#dc2626', '#f97316', '#059669'];
  const examSizes = [40, 50, 60];
  const examTimes = [15, 30, 45, 0];
  let questions = [];
  const byId = new Map();
  const chapters = new Map();
  const searchIndex = new Map();
  let state;
  let view = 'home';
  let session = null;
  let timer = null;
  let advanceTimer = null;
  let toastTimer = null;
  let confirmAction = null;
  let randomCount = 0;
  let reviewFilter = 'all';
  const collectionChapter = { wrong: 0, saved: 0 };
  const bank = { query: '', chapter: 0, page: 1 };
  let flash = null;

  function indexBank(data) {
    questions = data.questions.filter(q => q && Number.isInteger(q.id) && q.options &&
      typeof q.options === 'object' && Object.hasOwn(q.options, resolveCorrectKey(q)));
    if (!questions.length) throw new Error('Ngân hàng chưa có câu hỏi.');
    const names = new Map((data.meta?.chapters || []).map(ch => [Number(ch.id), ch.name]));
    for (const q of questions) {
      const id = Number(q.chapter);
      const label = names.get(id) || `Chương ${id}`;
      if (!chapters.has(id)) {
        chapters.set(id, { id, label, topic: chapterTopics[id - 1] || label, questions: [] });
      }
      chapters.get(id).questions.push(q);
      byId.set(q.id, q);
      searchIndex.set(q.id, normalizeVietnamese([`#${q.id}`, q.code, label, `Trang ${q.page}`, q.question, ...Object.values(q.options)].join(' ')));
    }
    randomCount = questions.length;
  }

  function makeState(raw = {}) {
    const settings = raw.settings || {};
    const stats = raw.stats || {};
    const count = value => Number.isSafeInteger(value) && value >= 0 ? value : 0;
    const ids = list => new Set(Array.isArray(list) ? list.map(Number).filter(id => byId.has(id)) : []);
    const bool = (key, fallback) => typeof settings[key] === 'boolean' ? settings[key] : fallback;
    const byQuestion = {};
    for (const [id, record] of Object.entries(raw.byQuestion || {})) {
      if (byId.has(Number(id)) && record) byQuestion[id] = { right: count(record.right), wrong: count(record.wrong) };
    }
    return {
      stats: {
        totalCorrect: count(stats.totalCorrect), totalWrong: count(stats.totalWrong),
        totalAnswered: count(stats.totalCorrect) + count(stats.totalWrong),
        currentStreak: count(stats.currentStreak), bestStreak: count(stats.bestStreak)
      },
      byQuestion,
      starredIds: ids(raw.starredIds),
      wrongIds: ids(raw.wrongIds),
      examHistory: (Array.isArray(raw.examHistory) ? raw.examHistory : []).filter(h =>
        h && Number.isFinite(h.timestamp) && Number.isFinite(h.score10) && h.score10 >= 0 && h.score10 <= 10 &&
        Number.isInteger(h.total) && h.total > 0 && Number.isInteger(h.correct) && h.correct >= 0 && h.correct <= h.total
      ).slice(0, 50).map(h => ({
        title: String(h.title || `Thi thử · ${h.sourceLabel || 'Tất cả'}`),
        timestamp: h.timestamp, score10: h.score10, total: h.total, correct: h.correct, durationSec: count(h.durationSec)
      })),
      settings: {
        theme: ['dark', 'light'].includes(settings.theme) ? settings.theme : (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'),
        shuffleOptions: bool('shuffleOptions', true), instantFeedback: bool('instantFeedback', true),
        autoAdvance: bool('autoAdvance', false), autoRemoveWrong: bool('autoRemoveWrong', true),
        showBankAnswers: bool('showBankAnswers', true), flashcardShowOptions: bool('flashcardShowOptions', false),
        examCount: examSizes.includes(Number(settings.examCount)) ? Number(settings.examCount) : 60,
        examTime: examTimes.includes(settings.examTime) ? settings.examTime : 45, balanced: bool('balanced', true)
      }
    };
  }

  function loadState() {
    try { return makeState(JSON.parse(localStorage.getItem(STORAGE_KEY)) || {}); }
    catch { return makeState(); }
  }

  function serializableState() {
    return { ...state, starredIds: [...state.starredIds], wrongIds: [...state.wrongIds] };
  }

  function saveState() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(serializableState())); } catch {}
    updateHeader();
  }

  function recordAnswer(item) {
    const correct = item.chosen === item.display.correctDisplayKey;
    const id = item.q.id;
    const record = state.byQuestion[id] || (state.byQuestion[id] = { right: 0, wrong: 0 });
    state.stats.totalAnswered++;
    if (correct) {
      record.right++;
      state.stats.totalCorrect++;
      state.stats.currentStreak++;
      state.stats.bestStreak = Math.max(state.stats.bestStreak, state.stats.currentStreak);
      if (state.settings.autoRemoveWrong) state.wrongIds.delete(id);
    } else {
      record.wrong++;
      state.stats.totalWrong++;
      state.stats.currentStreak = 0;
      state.wrongIds.add(id);
    }
  }

  function toggleSaved(id) {
    if (state.starredIds.has(id)) state.starredIds.delete(id);
    else state.starredIds.add(id);
    saveState();
    showToast(state.starredIds.has(id) ? `Đã lưu câu #${id}.` : `Đã bỏ lưu câu #${id}.`);
  }

  function esc(text) {
    return String(text ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }

  function icon(name, color = '') {
    return `<svg class="icon ${color}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
  }

  function button(action, label, { value = '', kind = '', glyph = '', disabled = false, pressed, title = '' } = {}) {
    return `<button type="button" class="btn ${kind}" data-action="${action}" data-value="${esc(value)}"
      ${disabled ? 'disabled' : ''} ${pressed === undefined ? '' : `aria-pressed="${pressed}"`}
      ${title ? `title="${esc(title)}" aria-label="${esc(title)}"` : ''}>${glyph ? icon(glyph) : ''}${esc(label)}</button>`;
  }

  function choice(action, value, label, selected) {
    return `<button type="button" class="choice" data-action="${action}" data-value="${esc(value)}" aria-pressed="${selected}">${esc(label)}</button>`;
  }

  function checkbox(key, label, hint = '') {
    return `<label class="check-label"><input type="checkbox" data-setting="${key}" ${state.settings[key] ? 'checked' : ''}>
      <span>${esc(label)}</span>${hint ? `<span class="hint micro wide-only">${esc(hint)}</span>` : ''}</label>`;
  }

  function percent(part, total) { return total ? Math.round(part * 100 / total) : 0; }

  function progress(part, total, color = '#10b981', extra = '') {
    return `<div class="track ${extra}" aria-hidden="true"><span style="width:${percent(part, total)}%;--bar:${color}"></span></div>`;
  }

  function chapterTag(id) { return `<span class="tag ch-${Number(id)}">${esc(chapters.get(Number(id)).label)}</span>`; }

  function chapterStats(ch) {
    let mastered = 0, right = 0, wrong = 0, toReview = 0;
    for (const q of ch.questions) {
      const rec = state.byQuestion[q.id];
      if (rec) { right += rec.right; wrong += rec.wrong; if (rec.right > 0) mastered++; }
      if (state.wrongIds.has(q.id)) toReview++;
    }
    return { mastered, right, wrong, toReview };
  }

  function showToast(message) {
    clearTimeout(toastTimer);
    $('toast').textContent = message;
    toastTimer = setTimeout(() => { $('toast').textContent = ''; }, 2500);
  }

  function ask(title, body, confirmLabel, callback, cancelLabel = 'Hủy') {
    clearTimeout(advanceTimer);
    $('dialog-title').textContent = title;
    $('dialog-body').textContent = body;
    $('dialog-cancel').textContent = cancelLabel;
    $('dialog-confirm').textContent = confirmLabel;
    confirmAction = callback;
    $('confirm-dialog').showModal();
    $('dialog-cancel').focus();
  }

  function closeDialog() {
    confirmAction = null;
    if ($('confirm-dialog').open) $('confirm-dialog').close();
  }

  function setMenu(open) {
    $('main-nav').classList.toggle('open', open);
    $('menu-toggle').setAttribute('aria-expanded', String(open));
    $('menu-toggle').setAttribute('aria-label', open ? 'Đóng menu' : 'Mở menu');
  }

  function updateHeader() {
    document.documentElement.dataset.theme = state.settings.theme;
    document.querySelector('meta[name="theme-color"]').content = state.settings.theme === 'dark' ? '#020617' : '#f8fafc';
    $('theme-toggle').setAttribute('aria-pressed', String(state.settings.theme === 'dark'));
    for (const tab of $('main-nav').children) {
      const dest = tab.dataset.nav;
      if (dest === view || (view === 'flash' && dest === flash?.origin)) tab.setAttribute('aria-current', 'page');
      else tab.removeAttribute('aria-current');
      const badge = tab.querySelector('.nav-count');
      if (badge) {
        const count = dest === 'wrong' ? state.wrongIds.size : state.starredIds.size;
        badge.textContent = count;
        badge.hidden = count === 0;
      }
    }
  }

  function showView(dest) {
    view = dest;
    setMenu(false);
    render();
    $('app').focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }

  function navigate(dest) {
    setMenu(false);
    if (view === 'quiz') {
      ask('Rời khỏi phiên làm bài?', session.instant
        ? 'Các câu đã trả lời đã được lưu vào thống kê. Rời đi sẽ kết thúc lượt luyện tập này.'
        : 'Bài đang làm chưa được chấm. Rời đi sẽ bỏ các đáp án của lượt này.',
      'Rời khỏi', () => { stopTimers(); session = null; showView(dest); }, 'Tiếp tục làm bài');
      return;
    }
    session = null;
    flash = null;
    showView(dest);
  }

  function renderChapter(ch) {
    const { mastered, toReview } = chapterStats(ch);
    const total = ch.questions.length;
    return `<article class="card chapter">
      <div class="between">${chapterTag(ch.id)}<strong class="small muted">${total} câu</strong></div>
      <h3>${esc(ch.topic)}</h3>
      <div class="between small muted"><span>Đã nắm vững: <strong>${mastered}/${total}</strong></span><b>${percent(mastered, total)}%</b></div>
      ${progress(mastered, total, chapterColors[ch.id - 1])}
      <p class="micro ${toReview ? 'wrong-text' : 'hint'}">${toReview ? `${toReview} câu cần ôn lại` : 'Chưa có câu sai'}</p>
      <div class="actions">
        ${button('chapter-seq', 'Tuần tự', { value: ch.id, kind: 'compact soft', glyph: 'list', title: `Luyện tuần tự ${ch.label}` })}
        ${button('chapter-mix', 'Trộn câu', { value: ch.id, kind: 'compact primary', glyph: 'shuffle', title: `Luyện ngẫu nhiên ${ch.label}` })}
      </div></article>`;
  }

  function renderHome() {
    const total = questions.length;
    const mastered = Object.values(state.byQuestion).filter(record => record.right > 0).length;
    const { totalCorrect, totalWrong, totalAnswered } = state.stats;
    const { examCount, examTime, balanced } = state.settings;
    const examSize = Math.min(examCount, total);
    const sizes = [...new Set(examSizes.map(n => Math.min(n, total)))];
    const randomSizes = [...new Set([20, 40, 50, 100, total].filter(n => n <= total))];
    return `<div class="stack">
      <section class="stats-grid" aria-label="Tiến độ học tập">
        <div class="card stat">
          <div class="stat-title">Tiến độ ${total} câu ${icon('check', 'green')}</div>
          <div class="stat-value"><strong>${mastered}</strong><small>/ ${total} (${percent(mastered, total)}%)</small></div>
          ${progress(mastered, total)}
        </div>
        <div class="card stat">
          <div class="stat-title">Tỷ lệ trả lời đúng ${icon('target', 'blue')}</div>
          <div class="stat-value"><strong>${percent(totalCorrect, totalAnswered)}%</strong><small>${totalAnswered} lượt</small></div>
          <p class="micro muted">${totalCorrect} đúng · ${totalWrong} sai</p>
        </div>
        <button type="button" data-nav="wrong" class="card stat stat-button wrong-text">
          <span class="stat-title">Tổng hợp câu sai ${icon('warning', 'rose')}</span>
          <span class="stat-value"><strong>${state.wrongIds.size}</strong><small>câu cần ôn</small></span>
          <span class="micro stat-link">Bấm để ôn lại →</span>
        </button>
        <button type="button" data-nav="saved" class="card stat stat-button saved-text">
          <span class="stat-title">Câu đã đánh dấu ${icon('bookmark', 'amber')}</span>
          <span class="stat-value"><strong>${state.starredIds.size}</strong><small>câu đã lưu</small></span>
          <span class="micro stat-link">Xem danh sách →</span>
        </button>
      </section>
      <section class="modes" aria-label="Thi thử và luyện tập">
        <article class="mode-card exam-card">
          <div>
            <span class="tag">${icon('timer')} Thi thử cuối kỳ</span>
            <h2>Phòng Thi Thử <select class="duration" data-select="duration" aria-label="Thời gian thi thử">
              ${examTimes.map(t => `<option value="${t}" ${examTime === t ? 'selected' : ''}>${t ? `${t} Phút` : 'Không giới hạn'}</option>`).join('')}</select></h2>
            <p>${examTime ? 'Đồng hồ đếm ngược và tự nộp khi hết giờ. ' : ''}Đề thi đảo câu và đáp án A/B/C/D, cho phép cắm cờ câu phân vân, chấm điểm thang 10 và lưu câu sai.</p>
            <div class="choices"><span>Số câu:</span>${sizes.map(n => choice('exam-count', n, `${n} câu`, n === examSize)).join('')}
              <span>Phân bổ:</span><button type="button" class="choice" data-action="balance" aria-label="Phân bổ câu hỏi theo chương" aria-pressed="${balanced}">${balanced ? `Đều ${chapters.size} chương` : 'Ngẫu nhiên tự do'}</button>
            </div>
          </div>
          <div class="actions">${button('exam', `Bắt đầu thi thử (${examSize} câu${examTime ? ` · ${examTime}′` : ''})`, { kind: 'start-exam', glyph: 'play' })}</div>
        </article>
        <article class="card mode-card random-card">
          <div>
            <span class="tag">${icon('shuffle')} Luyện tập tổng hợp</span>
            <h2>Random Toàn Bộ ${total} Câu</h2>
            <p>Trộn ngẫu nhiên câu hỏi từ cả ${chapters.size} chương để ôn lại toàn môn.</p>
            <div class="choices">${randomSizes.map(n => choice('random-count', n, n === total ? `Tất cả ${n} câu` : `${n} câu`, n === randomCount)).join('')}</div>
          </div>
          <div class="actions">${button('random', `Luyện ${randomCount} câu ngay`, { kind: 'indigo', glyph: 'bolt' })}
            ${state.wrongIds.size ? button('quick-wrong', `Ôn ${state.wrongIds.size} câu sai`, { kind: 'soft wrong-text' }) : ''}</div>
        </article>
      </section>
      <section class="card between settings" aria-label="Cài đặt luyện tập">
        <div class="checks">
          ${checkbox('shuffleOptions', 'Đảo đáp án A/B/C/D', '(đề gốc chủ yếu là A)')}
          ${checkbox('instantFeedback', 'Hiện đáp án ngay khi luyện')}
          ${checkbox('autoAdvance', 'Tự chuyển câu khi đúng')}
        </div>
        <div class="actions">
          ${button('export', 'Sao lưu', { kind: 'compact', glyph: 'download' })}
          ${button('import', 'Khôi phục', { kind: 'compact', glyph: 'upload' })}
          <button type="button" class="text-btn" data-action="reset">Đặt lại</button>
        </div>
      </section>
      <section aria-labelledby="chapters-title">
        <div class="between chapter-heading"><div><h2 id="chapters-title">Luyện Tập Theo Từng Chương</h2>
          <p class="small muted">Chọn học theo thứ tự của bộ đề hoặc trộn ngẫu nhiên trong mỗi chương.</p></div>
          <button type="button" class="text-btn" data-nav="bank">Tra cứu toàn bộ ${total} câu ${icon('arrow')}</button></div>
        <div class="chapters">${[...chapters.values()].map(renderChapter).join('')}</div>
      </section></div>`;
  }

  function stopTimers() {
    clearInterval(timer);
    clearTimeout(advanceTimer);
    timer = advanceTimer = null;
  }

  function startSession(title, list, { exam = false, instant = state.settings.instantFeedback, minutes = 0 } = {}) {
    if (!list.length) { showToast('Chưa có câu hỏi để luyện.'); return; }
    stopTimers();
    closeDialog();
    session = {
      title, exam, instant: !exam && instant, minutes, started: Date.now(), index: 0, submitted: false,
      navFilter: 'all', gridOpen: false,
      items: list.map(q => ({ q, display: buildDisplayOptions(q, exam || state.settings.shuffleOptions), chosen: null, flagged: false }))
    };
    showView('quiz');
    timer = setInterval(tick, 500);
  }

  function examPool() {
    const size = Math.min(state.settings.examCount, questions.length);
    if (!state.settings.balanced) return fisherYatesShuffle(questions).slice(0, size);
    // Allocate the remaining seats by largest remainder so even a full-bank exam has the requested size.
    const quotas = [...chapters.values()].map(ch => {
      const exact = ch.questions.length * size / questions.length;
      return { ch, take: Math.floor(exact), remainder: exact % 1 };
    }).sort((a, b) => b.remainder - a.remainder);
    const left = size - quotas.reduce((sum, quota) => sum + quota.take, 0);
    const selected = quotas.flatMap(({ ch, take }, i) => fisherYatesShuffle(ch.questions).slice(0, take + (i < left ? 1 : 0)));
    return fisherYatesShuffle(selected);
  }

  function startExam() {
    const list = examPool();
    const minutes = state.settings.examTime;
    startSession(`Thi thử cuối kỳ (${list.length} câu${minutes ? ` · ${minutes} phút` : ''})`, list, { exam: true, minutes });
  }

  function startChapter(id, mix) {
    const ch = chapters.get(id);
    startSession(`${ch.label} (${mix ? 'Trộn ngẫu nhiên' : 'Tuần tự'})`, mix ? fisherYatesShuffle(ch.questions) : ch.questions);
  }

  function elapsed() { return Math.max(0, Math.floor((Date.now() - session.started) / 1000)); }

  function timerSeconds() { return session.minutes ? Math.max(0, session.minutes * 60 - elapsed()) : elapsed(); }

  function tick() {
    if (view !== 'quiz' || session.submitted) return;
    const sec = timerSeconds();
    if (session.minutes && !sec) { finishSession(); showToast('Hết giờ. Bài thi đã được chấm điểm.'); return; }
    $('timer-value').textContent = formatDuration(sec);
    $('timer-value').parentElement.classList.toggle('urgent', Boolean(session.minutes && sec <= 300));
  }

  function goQuestion(index) {
    if (index < 0 || index >= session.items.length) return;
    clearTimeout(advanceTimer);
    session.index = index;
    session.gridOpen = false;
    render();
    const grid = document.querySelector('.nav-grid');
    const cell = grid?.querySelector('[aria-current="step"]');
    if (cell && grid.clientHeight) {
      const box = grid.getBoundingClientRect();
      const current = cell.getBoundingClientRect();
      if (current.top < box.top) grid.scrollTop += current.top - box.top - 4;
      else if (current.bottom > box.bottom) grid.scrollTop += current.bottom - box.bottom + 4;
    }
  }

  function chooseAnswer(key) {
    if (session.minutes && timerSeconds() === 0) { tick(); return; }
    const index = session.index;
    const item = session.items[index];
    if ((session.instant && item.chosen !== null) || !item.display.items.some(opt => opt.displayKey === key)) return;
    item.chosen = key;
    if (session.instant) {
      recordAnswer(item);
      saveState();
      if (state.settings.autoAdvance && key === item.display.correctDisplayKey && index + 1 < session.items.length) {
        advanceTimer = setTimeout(() => goQuestion(index + 1), 650);
      }
    }
    render();
  }

  function statusOf(item) {
    if (item.chosen === null) return 'blank';
    return item.chosen === item.display.correctDisplayKey ? 'right' : 'mistake';
  }

  function sessionCounts() {
    const counts = { right: 0, mistake: 0, blank: 0, flagged: 0 };
    for (const item of session.items) {
      counts[statusOf(item)]++;
      if (item.flagged) counts.flagged++;
    }
    return counts;
  }

  function confirmSubmit() {
    const blank = sessionCounts().blank;
    ask('Nộp bài và chấm điểm?', blank ? `Bạn còn ${blank} câu chưa trả lời. Bạn muốn nộp bài ngay bây giờ?` : 'Bạn đã trả lời tất cả câu hỏi. Nộp bài để xem kết quả chi tiết.',
      'Nộp bài ngay', finishSession, 'Kiểm tra lại');
  }

  function finishSession() {
    if (!session || session.submitted) return;
    session.submitted = true;
    stopTimers();
    closeDialog();
    const counts = sessionCounts();
    const total = session.items.length;
    if (!session.instant) session.items.filter(it => it.chosen !== null).forEach(recordAnswer);
    session.duration = session.minutes ? Math.min(elapsed(), session.minutes * 60) : elapsed();
    session.score = Math.round(counts.right * 1000 / total) / 100;
    state.examHistory.unshift({ title: session.title, timestamp: Date.now(), score10: session.score, total, correct: counts.right, durationSec: session.duration });
    state.examHistory = state.examHistory.slice(0, 50);
    saveState();
    reviewFilter = 'all';
    showView('result');
    if (session.score >= 8 && !matchMedia('(prefers-reduced-motion: reduce)').matches) celebrateScore();
  }

  function celebrateScore() {
    const colors = ['#dc2626', '#f59e0b', '#10b981', '#6366f1'];
    const layer = document.createElement('div');
    layer.className = 'confetti';
    layer.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < 44; i++) {
      const piece = document.createElement('i');
      piece.style.background = colors[i % colors.length];
      piece.style.setProperty('--drift', `${(Math.random() - .5) * 52}vw`);
      piece.style.setProperty('--lift', `-${8 + Math.random() * 28}vh`);
      piece.style.setProperty('--turn', `${200 + Math.random() * 320}deg`);
      layer.append(piece);
    }
    document.querySelector('.result-summary').append(layer);
    layer.addEventListener('animationend', () => layer.remove(), { once: true });
  }

  function saveButton(id, fullLabel = false) {
    const saved = state.starredIds.has(id);
    return button('save', saved ? 'Đã lưu' : (fullLabel ? 'Lưu câu' : 'Lưu'),
      { value: id, glyph: 'bookmark', kind: `compact ${saved ? 'gold' : ''}`, pressed: saved });
  }

  function renderNavigator() {
    const { navFilter, instant, index } = session;
    const filters = [['all', 'Tất cả'], ['blank', 'Chưa làm'], ['flagged', 'Cắm cờ']];
    if (instant) filters.push(['mistake', 'Sai']);
    const cells = session.items.map((it, i) => {
      const status = statusOf(it);
      if (navFilter === 'flagged' ? !it.flagged : navFilter !== 'all' && navFilter !== status) return '';
      const color = it.chosen === null ? '' : (instant ? status : 'selected');
      return `<button type="button" class="nav-cell ${color} ${it.flagged ? 'flagged' : ''}" data-action="jump" data-value="${i}"
        ${i === index ? 'aria-current="step"' : ''} aria-label="Câu ${i + 1}${it.flagged ? ', đã cắm cờ' : ''}">${i + 1}</button>`;
    }).join('');
    return `<aside class="navigator card ${session.gridOpen ? 'open' : ''}" id="question-grid" aria-label="Danh sách câu hỏi">
      <div class="between"><h3>Bảng câu hỏi (${session.items.length})</h3>
        <div class="actions">${filters.map(([key, label]) => choice('nav-filter', key, label, key === navFilter)).join('')}</div></div>
      ${cells ? `<div class="nav-grid">${cells}</div>` : '<p class="small muted empty">Không có câu phù hợp.</p>'}
      <div class="legend"><span><i class="dot"></i> Chưa làm</span>
        ${instant ? '<span><i class="dot right"></i> Đúng</span><span><i class="dot mistake"></i> Sai</span>' : '<span><i class="dot selected"></i> Đã chọn</span>'}
        <span><i class="dot flagged"></i> Cắm cờ</span></div></aside>`;
  }

  function renderQuiz() {
    const { index, items, instant } = session;
    const it = items[index];
    const q = it.q;
    const total = items.length;
    const counts = sessionCounts();
    const done = total - counts.blank;
    const sec = timerSeconds();
    const locked = instant && it.chosen !== null;
    const options = it.display.items.map(opt => {
      const selected = it.chosen === opt.displayKey;
      let color = selected ? 'selected' : '';
      if (locked) color = opt.displayKey === it.display.correctDisplayKey ? 'right' : (selected ? 'mistake' : 'dim');
      return `<button type="button" class="option ${color}" data-action="answer" data-value="${esc(opt.displayKey)}"
        aria-pressed="${selected}" ${locked ? 'disabled' : ''}>
        <span class="option-key">${esc(opt.displayKey)}</span><span class="option-copy">${esc(opt.text)}</span>
        ${color === 'right' ? icon('check') : color === 'mistake' ? icon('alert') : ''}</button>`;
    }).join('');
    const correct = statusOf(it) === 'right';
    return `<div class="stack tight">
      <section class="card between session-head">
        <div class="inline">
          <button type="button" class="icon-btn" data-nav="home" aria-label="Thoát bài làm">${icon('back')}</button>
          <div><h2>${esc(session.title)}</h2><p class="small muted">Đã làm <strong>${done}/${total}</strong> câu
            ${counts.flagged ? ` · <b class="saved-text">${counts.flagged} cắm cờ</b>` : ''}</p></div>
        </div>
        <div class="actions"><span class="timer ${session.minutes && sec <= 300 ? 'urgent' : ''}">${icon('clock')}<span id="timer-value">${formatDuration(sec)}</span></span>
          <button type="button" class="btn compact grid-toggle" data-action="grid" aria-expanded="${session.gridOpen}" aria-controls="question-grid">${icon('grid')} Danh sách</button>
          ${button('submit', 'Nộp bài', { kind: 'compact primary' })}</div>
      </section>
      ${progress(done, total, '#dc2626', 'session-track')}
      <div class="quiz-layout">
        <article class="card question">
          <div class="between q-head"><div class="inline">
            <span class="tag dark">Câu ${index + 1} / ${total}</span>${chapterTag(q.chapter)}
            <span class="small mono muted">#${q.id} · ${esc(q.code)}</span></div>
            <div class="actions">${button('flag', it.flagged ? 'Đã cắm cờ' : 'Xem lại', { kind: `compact ${it.flagged ? 'flagged' : ''}`, glyph: 'flag', pressed: it.flagged, title: 'Cắm cờ xem lại (F)' })}
              ${saveButton(q.id, true)}</div></div>
          <h2 class="q-prompt">${esc(q.question)}</h2>
          <div class="options" aria-label="Chọn đáp án">${options}</div>
          ${locked ? `<div class="feedback ${correct ? 'right' : 'mistake'}" role="status">${icon(correct ? 'check' : 'alert')}
            <span>${correct ? 'Chính xác! Bạn đã nắm được câu này.' :
              `Chưa chính xác. Đáp án đúng là <strong>${esc(it.display.correctDisplayKey)}</strong>. Bạn có thể ôn lại câu này trong mục <strong>Câu sai</strong>.`}</span></div>` : ''}
          <div class="between question-controls">
            ${button('prev', 'Câu trước', { glyph: 'prev', disabled: index === 0 })}
            <span class="small hint wide-only">Phím 1–4 chọn · ←/→ chuyển</span>
            ${index + 1 < total ? '<button type="button" class="btn ink" data-action="next">Câu sau ' + icon('next') + '</button>' : button('submit', 'Nộp bài', { kind: 'primary' })}
          </div>
        </article>${renderNavigator()}
      </div></div>`;
  }

  function highlighted(text, tokens) {
    if (!tokens?.length) return esc(text);
    const span = document.createElement('span');
    renderVerbatimText(span, text, tokens);
    return span.innerHTML;
  }

  function answerLines(options, correctKey, chosen = null, tokens = []) {
    return options.map(({ displayKey, text }) => {
      const status = displayKey === correctKey ? 'right' : (displayKey === chosen ? 'mistake' : '');
      return `<span class="answer-line ${status}"><b>${esc(displayKey)}.</b><span>${highlighted(text, tokens)}</span>
        ${status ? `<span class="sr-only">${status === 'right' ? 'Đáp án đúng' : 'Đáp án đã chọn sai'}</span>` : ''}</span>`;
    }).join('');
  }

  function renderQuestionCard(q, { item, position, collection, tokens, answers = true } = {}) {
    const display = item ? item.display : buildDisplayOptions(q, false);
    const status = item && statusOf(item);
    const statusBadge = { right: ['success', 'Đúng'], mistake: ['error', 'Sai'], blank: ['', 'Bỏ trống'] };
    const original = `#${q.id} · ${esc(q.code)}`;
    return `<article class="card list-card">
      <div class="between"><div class="inline">
        <span class="tag dark">Câu ${position ?? q.id}</span>
        ${item ? `<span class="tag ${statusBadge[status][0]}">${statusBadge[status][1]}</span>` : ''}
        ${chapterTag(q.chapter)}<span class="micro mono muted">${item ? original : esc(q.code)}</span>
        ${item?.flagged ? '<span class="tag saved-text">Cắm cờ</span>' : ''}</div>
        ${collection ? button('remove', 'Bỏ', { value: q.id, kind: 'compact', glyph: 'trash', title: `Bỏ câu #${q.id} khỏi danh sách` }) : saveButton(q.id)}
      </div>
      <p class="prompt">${highlighted(q.question, tokens)}</p>
      <div class="answer-list">${answerLines(display.items, answers ? display.correctDisplayKey : null, item?.chosen, tokens)}</div>
      ${answers && q.page != null ? `<p class="micro muted source-note">${esc(formatPdfReference(q))}</p>` : ''}
    </article>`;
  }

  function renderResult() {
    const { items, score } = session;
    const total = items.length;
    const counts = sessionCounts();
    const grade = score >= 8.5 ? 'Xuất sắc' : score >= 7 ? 'Khá giỏi' : score >= 5 ? 'Đạt yêu cầu' : 'Cần ôn tập thêm';
    const tint = score >= 7 ? 'success-text' : score >= 5 ? 'saved-text' : 'wrong-text';
    const filters = [['all', `Tất cả (${total})`], ['mistake', `Sai / Chưa làm (${total - counts.right})`],
      ['right', `Đúng (${counts.right})`], ['saved', 'Đã lưu'], ['flagged', 'Cắm cờ']];
    const filtered = items.map((item, i) => ({ item, position: i + 1 })).filter(({ item }) => {
      if (reviewFilter === 'mistake') return statusOf(item) !== 'right';
      if (reviewFilter === 'right') return statusOf(item) === 'right';
      if (reviewFilter === 'saved') return state.starredIds.has(item.q.id);
      if (reviewFilter === 'flagged') return item.flagged;
      return true;
    });
    const breakdown = [...chapters.values()].map(ch => {
      const list = items.filter(it => Number(it.q.chapter) === ch.id);
      if (!list.length) return '';
      const ok = list.filter(it => statusOf(it) === 'right').length;
      return `<div class="breakdown-row"><span>${esc(ch.label)}</span>${progress(ok, list.length, chapterColors[ch.id - 1])}<strong>${ok}/${list.length}</strong></div>`;
    }).join('');
    return `<div class="stack tight">
      <section class="card result-summary"><div class="between">
        <div><h2>${esc(session.title)}</h2><p class="score ${tint}">${score.toFixed(2)} <small>/ 10</small></p>
          <strong class="${tint}">${grade} (${percent(counts.right, total)}%)</strong>
          <div class="actions metrics"><span class="tag success">✓ ${counts.right} đúng</span><span class="tag error">× ${counts.mistake} sai</span>
            <span class="tag">○ ${counts.blank} bỏ trống</span><span class="tag">${icon('clock')} ${formatDuration(session.duration)}</span></div></div>
        <div class="breakdown"><h3>Phân tích theo chương</h3>${breakdown}</div></div>
        <div class="actions">${counts.mistake ? button('retry', `Làm lại ${counts.mistake} câu sai`, { kind: 'danger', glyph: 'retry' }) : ''}
          ${button('exam', 'Thi thử đề mới', { kind: 'primary', glyph: 'shuffle' })}<button type="button" class="btn" data-nav="home">Về trang chủ</button></div>
      </section>
      <div class="card pad between"><h3>Xem lại chi tiết (${filtered.length} câu)</h3>
        <div class="actions review-filters">${filters.map(([key, label]) => choice('review-filter', key, label, key === reviewFilter)).join('')}</div></div>
      <div class="results-list">${filtered.map(row => renderQuestionCard(row.item.q, row)).join('') || '<p class="card empty">Không có câu hỏi trong mục này.</p>'}</div>
    </div>`;
  }

  function filteredBank() {
    const tokens = getSearchTokens(bank.query);
    const idToken = tokens.find(token => /^#\d+$/.test(token));
    return questions.filter(q => (!bank.chapter || Number(q.chapter) === bank.chapter) &&
      (!idToken || q.id === Number(idToken.slice(1))) && tokens.every(t => searchIndex.get(q.id).includes(t)));
  }

  function renderBank() {
    const all = questions.length;
    const reveal = state.settings.showBankAnswers;
    return `<div class="stack tight">
      <section class="card pad tools-head">
        <div class="between"><div><h2>Tra Cứu Ngân Hàng ${all} Câu</h2>
          <p class="small muted">Tìm theo từ khóa có dấu hoặc không dấu, số câu (ví dụ #120) hoặc mã đề.</p></div>
          <div class="actions">${button('flash', 'Thẻ ôn tập', { kind: 'compact', glyph: 'cards' })}
            ${button('bank-answers', reveal ? 'Ẩn đáp án đúng' : 'Hiện đáp án đúng', { kind: 'compact', glyph: reveal ? 'eye-off' : 'eye', pressed: reveal })}</div></div>
        <div class="search-row"><label class="search-box">${icon('search')}
          <input id="bank-query" type="search" aria-label="Tìm câu hỏi" placeholder="Nhập từ khóa cần tìm…" value="${esc(bank.query)}"></label>
          <select class="chapter-select" data-select="bank-chapter" aria-label="Lọc theo chương">
            <option value="0">Tất cả ${chapters.size} chương (${all})</option>
            ${[...chapters.values()].map(ch => `<option value="${ch.id}" ${bank.chapter === ch.id ? 'selected' : ''}>${esc(ch.label)} (${ch.questions.length})</option>`).join('')}
          </select></div>
        <p class="small muted" id="bank-count" role="status"></p>
      </section><div id="bank-results" class="results-list"></div><div id="bank-pages" class="actions pager"></div></div>`;
  }

  function renderBankResults() {
    const list = filteredBank();
    const pages = Math.max(1, Math.ceil(list.length / BANK_PAGE_SIZE));
    bank.page = Math.max(1, Math.min(bank.page, pages));
    const start = (bank.page - 1) * BANK_PAGE_SIZE;
    const tokens = getSearchTokens(bank.query);
    $('bank-count').textContent = `Tìm thấy ${list.length} câu · Trang ${bank.page}/${pages}`;
    $('bank-results').innerHTML = list.slice(start, start + BANK_PAGE_SIZE)
      .map(q => renderQuestionCard(q, { answers: state.settings.showBankAnswers, tokens })).join('') ||
      '<p class="card empty">Không tìm thấy câu hỏi phù hợp.</p>';
    $('bank-pages').innerHTML = pages === 1 ? '' : `${button('bank-page', 'Trang trước', { value: bank.page - 1, kind: 'compact', glyph: 'prev', disabled: bank.page === 1 })}
      <span class="small muted">Trang ${bank.page} / ${pages}</span>
      ${button('bank-page', 'Trang sau', { value: bank.page + 1, kind: 'compact', glyph: 'next', disabled: bank.page === pages })}`;
    $('bank-pages').hidden = pages === 1;
  }

  function collectionIds(kind) { return kind === 'wrong' ? state.wrongIds : state.starredIds; }

  function collectionList(kind, chapter = collectionChapter[kind]) {
    return [...collectionIds(kind)].map(id => byId.get(id)).filter(q => q && (!chapter || Number(q.chapter) === chapter));
  }

  function startCollection(kind, chapter = collectionChapter[kind]) {
    const list = collectionList(kind, chapter);
    const title = `Ôn ${kind === 'wrong' ? 'câu sai' : 'câu đã lưu'}${chapter ? ` · ${chapters.get(chapter).label}` : ''} (${list.length} câu)`;
    startSession(title, fisherYatesShuffle(list), { instant: true });
  }

  function renderCollection() {
    const wrong = view === 'wrong';
    const all = collectionList(view, 0);
    const list = collectionList(view);
    const chapter = collectionChapter[view];
    const title = wrong ? 'Tổng Hợp Các Câu Làm Sai' : 'Danh Sách Câu Đã Lưu';
    const glyph = wrong ? 'alert' : 'bookmark';
    const filters = [...chapters.values()].map(ch =>
      choice('collection-chapter', ch.id, `${ch.label} (${all.filter(q => Number(q.chapter) === ch.id).length})`, chapter === ch.id)).join('');
    return `<div class="stack tight">
      <section class="card pad between"><div><h2 class="collection-title">${icon(glyph, wrong ? 'wrong-text' : 'saved-text')} ${title} <span class="tag">${all.length}</span></h2>
        <p class="small muted">${wrong ? 'Các câu bạn trả lời sai khi luyện tập hoặc thi thử được lưu tại đây.' : 'Các câu bạn đã đánh dấu khi làm bài hoặc tra cứu.'}</p></div>
        <div class="actions">${list.length ? button('collection-practice', `Làm lại ${list.length} câu này`, { kind: 'compact primary', glyph: 'play' }) + button('flash', 'Thẻ ôn tập', { kind: 'compact', glyph: 'cards' }) : ''}
          ${all.length ? button('clear-collection', 'Xóa tất cả', { kind: 'compact' }) : ''}</div></section>
      ${wrong ? `<div class="card collection-options">${checkbox('autoRemoveWrong', 'Tự động bỏ khỏi danh sách sai khi trả lời đúng lại')}</div>` : ''}
      <div class="actions">${choice('collection-chapter', 0, `Tất cả (${all.length})`, !chapter)}${filters}</div>
      <div class="results-list">${list.map(q => renderQuestionCard(q, { collection: true })).join('') ||
        `<div class="card empty">${icon(glyph)}<h3>${chapter ? `Chưa có câu ${wrong ? 'sai' : 'đã lưu'} trong chương này.` :
          (wrong ? 'Bạn chưa có câu sai nào.' : 'Bạn chưa lưu câu hỏi nào.')}</h3>
          <p>${wrong ? 'Các câu sai sẽ xuất hiện sau khi bạn trả lời trong lúc luyện hoặc nộp bài thi.' : 'Chọn “Lưu câu” khi làm bài hoặc “Lưu” ở mục Tra cứu để quay lại ôn sau.'}</p>
          <button type="button" class="btn primary compact" data-nav="home">Về trang chủ</button></div>`}</div></div>`;
  }

  function startFlashcards() {
    const list = view === 'bank' ? filteredBank() : collectionList(view);
    if (!list.length) { showToast('Chưa có câu hỏi khớp bộ lọc để tạo thẻ.'); return; }
    flash = { origin: view, deck: fisherYatesShuffle(list), index: 0, flipped: false };
    showView('flash');
  }

  function stepFlash(delta) {
    const next = flash.index + delta;
    if (next < 0 || next >= flash.deck.length) return;
    flash.index = next;
    flash.flipped = false;
    render();
  }

  function renderFlash() {
    const q = flash.deck[flash.index];
    const display = buildDisplayOptions(q, false);
    const total = flash.deck.length;
    return `<div class="stack tight flash">
      <section class="card pad"><div class="between"><div class="inline">
        ${button('flash-back', 'Quay lại', { kind: 'compact', glyph: 'back' })}<h2>Thẻ ôn tập</h2></div>
        ${button('flash-shuffle', 'Trộn thẻ', { kind: 'compact', glyph: 'shuffle' })}</div>
        <div class="between source-note"><span class="small muted">Thẻ ${flash.index + 1} / ${total}</span>
          ${checkbox('flashcardShowOptions', 'Hiện lựa chọn ở mặt trước')}</div></section>
      <article class="card pad"><div class="between"><div class="inline">${chapterTag(q.chapter)}
        <span class="micro mono muted">#${q.id} · ${esc(q.code)}</span></div>${saveButton(q.id, true)}</div>
        <button type="button" class="flash-face" data-action="flip" aria-pressed="${flash.flipped}">
          ${flash.flipped ? `<span class="small success-text">Đáp án đúng</span><span class="question-copy">${esc(display.correctOrigKey)}. ${esc(q.options[display.correctOrigKey])}</span>
            <span class="answer-list">${answerLines(display.items, display.correctDisplayKey)}</span>
            <span class="micro muted">${esc(formatPdfReference(q))} · Bấm để xem câu hỏi</span>` :
            `<span class="question-copy">${esc(q.question)}</span>
            ${state.settings.flashcardShowOptions ? `<span class="answer-list">${answerLines(display.items, null)}</span>` : ''}
            <span class="small muted">${icon('retry')} Bấm để lật thẻ</span>`}
        </button>
        <div class="between">${button('flash-prev', 'Thẻ trước', { kind: 'compact', glyph: 'prev', disabled: flash.index === 0 })}
          ${button('flash-wrong', state.wrongIds.has(q.id) ? 'Gỡ khỏi câu sai' : 'Đánh dấu cần ôn', { kind: 'compact', glyph: 'flag', pressed: state.wrongIds.has(q.id) })}
          ${button('flash-next', 'Thẻ sau', { kind: 'compact ink', glyph: 'next', disabled: flash.index + 1 === total })}</div>
      </article></div>`;
  }

  function renderHistory() {
    const rows = [...chapters.values()].map(ch => {
      const s = chapterStats(ch);
      const attempts = s.right + s.wrong;
      return `<div class="history-row"><div><div class="inline">${chapterTag(ch.id)}<span class="small muted">${s.mastered}/${ch.questions.length} câu đã đúng</span></div>
        <p class="small muted">${esc(ch.topic)}</p></div><div class="history-accuracy">${progress(s.right, attempts, percent(s.right, attempts) >= 80 ? '#10b981' : '#f59e0b')}
        <strong class="small">${attempts ? percent(s.right, attempts) + '%' : '—'}</strong></div></div>`;
    }).join('');
    const history = state.examHistory.map(h => `<tr><td>${esc(h.title)}</td>
      <td><strong class="${h.score10 >= 8 ? 'success-text' : h.score10 >= 5 ? 'saved-text' : 'wrong-text'}">${h.score10.toFixed(2)}/10</strong></td>
      <td>${h.correct}/${h.total}</td><td class="wide-only">${formatDuration(h.durationSec)}</td><td class="muted">${esc(formatDateTime(h.timestamp))}</td></tr>`).join('');
    return `<div class="stack"><section class="card pad"><h2>Độ Chính Xác Theo Từng Chương</h2>${rows}</section>
      <section class="card pad"><div class="between"><h2>Lịch Sử Thi Thử &amp; Luyện Tập</h2>
        ${history ? '<button type="button" class="text-btn" data-action="clear-history">Xóa lịch sử</button>' : ''}</div>
        ${history ? `<div class="table-wrap"><table><thead><tr><th>Bài làm</th><th>Điểm</th><th>Đúng</th><th class="wide-only">Thời gian</th><th>Ngày giờ</th></tr></thead>
          <tbody>${history}</tbody></table></div>` : '<p class="empty">Hoàn thành một lượt luyện tập hoặc thi thử để xem kết quả tại đây.</p>'}</section></div>`;
  }

  function render() {
    const previous = document.activeElement;
    const content = $('view');
    const gridScroll = view === 'quiz' && content.querySelector('.nav-grid')?.scrollTop;
    const keepFocus = content.contains(previous) && previous.matches('[data-action], [data-select], [data-setting]');
    const renderers = { home: renderHome, quiz: renderQuiz, result: renderResult, bank: renderBank, wrong: renderCollection, saved: renderCollection, history: renderHistory, flash: renderFlash };
    content.innerHTML = renderers[view]();
    if (gridScroll) {
      const grid = content.querySelector('.nav-grid');
      if (grid) grid.scrollTop = gridScroll;
    }
    if (view === 'bank') renderBankResults();
    updateHeader();
    if (keepFocus) {
      const attr = previous.hasAttribute('data-action') ? 'action' : previous.hasAttribute('data-select') ? 'select' : 'setting';
      const replacement = [...content.querySelectorAll(`[data-${attr}="${previous.dataset[attr]}"]`)].find(el => el.dataset.value === previous.dataset.value && !el.disabled);
      (replacement || $('app')).focus({ preventScroll: true });
    }
  }

  function exportProgress() {
    const backup = { course: STORAGE_KEY, version: 1, progress: serializableState() };
    const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `lich-su-dang-hk261-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast('Đã xuất bản sao lưu tiến độ.');
  }

  async function importProgress(file) {
    if (!file) return;
    let imported;
    try {
      const backup = JSON.parse(await file.text());
      const data = backup.progress;
      if (backup.course !== STORAGE_KEY || backup.version !== 1 || !Array.isArray(data?.starredIds) ||
        !Array.isArray(data.wrongIds) || !Array.isArray(data.examHistory) || !data.settings || !data.stats) {
        throw new Error();
      }
      imported = makeState(data);
    } catch { showToast('Tệp này không phải bản sao lưu tiến độ Lịch sử Đảng hợp lệ.'); return; }
    ask('Khôi phục tiến độ?', 'Tiến độ trên trình duyệt sẽ được thay bằng dữ liệu từ bản sao lưu này.', 'Khôi phục', () => {
      state = imported;
      saveState();
      showView('home');
      showToast('Đã khôi phục tiến độ.');
    });
  }

  function resetProgress() {
    ask('Đặt lại toàn bộ tiến độ?', 'Danh sách câu sai, câu đã lưu, thống kê và lịch sử trên trình duyệt này sẽ bị xóa.', 'Đặt lại', () => {
      const theme = state.settings.theme;
      state = makeState({ settings: { theme } });
      randomCount = questions.length;
      bank.query = '';
      bank.page = 1;
      bank.chapter = collectionChapter.wrong = collectionChapter.saved = 0;
      saveState();
      render();
      showToast('Đã đặt lại tiến độ học tập.');
    });
  }

  const actions = {
    'exam-count': n => { state.settings.examCount = Number(n); saveState(); render(); },
    balance: () => { state.settings.balanced = !state.settings.balanced; saveState(); render(); },
    exam: startExam,
    'random-count': n => { randomCount = Number(n); render(); },
    random: () => startSession(`Luyện ngẫu nhiên ${randomCount} câu`, fisherYatesShuffle(questions).slice(0, randomCount)),
    'chapter-seq': id => startChapter(Number(id), false),
    'chapter-mix': id => startChapter(Number(id), true),
    'quick-wrong': () => startCollection('wrong', 0),
    answer: chooseAnswer,
    save: id => { toggleSaved(Number(id)); render(); },
    flag: () => { const it = session.items[session.index]; it.flagged = !it.flagged; render(); },
    jump: index => goQuestion(Number(index)),
    prev: () => goQuestion(session.index - 1),
    next: () => goQuestion(session.index + 1),
    grid: () => { session.gridOpen = !session.gridOpen; render(); },
    'nav-filter': key => { session.navFilter = key; render(); },
    submit: confirmSubmit,
    retry: () => {
      const wrong = session.items.filter(it => statusOf(it) === 'mistake').map(it => it.q);
      startSession(`Làm lại ${wrong.length} câu sai`, fisherYatesShuffle(wrong), { instant: true });
    },
    'review-filter': key => { reviewFilter = key; render(); },
    'bank-page': page => { bank.page = Number(page); renderBankResults(); $('app').focus(); window.scrollTo(0, 0); },
    'bank-answers': () => { state.settings.showBankAnswers = !state.settings.showBankAnswers; saveState(); render(); },
    'collection-chapter': id => { collectionChapter[view] = Number(id); render(); },
    'collection-practice': () => startCollection(view),
    remove: id => { collectionIds(view).delete(Number(id)); saveState(); render(); },
    'clear-collection': () => {
      const name = view === 'wrong' ? 'câu sai' : 'câu đã lưu';
      ask(`Xóa tất cả ${name}?`, `Xóa danh sách ${name} của tất cả các chương trên trình duyệt này.`, 'Xóa danh sách', () => {
        collectionIds(view).clear(); saveState(); render();
      });
    },
    'clear-history': () => ask('Xóa lịch sử làm bài?', 'Điểm số và thời gian của các lượt đã hoàn thành sẽ bị xóa.', 'Xóa lịch sử', () => {
      state.examHistory = []; saveState(); render();
    }),
    flash: startFlashcards,
    'flash-back': () => navigate(flash.origin),
    flip: () => { flash.flipped = !flash.flipped; render(); },
    'flash-next': () => stepFlash(1),
    'flash-prev': () => stepFlash(-1),
    'flash-shuffle': () => { flash.deck = fisherYatesShuffle(flash.deck); flash.index = 0; flash.flipped = false; render(); },
    'flash-wrong': () => {
      const id = flash.deck[flash.index].id;
      if (state.wrongIds.has(id)) state.wrongIds.delete(id);
      else state.wrongIds.add(id);
      saveState(); render();
    },
    export: exportProgress,
    import: () => $('import-file').click(),
    reset: resetProgress
  };

  function shortcut(event) {
    if (event.ctrlKey || event.altKey || event.metaKey || event.isComposing || event.defaultPrevented || $('confirm-dialog').open) return;
    if (event.key === 'Escape') { setMenu(false); return; }
    if (event.target.matches('input, select, textarea, [contenteditable="true"]')) return;
    if (view === 'flash') {
      if (event.key === 'ArrowRight') stepFlash(1);
      else if (event.key === 'ArrowLeft') stepFlash(-1);
      else if (event.key === ' ' && !event.target.closest('button')) actions.flip();
      else if (event.key.toLowerCase() === 's') actions.save(flash.deck[flash.index].id);
      else return;
    } else if (view === 'quiz') {
      const key = event.key.toUpperCase();
      const it = session.items[session.index];
      const opt = /^[1-9]$/.test(key) ? it.display.items[Number(key) - 1] : it.display.items.find(o => o.displayKey === key);
      if (opt) chooseAnswer(opt.displayKey);
      else if (event.key === 'ArrowRight') actions.next();
      else if (event.key === 'ArrowLeft') actions.prev();
      else if (key === 'S' && !event.repeat) actions.save(it.q.id);
      else if (key === 'F' && !event.repeat) actions.flag();
      else return;
    } else return;
    event.preventDefault();
  }

  function bindEvents() {
    document.addEventListener('click', event => {
      const target = event.target.closest('button');
      if (!target || target.disabled) return;
      if (target.dataset.nav) navigate(target.dataset.nav);
      else if (target.dataset.action) actions[target.dataset.action]?.(target.dataset.value);
    });
    $('theme-toggle').addEventListener('click', () => {
      state.settings.theme = state.settings.theme === 'dark' ? 'light' : 'dark';
      saveState();
    });
    $('menu-toggle').addEventListener('click', () => setMenu(!$('main-nav').classList.contains('open')));
    $('view').addEventListener('input', event => {
      if (event.target.id !== 'bank-query') return;
      bank.query = event.target.value; bank.page = 1; renderBankResults();
    });
    $('view').addEventListener('change', ({ target }) => {
      if (target.dataset.setting) {
        state.settings[target.dataset.setting] = target.checked;
        saveState();
        if (view === 'flash') render();
      } else if (target.dataset.select === 'duration') {
        state.settings.examTime = Number(target.value); saveState(); render();
      } else if (target.dataset.select === 'bank-chapter') {
        bank.chapter = Number(target.value); bank.page = 1; renderBankResults();
      }
    });
    $('dialog-cancel').addEventListener('click', closeDialog);
    $('dialog-confirm').addEventListener('click', () => { const callback = confirmAction; closeDialog(); callback?.(); });
    $('confirm-dialog').addEventListener('cancel', () => { confirmAction = null; });
    $('confirm-dialog').addEventListener('click', event => {
      if (event.target !== $('confirm-dialog')) return;
      const box = event.target.getBoundingClientRect();
      if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) closeDialog();
    });
    $('import-file').addEventListener('change', event => {
      const file = event.target.files[0]; event.target.value = ''; importProgress(file);
    });
    document.addEventListener('keydown', shortcut);
    document.addEventListener('visibilitychange', () => { if (!document.hidden && view === 'quiz') tick(); });
    window.addEventListener('storage', event => {
      if (event.key !== STORAGE_KEY && event.key !== null) return;
      state = loadState(); render();
    });
  }

  async function init() {
    try {
      indexBank(await loadQuizData());
      state = loadState();
      $('brand-count').textContent = questions.length;
      $('brand-sub').textContent = `Ôn thi cuối kỳ · ${chapters.size} chương`;
      $('footer-count').textContent = `${questions.length} `;
      $('main-nav').innerHTML = navItems.map(([dest, label, glyph]) => `<button type="button" class="nav-btn" data-nav="${dest}">
        ${icon(glyph)}<span>${label}</span>${['wrong', 'saved'].includes(dest) ? '<span class="nav-count" hidden></span>' : ''}</button>`).join('');
      bindEvents();
      render();
    } catch {
      $('view').innerHTML = '<section class="card empty" role="alert"><h2>Chưa tải được ngân hàng câu hỏi</h2><p>Kiểm tra thư mục data đi kèm dự án rồi tải lại trang.</p><button type="button" class="btn primary" id="reload-data">Tải lại</button></section>';
      $('reload-data').addEventListener('click', () => location.reload());
    }
  }

  init();
})();
