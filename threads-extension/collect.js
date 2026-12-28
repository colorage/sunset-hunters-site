// Author collector on Threads: counts photos with #sunset or with a sunset on them and labels people already looked at.
// Everyone stays in the feed unless «Хаваць прагледжаных» is on.
// It only reads what the page shows. Auto-scroll runs solely after a click on «Аўтагартанне».
(function () {
  'use strict';

  const C = globalThis.SHCCollect;
  const L = globalThis.SHCLogic;
  const P = globalThis.SHCPhrases;
  const NOTE = { in: 'у табліцы', queued: 'у чарзе', no: 'не падыходзіць', low: 'мала здымкаў' };

  let state = C.normalize(null);
  let page = null;
  let pageUrl = '';
  let timer = null;
  let panel = null;
  let auto = null;
  let message = '';
  let checking = false;
  let saving = Promise.resolve();
  const verdicts = new Map(); // Post id: 'sunset', 'other' or 'failed', as the local model sees its photos.
  const scoring = new Set();
  let hiddenRun = 0;
  const fresh = new Set(); // Posts first counted on this page view stay visible.
  const seen = new Set();

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  }
  function button(text, title, click, cls = '') {
    const b = el('button', `shc-chip shc-chip-sm ${cls}`, text);
    b.type = 'button';
    b.title = title;
    b.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      click();
    });
    return b;
  }

  function cardOf(time) {
    const pagelet = time.closest('[data-pagelet^="threads_search_results"], [data-pagelet^="threads_profile_posts_timeline"]');
    if (pagelet) return pagelet;
    let node = time;
    while (node.parentElement && node.parentElement !== document.body && postIds(node.parentElement).size <= 1) {
      node = node.parentElement;
    }
    return node;
  }
  function postIds(node) {
    const ids = new Set();
    for (const a of node.querySelectorAll('a[href*="/post/"]')) {
      const post = L.extractPostFromHref(a.getAttribute('href'));
      if (post) ids.add(post.postId);
    }
    return ids;
  }
  function tagged(card) {
    for (const span of card.querySelectorAll('span[dir="auto"]')) if (C.hasTag(span.textContent)) return true;
    // A Threads topic is a link to its tag search and has no # in the text.
    for (const a of card.querySelectorAll('a[href*="/search?"]')) {
      const q = new URL(a.getAttribute('href'), location.origin).searchParams.get('q') ?? '';
      if (/^#?sunset$/i.test(q)) return true;
    }
    return false;
  }
  function readCards() {
    const cards = new Map();
    for (const time of document.querySelectorAll('time[datetime]')) {
      const link = time.closest('a[href*="/post/"]');
      const post = link && L.extractPostFromHref(link.getAttribute('href'));
      if (!post) continue;
      const card = cardOf(time);
      if (cards.has(card)) continue; // The first date belongs to the post itself, later ones to a quote.
      const at = Date.parse(time.getAttribute('datetime'));
      // Photos sit in <picture>; avatars and video covers don't.
      const srcs = [...card.querySelectorAll('picture img')].slice(0, 3).map((i) => i.currentSrc || i.src);
      const picture = srcs.length > 0 && postIds(card).size === 1;
      const tag = picture && tagged(card);
      const photo = tag || (picture && verdicts.get(post.postId) === 'sunset');
      cards.set(card, { card, author: post.author, postId: post.postId, at, picture, tag, photo, srcs, src: srcs[0] });
    }
    return [...cards.values()];
  }

  // Asks the model about photos without the tag; the result arrives with a later scan.
  async function score(item) {
    scoring.add(item.postId);
    const reply = await send({ type: 'score', srcs: item.srcs });
    verdicts.set(item.postId, typeof reply?.sunset === 'boolean' ? (reply.sunset ? 'sunset' : 'other') : 'failed');
    scoring.delete(item.postId);
    schedule();
  }
  function countPhotos(items) {
    for (const i of items) {
      if (!i.picture || i.photo || verdicts.has(i.postId) || scoring.has(i.postId) || !C.inWindow(i.at, Date.now())) continue;
      if (i.author === P.OWN_USERNAME || C.stage(state, i.author) !== 'few') continue;
      score(i);
    }
    const found = items.filter((i) => i.photo && i.author !== P.OWN_USERNAME);
    const added = C.addPosts(state, found);
    if (added === state) return;
    for (const i of found) if (!state.authors[i.author]?.posts[i.postId]) fresh.add(i.postId);
    state = added;
    saving = C.update((s) => C.addPosts(s, found));
  }

  function decide(author, status) {
    state = C.setStatus(state, author, status);
    C.update((s) => C.setStatus(s, author, status));
    render();
  }

  function drawStrip(item) {
    const stage = C.stage(state, item.author);
    const n = C.count(state, item.author);
    const known = state.authors[item.author];
    const key = [item.author, stage, n, !!known?.asked, !!known?.tried].join('|');
    let strip = item.card.querySelector('[data-shc-collect-strip]');
    if (strip?.dataset.key === key) return;
    strip?.remove();
    if (item.author === P.OWN_USERNAME) return;
    strip = el('div', 'shc-strip shc-collect-strip');
    strip.dataset.shcCollectStrip = 'true';
    strip.dataset.key = key;
    const ready = stage === 'ready';
    strip.append(el('span', `shc-pill ${ready ? 'shc-pill-ready' : 'shc-pill-author'}`, `Захадаў: ${n}${ready ? '+' : ` / ${C.MIN_POSTS}`}`));
    if (NOTE[stage]) {
      strip.append(el('span', 'shc-empty', NOTE[stage]));
      if (stage !== 'in') strip.append(button('Вярнуць', `Зняць пазнаку з @${item.author}`, () => decide(item.author, null)));
    } else {
      if (ready) strip.append(button('У табліцу', `Дадаць @${item.author} у калабарацыі`, () => decide(item.author, 'queued'), 'shc-chip-active'));
      else {
        const author = state.authors[item.author];
        if (author?.asked) strip.append(el('span', 'shc-empty', 'чакае праверкі'));
        else if (author?.tried) strip.append(el('span', 'shc-empty', 'правераны, няясна'));
        else strip.append(button('Праверыць', `Палічыць захады ў профілі @${item.author} у асобнай укладцы`, () => {
          state = C.ask(state, item.author);
          C.update((s) => C.ask(s, item.author)).then(() => send({ type: 'check-start', batch: 0 }));
          render();
        }));
        strip.append(button('Мала', 'Пазначыць на 30 дзён', () => decide(item.author, 'low')));
      }
      strip.append(button('Не падыходзіць', `Пазначыць, што @${item.author} не падыходзіць`, () => decide(item.author, 'no')));
    }
    item.card.append(strip);
  }

  // Marks: 'hide' removes the post, 'hold' only dims it. Dimmed posts keep the page tall, so Threads
  // doesn't keep loading by itself when nearly everyone is already known.
  function mark(card, value) {
    if ((card.dataset.shcCollect ?? '') === value) return;
    if (value) card.dataset.shcCollect = value;
    else delete card.dataset.shcCollect;
  }

  function render(items = page ? readCards() : []) {
    let shown = 0;
    let held = 0;
    for (const item of items) {
      const hide =
        state.hideSeen &&
        C.hides(state, {
          author: item.author,
          counts: item.photo && !!state.authors[item.author]?.posts[item.postId],
          fresh: fresh.has(item.postId),
          own: item.author === P.OWN_USERNAME,
          checking: page.author === item.author,
        });
      if (!hide) {
        if (item.card.dataset.shcCollect === 'hide') hiddenRun = Math.max(0, hiddenRun - 1);
        mark(item.card, '');
        shown += 1;
        if (!seen.has(item.postId)) hiddenRun = 0;
      } else if (item.card.dataset.shcCollect !== 'hide') {
        if (seen.has(item.postId) && item.card.dataset.shcCollect !== 'hold') mark(item.card, 'hide'); // Just decided.
        else if (hiddenRun < C.HIDDEN_RUN) {
          hiddenRun += 1;
          mark(item.card, 'hide');
        } else {
          mark(item.card, 'hold');
          held += 1;
        }
      }
      seen.add(item.postId);
      drawStrip(item);
    }
    drawPanel(shown, held);
  }

  function more() {
    for (const card of document.querySelectorAll('[data-shc-collect="hold"]')) mark(card, 'hide');
    hiddenRun = 0;
    render();
  }

  function drawPanel(shown, held) {
    if (!panel) {
      panel = el('div', 'shc-panel');
      panel.setAttribute('role', 'region');
      panel.setAttribute('aria-label', 'Збор аўтараў');
      const rows = ['shc-title', '', 'shc-chips', 'shc-auto', 'shc-empty'].map((cls) => el('div', cls));
      rows[0].textContent = '🌅 Збор аўтараў';
      rows[3].append(...autoInputs());
      panel.append(...rows);
    }
    if (!panel.isConnected) document.body.append(panel);
    const names = Object.keys(state.authors);
    const total = (s) => names.filter((n) => C.stage(state, n) === s).length;
    const toCheck = C.checkQueue(state).length;
    const line = page.author
      ? `@${page.author}: ${C.count(state, page.author)} фота з захадам за 30 дзён`
      : `На старонцы ${shown} · на праверку ${toCheck} · гатовых ${total('ready')} · у чарзе ${total('queued')}`;
    const note = message || state.paused || state.checkNote || (held ? 'Далей пакуль толькі знаёмыя аўтары' : '');
    const left = auto ? ` · ${Math.max(1, Math.ceil((auto.endsAt - Date.now()) / 60000))} хв` : '';
    const key = [line, note, held > 0, !!auto, left, state.hideSeen, state.steps.n, toCheck].join('|');
    if (panel.dataset.key === key) return;
    panel.dataset.key = key;
    const [, info, row, settings, noteBox] = panel.children;
    row.replaceChildren();
    info.textContent = line;
    settings.hidden = !!auto;
    noteBox.textContent = note;
    if (!auto && toCheck) {
      const title = `Адкрые профілі па чарзе ў асобнай укладцы; сёння ${state.checks.n} з ${C.DAILY_CHECKS}`;
      row.append(button(`▶ Праверыць аўтараў (${Math.min(toCheck, state.auto.batch)})`, title, () => {
        message = '';
        send({ type: 'check-start', batch: state.auto.batch });
      }, 'shc-chip-active'));
    }
    if (held && !auto) row.append(button('Далей', 'Схаваць знаёмых і загрузіць яшчэ', more, 'shc-chip-active'));
    row.append(
      auto
        ? button(`■ Стоп${left}`, 'Спыніць гартанне', () => stopAuto('Спынена'))
        : button('▶ Аўтагартанне', `Спыніцца само; сёння ${state.steps.n} з ${C.DAILY_STEPS} экранаў`, startAuto),
      button(state.hideSeen ? 'Паказаць усіх' : 'Хаваць прагледжаных', '', () => {
        state = { ...state, hideSeen: !state.hideSeen };
        const { hideSeen } = state;
        C.update((s) => ({ ...s, hideSeen }));
        hiddenRun = 0;
        render();
      }),
    );
  }

  // --- auto-scroll
  function autoInputs() {
    const fields = { minutes: 'Час, хв', interval: 'Паўза, с', random: 'Рандом, да +с', batch: 'Аўтараў' };
    return Object.entries(fields).map(([name, label]) => {
      const box = el('label', '', label);
      const input = el('input');
      input.type = 'number';
      [input.min, input.max] = C.AUTO[name];
      input.value = state.auto[name];
      input.addEventListener('change', () => {
        const auto = C.autoSettings({ ...state.auto, [name]: input.value === '' ? undefined : input.value });
        input.value = auto[name];
        state = { ...state, auto };
        C.update((s) => ({ ...s, auto: { ...s.auto, [name]: auto[name] } }));
        if (page) render();
      });
      // Threads has its own keyboard shortcuts.
      input.addEventListener('keydown', (e) => e.stopPropagation());
      box.append(input);
      return box;
    });
  }
  function scroller() {
    let node = document.querySelector('[data-pagelet^="threads_search_results"]');
    while ((node = node?.parentElement)) {
      if (node.scrollHeight > node.clientHeight + 50 && /auto|scroll/.test(getComputedStyle(node).overflowY)) return node;
    }
    return document.scrollingElement;
  }
  function dialogOpen() {
    return [...document.querySelectorAll('[role="dialog"], [role="alertdialog"], [role="alert"]')].some(
      (d) => d.getClientRects().length && d.textContent.trim(),
    );
  }
  function startAuto() {
    if (auto) return;
    message = '';
    auto = { idle: 0, seen: seen.size, endsAt: Date.now() + state.auto.minutes * 60000, timer: null };
    step();
  }
  function stopAuto(reason) {
    if (!auto) return;
    clearTimeout(auto.timer);
    auto = null;
    message = reason;
    if (page) render();
  }
  function step() {
    const now = auto;
    if (!now) return;
    now.idle = seen.size > now.seen ? 0 : now.idle + 1;
    now.seen = seen.size;
    const reason = C.stopReason({
      steps: C.normalize(state).steps.n,
      idle: now.idle - 1,
      timeUp: Date.now() >= now.endsAt,
      tabHidden: document.hidden,
      dialog: dialogOpen(),
      cards: document.querySelectorAll('time[datetime]').length,
      onSearch: !!C.searchPage(location),
    });
    if (reason) return stopAuto(reason);
    state = C.addStep(state);
    C.update((s) => C.addStep(s));
    more(); // Each step allows one more run of hidden posts.
    const box = scroller();
    box.scrollBy({ top: box.clientHeight * 0.8, behavior: 'smooth' });
    now.timer = setTimeout(step, Math.min(C.pauseMs(state.auto), Math.max(0, now.endsAt - Date.now())));
  }
  // --- checking authors: this part runs only in the separate tab that background.js opens
  const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
  const send = async (message) => {
    try {
      return await chrome.runtime.sendMessage(message);
    } catch {
      return null; // The extension was reloaded.
    }
  };

  function checkPanel(name) {
    const box = el('div', 'shc-panel');
    box.append(
      el('div', 'shc-title', `🌅 Праверка @${name}`),
      el('div', 'shc-empty', 'Укладка закрыецца сама, калі чарга скончыцца.'),
      button('■ Стоп', 'Спыніць праверку', () => {
        checking = false;
        send({ type: 'check-stop', reason: 'Праверка спынена' });
        box.remove();
      }),
    );
    document.body.append(box);
  }
  function checkProblem(name) {
    if (document.querySelector('a[href*="/login"]') || /^\/login/.test(location.pathname)) return 'Threads просіць увайсці ў акаўнт';
    if (dialogOpen()) return 'Threads паказаў акно — праверце, ці няма папярэджання';
    return location.pathname.toLowerCase().startsWith(`/@${name}`) ? null : 'Threads адкрыў іншую старонку';
  }
  async function check(name) {
    checking = true;
    checkPanel(name);
    const started = Date.now();
    const all = new Map();
    let quiet = 0;
    let scrolls = 0;
    let result = null;
    while (!result) {
      await sleep(1200);
      if (!checking) return;
      const problem = checkProblem(name);
      if (problem) return send({ type: 'check-stop', reason: problem });
      const items = readCards().filter((i) => i.author === name);
      const before = all.size;
      for (const i of items) all.set(i.postId, i.at);
      countPhotos(items);
      const waited = Date.now() - started;
      if (scoring.size && waited < 170000) continue; // The first use downloads the model.
      quiet = all.size > before || !all.size ? 0 : quiet + 1;
      result = C.checkResult(state, name, {
        dates: [...all.values()],
        quiet,
        scrolls,
        waited,
        hidden: document.hidden,
        failed: scoring.size > 0 || [...all.keys()].some((id) => verdicts.get(id) === 'failed'),
        profile: !!document.querySelector('[data-pagelet^="threads_profile_header"]'),
      });
      if (!result && items.length) {
        scrolls += 1;
        items.at(-1).card.scrollIntoView({ block: 'start' });
      }
    }
    await saving;
    await send({ type: 'check-done', name, result });
    await sleep(C.pauseMs(state.auto));
    if (checking) send({ type: 'check-next' });
  }

  // --- likes: the author goes to the check queue
  const LIKE_RE = /^(like|падабаецца|нравится|lubię to!?)$/i;
  document.addEventListener(
    'click',
    (e) => {
      if (!e.isTrusted || !state.enabled || !state.autoCheck || !(e.target instanceof Element)) return;
      const btn = e.target.closest('[role="button"], button');
      const label = () => btn.querySelector('svg[aria-label]')?.getAttribute('aria-label')?.trim() ?? '';
      if (!btn || !LIKE_RE.test(label())) return;
      const before = label();
      let node = btn;
      while (node && !node.querySelector('time[datetime]')) node = node.parentElement;
      const link = node?.querySelector('time[datetime]').closest('a[href*="/post/"]');
      const post = link && L.extractPostFromHref(link.getAttribute('href'));
      if (!post || post.author === P.OWN_USERNAME) return;
      // Threads changes the label once the like is set.
      setTimeout(() => {
        if (btn.isConnected && label() && label() !== before) C.update((s) => C.ask(s, post.author));
      }, 1000);
    },
    true,
  );

  // Any action of the person takes the page back.
  for (const type of ['wheel', 'touchstart', 'keydown', 'pointerdown']) {
    document.addEventListener(
      type,
      (e) => {
        if (!e.isTrusted || (type !== 'wheel' && panel?.contains(e.target))) return;
        stopAuto('Спынена: вы гартаеце самі');
      },
      { capture: true, passive: true },
    );
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopAuto('Укладка схаваная');
  });

  // --- page scan
  function leave() {
    if (!page && !panel) return;
    page = null;
    stopAuto('');
    panel?.remove();
    panel = null;
    delete document.documentElement.dataset.shcCollecting;
    for (const node of document.querySelectorAll('[data-shc-collect-strip]')) node.remove();
    for (const card of document.querySelectorAll('[data-shc-collect]')) mark(card, '');
  }
  function scan() {
    clearTimeout(timer);
    timer = null;
    if (checking) return;
    // Your own feeds are only read: no strips and no panel there.
    if (state.enabled && L.isCustomFeedPath(location.pathname)) countPhotos(readCards());
    const next = state.enabled ? C.searchPage(location) : null;
    if (!next) return leave();
    if (location.href !== pageUrl) {
      stopAuto('');
      pageUrl = location.href;
      message = '';
      hiddenRun = 0;
      fresh.clear();
      seen.clear();
    }
    page = next;
    document.documentElement.dataset.shcCollecting = 'true';
    const items = readCards();
    countPhotos(items);
    render(items);
  }
  // Not a debounce: a busy page must not postpone the scan forever.
  const schedule = () => (timer ??= setTimeout(scan, 200));

  Promise.all([C.read(), send({ type: 'check-mine' })]).then(([saved, mine]) => {
    state = saved;
    if (mine?.name) check(mine.name);
    scan();
    new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !changes[C.STORAGE_KEY]) return;
      // Reading through the queue keeps our own unsaved counts.
      C.update((s) => s).then((s) => {
        state = s;
        schedule();
      });
    });
  });
})();
