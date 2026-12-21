import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const P = require('./phrases.js');
const L = require('./logic.js');

test('default phrases include all 50 valid short compliments without links or mentions', () => {
  assert.equal(P.DEFAULT_PHRASES.length, 50);
  assert.equal(new Set(P.DEFAULT_PHRASES).size, 50);
  for (const phrase of P.DEFAULT_PHRASES) {
    assert.equal(L.isValidPhrase(phrase), true, `invalid default phrase: ${phrase}`);
  }
});

test('normalizeUsername cleans @ prefix and validates handles', () => {
  assert.equal(L.normalizeUsername(' @SunsetHunters.Club '), 'sunsethunters.club');
  assert.equal(L.normalizeUsername('theboss_heather'), 'theboss_heather');
  assert.equal(L.normalizeUsername(''), null);
  assert.equal(L.normalizeUsername('bad handle!'), null);
  assert.equal(L.normalizeUsername('a'.repeat(31)), null);
});

test('extractAuthorFromPlaceholder handles English and localized placeholders', () => {
  assert.equal(L.extractAuthorFromPlaceholder('Reply to darrincastle...'), 'darrincastle');
  assert.equal(L.extractAuthorFromPlaceholder('Reply to @theboss_heather...'), 'theboss_heather');
  assert.equal(L.extractAuthorFromPlaceholder('Адказаць skaldmatte92...'), 'skaldmatte92');
  assert.equal(L.extractAuthorFromPlaceholder('Ответить user.name_1...'), 'user.name_1');
  assert.equal(L.extractAuthorFromPlaceholder('Odpowiedz sunset_fan...'), 'sunset_fan');
  assert.equal(L.extractAuthorFromPlaceholder("What's new?"), null);
});

test('extractAuthorFromHref parses profile and post URLs', () => {
  assert.equal(L.extractAuthorFromHref('/@darrincastle'), 'darrincastle');
  assert.equal(L.extractAuthorFromHref('/@darrincastle/post/DhLyeeGnTwT'), 'darrincastle');
  assert.equal(L.extractAuthorFromHref('https://www.threads.com/@theboss_heather?hl=en'), 'theboss_heather');
  assert.equal(L.extractAuthorFromHref('/custom_feed/18136015885690146'), null);
});

test('authorCooldownInfo detects own account and 30-day cooldown boundary', () => {
  const now = Date.UTC(2026, 11, 20, 12, 0, 0);
  const state = L.normalizeState({
    authors: {
      fresh: { lastAt: now - 5 * L.DAY_MS, phrases: ['Stunning 😍'] },
      boundary: { lastAt: now - 30 * L.DAY_MS, phrases: ['Wow 🔥'] },
    },
  });

  const own = L.authorCooldownInfo(state, '@SunsetHunters.Club', now);
  assert.equal(own.isOwn, true);
  assert.equal(own.onCooldown, false);

  const fresh = L.authorCooldownInfo(state, 'fresh', now);
  assert.equal(fresh.onCooldown, true);
  assert.equal(fresh.daysAgo, 5);
  assert.equal(fresh.daysLeft, 25);
  assert.equal(fresh.lastPhrase, 'Stunning 😍');

  const boundary = L.authorCooldownInfo(state, 'boundary', now);
  assert.equal(boundary.onCooldown, false);
  assert.equal(boundary.daysLeft, 0);
});

test('pickSuggestions sorts by unseen-for-author, LRU, uses, and wraps smoothly with exclude', () => {
  const phrases = ['A', 'B', 'C', 'D', 'E'];
  const state = L.normalizeState({
    phrases,
    phraseStats: {
      A: { uses: 2, lastUsedAt: 200 },
      B: { uses: 1, lastUsedAt: 100 },
      C: { uses: 0, lastUsedAt: 0 },
      D: { uses: 1, lastUsedAt: 100 },
      E: { uses: 0, lastUsedAt: 0 },
    },
    authors: {
      alice: { lastAt: 300, phrases: ['C'] },
    },
  });

  // For alice: C was already given, so E (unused), B (100, idx 1), D (100, idx 3), A (200) come first.
  const first = L.pickSuggestions(state, 'alice', { count: 4 });
  assert.deepEqual(first, ['E', 'B', 'D', 'A']);

  // Excluding first 4 prefers C, then wraps to fill remaining 3 slots without duplicates.
  const next = L.pickSuggestions(state, 'alice', { count: 4, exclude: new Set(first) });
  assert.equal(next[0], 'C');
  assert.equal(next.length, 4);
  assert.equal(new Set(next).size, 4);
});

test('pickSuggestions offset rotates feed cards without offering phrases already given to the author', () => {
  const state = L.normalizeState({
    phrases: ['A', 'B', 'C', 'D', 'E'],
    authors: { alice: { lastAt: 300, phrases: ['A'] } },
  });

  assert.deepEqual(L.pickSuggestions(state, 'bob', { count: 3, offset: 0 }), ['A', 'B', 'C']);
  assert.deepEqual(L.pickSuggestions(state, 'bob', { count: 3, offset: 3 }), ['D', 'E', 'A']);
  assert.deepEqual(L.pickSuggestions(state, 'bob', { count: 3, offset: 5 }), ['A', 'B', 'C']);

  // Rotation skips the phrase alice already received; it only fills in last.
  assert.deepEqual(L.pickSuggestions(state, 'alice', { count: 3, offset: 2 }), ['D', 'E', 'B']);
  assert.deepEqual(L.pickSuggestions(state, 'alice', { count: 5, offset: 1 }), ['C', 'D', 'E', 'B', 'A']);
});

