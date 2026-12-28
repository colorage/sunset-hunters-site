// Runs on https://sunsethunters.club/admin/collab/. Sends queued authors to the table with the
// administrator's own sign-in there, and learns who is in the table already. Stores no key or token.
(function () {
  'use strict';

  const C = globalThis.SHCCollect;
  const API = 'https://jmanqrkidhlrdpxyzzno.supabase.co/functions/v1/admin-collab';
  let running = false;
  let again = false;

  function token() {
    try {
      const session = JSON.parse(localStorage.getItem('shc-admin-auth'));
      return session.expires_at * 1000 > Date.now() + 5000 ? session.access_token : null;
    } catch {
      return null;
    }
  }
  async function call(body) {
    const res = await fetch(API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token()}` },
      body: JSON.stringify(body),
    });
    return { ok: res.ok, status: res.status, data: await res.json().catch(() => ({})) };
  }
  function toast(text) {
    let box = document.getElementById('shc-toast');
    if (!box) {
      box = document.createElement('div');
      box.id = 'shc-toast';
      box.className = 'shc-toast shc-toast-ok';
      box.setAttribute('role', 'status');
      document.body.append(box);
    }
    box.textContent = text;
    clearTimeout(box._timer);
    box._timer = setTimeout(() => box.remove(), 6000);
  }

  async function sync() {
    if (running) return void (again = true);
    if (!token()) return;
    running = true;
    try {
      const list = await call({ action: 'list' });
      if (!list.ok) return;
      const handles = list.data.rows.filter((r) => r.list === 'sunset' && r.platform === 'threads').map((r) => r.handle);
      let state = await C.update((s) => C.applyTable(s, handles));
      let saved = 0;
      let failed = 0;
      for (const name of C.queued(state)) {
        const res = await call({ action: 'save', row: C.tableRow(state, name) });
        if (res.ok || res.data.error === 'duplicate') {
          if (res.ok) saved += 1;
          state = await C.update((s) => C.setStatus(s, name, 'in'));
        } else {
          failed += 1;
          if (res.status === 401 || res.status === 403) break;
        }
      }
      if (saved) document.getElementById('refresh')?.click();
      if (saved || failed) toast(`Плагін: дададзена ${saved}${failed ? `, не ўдалося ${failed} — засталіся ў чарзе` : ''}`);
    } catch {
      toast('Плагін: няма злучэння, чарга захаваная');
    } finally {
      running = false;
      if (again) {
        again = false;
        sync();
      }
    }
  }

  // Sign-in may finish after the page loads.
  const wait = setInterval(() => {
    if (!token()) return;
    clearInterval(wait);
    sync();
  }, 1000);
  chrome.storage.onChanged.addListener(async (changes, area) => {
    const change = area === 'local' && changes[C.STORAGE_KEY];
    if (!change) return;
    const before = new Set(C.queued(C.normalize(change.oldValue)));
    if (C.queued(C.normalize(change.newValue)).some((name) => !before.has(name))) sync();
  });
})();
