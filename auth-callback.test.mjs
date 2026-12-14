import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const html = readFileSync(new URL('./auth-callback.html', import.meta.url), 'utf8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];

function openCallback(suffix) {
  const url = new URL(`https://sunsethunters.club/auth-callback.html${suffix}`);
  const elements = new Map();
  const timers = [];
  const location = { hash: url.hash, search: url.search, href: url.href };
  const document = { getElementById(id) {
    if (!elements.has(id)) elements.set(id, { setAttribute(key, value) { this[key] = value; } });
    return elements.get(id);
  } };
  vm.runInNewContext(script, { window: { location }, document, URLSearchParams,
    setTimeout: callback => timers.push(callback) });
  timers.forEach(callback => callback());
  return { elements, location, timers };
}

test('signup returns access and refresh tokens to the app', () => {
  const suffix = '#access_token=access&refresh_token=refresh&type=signup';
  const { elements, location } = openCallback(suffix);
  assert.equal(elements.get('open-btn').href, `sunsethunters://verify-email${suffix}`);
  assert.equal(location.href, elements.get('open-btn').href);
});

test('query-based confirmation codes survive the handoff', () => {
  const { location } = openCallback('?code=confirmation-code');
  assert.equal(location.href, 'sunsethunters://verify-email?code=confirmation-code');
});

test('recovery and email changes keep their intended destinations', () => {
  for (const [type, path] of [['recovery', 'reset-password'], ['email_change', 'verify-email']]) {
    const suffix = `#token_hash=hash&type=${type}`;
    const { location } = openCallback(suffix);
    assert.equal(location.href, `sunsethunters://${path}${suffix}`);
  }
});

test('expired links show an error and offer a manual return without auto-opening', () => {
  const { elements, location, timers } = openCallback('#error=access_denied&error_description=Link+expired');
  assert.equal(elements.get('title').textContent, 'Verification link expired');
  assert.equal(elements.get('subtitle').textContent, 'Link expired');
  assert.match(elements.get('open-btn').href, /^sunsethunters:\/\/verify-email/);
  assert.match(location.href, /^https:/);
  assert.equal(timers.length, 0);
});

test('the badge mirrors the email that sent the link', () => {
  const badge = suffix => openCallback(suffix).elements.get('badge').textContent;
  assert.equal(badge('#token_hash=hash&type=recovery'), '🔑');
  assert.equal(badge('#access_token=access&refresh_token=refresh&type=signup'), '✅');
  assert.equal(badge('#token_hash=hash&type=email_change'), '✅');
  assert.equal(badge('#error=access_denied'), '⚠️');
});
