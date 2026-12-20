import { setLanguage, t } from './i18n.mjs';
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
  canSendReply,
  previewImage,
  sourceNote,
  TAGS,
  THEMES,
} from './week.mjs?v=lang1';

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

// Capture only the interface labels in the original markup, before rendering any user content.
const languageKey = 'threads-language';
const languageButtons = $('language').querySelectorAll('button');
const labels = [];
for (const [selector, property, source] of [
  ['[data-en]', 'textContent', 'en'],
  ['[data-en-label]', 'ariaLabel', 'enLabel'],
  ['[data-en-placeholder]', 'placeholder', 'enPlaceholder'],
]) {
  for (const element of document.querySelectorAll(selector)) {
    labels.push({ element, property, be: element[property], en: element.dataset[source] });
  }
}

function showLanguage(value) {
  const lang = setLanguage(value);
  document.documentElement.lang = lang;
  for (const button of languageButtons) button.setAttribute('aria-pressed', String(button.lang === lang));
  for (const label of labels) label.element[label.property] = label[lang];
  $('notice').textContent = '';
  if (data) render();
}

for (const button of languageButtons) {
  button.onclick = () => {
    if (busy || button.lang === document.documentElement.lang) return;
    showLanguage(button.lang);
    try {
      localStorage.setItem(languageKey, button.lang);
    } catch {
      // The switch still works when browser storage is disabled.
    }
  };
}
let preferredLanguage;
try {
  preferredLanguage = localStorage.getItem(languageKey);
} catch {
  preferredLanguage = 'be';
}
showLanguage(preferredLanguage);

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
  $('language').inert = true;
  $('dashboard').inert = true;
  $('notice').textContent = t('loading');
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
      $('language').inert = false;
      $('dashboard').inert = false;
      return;
    }
    notice = message(e.message, e.status);
    try {
      data = await request({ action: 'list' });
    } catch {
      notice += t('reloadError');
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
  $('language').inert = false;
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
  if (!s.connected) alert(t('connectHint'));
  if (s.dry_run)
    alert(
      t('testHint'),
      'soft',
      button(t('disableTest'), () => {
        if (confirm(t('confirmDisable')))
          run([{ action: 'settings', dry_run: false }], t('testOff'));
      }),
    );
  if (s.compliments_paused_reason)
    alert(
      t('paused') + s.compliments_paused_reason,
      '',
      button(t('resume'), () => run([{ action: 'settings', resume: true }], t('resumed'))),
    );
  if (s.last_error) alert(t('lastRun') + s.last_error);
  if (s.connected && s.token_expires_at && Date.parse(s.token_expires_at) - Date.now() < 7 * 864e5)
    alert(t('expiresSoon') + date(s.token_expires_at) + t('replaceToken'));
  const last = s.compliments_last_run;
  if (s.compliments_enabled && last && last.found === 0)
    alert(
      t('emptySearch'),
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
    [t('nextPost'), next ? formatDay(next.day) + ' · ' + hourLabel(s.post_hour) : s.posts_enabled ? '—' : t('off')],
    [t('publishedWeek'), data.posts.filter((p) => p.status === 'published' && p.day < today).length],
    [
      t('todayCompliments'),
      replies.filter((r) => r.status === 'sent').length + ' / ' + replies.filter((r) => ['sent', 'preview', 'sending'].includes(r.status)).length,
    ],
    [t('newFacts'), data.phrases.filter((p) => p.kind === 'thursday' && p.enabled && !p.uses).length],
    [t('expiry'), s.connected && s.token_expires_at ? date(s.token_expires_at) : t('disconnected')],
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
  $('modal-title').textContent = t('publishOn') + formatDay(post.day) + '?';
  $('modal-text').textContent = text;
  $('modal-poll').textContent = poll?.length ? t('poll') + poll.join(' · ') : '';
  $('confirm').onclick = () => {
    $('modal').close();
    const steps = dirty ? [{ action: 'save_post', day: post.day, text, poll }] : [];
    run([...steps, { action: 'publish', day: post.day, confirmed: true }], t('posted'), () =>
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
  info.append(head, el('small', t(THEMES[post.kind]) + (post.kind === 'saturday' ? t('manualOnly') : '')));

  const actions = actionsFor(post);
  const editable = actions.includes('save');
  const edit = edits.get(post.day);
  const area = el('textarea');
  area.rows = post.kind === 'sunday' ? 11 : ['saturday', 'thursday'].includes(post.kind) ? 8 : 5;
  area.value = edit?.text ?? post.text;
  area.readOnly = !editable;
  area.setAttribute('aria-label', t('postText') + formatDay(post.day));
  if (post.kind === 'saturday' && !area.value && editable)
    area.placeholder = data.services.github
      ? t('loadCommits')
      : t('writeManually');
  const counter = el('div', null, 'counter');
  info.append(area, counter);

  const pollInputs = [];
  if (post.kind === 'monday') {
    const poll = el('div', null, 'poll');
    const values = edit?.poll ?? post.poll ?? [];
    for (let i = 0; i < 4; i++) {
      const input = el('input');
      input.maxLength = 25;
      input.placeholder = t('option') + 'ABCD'[i];
      input.value = values[i] ?? '';
      input.readOnly = !editable;
      input.setAttribute('aria-label', t('pollOption') + 'ABCD'[i]);
      pollInputs.push(input);
      poll.append(input);
    }
    info.append(el('small', t('pollHint')), poll);
  }
  const note = postNote(post);
  if (note) info.append(el('p', note, 'note warn'));
  const source = sourceNote(post);
  if (source) info.append(el('small', source));
  if (post.edited && editable) info.append(el('small', t('edited')));
  if (safeThreads(post.permalink)) info.append(link(t('openThreads'), post.permalink));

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
  const discard = () => !isDirty() || confirm(t('discard'));
  const labels = {
    save: [t('save'), () => {
      const { text, poll } = current();
      run([{ action: 'save_post', day: post.day, text, poll: poll.options }], t('saved'), () => edits.delete(post.day));
    }],
    regenerate: [t('another'), () => {
      if (discard()) run([{ action: 'regenerate', day: post.day }], t('regenerated'), () => edits.delete(post.day));
    }],
    refresh_repo: [t('refreshRepo'), () => {
      if (discard() && (!post.edited || confirm(t('replacePost'))))
        run([{ action: 'refresh_repo', day: post.day }], t('weeklyDraft'), () => edits.delete(post.day));
    }],
    skip: [t('skip'), () => run([{ action: 'skip', day: post.day }], t('daySkipped'))],
    restore: [t('restore'), () => run([{ action: 'restore', day: post.day }], t('restored'))],
    publish: [t('publishNow'), () => {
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
  head.append(el('strong', formatDay(post.day)), el('small', t(THEMES[post.kind])), pill(postBadge(post, data.settings)));
  left.append(head);
  if (post.text) left.append(el('p', post.text.length > 220 ? post.text.slice(0, 220) + '…' : post.text, 'note'));
  const note = postNote(post);
  if (note) left.append(el('p', note, 'note warn'));
  const right = el('div', null, 'row');
  if (safeThreads(post.permalink)) right.append(link(t('open'), post.permalink));
  for (const action of actionsFor(post).filter((a) => a === 'publish' || a === 'refresh_repo')) {
    right.append(
      action === 'publish'
        ? button(t('publish'), () => openPublish(post, post.text, post.poll, false), 'primary')
        : button(t('refreshRepo'), () => run([{ action: 'refresh_repo', day: post.day }], t('commitDraft'))),
    );
  }
  item.append(left, right);
  return item;
}

function replyCard(r, example = false) {
  const item = el('article');
  const url = safeThreads(r.target_permalink);
  const head = el('div', null, 'row');
  const author = '@' + r.target_username;
  head.append(url ? link(author, url) : el('span', author), pill(example ? [t('example'), 'blue'] : replyBadge(r)));
  const top = el('div', null, 'info');
  top.append(head);
  item.append(top);

  const info = el('div', null, 'info');
  const fallback = el('small', t('noImage'));
  const src = previewImage(r.target_media_url);
  if (src) {
    const image = el('img');
    image.loading = 'lazy';
    image.referrerPolicy = 'no-referrer';
    image.alt = t('photoBy') + author;
    image.onerror = () => image.replaceWith(fallback);
    image.src = src;
    if (url) {
      const original = link('', url);
      original.append(image);
      item.append(original);
    } else item.append(image);
  } else info.append(fallback);
  if (r.target_text) info.append(el('p', r.target_text, 'caption'));
  if (!example) info.append(el('small', time(r.sent_at || r.queued_at)));
  if (r.status === 'failed') info.append(el('p', 'Threads: ' + (r.error || t('sendError')), 'note warn'));
  item.append(info);

  const answer = el('div', null, 'answer');
  if (r.text) answer.append(el('small', t('compliment')), el('strong', r.text));
  if (example) {
    answer.append(el('p', t('ownPost'), 'note'));
  } else if (r.status === 'preview' && r.day === data.today) {
    const actions = el('div', null, 'row');
    const send = button(t('send'), () => {
      send.textContent = t('sendingNow');
      send.disabled = true;
      run([{ action: 'reply_send', id: r.id, confirmed: true }], t('sentTo') + author);
    }, 'primary');
    send.disabled = !canSendReply(r, data.today, data.settings);
    actions.append(button(t('skip'), () =>
      run([{ action: 'reply_skip', id: r.id }], t('skippedPost'))), send);
    answer.append(actions);
  }
  item.append(answer);
  return item;
}

function replies() {
  const filter = $('reply-filter').value;
  const s = data.settings;
  const last = s.compliments_last_run;
  const today = data.replies.filter((r) => r.day === data.today);
  const parts = [s.compliments_enabled
    ? t('searchPlan', { time: hourLabel(s.compliment_hour), limit: s.compliments_per_day, query: s.search_query })
    : t('disabled')];
  parts.push(t('sendHint') + s.timezone + ').');
  if (last) parts.push(t('searchStats', { time: time(last.at), found: last.found, eligible: last.eligible }));
  $('compliment-summary').textContent = parts.join(' ');
  $('reply-search').hidden = !!today.length;
  $('reply-search').disabled = !s.connected || !s.compliments_enabled || !!s.compliments_paused_reason || !s.compliments_per_day;
  const rows = filter && filter !== 'preview'
    ? data.replies.filter((r) => r.status === filter).sort((a, b) => b.queued_at.localeCompare(a.queued_at))
    : today.filter((r) => !filter || r.status === 'preview');
  const cards = rows.map((r) => replyCard(r));
  if (!filter && !today.length && last?.example) {
    cards.push(replyCard(last.example, true));
    $('compliment-summary').textContent += t('ownOnly');
  }
  $('replies').replaceChildren(...(cards.length ? cards : [el('p', filter ? t('noMatches') : t('noPreviews'), 'muted')]));
}

function phrases() {
  $('phrase-tabs').replaceChildren(
    ...Object.entries(KINDS).map(([id, label]) => {
      const list = data.phrases.filter((p) => p.kind === id);
      const fresh = id === 'thursday' ? t('unused') + list.filter((p) => p.enabled && !p.uses).length : '';
      const b = button(`${t(label)} · ${list.length}${fresh}`, () => {
        kind = id;
        phrases();
      });
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-pressed', String(kind === id));
      return b;
    }),
  );
  $('phrase-hint').textContent = t(HINTS[kind]);
  $('phrase-tag').hidden = kind !== 'thursday';
  $('phrase-text').placeholder =
    kind === 'tuesday' ? t('countryExample') : kind === 'friday' ? t('cityExample') : t('phrasePlaceholder');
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
      area.setAttribute('aria-label', t('phraseText'));
      left.append(area);
      let tag = null;
      const meta = el('div', null, 'row');
      meta.style.justifyContent = 'flex-start';
      if (kind === 'thursday') {
        tag = el('select');
        tag.setAttribute('aria-label', t('tag'));
        for (const [id, label] of Object.entries(TAGS)) tag.add(new Option(label, id));
        tag.value = phraseEdits.get(p.id)?.tag ?? p.tag;
        meta.append(tag);
      }
      meta.append(
        el(
          'small',
          (p.uses ? t('phraseUses', { uses: p.uses, date: date(p.used_at) }) : t('neverUsed')) +
            (kind === 'thursday' && p.uses ? t('noRepeat') : ''),
        ),
      );
      left.append(meta);
      const right = el('div', null, 'row');
      const enabled = el('input');
      enabled.type = 'checkbox';
      enabled.checked = p.enabled;
      enabled.setAttribute('aria-label', t('enabled'));
      enabled.onchange = () => run([{ action: 'phrase_update', id: p.id, enabled: enabled.checked }], enabled.checked ? t('enabledPhrase') : t('disabledPhrase'));
      const toggle = el('label', null, 'row');
      toggle.append(enabled, el('span', t('enabled')));
      const save = button(t('save'), () =>
        run([{ action: 'phrase_update', id: p.id, text: area.value.trim(), ...(tag ? { tag: tag.value } : {}) }], t('savedPhrase'), () =>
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
          t('delete'),
          () => {
            if (confirm(t('deleteConfirm'))) run([{ action: 'phrase_delete', id: p.id }], t('deleted'), () => phraseEdits.delete(p.id));
          },
          'danger',
        ),
      );
      item.append(left, right);
      return item;
    }),
  );
}

const millions = (n) => (n >= 1e9 ? (n / 1e9).toFixed(2) + t('billion') : n >= 1e6 ? (n / 1e6).toFixed(1) + t('million') : Math.round(n / 1e3) + t('thousand'));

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
          item(c.name, millions(c.population), button(t('skip'), () => run([{ action: 'country_skip', code: c.code }], c.name + t('countrySkipped')))),
        )
      : [el('p', t('countriesEmpty'), 'muted')]),
  );
  $('used-countries').replaceChildren(
    ...(used.length
      ? used.map((c) => item(c.name, date(c.used_at), button(t('restore'), () => run([{ action: 'country_restore', code: c.code }], c.name + t('countryBack')))))
      : [el('p', t('noCountriesUsed'), 'muted')]),
  );
}

