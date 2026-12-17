const $ = (id) => document.getElementById(id);
const types = { all: 'Усе', photo: 'Фота', avatar: 'Аватары', user: 'Профілі' };
const reasons = {
  sexual: 'Сексуальны кантэнт',
  nudity: 'Аголенасць',
  violence: 'Гвалт',
  hate: 'Мова варожасці',
  harassment: 'Пераслед',
  spam: 'Спам',
  privacy: 'Парушэнне прыватнасці',
  copyright: 'Аўтарскія правы',
  impersonation: 'Выдаванне сябе за іншага',
  other: 'Іншае',
};
const decisions = {
  dismiss_photo: ['Адхіліць скаргі', 'Фота застанецца бачным.'],
  hide_photo: [
    'Схаваць фота',
    'Здымак пяройдзе ў каранцін. Скаргі застануцца адкрытымі да аднаўлення або выдалення фота.',
  ],
  restore: ['Аднавіць фота', 'Здымак зноў будзе бачны ў дадатку.'],
  remove: ['Выдаліць фота', 'Файлы здымка будуць выдалены назаўсёды.'],
  dismiss_avatar: ['Адхіліць скаргі', 'Аватар застанецца без змен.'],
  remove_avatar: ['Выдаліць аватар', 'Гэтая версія аватара будзе выдалена назаўсёды.'],
  dismiss_user: ['Адхіліць скаргі', 'Доступ карыстальніка не зменіцца.'],
  restrict_user: [
    'Заблакаваць профіль',
    'Карыстальнік страціць доступ да дадатку. Усе яго бачныя фота будуць схаваныя.',
  ],
};
const api = 'https://jmanqrkidhlrdpxyzzno.supabase.co/functions/v1/report-review';
const storage = 'report-review-key';
let key = sessionStorage.getItem(storage),
  rows = [],
  type = 'all',
  pending = false;
