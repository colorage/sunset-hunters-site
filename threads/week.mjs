// Pure display rules for the /threads dashboard (tested in week.test.mjs).
export const LIMIT = 500;
export const PROD_API = 'https://jmanqrkidhlrdpxyzzno.supabase.co/functions/v1/threads';

export const WEEKDAYS = ['Нядзеля', 'Панядзелак', 'Аўторак', 'Серада', 'Чацвер', 'Пятніца', 'Субота'];
export const THEMES = {
  monday: 'Наступная функцыя?',
  tuesday: 'Краіна без фота',
  wednesday: 'Лепшы ўспамін пра захад',
  thursday: 'Цікавы факт',
  friday: 'Лепшае месца ў горадзе',
  saturday: 'Навінкі тыдня',
  sunday: 'Навіны супольнасці',
};
export const KINDS = {
  compliment: 'Камплімэнты',
  monday: 'Пн · Функцыя',
  tuesday: 'Аўт · Краіна',
  wednesday: 'Ср · Успамін',
  thursday: 'Чц · Факты',
  friday: 'Пт · Горад',
};
export const HINTS = {
  compliment: 'Камплімэнты пад чужымі фота, як пішуць людзі: 1–3 англійскія словы, можна з адным эмодзі (Stunning 😍). Без спасылак і @згадак.',
  monday: 'Пытанне пра наступную функцыю. Апытанне задаецца ў картцы панядзелка.',
  tuesday: 'Шаблон з {country}: падстаўляецца самая населеная краіна без фота.',
  wednesday: 'Пытанне пра лепшы ўспамін і просьба паказаць апошні захад.',
  thursday: 'Факты не паўтараюцца. Тэгі чаргуюцца: sunset → sun → habits → spots.',
  friday: 'Шаблон з {city}: падстаўляецца найбуйнейшы горад свету, адкуль яшчэ няма фота.',
};
export const TAGS = { sunset: '🌅 sunset', sun: '☀️ sun', habits: '🌿 habits', spots: '📍 spots' };

const POST_NOTES = {
  no_facts: 'Неапублікаваныя факты скончыліся. Дадайце новыя ў «Фразах».',
  no_phrases: 'Няма ўключаных фраз для гэтага дня.',
  no_countries: 'Краіны без фота скончыліся.',
  no_cities: 'Пакуль няма гарадоў з фота.',
  too_long: 'Тэкст даўжэйшы за 500 сімвалаў.',
  no_commits: 'За апошнія 7 дзён няма камітаў з навінкамі.',
  dry_run: 'Тэставы рэжым: допіс не адпраўлены.',
  interrupted: 'Публікацыя перарвалася. Праверце профіль у Threads перад паўторам.',
  published_earlier: 'Допіс быў апублікаваны раней, спасылка невядомая.',
};
const REPLY_REASONS = {
  not_sunset: 'Не захад',
  moderation: 'Не прайшло мадэрацыю',
  screen_error: 'Праверка недаступная',
  no_phrase: 'Няма новага кампліменту для аўтара',
  dry_run: 'Тэставы рэжым',
  manual: 'Прапушчана',
  expired: 'Час скончыўся',
  interrupted: 'Перарвана',
};
const MESSAGES = {
  dry_run: 'Уключаны тэставы рэжым. Выключыце яго ў «Наладах», каб публікаваць.',
  paused: 'Праверце, ці ўключаныя камплімэнты і ці зададзены дзённы ліміт.',
  search: 'Не ўдалося выканаць пошук у Threads.',
  not_connected: 'Спачатку падключыце акаўнт Threads.',
  state: 'Стан допісу змяніўся. Праверце картку.',
  no_text: 'Няма тэксту для публікацыі.',
  threads: 'Threads не прыняў допіс. Падрабязнасці ў картцы.',
  github: 'Не ўдалося атрымаць каміты з GitHub.',
  no_github: 'На серверы не зададзены THREADS_GITHUB_TOKEN.',
  token: 'Threads не прыняў токен.',
  duplicate: 'Такая фраза ўжо ёсць.',
  text: 'Тэкст пусты або даўжэйшы за ліміт.',
  poll: 'Апытанне: 2–4 розныя варыянты па 1–25 сімвалаў.',
  placeholder: 'Шаблон павінен змяшчаць {country} або {city}.',
  tag: 'Абярыце тэг факту.',
  link: 'У кампліментах нельга спасылкі і @згадкі.',
  timezone: 'Невядомы часавы пояс.',
  day: 'Гэты дзень нельга змяніць.',
};

// Threads counts characters (code points), like the server.
export const count = (text) => [...String(text ?? '')].length;

export function pollOptions(values) {
  const filled = values.map((v) => String(v ?? '').trim()).filter(Boolean);
  if (!filled.length) return { ok: true, options: null };
  if (filled.length < 2 || filled.length > 4 || filled.some((v) => count(v) > 25)) return { ok: false };
  if (new Set(filled.map((v) => v.toLowerCase())).size !== filled.length) return { ok: false };
  return { ok: true, options: filled };
}

