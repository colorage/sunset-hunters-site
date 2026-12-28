// Rules of the author collector: who is counted, who is hidden, when to stop scrolling. No DOM here.
(function (root) {
  'use strict';

  const DAY_MS = 86400 * 1000;
  const STORAGE_KEY = 'shc_collect_state';
  const MIN_POSTS = 3; // Same as MIN_SUNSET_POSTS in admin/collab/creators.mjs.
  const WINDOW_DAYS = 30;
  const DAILY_STEPS = 300;
  const MAX_IDLE_STEPS = 5;
  const DAILY_CHECKS = 50;
  const MAX_CHECK_SCROLLS = 25;
  const MAX_UNCLEAR = 3; // Unclear checks in a row before the run stops.
  const HIDDEN_RUN = 20;
  // Auto-scroll settings: [smallest, largest, default].
  const AUTO = { minutes: [1, 60, 5], interval: [2, 60, 4], random: [0, 30, 2], batch: [1, 50, 10] };
  const STATUSES = ['in', 'queued', 'no', 'low'];
  const USERNAME_RE = /^[a-z0-9._]{1,30}$/;
  const TOPIC_RE = /sunset|sundown|golden ?hour|\bsk(y|ies)\b|dusk|twilight|landscape|захад|закат|zach[oó]d/i;
  const TAG_RE = /#sunset(?![\p{L}\p{N}_])/iu;

  const day = (now) => {
    const d = new Date(now);
    const two = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
  };

  function autoSettings(raw) {
    return Object.fromEntries(
      Object.entries(AUTO).map(([key, [min, max, initial]]) => {
        const n = Math.round(Number(raw?.[key] ?? initial));
        return [key, Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : initial];
      }),
    );
  }
  // The pause before the next screen: the interval plus 0 to `random` seconds.
  const pauseMs = ({ interval, random }, roll = Math.random()) => Math.round((interval + random * roll) * 1000);

  function normalize(raw, now = Date.now()) {
    const state = { enabled: false, autoCheck: raw?.autoCheck !== false, paused: '', checkNote: '', hideSeen: false, auto: autoSettings(raw?.auto), authors: {}, steps: { day: day(now), n: 0 }, checks: { day: day(now), n: 0 }, syncedAt: 0 };
    if (!raw || typeof raw !== 'object') return state;
    state.enabled = raw.enabled === true;
    state.hideSeen = raw.hideSeen === true;
    for (const key of ['paused', 'checkNote']) if (typeof raw[key] === 'string') state[key] = raw[key];
    if (Number.isFinite(raw.syncedAt)) state.syncedAt = raw.syncedAt;
    if (raw.steps?.day === state.steps.day && Number.isInteger(raw.steps.n)) state.steps.n = raw.steps.n;
    if (raw.checks?.day === state.checks.day && Number.isInteger(raw.checks.n)) state.checks.n = raw.checks.n;
    for (const [name, value] of Object.entries(raw.authors ?? {})) {
      if (!USERNAME_RE.test(name) || !value) continue;
      const posts = {};
      for (const [id, at] of Object.entries(value.posts ?? {})) if (inWindow(at, now)) posts[id] = at;
      let status = STATUSES.includes(value.status) ? value.status : null;
      const at = Number.isFinite(value.at) ? value.at : 0;
      if (status === 'low' && now - at > WINDOW_DAYS * DAY_MS) status = null;
      const asked = !status && Number.isFinite(value.asked);
      const tried = triedLately(value, WINDOW_DAYS, now);
      if (!status && !asked && !tried && !Object.keys(posts).length) continue;
      state.authors[name] = { posts, status, at };
      if (asked) state.authors[name].asked = value.asked;
      if (tried) state.authors[name].tried = value.tried;
      // Sunset photos without the tag, found by the model.
      const plain = Object.keys(value.plain ?? {}).filter((id) => posts[id]);
      if (plain.length) state.authors[name].plain = Object.fromEntries(plain.map((id) => [id, true]));
      // Photo addresses are only needed until the person decides.
      const photos = Object.entries(value.photos ?? {}).filter(([id, src]) => posts[id] && /^https:/.test(src)).slice(-4);
      if (!status && photos.length) state.authors[name].photos = Object.fromEntries(photos);
    }
    return state;
  }

  function inWindow(at, now) {
    return Number.isFinite(at) && at <= now + DAY_MS && now - at <= WINDOW_DAYS * DAY_MS;
  }

  const count = (state, name) => Object.keys(state.authors[name]?.posts ?? {}).length;

  // 'in' | 'queued' | 'no' | 'low' after a decision, otherwise 'ready' or 'few'.
  function stage(state, name) {
    return state.authors[name]?.status ?? (count(state, name) >= MIN_POSTS ? 'ready' : 'few');
  }

  // Counts each post once. Returns the same object when nothing is new.
  function addPosts(state, found, now = Date.now()) {
    let authors = null;
    for (const { author, postId, at, src, tag } of found) {
      if (!USERNAME_RE.test(author) || !postId || !inWindow(at, now)) continue;
      const known = (authors ?? state.authors)[author];
      if (known?.posts[postId]) continue;
      authors ??= { ...state.authors };
      authors[author] = { status: null, at: 0, ...known, posts: { ...known?.posts, [postId]: at } };
      if (tag === false) authors[author].plain = { ...known?.plain, [postId]: true };
      if (src) authors[author].photos = { ...known?.photos, [postId]: src };
    }
    return authors ? { ...state, authors } : state;
  }

  function setStatus(state, name, status, now = Date.now()) {
    const author = { posts: {}, ...state.authors[name], status, at: now };
    if (!status) delete author.tried; // Taken back: may be checked again.
    return { ...state, authors: { ...state.authors, [name]: author } };
  }

  const triedLately = (author, days, now) => now - (author?.tried ?? 0) < days * DAY_MS;

  // The person liked or complimented someone: check them, unless that was already done.
  function ask(state, name, now = Date.now()) {
    const known = state.authors[name];
    if (!USERNAME_RE.test(name) || known?.asked || stage(state, name) !== 'few') return state;
    if (triedLately(known, WINDOW_DAYS, now)) return state;
    return { ...state, authors: { ...state.authors, [name]: { posts: {}, status: null, at: 0, ...known, asked: now } } };
  }

  // Authors to check one by one: asked for first, then those closest to the threshold.
  function checkQueue(state, now = Date.now()) {
    const newest = (name) => Math.max(0, ...Object.values(state.authors[name].posts));
    const asked = (name) => (state.authors[name].asked ? 1 : 0);
    return Object.keys(state.authors)
      .filter((name) => stage(state, name) === 'few' && (count(state, name) > 0 || asked(name)))
      .filter((name) => !triedLately(state.authors[name], 1, now)) // An unclear check may be repeated the next day.
      .sort((a, b) => asked(b) - asked(a) || count(state, b) - count(state, a) || newest(b) - newest(a));
  }

  // Judges a profile. `dates` are its photo and video posts from the top. Returns null to keep looking.
  function checkResult(state, name, { dates, quiet, scrolls, waited, hidden, failed, profile }, now = Date.now()) {
    if (count(state, name) >= MIN_POSTS) return 'ready';
    const old = (at) => now - at > WINDOW_DAYS * DAY_MS;
    const none = !dates.length && waited > 15000;
    if (none && !profile) return 'unclear';
    // Pinned posts come first and may be old, so the last two decide.
    const reachedOld = dates.length >= 4 && dates.slice(-2).every(old);
    const ended = quiet >= 4;
    if (!none && !reachedOld && !ended && scrolls < MAX_CHECK_SCROLLS) return null;
    // A background tab may not load the rest of the profile.
    if (failed || (ended && hidden && !reachedOld)) return 'unclear';
    return 'low';
  }

  function finishCheck(state, name, result, now = Date.now()) {
    const today = day(now);
    const checks = { day: today, n: (state.checks.day === today ? state.checks.n : 0) + 1 };
    // A decision made meanwhile in another tab stays.
    const next = result === 'low' && !state.authors[name]?.status ? setStatus(state, name, 'low', now) : state;
    if (!next.authors[name]) return { ...next, checks };
    const author = { ...next.authors[name], tried: now };
    if (result !== 'unclear') delete author.asked;
    return { ...next, checks, authors: { ...next.authors, [name]: author } };
  }

  // After reading the table: everyone in it is 'in', and people deleted from it may appear again.
  function applyTable(state, handles, now = Date.now()) {
    const table = new Set(handles);
    const authors = {};
    for (const [name, value] of Object.entries(state.authors)) {
      authors[name] = value.status === 'in' && !table.has(name) ? { ...value, status: null } : value;
    }
    for (const name of table) {
      if (USERNAME_RE.test(name)) authors[name] = { posts: {}, at: now, ...authors[name], status: 'in' };
    }
    return { ...state, authors, syncedAt: now };
  }

  const queued = (state) => Object.keys(state.authors).filter((name) => state.authors[name].status === 'queued');

  function tableRow(state, name, now = Date.now()) {
    const newest = Object.entries(state.authors[name].posts).sort((a, b) => b[1] - a[1])[0];
    const n = count(state, name);
    return {
      list: 'sunset',
      platform: 'threads',
      handle: name,
      url: `https://www.threads.com/@${name}`,
      example_url: newest ? `https://www.threads.com/@${name}/post/${newest[0]}` : null,
      sunset_posts: n,
      checked_at: day(now),
      status: 'new',
      note: `Плагін: не менш за ${n} фота з захадам за 30 дзён, з іх з #sunset ${n - Object.keys(state.authors[name].plain ?? {}).length}.`,
    };
  }

  // Collecting works on Threads searches about sunsets and skies. `author` is set when one person is being checked.
  function searchPage(location) {
    if (!/^\/search\/?$/.test(location.pathname)) return null;
    const query = new URLSearchParams(location.search);
    if (!TOPIC_RE.test(query.get('q') ?? '')) return null;
    const author = (query.get('from_author') ?? '').toLowerCase();
    return { author: USERNAME_RE.test(author) ? author : null };
  }
  const checkUrl = (name) => `https://www.threads.com/@${name}/media`;

  // Whether to hide a post when «Хаваць прагледжаных» is on. `fresh` means it was first counted on this page view.
  function hides(state, { author, counts, fresh, own, checking }) {
    if (own) return true;
    const s = stage(state, author);
    if (STATUSES.includes(s)) return true;
    if (!counts) return true;
    return s === 'few' && !fresh && !checking;
  }

  // Why auto-scroll must stop now, or null.
  function stopReason({ steps, idle, timeUp, tabHidden, dialog, cards, onSearch }) {
    if (!onSearch) return 'Старонка змянілася';
    if (tabHidden) return 'Укладка схаваная';
    if (dialog) return 'Threads паказаў акно — праверце, ці няма папярэджання';
    if (!cards) return 'Допісаў не відаць — праверце, ці няма папярэджання';
    if (timeUp) return 'Час скончыўся';
    if (steps >= DAILY_STEPS) return `Дзённы ліміт: ${DAILY_STEPS} экранаў`;
    if (idle >= MAX_IDLE_STEPS) return 'Новых допісаў больш няма';
    return null;
  }

  function addStep(state, now = Date.now()) {
    const today = day(now);
    return { ...state, steps: { day: today, n: (state.steps.day === today ? state.steps.n : 0) + 1 } };
  }

  const api = {
    STORAGE_KEY,
    MIN_POSTS,
    DAILY_STEPS,
    DAILY_CHECKS,
    MAX_UNCLEAR,
    HIDDEN_RUN,
    AUTO,
    autoSettings,
    pauseMs,
    normalize,
    count,
    stage,
    addPosts,
    setStatus,
    ask,
    checkQueue,
    checkResult,
    finishCheck,
    applyTable,
    queued,
    tableRow,
    searchPage,
    checkUrl,
    inWindow,
    hides,
    stopReason,
    addStep,
    hasTag: (text) => TAG_RE.test(text ?? ''),
  };

  // Shared storage: changes run one after another, each on the latest saved state.
  let chain = Promise.resolve();
  api.read = async () => normalize((await chrome.storage.local.get(STORAGE_KEY))[STORAGE_KEY]);
  api.update = (change) => {
    const run = chain.then(async () => {
      const before = await api.read();
      const after = change(before);
      if (after !== before) await chrome.storage.local.set({ [STORAGE_KEY]: after });
      return after;
    });
    chain = run.catch(() => {});
    return run;
  };

  root.SHCCollect = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
