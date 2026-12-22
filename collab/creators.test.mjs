import test from 'node:test';
import assert from 'node:assert/strict';
import {
  apiFrom,
  belowRule,
  compact,
  countStatuses,
  filterRows,
  payload,
  profileUrl,
  safeUrl,
  withStatus,
} from './creators.mjs';

const rows = [
  { list: 'sunset', platform: 'threads', handle: 'sky', status: 'new', language: 'en', sunset_posts: 5 },
  { list: 'sunset', platform: 'instagram', handle: 'sea', name: 'Мора', status: 'sent', sunset_posts: 4 },
  { list: 'design', platform: 'dribbble', handle: 'sky', status: 'new' },
];
test('filters stay inside the open list', () => {
  assert.deepEqual(filterRows(rows, { list: 'sunset', query: '@SKY' }), [rows[0]]);
  assert.deepEqual(filterRows(rows, { list: 'sunset', query: 'мора' }), [rows[1]]);
  assert.deepEqual(filterRows(rows, { list: 'sunset', status: 'sent', platform: 'threads' }), []);
  assert.deepEqual(filterRows(rows, { list: 'sunset', language: 'en' }), [rows[0]]);
  assert.equal(countStatuses(rows, 'sunset').new, 1);
});
test('five #sunset posts a month is the minimum', () => {
  assert.deepEqual(rows.map(belowRule), [false, true, false]);
  assert.equal(belowRule({ list: 'sunset' }), true);
});
test('the first outreach sets the contact date once', () => {
  assert.equal(withStatus(rows[0], 'sent', '2026-12-22').contacted_at, '2026-12-22');
  assert.equal(
    withStatus({ contacted_at: '2026-12-01' }, 'sent', '2026-12-22').contacted_at,
    '2026-12-01',
  );
  assert.equal(withStatus(rows[0], 'unfit', '2026-12-22').contacted_at, undefined);
});
test('links and the API override are restricted', () => {
  assert.equal(safeUrl('javascript:alert(1)'), null);
  assert.equal(profileUrl('threads', '@sky'), 'https://www.threads.com/@sky');
  const api = '?api=http://localhost:9/x';
  assert.equal(apiFrom({ hostname: 'localhost', search: api }), 'http://localhost:9/x');
  assert.match(apiFrom({ hostname: 'sunsethunters.club', search: api }), /^https:/);
  assert.match(apiFrom({ hostname: 'localhost', search: '?api=https://evil.example/' }), /supabase\.co/);
});
test('save sends only editable fields', () => {
  const sent = payload({ ...rows[0], id: 'x', updated_at: 'y' });
  assert.equal('id' in sent || 'updated_at' in sent, false);
  assert.equal(sent.note, null);
});
test('follower counts are never rounded up', () => {
  assert.deepEqual([null, 0, 999, 1250, 99990, 1200000].map(compact), [
    '—',
    '0',
    '999',
    '1,2 тыс.',
    '99,9 тыс.',
    '1,2 млн',
  ]);
});
