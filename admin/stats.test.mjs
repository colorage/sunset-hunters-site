import assert from 'node:assert/strict';
import test from 'node:test';
import { funnel, marksByStep, photoFunnel, rates, trend, stepTable } from './stats.mjs';

const weeks = (...rows) => rows.map(([hit, size]) => ({ hit, size }));

test('rates leave a gap for incomplete and empty weeks', () => {
  assert.deepEqual(rates(weeks([5, 10], [0, 4], [0, 0], [null, 7]), 'hit', 'size'), [50, 0, null, null]);
});

test('trend pools people from complete weeks and ignores the incomplete one', () => {
  const t = trend(weeks([10, 50], [0, 0], [10, 50], [0, 0], [40, 50], [0, 0], [40, 50], [0, 0], [null, 9]), 'hit', 'size');
  assert.deepEqual([t.state, t.prev.rate, t.cur.rate, t.diff, t.sure], ['up', 20, 80, 60, true]);
});

test('trend makes no claim about small groups and warns about chance', () => {
  assert.equal(trend(weeks([1, 5], [1, 5], [1, 5], [1, 4], [9, 50], [0, 0], [0, 0], [0, 0]), 'hit', 'size').state, 'few');
  assert.equal(trend([], 'hit', 'size').state, 'few');
  const t = trend(weeks([3, 10], [3, 10], [0, 0], [0, 0], [2, 10], [2, 10], [0, 0], [0, 0]), 'hit', 'size');
  assert.deepEqual([t.state, t.sure], ['down', false]);
});

test('funnel counts only weeks old enough for the second photo', () => {
  assert.deepEqual(funnel([
    { new_users: 10, first_photo: 4, second_photo: 2 },
    { new_users: 5, first_photo: 3, second_photo: null },
  ]), { weeks: 1, signups: 10, first: 4, second: 2 });
});

test('photo funnel uses the selected 14-day cohort throughout, even with newer first photos', () => {
  const f = photoFunnel([], { total: 17, ready_7: 14, first_7: 8, signups: 10, first: 5, second: 2 });
  assert.deepEqual(f.steps.map(s => [s.n, s.percent]), [[10, 100], [5, 50], [2, 20]]);
  assert.deepEqual([f.lostFirst, f.lostSecond, f.waiting], [5, 3, 7]);
});

test('pending signups are not failures and zero conversions remain visible', () => {
  const pending = photoFunnel([], { total: 8, signups: 0, first: 0, second: 0 });
  assert.deepEqual(pending.steps, []);
  assert.equal(pending.waiting, 8);
  const mature = photoFunnel([{ new_users: 3, first_photo: 0, second_photo: 0 }]);
  assert.deepEqual(mature.steps.map(s => s.percent), [100, 0, 0]);
  assert.equal(mature.waiting, null);
});

test('marks land on their step and stay off the chart outside it', () => {
  const at = marksByStep([{ day: '2026-12-01' }, { day: '2026-12-08' }, { day: '2026-12-14' }, { day: '2026-12-15' }, { day: '2026-11-30' }],
    ['2026-12-01', '2026-12-08'], '2026-12-14');
  assert.deepEqual([...at].map(([i, m]) => [i, m.length]), [[0, 1], [1, 2]]);
});

test('steps compare with the first one, per platform and together', () => {
  const rows = [{ platform: 'ios', signup_completed: 4, first_photo_published: 2 }, { platform: 'unknown', signup_completed: 1, first_photo_published: 0 }];
  assert.deepEqual(stepTable(rows, ['ios', 'android']).map(s => [s.key, ...s.cells.map(c => `${c.n}/${c.size}`)]),
    [['signup_completed', '4/4', '0/0', '5/5'], ['first_photo_published', '2/4', '0/0', '2/5']]);
  assert.deepEqual(stepTable([], ['ios']), []);
});