test('recordSent updates stats, authors, todayCount and prunes logs older than 90 days', () => {
  const now = Date.UTC(2026, 11, 20, 15, 0, 0);
  const old = now - 91 * L.DAY_MS;
  const start = L.normalizeState({
    phrases: P.DEFAULT_PHRASES,
    sentLog: [{ author: 'old_user', text: 'Wow 🔥', at: old, day: L.localDay(new Date(old)) }],
  });

  const updated = L.recordSent(start, { author: '@photographer', text: 'Stunning 😍', nowMs: now });
  assert.equal(updated.phraseStats['Stunning 😍'].uses, 1);
  assert.equal(updated.phraseStats['Stunning 😍'].lastUsedAt, now);
  assert.equal(updated.authors.photographer.lastAt, now);
  assert.deepEqual(updated.authors.photographer.phrases, ['Stunning 😍']);
  assert.equal(updated.sentLog.length, 1);
  assert.equal(L.todayCount(updated, new Date(now)), 1);
});

test('isValidPhrase rejects empty, too long, URLs, and @mentions', () => {
  assert.equal(L.isValidPhrase('Stunning 😍'), true);
  assert.equal(L.isValidPhrase(''), false);
  assert.equal(L.isValidPhrase('   '), false);
  assert.equal(L.isValidPhrase('a'.repeat(481)), false);
  assert.equal(L.isValidPhrase('Check https://sunsethunters.club'), false);
  assert.equal(L.isValidPhrase('Visit www.example.com'), false);
  assert.equal(L.isValidPhrase('Nice shot @friend'), false);
});

test('extractPostFromHref reads author and post id from permalinks', () => {
  assert.deepEqual(L.extractPostFromHref('/@theboss_heather/post/DhLx_bfIA_q'), {
    author: 'theboss_heather',
    postId: 'DhLx_bfIA_q',
  });
  assert.deepEqual(L.extractPostFromHref('https://www.threads.com/@Melissa.Bumgardner/post/DhLXTDlJDOu/media'), {
    author: 'melissa.bumgardner',
    postId: 'DhLXTDlJDOu',
  });
  assert.equal(L.extractPostFromHref('/@theboss_heather'), null);
  assert.equal(L.extractPostFromHref('/search?q=sunset'), null);
  assert.equal(L.extractPostFromHref(null), null);
});

test('recordSent remembers replied posts, prunes old ones, and normalizeState keeps hideReplied', () => {
  const now = Date.UTC(2026, 11, 20, 15, 0, 0);
  const old = now - 91 * L.DAY_MS;
  const start = L.normalizeState({
    phrases: ['Wow 🔥'],
    repliedPosts: { OldPost123: old, KeepPost45: now - L.DAY_MS, 'bad id!': now },
  });
  assert.equal(start.hideReplied, true);
  assert.equal(L.isPostReplied(start, 'bad id!'), false);

  const updated = L.recordSent(start, { author: 'nina', text: 'Wow 🔥', postId: 'DhF86gsnah8', nowMs: now });
  assert.equal(L.isPostReplied(updated, 'DhF86gsnah8'), true);
  assert.equal(L.isPostReplied(updated, 'KeepPost45'), true);
  assert.equal(L.isPostReplied(updated, 'OldPost123'), false);

  const noPost = L.recordSent(updated, { author: 'other', text: 'Wow 🔥', nowMs: now });
  assert.deepEqual(Object.keys(noPost.repliedPosts).sort(), ['DhF86gsnah8', 'KeepPost45']);

  assert.equal(L.normalizeState({ hideReplied: false }).hideReplied, false);
});

test('isOlderThan hides only posts with a known time older than 24 hours', () => {
  const now = Date.parse('2026-12-20T21:00:00.000Z');
  assert.equal(L.isOlderThan('2026-12-20T20:39:11.000Z', L.DAY_MS, now), false);
  assert.equal(L.isOlderThan('2026-12-19T21:30:00.000Z', L.DAY_MS, now), false);
  assert.equal(L.isOlderThan('2026-12-19T20:59:59.000Z', L.DAY_MS, now), true);
  assert.equal(L.isOlderThan('2026-12-18T14:19:11.000Z', L.DAY_MS, now), true);
  assert.equal(L.isOlderThan('', L.DAY_MS, now), false);
  assert.equal(L.isOlderThan('not a date', L.DAY_MS, now), false);
  assert.equal(L.isOlderThan(null, L.DAY_MS, now), false);
});

test('isCustomFeedPath matches only custom feed pages and recentOnly defaults on', () => {
  assert.equal(L.isCustomFeedPath('/custom_feed/18136015885690146'), true);
  assert.equal(L.isCustomFeedPath('/custom_feed/18136015885690146/'), true);
  assert.equal(L.isCustomFeedPath('/'), false);
  assert.equal(L.isCustomFeedPath('/@theboss_heather/post/DhLx_bfIA_q'), false);
  assert.equal(L.normalizeState({}).recentOnly, true);
  assert.equal(L.normalizeState({ recentOnly: false }).recentOnly, false);
  assert.equal(L.normalizeState({}).autoSend, true);
  assert.equal(L.normalizeState({ autoSend: false }).autoSend, false);
});
