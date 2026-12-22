import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const html = readFileSync(new URL('./auth-callback.html', import.meta.url), 'utf8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];

const IPHONE = { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) Mobile/15E148', maxTouchPoints: 5 };
const MAC = { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605', maxTouchPoints: 0 };

function openCallback(suffix, navigator = IPHONE) {
  const url = new URL(`https://sunsethunters.club/auth-callback.html${suffix}`);
  const elements = new Map();
  const timers = [];
  const location = { hash: url.hash, search: url.search, href: url.href };
  const document = { getElementById(id) {
    if (!elements.has(id)) elements.set(id, { style: {}, setAttribute(key, value) { this[key] = value; } });
    return elements.get(id);
  } };
  vm.runInNewContext(script, { window: { location, navigator }, document, URLSearchParams,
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

test('phones open the app and can choose the browser instead', () => {
  const suffix = '#access_token=access&refresh_token=refresh&type=recovery';
  const { elements, location } = openCallback(suffix);
  assert.equal(elements.get('web-btn').href, `/app/${suffix}`);
  assert.match(location.href, /^sunsethunters:/);
});

test('computers continue in the browser without trying to open the app', () => {
  const suffix = '#access_token=access&refresh_token=refresh&type=recovery';
  const { elements, location, timers } = openCallback(suffix, MAC);
  assert.equal(elements.get('web-btn').href, `/app/${suffix}`);
  assert.equal(elements.get('web-btn').className, 'btn');
  assert.equal(elements.get('open-btn').hidden, true);
  assert.equal(timers.length, 0);
  assert.match(location.href, /^https:/);
});

test('iPads, which call themselves Macs, still open the app', () => {
  assert.match(openCallback('?code=c', { ...MAC, maxTouchPoints: 5 }).location.href, /^sunsethunters:/);
});

test('an expired link sends no error on to the browser version', () => {
  assert.equal(openCallback('#error=access_denied&type=signup', MAC).elements.get('web-btn').href, '/app/');
});
