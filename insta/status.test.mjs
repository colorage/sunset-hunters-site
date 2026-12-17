import test from 'node:test';
import assert from 'node:assert/strict';
import { describe, postLink } from './status.mjs';
const item = (changes) =>
  describe({ day: '2027-01-03', consent: 'named', eligible: true, ...changes }, '2027-01-01');
test('consent and collaboration are independent', () => {
  for (const collab of [true, false, null]) assert.ok(item({ collab }).ready);
  for (const consent of ['waiting', 'no']) assert.ok(!item({ consent }).ready);
  assert.equal(item({ consent: 'anonymous' }).collab, 'none');
  const posted = { post: '1', handle: 'someone', collab: true };
  assert.ok(item(posted).invite);
  assert.ok(!item({ ...posted, invited: true }).task);
});
test('blocked, uncertain, screened and posted photos cannot be reposted', () => {
  for (const r of [{ decision: 'hold' }, { started: 'today' }, { skipped: 'person' }, { post: '1' }])
    assert.ok(!item(r).ready);
  assert.ok(item({ started: 'today' }).task);
  assert.ok(!item({ decision: 'hold', skipped: 'person' }).task);
  assert.ok(item({ decision: 'error' }).task);
  assert.equal(postLink('javascript:alert(1)'), null);
  assert.ok(postLink('https://www.instagram.com/p/123/'));
});