const date = new Intl.DateTimeFormat('be', { dateStyle: 'medium', timeStyle: 'short' });
function el(tag, text, cls) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
function btn(label, click, cls) {
  const b = el('button', label, cls);
  b.onclick = click;
  return b;
}
function modal(row, action) {
  const { kind, target, revision } = row;
  $('preview').hidden = !row.image;
  if (row.image) $('preview').src = row.image;
  $('title').textContent = action ? decisions[action][0] : types[kind];
  $('description').textContent =
    (row.display_name || row.owner_id) +
    ' · ' +
    target +
    (action
      ? '\n' +
        decisions[action][1] +
        (action === 'hide_photo' ? '' : '\nБудзе закрыта скаргаў: ' + row.reports.length)
      : '');
  $('decision').hidden = $('submit').hidden = !action;
  $('note').value = '';
  $('submit').disabled = true;
  $('submit').onclick = () => {
    const note = $('note').value.trim();
    if (!action || !note) return;
    $('modal').close();
    run({ kind, target, revision, action, note });
  };
  $('modal').showModal();
}
function card(row) {
  const box = el('article');
  if (row.image) {
    const b = btn('', () => modal(row), 'photo'),
      img = el('img');
    img.alt = 'Адкрыць выяву';
    img.loading = 'lazy';
    img.onerror = () => b.replaceWith(el('p', 'Выява недаступная. Абнавіце чаргу.', 'info'));
    img.src = row.image;
    b.append(img);
    box.append(b);
  }
  const info = el('div', null, 'info'),
    badges = el('div', null, 'row');
  badges.append(
    el('span', types[row.kind], 'pill blue'),
    el('span', 'Скаргаў · ' + row.reports.length, 'pill gold'),
  );
  if (row.state)
    badges.append(
      el(
        'span',
        { visible: 'Бачнае', hidden: 'У каранціне', removed: 'Выдалена' }[row.state] || row.state,
        'pill',
      ),
    );
  if (row.restricted) badges.append(el('span', 'Профіль заблакаваны', 'pill red'));
  info.append(badges, el('strong', row.display_name || 'Без імя'), el('small', 'ID · ' + row.owner_id));
  if (!row.image && row.kind !== 'user') info.append(el('p', 'Выява недаступная'));
  for (const r of row.reports) {
    const report = el('div', null, 'report');
    report.append(el('time', date.format(new Date(r.date))), el('div', reasons[r.reason] || r.reason));
    if (r.details) report.append(el('p', r.details));
    info.append(report);
  }
  const controls = el('div', null, 'row actions');
  for (const a of row.actions)
    controls.append(
      btn(decisions[a][0], () => modal(row, a), a.startsWith('dismiss') || a === 'restore' ? '' : 'red'),
    );
  box.append(info, controls);
  return box;
}
const count = (items) => items.reduce((sum, r) => sum + r.reports.length, 0);
function render() {
  const q = $('search').value.toLowerCase().trim(),
    reason = $('reason').value;
  const items = rows.filter(
    (r) =>
      (type === 'all' || r.kind === type) &&
      (!reason || r.reports.some((x) => x.reason === reason)) &&
      [r.display_name, r.owner_id, r.target, ...r.reports.map((x) => x.details)]
        .join(' ')
        .toLowerCase()
        .includes(q),
  );
  if ($('sort').value === 'new') items.reverse();
  if ($('sort').value === 'many') items.sort((a, b) => b.reports.length - a.reports.length);
  $('tabs').replaceChildren(
    ...Object.entries(types).map(([id, label]) => {
      const b = btn(label + ' · ' + count(rows.filter((r) => id === 'all' || r.kind === id)), () => {
        type = id;
        render();
      });
      b.setAttribute('aria-pressed', String(type === id));
      return b;
    }),
  );
  $('summary').textContent = 'Адкрытых скаргаў · ' + count(items) + '   /   Картак · ' + items.length;
  $('cases').replaceChildren(...items.map(card));
  if (!items.length) {
    const empty = el('div', null, 'empty');
    empty.append(
      el('h2', rows.length ? 'Супадзенняў няма' : 'Адкрытых скаргаў няма'),
      el(
        'p',
        rows.length
          ? 'Змяніце фільтры або пошукавы запыт.'
          : 'Новыя скаргі на фота, аватары і профілі з’явяцца тут пасля абнаўлення.',
      ),
    );
    $('cases').append(empty);
  }
}
async function request(payload) {
  const response = await fetch(api, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    redirect: 'error',
    cache: 'no-store',
  });
  if (!response.ok) throw Error(String(response.status));
  return response.json();
}
async function run(payload) {
  if (pending) return;
  pending = true;
  $('dashboard').inert = true;
  $('refresh').disabled = true;
  $('notice').textContent = payload ? 'Захоўваем рашэнне…' : 'Загружаем скаргі…';
  let message = '';
  try {
    if (payload) {
      try {
        await request(payload);
        message = 'Рашэнне захавана';
      } catch (e) {
        if (e.message === '401') throw e;
        message =
          e.message === '409'
            ? 'Скаргі змяніліся. Праверце картку яшчэ раз.'
            : 'Рашэнне не пацверджана. Праверце стан карткі.';
      }
    }
    const result = await request({ action: 'list' });
    rows = result.rows;
    sessionStorage.setItem(storage, key);
    $('key').value = '';
    $('session').hidden = $('dashboard').hidden = false;
    $('login').hidden = true;
    render();
    $('notice').textContent = message;
  } catch (e) {
    if (e.message === '401') {
      sessionStorage.removeItem(storage);
      $('key').value = '';
      $('notice').textContent = 'Няправільны ключ доступу';
    } else $('notice').textContent = message + ' Не ўдалося загрузіць скаргі. Паўтарыце спробу.';
    $('dashboard').hidden = true;
    $('login').hidden = false;
    $('cases').replaceChildren();
    rows = [];
  } finally {
    pending = false;
    $('dashboard').inert = false;
    $('refresh').disabled = false;
  }
}
for (const [id, label] of Object.entries(reasons)) $('reason').add(new Option(label, id));
$('search').oninput = $('sort').onchange = $('reason').onchange = render;
$('login').onsubmit = (e) => {
  e.preventDefault();
  if (!pending) {
    key = $('key').value.trim();
    run();
  }
};
$('logout').onclick = () => {
  sessionStorage.removeItem(storage);
  location.reload();
};
$('refresh').onclick = () => run();
$('note').oninput = () => ($('submit').disabled = !$('note').value.trim());
$('cancel').onclick = () => $('modal').close();
$('modal').onclose = () => {
  $('preview').removeAttribute('src');
  $('note').value = '';
  $('submit').onclick = null;
};
if (key) run();
