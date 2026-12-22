import { groups, describe, postLink } from './status.mjs';
const $ = (id) => document.getElementById(id);
const api = 'https://jmanqrkidhlrdpxyzzno.supabase.co/functions/v1/admin-insta';
let key = sessionStorage.getItem('insta-key'),
  rows = [],
  removals = [],
  busy = false;
function el(tag, text, cls) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
function button(text, click, cls) {
  const b = el('button', text, cls);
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
function post(value) {
  return postLink(value) ? link('Адкрыць у Instagram ↗', value) : el('span', 'ID допісу · ' + value);
}
async function request(payload) {
  const res = await fetch(api, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    cache: 'no-store',
    redirect: 'error',
  });
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
}
function logout() {
  sessionStorage.removeItem('insta-key');
  key = null;
  rows = [];
  removals = [];
  for (const id of ['tasks', 'gallery', 'counts', 'removals']) $(id).replaceChildren();
  $('preview').removeAttribute('src');
  $('caption').textContent = '';
  $('confirm').onclick = null;
  $('session').hidden = $('dashboard').hidden = true;
  $('login').hidden = false;
  $('notice').textContent = '';
  $('key').value = '';
}
async function run(action = 'list', row) {
  if (busy) return;
  busy = true;
  const publishing = action === 'publish';
  if (publishing) {
    rows = rows.map((r) => (r === row ? { ...r, state: 'busy', task: 'Публікуецца…', ready: false } : r));
    render();
  }
  $('dashboard').inert = true;
  $('notice').textContent = publishing ? 'Публікуецца…' : 'Абнаўленне…';
  document.querySelectorAll('button').forEach((b) => (b.disabled = true));
  let message = '';
  try {
    if (row) {
      const { day, photo_id, path, credit, handle } = row;
      try {
        await request({ action, day, photo_id, path, credit, handle, confirmed: publishing });
        message = publishing ? 'Апублікавана ў Instagram' : 'Змены захаваныя';
      } catch (e) {
        if (e.message === '401') throw e;
        message =
          e.message === '409'
            ? 'Стан фота змяніўся. Праверце картку.'
            : publishing
              ? 'Вынік не пацверджаны. Праверце Instagram перад паўторам.'
              : 'Не ўдалося захаваць змены.';
      }
    }
    const data = await request({ action: 'list' });
    rows = data.rows.map((r) => describe(r));
    removals = data.removals;
    sessionStorage.setItem('insta-key', key);
    $('login').hidden = true;
    $('key').value = '';
    $('session').hidden = $('dashboard').hidden = false;
    render();
    $('notice').textContent = message;
  } catch (e) {
    if (e.message === '401') logout();
    $('notice').textContent =
      e.message === '401'
        ? 'Няправільны ключ доступу'
        : message + ' Не ўдалося абнавіць даныя. Паспрабуйце яшчэ раз.';
  } finally {
    busy = false;
    $('dashboard').inert = false;
    document.querySelectorAll('button').forEach((b) => (b.disabled = b.dataset.blocked === 'true'));
  }
}
function preview(r, publish) {
  $('preview').src = r.image;
  $('caption').textContent = publish
    ? (r.credit ? 'З подпісам аўтара' : 'Ананімна') + ' · @sunsethunters.club\n' +
      (r.collab === 'yes' && r.handle ? 'Запрашэнне на калабарацыю: @' + r.handle + '\n' : '') +
      '\n' +
      r.caption
    : r.day + ' · ' + (r.author || 'Удзельнік клуба');
  $('confirm').hidden = !publish;
  $('confirm').disabled = true;
  const img = $('preview');
  img.style.cssText = '';
  function loaded() {
    if (!img.naturalWidth) return;
    const crop = publish && img.naturalHeight > img.naturalWidth * 1.25;
    img.style.aspectRatio = crop ? '4/5' : 'auto';
    img.style.objectFit = crop ? 'cover' : 'contain';
    img.style.width = crop ? 'min(100%,46dvh)' : 'auto';
    $('confirm').disabled = false;
  }
  img.onload = loaded;
  if (img.complete) loaded();
  $('confirm').onclick = () => {
    if (publish) {
      $('modal').close();
      run('publish', r);
    }
  };
  $('modal').showModal();
}
function card(r) {
  const article = el('article');
  const picture = button('', () => preview(r, false), 'photo');
  const img = el('img');
  img.loading = 'lazy';
  img.alt = 'Фота дня · ' + r.day;
  img.src = r.image;
  picture.append(img);
  const info = el('div', null, 'info'),
    by = el('div', null, 'row');
  by.append(el('strong', r.author || 'Удзельнік клуба'));
  if (r.handle && /^[a-z0-9_.]{1,30}$/i.test(r.handle))
    by.append(link('@' + r.handle, 'https://www.instagram.com/' + r.handle + '/'));
  info.append(el('time', r.day.split('-').reverse().join('.')), by);
  const labels = el('div', null, 'row');
  for (const [field, options] of Object.entries(groups)) {
    if (field === 'collab' && r.collab === 'none') continue;
    const [label, color = ''] = options[r[field]];
    labels.append(el('span', label, 'pill ' + color));
  }
  if (r.invited && r.collab === 'yes') labels.append(el('span', 'Запрашэнне адпраўлена', 'pill blue'));
  info.append(labels);
  if (r.task || r.reason) info.append(el('p', r.task || r.reason));
  const actions = el('div', null, 'row actions');
  if (r.post) actions.append(post(r.post));
  if (r.invite) actions.append(button('Запрашэнне адпраўлена', () => run('invite', r), 'primary'));
  if (!r.post && !r.started && r.state !== 'busy') {
    if (r.state === 'hold') actions.append(button('Вярнуць на разгляд', () => run('restore', r)));
    else {
      const publish = button('Апублікаваць', () => preview(r, true), 'primary');
      publish.disabled = !r.ready;
      publish.dataset.blocked = String(!r.ready);
      actions.append(
        publish,
        button('Не публікаваць', () => run('hold', r)),
      );
    }
  }
  article.append(picture, info, actions);
  return article;
}
function grid(id, items, empty) {
  $(id).replaceChildren(...(items.length ? items.map(card) : [el('p', empty, 'empty')]));
}
function filter() {
  const q = $('query').value.trim().toLowerCase();
  grid(
    'gallery',
    rows.filter(
      (r) =>
        [r.author, r.handle ? '@' + r.handle : ''].join(' ').toLowerCase().includes(q) &&
        Object.keys(groups).every((k) => !$(k).value || $(k).value === r[k]),
    ),
    'Здымкаў не знойдзена',
  );
}
function render() {
  const tasks = rows.filter((r) => r.task);
  const metrics = [
    ['Патрабуюць дзеяння', tasks.length + removals.length],
    ['Чакаюць дазволу', rows.filter((r) => r.consent === 'waiting').length],
    ['Гатовыя да публікацыі', rows.filter((r) => r.ready).length],
    ['Апублікаваныя', rows.filter((r) => r.post).length],
    ['Не публікаваць', rows.filter((r) => r.state === 'hold').length],
  ];
  $('counts').replaceChildren(
    ...metrics.map(([title, n]) => {
      const box = el('div', title);
      box.append(el('strong', n));
      return box;
    }),
  );
  $('removals').replaceChildren(
    ...removals.map((r) => {
      const box = el('div', null, 'alert row');
      box.append(el('strong', 'Выдаліце допіс з Instagram'), post(r.post_reference));
      return box;
    }),
  );
  grid('tasks', tasks, 'Усе здымкі разгледжаныя');
  $('tasks').hidden = !tasks.length && !!removals.length;
  filter();
}
for (const [field, options] of Object.entries(groups)) {
  const select = $(field);
  select.add(
    new Option({ consent: 'Усе дазволы', state: 'Усе публікацыі', collab: 'Усе калабарацыі' }[field], ''),
  );
  for (const [k, [name]] of Object.entries(options)) select.add(new Option(name, k));
  select.onchange = filter;
}
$('login').onsubmit = (e) => {
  e.preventDefault();
  key = $('key').value.trim();
  run();
};
$('logout').onclick = logout;
$('refresh').onclick = () => run();
$('query').oninput = filter;
$('close').onclick = () => $('modal').close();
if (key) run();
