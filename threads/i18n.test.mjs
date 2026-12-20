import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setLanguage, t } from './i18n.mjs';
import { formatDay, HINTS, KINDS, message, postBadge, postNote, replyBadge, sourceNote, THEMES } from './week.mjs';

test('interface strings switch both ways, defaulting to Belarusian', () => {
  assert.equal(setLanguage(null), 'be');
  assert.equal(t('send'), 'Даслаць');
  setLanguage('en');
  assert.equal(formatDay('2026-12-26'), 'Saturday, 26.12');
  assert.equal(postBadge({ status: 'draft' }, { posts_enabled: true, post_hour: 19 })[0], 'Scheduled · 19:00');
  assert.equal(postNote({ error: 'too_long' }), 'The text exceeds 500 characters.');
  assert.equal(replyBadge({ status: 'preview' })[0], 'Awaiting review');
  assert.equal(sourceNote({ kind: 'tuesday', source: { country_name: 'India' } }), 'Country · India');
  assert.equal(message('', 401), 'Invalid access key');
  assert.equal(t('send'), 'Send');
  for (const key of [...Object.values(HINTS), ...Object.values(THEMES), ...Object.values(KINDS)]) {
    assert.doesNotMatch(t(key), /\p{Script=Cyrillic}/u);
  }
  assert.equal(setLanguage('be'), 'be');
  assert.equal(replyBadge({ status: 'preview' })[0], 'Чакае рашэння');
  assert.equal(setLanguage('unknown'), 'be');
});

test('templates and user-entered search terms survive translation', () => {
  for (const lang of ['en', 'be']) {
    setLanguage(lang);
    assert.ok(t('cityHint').includes('{city}'));
    assert.ok(t('countryHint').includes('{country}'));
    const query = 'заход {time} $&';
    assert.ok(t('searchPlan', { query, time: '12:00', limit: 10 }).includes(query));
  }
});
