import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { MIN_SUNSET_POSTS } from '../admin/collab/creators.mjs';

const C = createRequire(import.meta.url)('./collect-logic.js');
const DAY = 86400000;
const NOW = new Date(2026, 11, 25, 12).getTime();
const posts = (author, ...days) => days.map((d) => ({ author, postId: `post_${author}_${d}`, at: NOW - d * DAY }));
const empty = () => C.normalize(null, NOW);

test('the threshold matches the table', () => assert.equal(C.MIN_POSTS, MIN_SUNSET_POSTS));

test('each post in the last 30 days is counted once', () => {
  const one = C.addPosts(empty(), posts('sky', 1, 2, 31), NOW);
  assert.equal(C.count(one, 'sky'), 2);
  assert.equal(C.stage(one, 'sky'), 'few');
  assert.equal(C.addPosts(one, posts('sky', 1, 2), NOW), one);
  const ready = C.addPosts(one, posts('sky', 3), NOW);
  assert.equal(C.stage(ready, 'sky'), 'ready');
  assert.equal(C.count(C.normalize(ready, NOW + 29 * DAY), 'sky'), 1); // Old posts leave the count.
});

test('hidden: decided authors, counted posts and posts that do not count', () => {
  let s = C.addPosts(empty(), posts('sky', 1), NOW);
  const hides = (extra) => C.hides(s, { author: 'sky', counts: true, ...extra });
  assert.equal(hides({ fresh: true }), false);
  assert.equal(hides({ fresh: false }), true);
  assert.equal(hides({ checking: true }), false);
  assert.equal(hides({ fresh: true, counts: false }), true);
  s = C.addPosts(s, posts('sky', 2, 3), NOW);
  assert.equal(hides({}), false);
  for (const status of ['in', 'queued', 'no', 'low']) {
    s = C.setStatus(s, 'sky', status, NOW);
    assert.equal(hides({ fresh: true }), true);
  }
});

test('"few photos" expires after 30 days, a refusal does not', () => {
  const s = C.setStatus(C.setStatus(empty(), 'a', 'low', NOW), 'b', 'no', NOW);
  assert.deepEqual(Object.keys(C.normalize(s, NOW + 31 * DAY).authors), ['b']);
});

test('the table decides who is in it', () => {
  let s = C.setStatus(C.addPosts(empty(), posts('gone', 1), NOW), 'gone', 'in', NOW);
  s = C.setStatus(C.addPosts(s, posts('wait', 1, 2, 3), NOW), 'wait', 'queued', NOW);
  s = C.applyTable(s, ['new'], NOW);
  assert.equal(C.stage(s, 'new'), 'in');
  assert.equal(C.stage(s, 'gone'), 'few');
  assert.deepEqual(C.queued(s), ['wait']);
  const row = C.tableRow(s, 'wait', NOW);
  assert.equal(row.sunset_posts, 3);
  assert.equal(row.checked_at, '2026-12-25');
  assert.equal(row.example_url, 'https://www.threads.com/@wait/post/post_wait_1');
});

test('only searches about sunsets and skies are collected', () => {
  const at = (url) => C.searchPage(new URL(url, 'https://www.threads.com'));
  assert.deepEqual(at('/search?q=%23sunset&filter=recent'), { author: null });
  assert.deepEqual(at('/search?q=golden%20hour'), { author: null });
  assert.equal(at(C.checkUrl('sky')), null);
  assert.equal(at('/search?q=cats'), null);
  assert.equal(at('/@sky'), null);
  assert.ok(C.hasTag('Wow #Sunset 🌅') && !C.hasTag('#sunsetlovers') && !C.hasTag('sunset'));
});

