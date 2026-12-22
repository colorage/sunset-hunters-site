import {
  apiFrom,
  belowRule,
  compact,
  countStatuses,
  filterRows,
  languages,
  lists,
  localDay,
  payload,
  platforms,
  profileUrl,
  safeUrl,
  showDay,
  statuses,
  withStatus,
} from './creators.mjs';
const $ = (id) => document.getElementById(id);
const api = apiFrom(location);
const form = $('form').elements;
let key = sessionStorage.getItem('collab-key'),
  rows = [],
  list = 'sunset',
  editing = null,
  busy = false;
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
  if (!safeUrl(href)) return el('span', text);
  const a = el('a', text);
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  return a;
}
async function request(body) {
  const res = await fetch(api, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    cache: 'no-store',
    redirect: 'error',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(String(res.status)), { reason: data.error });
  return data;
}
function logout(message = '') {
  sessionStorage.removeItem('collab-key');
  key = null;
  rows = [];
  $('table').replaceChildren();
  $('counts').replaceChildren();
  if ($('editor').open) $('editor').close();
  $('session').hidden = $('dashboard').hidden = true;
  $('login').hidden = false;
  $('key').value = '';
  $('notice').textContent = message;
}
// Runs one request at a time. Returns true when it succeeded.
async function run(work, progress, done = '') {
  if (busy) return false;
  busy = true;
  $('dashboard').inert = $('session').inert = $('form').inert = $('login').inert = true;
  $('notice').textContent = progress;
  $('form-error').textContent = '';
  try {
    await work();
    $('notice').textContent = done;
    return true;
  } catch (e) {
    const message =
      e.reason === 'duplicate'
        ? 'Гэты профіль ужо ёсць у табліцы.'
        : e.message === '409'
          ? 'Запіс змяніўся ў іншай укладцы. Абнавіце старонку.'
          : e.message === '400'
            ? 'Праверце палі: нейкае значэнне не падыходзіць.'
            : 'Не атрымалася. Праверце злучэнне і паспрабуйце яшчэ раз.';
    if (e.message === '401') logout('Няправільны ключ доступу');
    else {
      $('notice').textContent = message;
      $('form-error').textContent = message;
    }
    return false;
  } finally {
    busy = false;
    $('dashboard').inert = $('session').inert = $('form').inert = $('login').inert = false;
  }
}
const load = () =>
  run(async () => {
    rows = (await request({ action: 'list' })).rows;
    sessionStorage.setItem('collab-key', key);
    $('login').hidden = true;
    $('key').value = '';
    $('session').hidden = $('dashboard').hidden = false;
    render();
  }, 'Абнаўленне…');
