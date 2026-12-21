(function () {
  'use strict';

  const P = globalThis.SHCPhrases;
  const L = globalThis.SHCLogic;

  const $ = (id) => document.getElementById(id);
  let state = L.createDefaultState(P.DEFAULT_PHRASES);

  function loadState() {
    return new Promise((resolve) => {
      chrome.storage.local.get([P.STORAGE_KEY], (result) => {
        if (result && result[P.STORAGE_KEY]) {
          state = L.normalizeState(result[P.STORAGE_KEY], P.DEFAULT_PHRASES);
          resolve(state);
        } else {
          state = L.createDefaultState(P.DEFAULT_PHRASES);
          chrome.storage.local.set({ [P.STORAGE_KEY]: state }, () => resolve(state));
        }
      });
    });
  }

  function saveState(next) {
    state = next;
    return new Promise((resolve) => {
      chrome.storage.local.set({ [P.STORAGE_KEY]: next }, resolve);
    });
  }

  function showError(msg) {
    const el = $('phrase-error');
    el.textContent = msg;
    el.hidden = !msg;
  }

  function render() {
    const today = L.todayCount(state);
    $('today-stats').textContent = `${today} / ${state.dailyGoal}`;
    $('daily-goal').value = String(state.dailyGoal);
    $('hide-replied').checked = state.hideReplied !== false;
    $('recent-only').checked = state.recentOnly !== false;
    $('auto-send').checked = state.autoSend !== false;
    const repliedCount = Object.keys(state.repliedPosts || {}).length;
    $('hidden-count').textContent = `Запомнена допісаў з адказам: ${repliedCount}`;

    // Authors currently on 30-day cooldown
    const nowMs = Date.now();
    const activeAuthors = Object.keys(state.authors)
      .map((username) => ({
        username,
        lastAt: state.authors[username]?.lastAt || 0,
        info: L.authorCooldownInfo(state, username, nowMs),
      }))
      .filter((item) => item.info.onCooldown)
      .sort((a, b) => b.lastAt - a.lastAt);

    $('authors-title').textContent = `Апошнія аўтары (30 дзён) · ${activeAuthors.length}`;
    const authorsList = $('authors-list');
    authorsList.replaceChildren();

    if (!activeAuthors.length) {
      const empty = document.createElement('div');
      empty.className = 'empty';
      empty.textContent = 'Пакуль нікому не адказвалі.';
      authorsList.append(empty);
    } else {
      for (const item of activeAuthors) {
        const row = document.createElement('div');
        row.className = 'row-item';

        const main = document.createElement('div');
        main.className = 'row-main';

        const title = document.createElement('span');
        title.className = 'row-title';
        title.textContent = `@${item.username}`;

        const sub = document.createElement('span');
        sub.className = 'row-sub';
        const ago = item.info.daysAgo <= 0 ? 'сёння' : `${item.info.daysAgo} дз. таму`;
        sub.textContent = item.info.lastPhrase ? `${ago} · ${item.info.lastPhrase}` : ago;

        main.append(title, sub);

        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'remove-btn';
        remove.textContent = '×';
        remove.title = `Прыбраць @${item.username}`;
        remove.addEventListener('click', () => {
          const authors = { ...state.authors };
          delete authors[item.username];
          saveState({ ...state, authors }).then(render);
        });

        row.append(main, remove);
        authorsList.append(row);
      }
    }

    // Phrases
    $('phrases-title').textContent = `Фразы (${state.phrases.length})`;
    const phrasesList = $('phrases-list');
    phrasesList.replaceChildren();

    if (!state.phrases.length) {
      const empty = document.createElement('div');
      empty.className = 'empty';
      empty.textContent = 'Спіс пусты. Дадайце фразу або націсніце «Дадаць стандартныя».';
      phrasesList.append(empty);
    } else {
      for (const phrase of state.phrases) {
        const row = document.createElement('div');
        row.className = 'row-item';

        const main = document.createElement('div');
        main.className = 'row-main';

        const title = document.createElement('span');
        title.className = 'row-title';
        title.textContent = phrase;

        const uses = state.phraseStats[phrase]?.uses || 0;
        const sub = document.createElement('span');
        sub.className = 'row-sub';
        sub.textContent = uses === 0 ? 'яшчэ не выкарыстоўвалася' : `выкарыстана: ${uses}`;

        main.append(title, sub);

        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'remove-btn';
        remove.textContent = '×';
        remove.title = 'Выдаліць фразу';
        remove.addEventListener('click', () => {
          const phrases = state.phrases.filter((p) => p !== phrase);
          saveState({ ...state, phrases }).then(render);
        });

        row.append(main, remove);
        phrasesList.append(row);
      }
    }
  }

  $('daily-goal').addEventListener('change', () => {
    const val = Math.round(Number($('daily-goal').value));
    const dailyGoal = Number.isFinite(val) ? Math.min(100, Math.max(1, val)) : P.DAILY_GOAL;
    saveState({ ...state, dailyGoal }).then(render);
  });

  $('auto-send').addEventListener('change', () => {
    saveState({ ...state, autoSend: $('auto-send').checked }).then(render);
  });

  $('recent-only').addEventListener('change', () => {
    saveState({ ...state, recentOnly: $('recent-only').checked }).then(render);
  });

  $('hide-replied').addEventListener('change', () => {
    saveState({ ...state, hideReplied: $('hide-replied').checked }).then(render);
  });

  $('add-phrase-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $('phrase-input');
    const text = input.value.trim();
    if (!L.isValidPhrase(text)) {
      showError('Фраза мусіць быць ад 1 да 480 сімвалаў, без спасылак і @.');
      return;
    }
    if (state.phrases.includes(text)) {
      showError('Такая фраза ўжо ёсць.');
      return;
    }
    showError('');
    input.value = '';
    saveState({ ...state, phrases: [text, ...state.phrases] }).then(render);
  });

  $('restore-defaults').addEventListener('click', () => {
    const merged = [...state.phrases];
    for (const phrase of P.DEFAULT_PHRASES) {
      if (!merged.includes(phrase)) merged.push(phrase);
    }
    showError('');
    saveState({ ...state, phrases: merged }).then(render);
  });

  loadState().then(render);
})();
