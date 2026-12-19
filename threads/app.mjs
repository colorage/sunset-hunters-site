import {
  actionsFor,
  apiFrom,
  count,
  formatDay,
  HINTS,
  hourLabel,
  KINDS,
  LIMIT,
  message,
  pollOptions,
  postBadge,
  postNote,
  replyBadge,
  sourceNote,
  TAGS,
  THEMES,
} from './week.mjs';

const $ = (id) => document.getElementById(id);
const api = apiFrom(location);
const storage = 'threads-key';
let key = sessionStorage.getItem(storage),
  data = null,
  busy = false,
  kind = 'compliment',
  settingsDirty = false;
// Unsaved edits survive re-renders after other actions.
const edits = new Map(),
  phraseEdits = new Map();

function el(tag, text, cls) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
function button(text, click, cls) {
  const b = el('button', text, cls);
  b.type = 'button';
  b.onclick = click;
  return b;
}
function link(text, href) {
  const a = el('a', text);
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  return a;
}
const pill = ([label, color]) => el('span', label, 'pill ' + (color || ''));
const date = (iso) => {
  const d = new Date(iso);
  return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`;
};
const time = (iso) => {
  const d = new Date(iso);
  return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};
const safeThreads = (url) => (typeof url === 'string' && /^https:\/\/(www\.)?threads\.(net|com)\//.test(url) ? url : null);

async function request(payload) {
  const res = await fetch(api, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    cache: 'no-store',
    redirect: 'error',
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const error = new Error(body.error || String(res.status));
    error.status = res.status;
    throw error;
  }
  return body;
}

function logout() {
  sessionStorage.removeItem(storage);
  key = null;
  data = null;
  edits.clear();
  phraseEdits.clear();
  for (const id of ['alerts', 'counts', 'week', 'history', 'replies', 'phrases', 'next-countries', 'used-countries', 'next-cities', 'used-cities'])
    $(id).replaceChildren();
  $('session').hidden = $('dashboard').hidden = true;
  $('login').hidden = false;
  $('key').value = '';
  $('token').value = '';
}

// Runs one or more actions in order, then shows the state the server returned.
async function run(payloads = [{ action: 'list' }], done = '', after) {
  if (busy) return;
  busy = true;
  $('dashboard').inert = true;
  $('notice').textContent = 'Абнаўленне…';
  let notice = '';
  try {
    for (const payload of payloads) data = await request(payload);
    after?.();
    notice = done;
  } catch (e) {
    if (e.status === 401) {
      logout();
      $('notice').textContent = message('', 401);
      busy = false;
      $('dashboard').inert = false;
      return;
    }
    notice = message(e.message, e.status);
    try {
      data = await request({ action: 'list' });
    } catch {
      notice += '\nНе ўдалося абнавіць даныя.';
    }
  }
  if (data) {
    sessionStorage.setItem(storage, key);
    $('login').hidden = true;
    $('key').value = '';
    $('session').hidden = $('dashboard').hidden = false;
    render();
  }
  $('notice').textContent = notice;
  busy = false;
  $('dashboard').inert = false;
}

function alerts() {
  const s = data.settings,
    box = [];
  const alert = (text, cls = '', action) => {
    const a = el('div', null, 'alert row ' + cls);
    a.append(el('span', text));
    if (action) a.append(action);
    box.push(a);
  };
  if (!s.connected) alert('Акаўнт Threads не падключаны. Устаўце токен у раздзеле «Падключэнне».');
  if (s.dry_run)
    alert(
      'Уключаны тэставы рэжым: чарнавікі ствараюцца, камплімэнты выбіраюцца, але нічога не адпраўляецца ў Threads.',
      'soft',
      button('Выключыць тэставы рэжым', () => {
        if (confirm('Выключыць тэставы рэжым? Допісы і камплімэнты пачнуць адпраўляцца па раскладзе.'))
          run([{ action: 'settings', dry_run: false }], 'Тэставы рэжым выключаны');
      }),
    );
  if (s.compliments_paused_reason)
    alert(
      'Камплімэнты спыненыя: ' + s.compliments_paused_reason,
      '',
      button('Аднавіць', () => run([{ action: 'settings', resume: true }], 'Камплімэнты адноўленыя')),
    );
  if (s.last_error) alert('Апошні запуск планавальніка: ' + s.last_error);
  if (s.connected && s.token_expires_at && Date.parse(s.token_expires_at) - Date.now() < 7 * 864e5)
    alert('Токен хутка заканчваецца (' + date(s.token_expires_at) + '). Устаўце новы ў «Падключэнні».');
  if (!data.services.openai) alert('На серверы няма OPENAI_API_KEY: камплімэнты не праходзяць праверку і не адпраўляюцца.');
  const last = s.compliments_last_run;
  if (s.compliments_enabled && last && last.found === 0)
    alert(
      'Пошук Threads нічога не знайшоў. Пакуль Meta не зацвердзіць дазвол threads_keyword_search, пошук бачыць толькі допісы клуба.',
      'soft',
    );
  $('alerts').replaceChildren(...box);
}

function counts() {
  const s = data.settings,
    today = data.today;
  const upcoming = data.posts.filter((p) => p.day >= today);
  const next = s.posts_enabled
    ? upcoming.find(
        (p) => p.status === 'draft' && p.kind !== 'saturday' && (p.day > today || data.hour < s.post_hour),
      )
    : null;
  const replies = data.replies.filter((r) => r.day === today);
  const metrics = [
    ['Наступны аўтадопіс', next ? formatDay(next.day) + ' · ' + hourLabel(s.post_hour) : s.posts_enabled ? '—' : 'Выключана'],
    ['Апублікавана за 7 дзён', data.posts.filter((p) => p.status === 'published' && p.day < today).length],
    [
      'Камплімэнты сёння',
      replies.filter((r) => r.status === 'sent').length + ' / ' + replies.filter((r) => ['sent', 'queued', 'sending'].includes(r.status)).length,
    ],
    ['Новых фактаў', data.phrases.filter((p) => p.kind === 'thursday' && p.enabled && !p.uses).length],
    ['Токен да', s.connected && s.token_expires_at ? date(s.token_expires_at) : 'Не падключана'],
  ];
  $('counts').replaceChildren(
    ...metrics.map(([title, n]) => {
      const box = el('div', title);
      box.append(el('strong', String(n)));
      return box;
    }),
  );
}

function openPublish(post, text, poll, dirty) {
  $('modal-title').textContent = 'Апублікаваць зараз · ' + formatDay(post.day) + '?';
  $('modal-text').textContent = text;
  $('modal-poll').textContent = poll?.length ? 'Апытанне: ' + poll.join(' · ') : '';
  $('confirm').onclick = () => {
    $('modal').close();
    const steps = dirty ? [{ action: 'save_post', day: post.day, text, poll }] : [];
    run([...steps, { action: 'publish', day: post.day, confirmed: true }], 'Апублікавана ў Threads', () =>
      edits.delete(post.day),
    );
  };
  $('modal').showModal();
}

function card(post) {
  const s = data.settings;
  const article = el('article');
  if (post.day === data.today) article.classList.add('today');
  const info = el('div', null, 'info');
  const head = el('div', null, 'row');
  head.append(el('strong', formatDay(post.day)), pill(postBadge(post, s)));
  info.append(head, el('small', THEMES[post.kind] + (post.kind === 'saturday' ? ' · толькі ўручную' : '')));

  const actions = actionsFor(post);
  const editable = actions.includes('save');
  const edit = edits.get(post.day);
  const area = el('textarea');
  area.rows = post.kind === 'sunday' ? 11 : ['saturday', 'thursday'].includes(post.kind) ? 8 : 5;
  area.value = edit?.text ?? post.text;
  area.readOnly = !editable;
  area.setAttribute('aria-label', 'Тэкст допісу · ' + formatDay(post.day));
  if (post.kind === 'saturday' && !area.value && editable)
    area.placeholder = data.services.github
      ? 'Націсніце «Абнавіць з рэпазіторыя», каб скласці допіс з камітаў за тыдзень.'
      : 'На серверы не зададзены THREADS_GITHUB_TOKEN. Напішыце тэкст уручную.';
  const counter = el('div', null, 'counter');
  info.append(area, counter);

  const pollInputs = [];
  if (post.kind === 'monday') {
    const poll = el('div', null, 'poll');
    const values = edit?.poll ?? post.poll ?? [];
    for (let i = 0; i < 4; i++) {
      const input = el('input');
      input.maxLength = 25;
      input.placeholder = 'Варыянт ' + 'ABCD'[i];
      input.value = values[i] ?? '';
      input.readOnly = !editable;
      input.setAttribute('aria-label', 'Апытанне · варыянт ' + 'ABCD'[i]);
      pollInputs.push(input);
      poll.append(input);
    }
    info.append(el('small', 'Апытанне (неабавязкова, 2–4 варыянты). Захоўваецца і для наступных панядзелкаў.'), poll);
  }
  const note = postNote(post);
  if (note) info.append(el('p', note, 'note warn'));
  const source = sourceNote(post);
  if (source) info.append(el('small', source));
  if (post.edited && editable) info.append(el('small', 'Тэкст адрэдагаваны ўручную.'));
  if (safeThreads(post.permalink)) info.append(link('Адкрыць у Threads ↗', post.permalink));

  const row = el('div', null, 'row actions');
  const current = () => ({ text: area.value.trim(), poll: pollOptions(pollInputs.map((i) => i.value)) });
  const isDirty = () => area.value !== post.text || (post.kind === 'monday' && JSON.stringify(current().poll.options) !== JSON.stringify(post.poll?.length ? post.poll : null));
  const buttons = {};
  const sync = () => {
    const n = count(area.value.trim()),
      { poll } = current(),
      dirty = isDirty();
    counter.textContent = n + ' / ' + LIMIT;
    counter.classList.toggle('over', n > LIMIT);
    const valid = n > 0 && n <= LIMIT && poll.ok;
    if (dirty) edits.set(post.day, { text: area.value, poll: pollInputs.length ? pollInputs.map((i) => i.value) : null });
    else edits.delete(post.day);
    if (buttons.save) buttons.save.disabled = !dirty || !valid;
    if (buttons.publish) buttons.publish.disabled = !valid;
  };
  const discard = () => !isDirty() || confirm('Незахаваныя змены будуць страчаныя. Працягнуць?');
  const labels = {
    save: ['Захаваць', () => {
      const { text, poll } = current();
      run([{ action: 'save_post', day: post.day, text, poll: poll.options }], 'Змены захаваныя', () => edits.delete(post.day));
    }],
    regenerate: ['Іншы варыянт', () => {
      if (discard()) run([{ action: 'regenerate', day: post.day }], 'Падрыхтаваны іншы варыянт', () => edits.delete(post.day));
    }],
    refresh_repo: ['Абнавіць з рэпазіторыя', () => {
      if (discard() && (!post.edited || confirm('Замяніць адрэдагаваны тэкст новым з камітаў?')))
        run([{ action: 'refresh_repo', day: post.day }], 'Допіс складзены з камітаў за тыдзень', () => edits.delete(post.day));
    }],
    skip: ['Прапусціць', () => run([{ action: 'skip', day: post.day }], 'Дзень прапушчаны')],
    restore: ['Вярнуць', () => run([{ action: 'restore', day: post.day }], 'Дзень вернуты ў расклад')],
    publish: ['Апублікаваць зараз', () => {
      const { text, poll } = current();
      openPublish(post, text, poll.options, isDirty());
    }],
  };
  for (const action of actions) {
    const [label, click] = labels[action];
    buttons[action] = button(label, click, action === 'publish' ? 'primary' : '');
    row.append(buttons[action]);
  }
  area.oninput = sync;
  for (const input of pollInputs) input.oninput = sync;
  sync();
  article.append(info, row);
  return article;
}

function historyItem(post) {
  const item = el('div', null, 'item');
  const left = el('div');
  const head = el('div', null, 'row');
  head.style.justifyContent = 'flex-start';
  head.append(el('strong', formatDay(post.day)), el('small', THEMES[post.kind]), pill(postBadge(post, data.settings)));
  left.append(head);
  if (post.text) left.append(el('p', post.text.length > 220 ? post.text.slice(0, 220) + '…' : post.text, 'note'));
  const note = postNote(post);
  if (note) left.append(el('p', note, 'note warn'));
  const right = el('div', null, 'row');
  if (safeThreads(post.permalink)) right.append(link('Адкрыць ↗', post.permalink));
  for (const action of actionsFor(post).filter((a) => a === 'publish' || a === 'refresh_repo')) {
    right.append(
      action === 'publish'
        ? button('Апублікаваць', () => openPublish(post, post.text, post.poll, false), 'primary')
        : button('Абнавіць з рэпазіторыя', () => run([{ action: 'refresh_repo', day: post.day }], 'Допіс складзены з камітаў')),
    );
  }
  item.append(left, right);
  return item;
}

function replies() {
  const filter = $('reply-filter').value;
  const last = data.settings.compliments_last_run;
  const parts = [];
  if (!data.settings.compliments_enabled) parts.push('Камплімэнты выключаныя.');
  parts.push(
    `Кожны дзень з ${hourLabel(data.settings.compliment_hour)}: да ${data.settings.compliments_per_day} папулярных фота па запыце «${data.settings.search_query}», па 2 у гадзіну.`,
  );
  if (last) parts.push(`Апошні пошук ${time(last.at)}: знойдзена ${last.found}, падыходзіць ${last.eligible}, у чарзе ${last.queued}.`);
  $('compliment-summary').textContent = parts.join(' ');
  const rows = data.replies
    .filter((r) => (filter ? r.status === filter : r.status !== 'skipped'))
    .sort((a, b) => b.queued_at.localeCompare(a.queued_at));
  $('replies').replaceChildren(
    ...(rows.length
      ? rows.map((r) => {
          const item = el('div', null, 'item');
          const left = el('div');
          const head = el('div', null, 'row');
          head.style.justifyContent = 'flex-start';
          head.append(el('time', time(r.sent_at || r.queued_at)));
          const url = safeThreads(r.target_permalink);
          head.append(url ? link('@' + r.target_username, url) : el('span', '@' + r.target_username));
          head.append(pill(replyBadge(r)));
          left.append(head);
          if (r.text) left.append(el('p', '«' + r.text + '»'));
          if (r.target_text) left.append(el('small', r.target_text.length > 160 ? r.target_text.slice(0, 160) + '…' : r.target_text));
          if (r.status === 'failed' && r.error) left.append(el('p', 'Threads: ' + r.error, 'note warn'));
          item.append(left);
          return item;
        })
      : [el('p', 'Пакуль нічога няма.', 'muted')]),
  );
}

function phrases() {
  $('phrase-tabs').replaceChildren(
    ...Object.entries(KINDS).map(([id, label]) => {
      const list = data.phrases.filter((p) => p.kind === id);
      const fresh = id === 'thursday' ? ' · новых ' + list.filter((p) => p.enabled && !p.uses).length : '';
      const b = button(`${label} · ${list.length}${fresh}`, () => {
        kind = id;
        phrases();
      });
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-pressed', String(kind === id));
      return b;
    }),
  );
  $('phrase-hint').textContent = HINTS[kind];
  $('phrase-tag').hidden = kind !== 'thursday';
  $('phrase-text').placeholder =
    kind === 'tuesday' ? 'Напрыклад: No sunsets from {country} yet.' : kind === 'friday' ? 'Напрыклад: Best sunset spot in {city}?' : 'Новая фраза (па-англійску)';
  const list = data.phrases.filter((p) => p.kind === kind);
  $('phrases').replaceChildren(
    ...list.map((p) => {
      const item = el('div', null, 'item');
      const left = el('div');
      left.style.display = 'grid';
      left.style.gap = '6px';
      const area = el('textarea');
      area.rows = kind === 'thursday' ? 3 : 2;
      area.maxLength = 480;
      area.value = phraseEdits.get(p.id)?.text ?? p.text;
      area.setAttribute('aria-label', 'Тэкст фразы');
      left.append(area);
      let tag = null;
      const meta = el('div', null, 'row');
      meta.style.justifyContent = 'flex-start';
      if (kind === 'thursday') {
        tag = el('select');
        tag.setAttribute('aria-label', 'Тэг');
        for (const [id, label] of Object.entries(TAGS)) tag.add(new Option(label, id));
        tag.value = phraseEdits.get(p.id)?.tag ?? p.tag;
        meta.append(tag);
      }
      meta.append(
        el(
          'small',
          (p.uses ? `Выкарыстана ${p.uses} раз · апошні раз ${date(p.used_at)}` : 'Яшчэ не выкарыстоўвалася') +
            (kind === 'thursday' && p.uses ? ' · больш не паўторыцца' : ''),
        ),
      );
      left.append(meta);
      const right = el('div', null, 'row');
      const enabled = el('input');
      enabled.type = 'checkbox';
      enabled.checked = p.enabled;
      enabled.setAttribute('aria-label', 'Уключана');
      enabled.onchange = () => run([{ action: 'phrase_update', id: p.id, enabled: enabled.checked }], enabled.checked ? 'Фраза ўключана' : 'Фраза выключана');
      const toggle = el('label', null, 'row');
      toggle.append(enabled, el('span', 'Уключана'));
      const save = button('Захаваць', () =>
        run([{ action: 'phrase_update', id: p.id, text: area.value.trim(), ...(tag ? { tag: tag.value } : {}) }], 'Фраза захавана', () =>
          phraseEdits.delete(p.id),
        ),
      );
      const sync = () => {
        const dirty = area.value !== p.text || (tag && tag.value !== p.tag);
        if (dirty) phraseEdits.set(p.id, { text: area.value, tag: tag?.value });
        else phraseEdits.delete(p.id);
        save.disabled = !dirty || !area.value.trim();
      };
      area.oninput = sync;
      if (tag) tag.onchange = sync;
      sync();
      right.append(
        toggle,
        save,
        button(
          'Выдаліць',
          () => {
            if (confirm('Выдаліць фразу назаўсёды?')) run([{ action: 'phrase_delete', id: p.id }], 'Фраза выдалена', () => phraseEdits.delete(p.id));
          },
          'danger',
        ),
      );
      item.append(left, right);
      return item;
    }),
  );
}

const millions = (n) => (n >= 1e9 ? (n / 1e9).toFixed(2) + ' млрд' : n >= 1e6 ? (n / 1e6).toFixed(1) + ' млн' : Math.round(n / 1e3) + ' тыс.');

function queueItem(title, detail, action) {
  const box = el('div', null, 'item');
  const left = el('div');
  left.append(el('strong', title), el('small', ' · ' + detail));
  box.append(left, action);
  return box;
}

function countries() {
  const item = queueItem;
  const { next, used } = data.countries;
  $('next-countries').replaceChildren(
    ...(next.length
      ? next.map((c) =>
          item(c.name, millions(c.population), button('Прапусціць', () => run([{ action: 'country_skip', code: c.code }], c.name + ': прапушчана'))),
        )
      : [el('p', 'Краін без фота не засталося.', 'muted')]),
  );
  $('used-countries').replaceChildren(
    ...(used.length
      ? used.map((c) => item(c.name, date(c.used_at), button('Вярнуць', () => run([{ action: 'country_restore', code: c.code }], c.name + ': вернута ў чаргу'))))
      : [el('p', 'Пакуль ніводнай.', 'muted')]),
  );
}

function cities() {
  if (!data.cities) return;
  const { next, used } = data.cities;
  $('next-cities').replaceChildren(
    ...(next.length
      ? next.map((c) =>
          queueItem(c.city, `${c.country} · ${millions(c.population)}`,
            button('Прапусціць', () => run([{ action: 'city_skip', key: c.key }], c.city + ': прапушчаны'))),
        )
      : [el('p', 'Гарадоў без фота не засталося.', 'muted')]),
  );
  $('used-cities').replaceChildren(
    ...(used.length
      ? used.map((c) => queueItem(c.city, `${c.country} · ${date(c.used_at)}`,
          button('Вярнуць', () => run([{ action: 'city_restore', key: c.key }], c.city + ': вернуты ў чаргу'))))
      : [el('p', 'Пакуль ніводнага.', 'muted')]),
  );
}

function settings() {
  const s = data.settings;
  $('account').textContent = s.connected
    ? `Падключана: @${s.username}` + (s.token_expires_at ? ` · токен сапраўдны да ${date(s.token_expires_at)}` : '')
    : 'Акаўнт не падключаны.';
  if (settingsDirty) return;
  for (const id of ['posts_enabled', 'compliments_enabled', 'dry_run']) $(id).checked = s[id];
  $('post_hour').value = String(s.post_hour);
  $('compliment_hour').value = String(s.compliment_hour);
  $('timezone').value = s.timezone;
  $('compliments_per_day').value = String(s.compliments_per_day);
  $('search_query').value = s.search_query;
}

function render() {
  alerts();
  counts();
  $('week').replaceChildren(...data.posts.filter((p) => p.day >= data.today).map(card));
  const past = data.posts.filter((p) => p.day < data.today).reverse();
  $('history').replaceChildren(...(past.length ? past.map(historyItem) : [el('p', 'Пакуль нічога няма.', 'muted')]));
  replies();
  phrases();
  countries();
  cities();
  settings();
}

for (const id of ['post_hour', 'compliment_hour'])
  for (let h = 0; h < 24; h++) $(id).add(new Option(hourLabel(h), String(h)));
for (const [id, label] of Object.entries(TAGS)) $('phrase-tag').add(new Option(label, id));
for (const id of ['posts_enabled', 'compliments_enabled', 'dry_run', 'post_hour', 'compliment_hour', 'timezone', 'compliments_per_day', 'search_query'])
  $(id).addEventListener('input', () => (settingsDirty = true));
$('save-settings').onclick = () => {
  const payload = {
    action: 'settings',
    posts_enabled: $('posts_enabled').checked,
    compliments_enabled: $('compliments_enabled').checked,
    dry_run: $('dry_run').checked,
    post_hour: Number($('post_hour').value),
    compliment_hour: Number($('compliment_hour').value),
    timezone: $('timezone').value.trim(),
    compliments_per_day: Number($('compliments_per_day').value),
    search_query: $('search_query').value.trim(),
  };
  if (data && data.settings.dry_run && !payload.dry_run && !confirm('Выключыць тэставы рэжым? Допісы і камплімэнты пачнуць адпраўляцца.')) return;
  run([payload], 'Налады захаваныя', () => (settingsDirty = false));
};
$('phrase-add').onclick = () => {
  const text = $('phrase-text').value.trim();
  if (!text) return;
  run([{ action: 'phrase_add', kind, text, ...(kind === 'thursday' ? { tag: $('phrase-tag').value } : {}) }], 'Фраза дададзена', () => ($('phrase-text').value = ''));
};
$('connect').onclick = () => {
  const token = $('token').value.trim();
  if (!token) return;
  run([{ action: 'connect', token }], 'Акаўнт Threads падключаны', () => ($('token').value = ''));
};
$('reply-filter').onchange = replies;
$('login').onsubmit = (e) => {
  e.preventDefault();
  key = $('key').value.trim();
  run();
};
$('logout').onclick = logout;
$('refresh').onclick = () => run();
$('cancel').onclick = () => $('modal').close();
$('modal').onclose = () => ($('confirm').onclick = null);
if (key) run();