async function save(row, done) {
  const ok = await run(
    async () => {
      const body = { action: 'save', row: payload(row) };
      if (row.id) Object.assign(body, { id: row.id, updated_at: row.updated_at });
      const saved = (await request(body)).row;
      rows = row.id ? rows.map((r) => (r.id === saved.id ? saved : r)) : [...rows, saved];
    },
    'Захоўваецца…',
    done,
  );
  if (key) render();
  return ok;
}
function options(select, entries, empty) {
  select.replaceChildren();
  if (empty != null) select.add(new Option(empty, ''));
  for (const [value, label] of entries) select.add(new Option(Array.isArray(label) ? label[0] : label, value));
}
const platformEntries = (name) => lists[name].platforms.map((p) => [p, platforms[p]]);
function creator(r) {
  const box = el('div', null, 'who');
  box.append(link(r.name || '@' + r.handle, r.url));
  box.append(el('small', platforms[r.platform] + (r.name ? ' · @' + r.handle : '')));
  return box;
}
function statusSelect(r) {
  const select = el('select', null, 'status ' + statuses[r.status][1]);
  select.setAttribute('aria-label', 'Статус · @' + r.handle);
  options(select, Object.entries(statuses));
  select.value = r.status;
  select.onchange = () => save(withStatus(r, select.value), 'Статус захаваны');
  return select;
}
function sunset(r) {
  const box = el('div');
  box.append(el('span', r.sunset_posts ?? '—', belowRule(r) ? 'pill gold' : 'pill green'));
  box.append(el('small', r.checked_at ? 'праверана ' + showDay(r.checked_at) : 'не праверана'));
  return box;
}
function topic(r) {
  const box = el('div');
  box.append(el('span', r.topic || '—'));
  if (safeUrl(r.example_url)) box.append(link('Прыклад ↗', r.example_url));
  return box;
}
function contact(r) {
  if (safeUrl(r.contact)) return link('Спасылка ↗', r.contact);
  return el('span', r.contact || '—');
}
function render() {
  document.querySelectorAll('#tabs button').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.list === list));
    b.lastChild.textContent = rows.filter((r) => r.list === b.dataset.list).length;
  });
  const counts = countStatuses(rows, list);
  $('counts').replaceChildren(
    ...Object.entries(statuses).map(([status, [label]]) => {
      const b = button(label, () => {
        $('status').value = $('status').value === status ? '' : status;
        render();
      });
      b.setAttribute('aria-pressed', String($('status').value === status));
      b.prepend(el('strong', counts[status]));
      return b;
    }),
  );
  const shown = filterRows(rows, {
    list,
    query: $('query').value,
    status: $('status').value,
    platform: $('platform').value,
    language: $('language').value,
  });
  const columns = [
    ['Аўтар', creator],
    ['Падпісчыкі', (r) => el('span', compact(r.followers))],
    list === 'sunset' ? ['#sunset за 30 дзён', sunset] : [list === 'design' ? 'Пра што піша' : 'Тэма', topic],
    ['Мова', (r) => el('span', languages[r.language] ?? '—')],
    ['Кантакт', contact],
    ['Статус', statusSelect],
    ['Напісалі', (r) => el('span', showDay(r.contacted_at))],
    ['Нататка', (r) => el('span', r.note || '—', 'text')],
    ['', (r) => button('Рэдагаваць', () => edit(r))],
  ];
  const head = el('thead'),
    titles = el('tr'),
    body = el('tbody');
  for (const [title] of columns) {
    const th = el('th', title);
    th.scope = 'col';
    if (!title) th.setAttribute('aria-label', 'Дзеянні');
    titles.append(th);
  }
  head.append(titles);
  for (const r of shown) {
    const tr = el('tr');
    for (const [title, cell] of columns) {
      const td = el('td');
      td.dataset.title = title;
      td.append(cell(r));
      tr.append(td);
    }
    body.append(tr);
  }
  $('table').replaceChildren(head, body);
  $('wrap').hidden = !shown.length;
  $('empty').hidden = !!shown.length;
  $('empty').textContent = rows.some((r) => r.list === list)
    ? 'Нічога не знойдзена'
    : 'Тут пакуль нікога няма. Націсніце «Дадаць».';
}
function openList(name) {
  list = name;
  for (const id of ['query', 'status', 'platform', 'language']) $(id).value = '';
  options($('platform'), platformEntries(name), 'Усе платформы');
  render();
}
function edit(row) {
  editing = row;
  $('form').reset();
  $('form-error').textContent = '';
  $('editor-title').textContent = row ? 'Рэдагаваць аўтара' : 'Новы аўтар · ' + lists[list].label;
  options(form.platform, platformEntries(row?.list ?? list));
  if (row) for (const [name, value] of Object.entries(payload(row))) if (form[name]) form[name].value = value ?? '';
  $('sunset-fields').hidden = list !== 'sunset';
  $('topic-fields').hidden = list === 'sunset';
  $('delete').hidden = !row;
  $('editor').showModal();
}
$('form').onsubmit = async (e) => {
  e.preventDefault();
  const row = { ...(editing ?? { list }) };
  for (const field of form) if (field.name) row[field.name] = field.value.trim() || null;
  for (const name of ['followers', 'sunset_posts']) row[name] = row[name] === null ? null : Number(row[name]);
  row.url ||= profileUrl(row.platform, row.handle);
  if (await save(withStatus(row, row.status), 'Захавана')) $('editor').close();
};
$('delete').onclick = async () => {
  const row = editing;
  if (!row || !confirm('Выдаліць @' + row.handle + ' з табліцы?')) return;
  const ok = await run(
    async () => {
      await request({ action: 'delete', id: row.id, updated_at: row.updated_at });
      rows = rows.filter((r) => r.id !== row.id);
    },
    'Выдаленне…',
    'Выдалена',
  );
  if (ok) {
    $('editor').close();
    render();
  }
};
for (const [name, { label }] of Object.entries(lists)) {
  const b = button(label + ' ', () => openList(name));
  b.dataset.list = name;
  b.append(el('span', '0', 'pill'));
  $('tabs').append(b);
}
options($('status'), Object.entries(statuses), 'Усе статусы');
options($('language'), Object.entries(languages), 'Усе мовы');
options($('platform'), platformEntries(list), 'Усе платформы');
options(form.status, Object.entries(statuses));
options(form.language, Object.entries(languages), 'Не вызначана');
for (const id of ['status', 'platform', 'language']) $(id).onchange = render;
$('query').oninput = render;
$('add').onclick = () => edit(null);
$('cancel').onclick = () => $('editor').close();
$('today').onclick = () => (form.checked_at.value = localDay());
$('refresh').onclick = load;
$('logout').onclick = () => logout();
$('login').onsubmit = (e) => {
  e.preventDefault();
  key = $('key').value.trim();
  load();
};
if (key) load();
