import assert from 'node:assert/strict';
import test from 'node:test';
import { previewUrl } from './api.mjs';

test('the API override works only for a local preview pointing at localhost', () => {
  const at = (href) => previewUrl(new URL(href));
  assert.equal(at('http://localhost:4173/admin/?api=http://localhost:8787'), 'http://localhost:8787');
  assert.equal(at('http://127.0.0.1:4173/admin/threads/?api=http://127.0.0.1:8787'), 'http://127.0.0.1:8787');
  assert.equal(at('http://localhost:4173/admin/'), null);
  assert.equal(at('https://sunsethunters.club/admin/?api=http://localhost:8787'), null);
  for (const value of ['https://evil.example', 'http://localhost.evil.example', 'http://localhost@evil.example', 'http://localhost:8787@evil.example'])
    assert.equal(at('http://localhost:4173/admin/?api=' + encodeURIComponent(value)), null);
});
