(function (root) {
  'use strict';

  const DAY_MS = 86400 * 1000;
  const LOG_RETENTION_DAYS = 90;
  const USERNAME_RE = /^[a-z0-9._]{1,30}$/;
  const LINK_OR_MENTION_RE = /https?:\/\/|www\.|@\w/i;
  const POST_ID_RE = /^[A-Za-z0-9_-]{5,40}$/;

  function getDefaults() {
    const mod = root.SHCPhrases || {};
    return {
      phrases: Array.isArray(mod.DEFAULT_PHRASES) ? mod.DEFAULT_PHRASES : [],
      ownUsername: typeof mod.OWN_USERNAME === 'string' ? mod.OWN_USERNAME : 'sunsethunters.club',
      cooldownDays: typeof mod.COOLDOWN_DAYS === 'number' ? mod.COOLDOWN_DAYS : 30,
      dailyGoal: typeof mod.DAILY_GOAL === 'number' ? mod.DAILY_GOAL : 10,
    };
  }

  function createDefaultState(defaultPhrases) {
    const defaults = getDefaults();
    const list = Array.isArray(defaultPhrases) ? defaultPhrases : defaults.phrases;
    return {
      phrases: [...list],
      phraseStats: {},
      authors: {},
      sentLog: [],
      repliedPosts: {},
      hideReplied: true,
      recentOnly: true,
      autoSend: true,
      dailyGoal: defaults.dailyGoal,
    };
  }

  function normalizeState(raw, defaultPhrases) {
    const defaults = getDefaults();
    const base = createDefaultState(defaultPhrases);
    if (!raw || typeof raw !== 'object') return base;

    const phrases = Array.isArray(raw.phrases)
      ? raw.phrases.map((p) => (typeof p === 'string' ? p.trim() : '')).filter(Boolean)
      : base.phrases;
    const uniquePhrases = [...new Set(phrases)];

    const phraseStats = {};
    if (raw.phraseStats && typeof raw.phraseStats === 'object') {
      for (const [key, val] of Object.entries(raw.phraseStats)) {
        if (!val || typeof val !== 'object') continue;
        phraseStats[key] = {
          uses: Number.isFinite(val.uses) && val.uses >= 0 ? Math.floor(val.uses) : 0,
          lastUsedAt: Number.isFinite(val.lastUsedAt) && val.lastUsedAt >= 0 ? val.lastUsedAt : 0,
        };
      }
    }

    const authors = {};
    if (raw.authors && typeof raw.authors === 'object') {
      for (const [key, val] of Object.entries(raw.authors)) {
        const username = normalizeUsername(key);
        if (!username || !val || typeof val !== 'object') continue;
        const lastAt = Number.isFinite(val.lastAt) && val.lastAt >= 0 ? val.lastAt : 0;
        const used = Array.isArray(val.phrases)
          ? [...new Set(val.phrases.filter((p) => typeof p === 'string' && p.trim()))]
          : [];
        authors[username] = { lastAt, phrases: used };
      }
    }

    const sentLog = Array.isArray(raw.sentLog)
      ? raw.sentLog
          .filter(
            (entry) =>
              entry &&
              typeof entry === 'object' &&
              typeof entry.author === 'string' &&
              typeof entry.text === 'string' &&
              Number.isFinite(entry.at),
          )
          .map((entry) => ({
            author: normalizeUsername(entry.author) || entry.author,
            text: entry.text,
            at: entry.at,
            day: typeof entry.day === 'string' ? entry.day : localDay(new Date(entry.at)),
          }))
      : [];

    const repliedPosts = {};
    if (raw.repliedPosts && typeof raw.repliedPosts === 'object') {
      for (const [key, at] of Object.entries(raw.repliedPosts)) {
        if (POST_ID_RE.test(key) && Number.isFinite(at) && at >= 0) repliedPosts[key] = at;
      }
    }
    const hideReplied = typeof raw.hideReplied === 'boolean' ? raw.hideReplied : true;
    const recentOnly = typeof raw.recentOnly === 'boolean' ? raw.recentOnly : true;
    const autoSend = typeof raw.autoSend === 'boolean' ? raw.autoSend : true;

    const dailyGoal =
      Number.isInteger(raw.dailyGoal) && raw.dailyGoal >= 1 && raw.dailyGoal <= 100
        ? raw.dailyGoal
        : defaults.dailyGoal;

    return {
      phrases: uniquePhrases,
      phraseStats,
      authors,
      sentLog,
      repliedPosts,
      hideReplied,
      recentOnly,
      autoSend,
      dailyGoal,
    };
  }

  function localDay(date = new Date()) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function normalizeUsername(raw) {
    if (typeof raw !== 'string') return null;
    const cleaned = raw.trim().replace(/^@+/, '').toLowerCase();
    return USERNAME_RE.test(cleaned) ? cleaned : null;
  }

  function extractAuthorFromPlaceholder(text) {
    if (typeof text !== 'string') return null;
    const m = text.match(/(?:reply to|адказаць|ответить|odpowiedz)\s+@?([a-z0-9._]{1,30})/i);
    if (!m) return null;
    return normalizeUsername(m[1].replace(/\.+$/, ''));
  }

  function extractAuthorFromHref(href) {
    if (typeof href !== 'string') return null;
    let path = href;
    try {
      if (/^https?:\/\//i.test(href)) {
        path = new URL(href).pathname;
      }
    } catch {
      return null;
    }
    const m = path.match(/^\/@([a-z0-9._]{1,30})(?:\/|$|\?)/i);
    return m ? normalizeUsername(m[1]) : null;
  }

  function extractPostFromHref(href) {
    if (typeof href !== 'string') return null;
    let path = href;
    try {
      if (/^https?:\/\//i.test(href)) path = new URL(href).pathname;
    } catch {
      return null;
    }
    const m = path.match(/^\/@([a-z0-9._]{1,30})\/post\/([A-Za-z0-9_-]+)(?:\/|$|\?)/i);
    if (!m || !POST_ID_RE.test(m[2])) return null;
    const author = normalizeUsername(m[1]);
    return author ? { author, postId: m[2] } : null;
  }

  function isCustomFeedPath(pathname) {
    return typeof pathname === 'string' && /^\/custom_feed\/[^/]+\/?$/.test(pathname);
  }

  // True only when the post time is known and older than maxAgeMs; unknown times stay visible.
  function isOlderThan(datetime, maxAgeMs = DAY_MS, nowMs = Date.now()) {
    if (typeof datetime !== 'string' || !datetime) return false;
    const at = Date.parse(datetime);
    if (!Number.isFinite(at)) return false;
    return nowMs - at > maxAgeMs;
  }

  function isPostReplied(state, postId) {
    if (typeof postId !== 'string' || !postId) return false;
    return Boolean(state?.repliedPosts && Object.prototype.hasOwnProperty.call(state.repliedPosts, postId));
  }

  function authorCooldownInfo(state, rawUsername, nowMs = Date.now(), options = {}) {
    const defaults = getDefaults();
    const ownUsername = normalizeUsername(options.ownUsername || defaults.ownUsername);
    const cooldownDays =
      typeof options.cooldownDays === 'number' ? options.cooldownDays : defaults.cooldownDays;
    const username = normalizeUsername(rawUsername);

    if (!username) {
      return {
        username: null,
        isOwn: false,
        onCooldown: false,
        daysAgo: 0,
        daysLeft: 0,
        lastPhrase: null,
      };
    }

    if (ownUsername && username === ownUsername) {
      return {
        username,
        isOwn: true,
        onCooldown: false,
        daysAgo: 0,
        daysLeft: 0,
        lastPhrase: null,
      };
    }

    const record = state?.authors?.[username];
    if (!record || !record.lastAt) {
      return {
        username,
        isOwn: false,
        onCooldown: false,
        daysAgo: 0,
        daysLeft: 0,
        lastPhrase: null,
      };
    }

    const elapsedMs = Math.max(0, nowMs - record.lastAt);
    const windowMs = cooldownDays * DAY_MS;
    const onCooldown = elapsedMs < windowMs;
    const daysAgo = Math.floor(elapsedMs / DAY_MS);
    const daysLeft = onCooldown ? Math.ceil((windowMs - elapsedMs) / DAY_MS) : 0;
    const lastPhrase =
      Array.isArray(record.phrases) && record.phrases.length
        ? record.phrases[record.phrases.length - 1]
        : null;

    return {
      username,
      isOwn: false,
      onCooldown,
      daysAgo,
      daysLeft,
      lastPhrase,
    };
  }

  function pickSuggestions(state, rawUsername, opts = {}) {
    const count = Number.isInteger(opts.count) && opts.count > 0 ? opts.count : 4;
    const exclude = opts.exclude instanceof Set ? opts.exclude : new Set(opts.exclude || []);
    const username = normalizeUsername(rawUsername);
    const seen = new Set();
    const list = [];

    for (const item of state?.phrases || []) {
      if (typeof item !== 'string') continue;
      const text = item.trim();
      if (!text || seen.has(text)) continue;
      seen.add(text);
      list.push(text);
    }

    if (!list.length) return [];

    const givenToAuthor = new Set(
      username && state?.authors?.[username]?.phrases ? state.authors[username].phrases : [],
    );
    const stats = state?.phraseStats || {};

    const ranked = list
      .map((text, index) => {
        const st = stats[text] || { uses: 0, lastUsedAt: 0 };
        return {
          text,
          index,
          given: givenToAuthor.has(text) ? 1 : 0,
          lastUsedAt: Number.isFinite(st.lastUsedAt) ? st.lastUsedAt : 0,
          uses: Number.isFinite(st.uses) ? st.uses : 0,
        };
      })
      .sort((a, b) => {
        if (a.given !== b.given) return a.given - b.given;
        if (a.lastUsedAt !== b.lastUsedAt) return a.lastUsedAt - b.lastUsedAt;
        if (a.uses !== b.uses) return a.uses - b.uses;
        return a.index - b.index;
      })
      .map((item) => item.text);

    // Rotate within the not-yet-given group so neighbouring feed cards show different phrases.
    const offset = Number.isInteger(opts.offset) && opts.offset > 0 ? opts.offset : 0;
    const fresh = ranked.filter((text) => !exclude.has(text));
    const freshNew = fresh.filter((text) => !givenToAuthor.has(text));
    const freshGiven = fresh.filter((text) => givenToAuthor.has(text));
    const shift = freshNew.length ? offset % freshNew.length : 0;
    const rotated = [...freshNew.slice(shift), ...freshNew.slice(0, shift), ...freshGiven];
    const chosen = rotated.slice(0, count);

    if (chosen.length < Math.min(count, ranked.length)) {
      for (const text of ranked) {
        if (chosen.length >= Math.min(count, ranked.length)) break;
        if (!chosen.includes(text)) chosen.push(text);
      }
    }

    return chosen;
  }

  function recordSent(state, { author, text, postId = null, nowMs = Date.now() }) {
    const cleanText = typeof text === 'string' ? text.trim() : '';
    const cleanAuthor = normalizeUsername(author);
    const current = normalizeState(state);
    if (!cleanText || !cleanAuthor) return current;

    const prevStat = current.phraseStats[cleanText] || { uses: 0, lastUsedAt: 0 };
    const phraseStats = {
      ...current.phraseStats,
      [cleanText]: {
        uses: prevStat.uses + 1,
        lastUsedAt: nowMs,
      },
    };

    const prevAuthor = current.authors[cleanAuthor] || { lastAt: 0, phrases: [] };
    const authorPhrases = prevAuthor.phrases.includes(cleanText)
      ? [...prevAuthor.phrases.filter((p) => p !== cleanText), cleanText]
      : [...prevAuthor.phrases, cleanText];

    const authors = {
      ...current.authors,
      [cleanAuthor]: {
        lastAt: nowMs,
        phrases: authorPhrases,
      },
    };

    const cutoffMs = nowMs - LOG_RETENTION_DAYS * DAY_MS;
    const repliedPosts = {};
    for (const [key, at] of Object.entries(current.repliedPosts || {})) {
      if (at >= cutoffMs) repliedPosts[key] = at;
    }
    if (typeof postId === 'string' && POST_ID_RE.test(postId)) repliedPosts[postId] = nowMs;

    const sentLog = [
      ...current.sentLog.filter((entry) => entry.at >= cutoffMs),
      {
        author: cleanAuthor,
        text: cleanText,
        at: nowMs,
        day: localDay(new Date(nowMs)),
      },
    ];

    return {
      ...current,
      phraseStats,
      authors,
      sentLog,
      repliedPosts,
    };
  }

  function todayCount(state, now = new Date()) {
    const today = localDay(now);
    const log = Array.isArray(state?.sentLog) ? state.sentLog : [];
    return log.filter((entry) => entry && entry.day === today).length;
  }

  function isValidPhrase(text) {
    if (typeof text !== 'string') return false;
    const trimmed = text.trim();
    const len = [...trimmed].length;
    if (len < 1 || len > 480) return false;
    if (LINK_OR_MENTION_RE.test(trimmed)) return false;
    return true;
  }

  const api = {
    DAY_MS,
    LOG_RETENTION_DAYS,
    createDefaultState,
    normalizeState,
    localDay,
    normalizeUsername,
    extractAuthorFromPlaceholder,
    extractAuthorFromHref,
    extractPostFromHref,
    isPostReplied,
    isCustomFeedPath,
    isOlderThan,
    authorCooldownInfo,
    pickSuggestions,
    recordSent,
    todayCount,
    isValidPhrase,
  };

  root.SHCLogic = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
