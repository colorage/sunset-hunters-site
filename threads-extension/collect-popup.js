(function () {
  'use strict';

  const C = globalThis.SHCCollect;
  const $ = (id) => document.getElementById(id);
  const LABEL = { ready: 'гатовы: 3+ фота', queued: 'у чарзе ў табліцу', no: 'не падыходзіць', low: 'мала здымкаў, пазнака на 30 дзён' };

  function render(state) {
    $('collect-on').checked = state.enabled;
    $('collect-auto').checked = state.autoCheck;
    $('collect-paused').textContent = `Праверка на паўзе: ${state.paused}`;
    $('collect-paused').hidden = $('collect-resume').hidden = !state.paused;
    const names = Object.keys(state.authors);
    const total = Object.groupBy(names, (n) => C.stage(state, n));
    const n = (s) => total[s]?.length ?? 0;
    $('collect-stats').textContent = `На праверку ${C.checkQueue(state).length} · гатовых ${n('ready')} · у чарзе ${n('queued')} · у табліцы ${n('in')} · праверак сёння ${state.checks.n} з ${C.DAILY_CHECKS}${state.checkNote ? `. ${state.checkNote}` : ''}`;
    const list = $('collect-list');
    list.replaceChildren();
    const order = ['ready', 'queued', 'no', 'low'];
    const rows = order.flatMap((s) => (total[s] ?? []).sort((a, b) => state.authors[b].at - state.authors[a].at).slice(0, 50));
    for (const name of rows) {
      const stage = C.stage(state, name);
      const row = document.createElement('div');
      row.className = 'row-item';
      const main = document.createElement('div');
      main.className = 'row-main';
      const link = document.createElement('a');
      link.className = 'row-title';
      link.href = C.checkUrl(name);
      link.target = '_blank';
      link.textContent = `@${name}`;
      const sub = document.createElement('span');
      sub.className = 'row-sub';
      sub.textContent = `${LABEL[stage]} · ${C.count(state, name)} фота`;
      main.append(link, sub);
      row.append(main);
      const act = (text, status) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'secondary small';
        b.textContent = text;
        b.onclick = () => C.update((s) => C.setStatus(s, name, status));
        return b;
      };
      if (stage === 'ready') {
        row.classList.add('collect-ready');
        const photos = document.createElement('div');
        photos.className = 'collect-photos';
        for (const [id, src] of Object.entries(state.authors[name].photos ?? {})) {
          const a = document.createElement('a');
          a.href = `https://www.threads.com/@${name}/post/${id}`;
          a.target = '_blank';
          const img = document.createElement('img');
          img.alt = 'Адкрыць допіс';
          img.onerror = () => a.remove(); // Threads photo addresses expire.
          img.src = src;
          a.append(img);
          photos.append(a);
        }
        const buttons = document.createElement('div');
        buttons.className = 'collect-actions';
        buttons.append(act('У табліцу', 'queued'), act('Не падыходзіць', 'no'));
        row.append(photos, buttons);
      } else row.append(act('Вярнуць', null));
      list.append(row);
    }
  }

  $('collect-on').onchange = () => {
    const enabled = $('collect-on').checked;
    C.update((s) => ({ ...s, enabled }));
  };
  $('collect-auto').onchange = () => {
    const autoCheck = $('collect-auto').checked;
    C.update((s) => ({ ...s, autoCheck }));
  };
  $('collect-resume').onclick = () => chrome.runtime.sendMessage({ type: 'check-start', batch: 0 });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[C.STORAGE_KEY]) render(C.normalize(changes[C.STORAGE_KEY].newValue));
  });
  C.read().then(render);
})();