function cities() {
  if (!data.cities) return;
  const { next, used } = data.cities;
  $('next-cities').replaceChildren(
    ...(next.length
      ? next.map((c) =>
          queueItem(c.city, `${c.country} · ${millions(c.population)}`,
            button(t('skip'), () => run([{ action: 'city_skip', key: c.key }], c.city + t('citySkipped')))),
        )
      : [el('p', t('citiesEmpty'), 'muted')]),
  );
  $('used-cities').replaceChildren(
    ...(used.length
      ? used.map((c) => queueItem(c.city, `${c.country} · ${date(c.used_at)}`,
          button(t('restore'), () => run([{ action: 'city_restore', key: c.key }], c.city + t('cityBack')))))
      : [el('p', t('noCitiesUsed'), 'muted')]),
  );
}

function settings() {
  const s = data.settings;
  $('account').textContent = s.connected
    ? t('accountName', { name: s.username }) + (s.token_expires_at ? t('tokenValid', { date: date(s.token_expires_at) }) : '')
    : t('noAccount');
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
  $('history').replaceChildren(...(past.length ? past.map(historyItem) : [el('p', t('empty'), 'muted')]));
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
  if (data && data.settings.dry_run && !payload.dry_run && !confirm(t('confirmDisable'))) return;
  run([payload], t('settingsSaved'), () => (settingsDirty = false));
};
$('phrase-add').onclick = () => {
  const text = $('phrase-text').value.trim();
  if (!text) return;
  run([{ action: 'phrase_add', kind, text, ...(kind === 'thursday' ? { tag: $('phrase-tag').value } : {}) }], t('phraseAdded'), () => ($('phrase-text').value = ''));
};
$('connect').onclick = () => {
  const token = $('token').value.trim();
  if (!token) return;
  run([{ action: 'connect', token }], t('connected'), () => ($('token').value = ''));
};
$('reply-filter').onchange = replies;
$('reply-search').onclick = () => {
  $('reply-filter').value = '';
  run([{ action: 'reply_search' }], t('searchDone'));
};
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
