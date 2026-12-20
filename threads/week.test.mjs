import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  actionsFor,
  apiFrom,
  count,
  formatDay,
  message,
  pollOptions,
  postBadge,
  postNote,
  PROD_API,
  replyBadge,
  previewImage,
  canSendReply,
  sourceNote,
} from './week.mjs';

const settings = { posts_enabled: true, post_hour: 19 };
const post = (extra) => ({ day: '2026-12-21', kind: 'monday', status: 'draft', text: 'Hi', error: null, source: {}, ...extra });

test('counts characters like Threads and validates polls like the server', () => {
  assert.equal(count('🌅 ok'), 4);
  assert.deepEqual(pollOptions(['', ' ']), { ok: true, options: null });
  assert.deepEqual(pollOptions([' Map ', 'Widgets', '', '']), { ok: true, options: ['Map', 'Widgets'] });
  assert.equal(pollOptions(['Only one', '', '', '']).ok, false);
  assert.equal(pollOptions(['x'.repeat(26), 'b']).ok, false);
  assert.equal(pollOptions(['Same', 'same']).ok, false);
});

test('cards show the schedule, and Saturday always waits for a person', () => {
  assert.equal(formatDay('2026-12-26'), 'Субота, 26.12');
  assert.deepEqual(postBadge(post(), settings), ['Запланавана · 19:00', 'blue']);
  assert.deepEqual(postBadge(post({ kind: 'saturday' }), settings), ['Чакае вашай публікацыі', 'gold']);
  assert.deepEqual(postBadge(post(), { ...settings, posts_enabled: false })[0], 'Аўтапублікацыя выключана');
  assert.deepEqual(postBadge(post({ status: 'missed', error: 'dry_run' }), settings), ['Тэставы рэжым', 'gold']);
  assert.deepEqual(actionsFor(post()), ['save', 'regenerate', 'skip', 'publish']);
  assert.deepEqual(actionsFor(post({ kind: 'saturday' })), ['save', 'refresh_repo', 'skip', 'publish']);
  assert.deepEqual(actionsFor(post({ status: 'blocked', text: '' })), ['save', 'regenerate', 'skip']);
  assert.deepEqual(actionsFor(post({ status: 'skipped' })), ['save', 'restore']);
  assert.deepEqual(actionsFor(post({ status: 'missed', kind: 'saturday' })), ['refresh_repo', 'publish']);
  assert.deepEqual(actionsFor(post({ status: 'published' })), []);
  assert.deepEqual(actionsFor(post({ status: 'publishing' })), []);
});

test('notes explain blocked drafts and uncertain failures', () => {
  assert.match(postNote(post({ status: 'blocked', error: 'no_facts' })), /факты скончыліся/i);
  assert.match(postNote(post({ status: 'failed', error: 'other: Timeout', container_id: 'c1' })), /^Threads: other: Timeout\nВынік не пацверджаны/);
  assert.equal(postNote(post({ status: 'draft', error: 'other: Down', container_id: null })), 'Threads: other: Down');
  assert.equal(postNote(post({ error: 'github: GitHub HTTP 401' })), 'GitHub: GitHub HTTP 401');
  assert.equal(sourceNote(post({ kind: 'tuesday', source: { country_name: 'China' } })), 'Краіна: China');
  assert.equal(sourceNote(post({ kind: 'thursday', source: { tag: 'spots' } })), 'Тэг: 📍 spots');
  assert.equal(sourceNote(post({ kind: 'friday', source: { city: 'Lagos', country_name: 'Nigeria' } })), 'Горад: Lagos, Nigeria');
  assert.equal(
    sourceNote(post({ kind: 'tuesday', topic: 'United States', source: { country_name: 'the United States' } })),
    'Краіна: the United States. Тэма ў Threads: United States',
  );
  assert.equal(
    sourceNote(post({ kind: 'friday', topic: null, source: { city: 'Lagos', topic: null, topic_error: 'other: Invalid' } })),
    'Горад: Lagos. Threads не прыняў тэму, пост выйшаў без яе',
  );
  assert.equal(sourceNote(post({ kind: 'saturday', source: { commits: ['a'], composer: 'openai' } })), 'Камітаў з навінкамі: 1');
  assert.equal(
    sourceNote(post({ kind: 'saturday', source: { commits: ['a', 'b'], composer: 'list', compose_error: 'OpenAI HTTP 429' } })),
    'Камітаў з навінкамі: 2. Тэкст — проста спіс камітаў (OpenAI: OpenAI HTTP 429), адрэдагуйце перад публікацыяй.',
  );
  assert.deepEqual(replyBadge({ status: 'skipped', error: 'not_sunset' }), ['Не захад', '']);
  assert.deepEqual(replyBadge({ status: 'sent' }), ['Адпраўлена', 'green']);
  assert.equal(message('anything', 401), 'Няправільны ключ доступу');
  assert.match(message('dry_run', 409), /тэставы рэжым/i);
});

test('the API override works only for a local preview pointing at localhost', () => {
  const at = (href) => {
    const url = new URL(href);
    return apiFrom({ hostname: url.hostname, search: url.search });
  };
  assert.equal(at('http://localhost:4173/threads/?api=http://localhost:8787/threads'), 'http://localhost:8787/threads');
  assert.equal(at('https://sunsethunters.club/threads/?api=http://localhost:8787/threads'), PROD_API);
  assert.equal(at('http://localhost:4173/threads/?api=https://evil.example/threads'), PROD_API);
});

test('only current previews can be sent from a connected, active dashboard', () => {
  const day = '2026-12-20';
  const reply = { status: 'preview', day };
  const enabled = { connected: true, compliments_enabled: true, dry_run: false };
  assert.deepEqual(replyBadge(reply), ['Чакае рашэння', 'gold']);
  assert.equal(canSendReply(reply, day, enabled), true);
  assert.equal(canSendReply(reply, '2026-12-21', enabled), false);
  for (const status of ['sent', 'sending', 'skipped', 'failed', 'example', 'queued'])
    assert.equal(canSendReply({ ...reply, status }, day, enabled), false);
  for (const change of [{ connected: false }, { compliments_enabled: false }, { dry_run: true }, { compliments_paused_reason: 'auth' }])
    assert.equal(canSendReply(reply, day, { ...enabled, ...change }), false);
});

test('preview images only load from HTTPS Meta hosts', () => {
  const photo = 'https://scontent-waw2-2.cdninstagram.com/sunset.jpg?x=3&y=2';
  assert.equal(previewImage(photo), photo);
  for (const url of [null, 'javascript:alert(1)', 'https://evilfbcdn.net/', 'http://a.fbcdn.net', 'https://fbcdn.net.evil.example/'])
    assert.equal(previewImage(url), null);
});