export function formatDay(day) {
  const [y, m, d] = day.split('-');
  return `${WEEKDAYS[new Date(Date.UTC(+y, m - 1, +d)).getUTCDay()]}, ${d}.${m}`;
}
export const hourLabel = (h) => String(h).padStart(2, '0') + ':00';

export function postBadge(post, settings) {
  switch (post.status) {
    case 'published':
      return ['Апублікавана', 'green'];
    case 'publishing':
      return ['Публікуецца', 'blue'];
    case 'skipped':
      return ['Прапушчана', ''];
    case 'failed':
      return ['Памылка', 'red'];
    case 'blocked':
      return ['Няма зместу', 'red'];
    case 'missed':
      return post.error === 'dry_run' ? ['Тэставы рэжым', 'gold'] : ['Не апублікавана', ''];
    default:
      if (post.kind === 'saturday') return ['Чакае вашай публікацыі', 'gold'];
      if (!settings.posts_enabled) return ['Аўтапублікацыя выключана', 'gold'];
      return ['Запланавана · ' + hourLabel(settings.post_hour), 'blue'];
  }
}

export function postNote(post) {
  if (!post.error) return post.status === 'failed' && post.container_id ? POST_NOTES.interrupted : '';
  if (POST_NOTES[post.error]) return POST_NOTES[post.error];
  const detail = post.error.startsWith('github: ') ? 'GitHub: ' + post.error.slice(8) : 'Threads: ' + post.error;
  return post.status === 'failed' && post.container_id
    ? detail + '\nВынік не пацверджаны. Праверце профіль у Threads перад паўторам.'
    : detail;
}

// Which buttons a card offers in its current state.
export function actionsFor(post) {
  if (['draft', 'blocked', 'failed'].includes(post.status)) {
    return [
      'save',
      post.kind === 'saturday' ? 'refresh_repo' : 'regenerate',
      'skip',
      ...(post.status === 'blocked' && !post.text ? [] : ['publish']),
    ];
  }
  if (post.status === 'skipped') return ['save', 'restore'];
  if (post.status === 'missed') return post.kind === 'saturday' ? ['refresh_repo', 'publish'] : ['publish'];
  return [];
}

// The Threads topic ("Community or topic" in the app) the post is published with.
function topicNote(post) {
  if (post.source?.topic_error) return '. Threads не прыняў тэму, пост выйшаў без яе';
  return post.topic ? '. Тэма ў Threads: ' + post.topic : '';
}

export function sourceNote(post) {
  const s = post.source || {};
  if (post.kind === 'tuesday' && s.country_name) return 'Краіна: ' + s.country_name + topicNote(post);
  if (post.kind === 'friday' && s.city) return 'Горад: ' + s.city + (s.country_name ? ', ' + s.country_name : '') + topicNote(post);
  if (post.kind === 'thursday' && s.tag) return 'Тэг: ' + (TAGS[s.tag] || s.tag);
  if (post.kind === 'saturday' && Array.isArray(s.commits)) {
    const count = 'Камітаў з навінкамі: ' + s.commits.length;
    if (s.composer !== 'list') return count;
    return count + '. Тэкст — проста спіс камітаў' + (s.compose_error ? ' (OpenAI: ' + s.compose_error + ')' : '') + ', адрэдагуйце перад публікацыяй.';
  }
  if (post.kind === 'sunday') return 'Лічбы абнаўляюцца ў момант публікацыі.';
  return '';
}

export function previewImage(value) {
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && !url.username && !url.password && !url.port &&
        /(^|\.)(cdninstagram\.com|fbcdn\.net|threads\.com|threads\.net)$/.test(url.hostname)) return url.href;
  } catch {
    // Older entries may have no image. Keep the link to the original post.
  }
  return null;
}

export function canSendReply(reply, today, settings) {
  return reply.status === 'preview' && reply.day === today && settings.connected &&
    settings.compliments_enabled && !settings.compliments_paused_reason && !settings.dry_run;
}

export function replyBadge(reply) {
  switch (reply.status) {
    case 'sent':
      return ['Адпраўлена', 'green'];
    case 'preview':
      return ['Чакае рашэння', 'gold'];
    case 'sending':
      return ['Адпраўляецца', 'blue'];
    case 'failed':
      return ['Памылка', 'red'];
    default:
      return [REPLY_REASONS[reply.error] || 'Прапушчана', ''];
  }
}

export function message(code, status) {
  if (status === 401) return 'Няправільны ключ доступу';
  return MESSAGES[code] || 'Не ўдалося выканаць дзеянне. Паспрабуйце яшчэ раз.';
}

// A local preview may point at a stub: /threads/?api=http://localhost:8787/threads
export function apiFrom(location) {
  const local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  const override = local && new URLSearchParams(location.search).get('api');
  return override && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(override) ? override : PROD_API;
}