test('auto-scroll settings and stops', () => {
  assert.deepEqual(empty().auto, { minutes: 5, interval: 4, random: 2, batch: 10 });
  assert.deepEqual(C.autoSettings({ minutes: 999, interval: 0, random: 'x' }), { minutes: 60, interval: 2, random: 2, batch: 10 });
  assert.equal(C.pauseMs({ interval: 4, random: 2 }, 0), 4000);
  assert.equal(C.pauseMs({ interval: 4, random: 2 }, 0.5), 5000);
  const ok = { steps: 0, idle: 0, timeUp: false, tabHidden: false, dialog: false, cards: 5, onSearch: true };
  assert.equal(C.stopReason(ok), null);
  for (const bad of [{ steps: 300 }, { idle: 5 }, { timeUp: true }, { tabHidden: true }, { dialog: true }, { cards: 0 }, { onSearch: false }]) {
    assert.ok(C.stopReason({ ...ok, ...bad }), JSON.stringify(bad));
  }
  const used = C.addStep(C.addStep(empty(), NOW), NOW);
  assert.equal(used.steps.n, 2);
  assert.equal(C.normalize(used, NOW + DAY).steps.n, 0);
});

test('authors are checked once: asked for first, then closest to the threshold', () => {
  let s = C.addPosts(empty(), [...posts('one', 1), ...posts('two', 1, 2), ...posts('done', 1, 2, 3)], NOW);
  s = C.ask(s, 'liked', NOW);
  assert.deepEqual(C.checkQueue(s, NOW), ['liked', 'two', 'one']);
  assert.equal(C.ask(s, 'done', NOW), s);
  assert.equal(C.ask(s, 'liked', NOW), s);
  s = C.finishCheck(s, 'liked', 'low', NOW);
  s = C.normalize(C.finishCheck(s, 'two', 'unclear', NOW), NOW);
  assert.deepEqual(C.checkQueue(s, NOW), ['one']);
  assert.deepEqual(C.checkQueue(s, NOW + DAY), ['two', 'one']); // Unclear: again the next day.
  assert.equal(C.stage(s, 'liked'), 'low');
  assert.equal(C.ask(s, 'liked', NOW + DAY), s);
  assert.notEqual(C.ask(C.normalize(s, NOW + 31 * DAY), 'liked', NOW + 31 * DAY).authors.liked, undefined);
  assert.equal(s.checks.n, 2);
  assert.equal(C.normalize(s, NOW + DAY).checks.n, 0);
  assert.equal(C.stage(C.finishCheck(C.setStatus(s, 'two', 'no', NOW), 'two', 'low', NOW), 'two'), 'no');
  s = C.setStatus(s, 'liked', null, NOW);
  assert.deepEqual(C.checkQueue(C.ask(s, 'liked', NOW), NOW)[0], 'liked');
});

test('a profile is judged only when the last 30 days were seen', () => {
  const s = C.addPosts(empty(), posts('sky', 1), NOW);
  const at = (...days) => days.map((d) => NOW - d * DAY);
  const result = (extra) =>
    C.checkResult(s, 'sky', { dates: at(1, 2), quiet: 0, scrolls: 0, waited: 2000, hidden: false, failed: false, profile: true, ...extra }, NOW);
  assert.equal(result({}), null);
  assert.equal(result({ dates: at(90, 1, 2, 3) }), null); // A pinned post.
  assert.equal(result({ dates: at(1, 2, 35, 40), hidden: true }), 'low');
  assert.equal(result({ dates: at(1, 2, 35, 40), failed: true }), 'unclear');
  assert.equal(result({ quiet: 4 }), 'low');
  assert.equal(result({ quiet: 4, hidden: true }), 'unclear');
  assert.equal(result({ scrolls: 25 }), 'low');
  assert.equal(result({ dates: [] }), null);
  assert.equal(result({ dates: [], waited: 16000 }), 'low');
  assert.equal(result({ dates: [], waited: 16000, profile: false }), 'unclear');
  assert.equal(C.checkResult(C.addPosts(s, posts('sky', 2, 3), NOW), 'sky', { dates: [], quiet: 0, scrolls: 0, waited: 0 }, NOW), 'ready');
});

test('sunsets without the tag count and are named in the note', () => {
  const s = C.normalize(C.addPosts(empty(), posts('sky', 1, 2, 3).map((p, i) => ({ ...p, tag: i === 0 })), NOW), NOW);
  assert.equal(C.stage(s, 'sky'), 'ready');
  assert.match(C.tableRow(s, 'sky', NOW).note, /за 3 фота .* #sunset 1\.$/);
});
