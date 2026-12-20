import { t } from './i18n.mjs';

// Pure display rules for the /threads dashboard (tested in week.test.mjs).
export const LIMIT = 500;
export const PROD_API = 'https://jmanqrkidhlrdpxyzzno.supabase.co/functions/v1/threads';

export const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
export const THEMES = {
  monday: 'featureTheme',
  tuesday: 'countryTheme',
  wednesday: 'memoryTheme',
  thursday: 'factTheme',
  friday: 'cityTheme',
  saturday: 'newsTheme',
  sunday: 'communityTheme',
};
export const KINDS = {
  compliment: 'compliments',
  monday: 'featureTab',
  tuesday: 'countryTab',
  wednesday: 'memoryTab',
  thursday: 'factTab',
  friday: 'cityTab',
};
export const HINTS = {
  compliment: 'complimentHint',
  monday: 'featureHint',
  tuesday: 'countryHint',
  wednesday: 'memoryHint',
  thursday: 'factHint',
  friday: 'cityHint',
};
export const TAGS = { sunset: '🌅 sunset', sun: '☀️ sun', habits: '🌿 habits', spots: '📍 spots' };

const POST_NOTES = {
  no_facts: 'noFacts',
  no_phrases: 'noPhrases',
  no_countries: 'noCountries',
  no_cities: 'noCities',
  too_long: 'tooLong',
  no_commits: 'noCommits',
  dry_run: 'postTest',
  interrupted: 'interruptedPost',
  published_earlier: 'alreadyPublished',
};
const REPLY_REASONS = {
  not_sunset: 'notSunset',
  moderation: 'moderation',
  screen_error: 'noScreen',
  no_phrase: 'noPhrase',
  dry_run: 'testMode',
  manual: 'skipStatus',
  expired: 'expired',
  interrupted: 'interrupted',
};
const MESSAGES = {
  dry_run: 'testModeError',
  paused: 'pausedError',
  search: 'searchError',
  not_connected: 'connectFirst',
  state: 'changed',
  no_text: 'noText',
  threads: 'threadsError',
  github: 'githubError',
  no_github: 'missingGithub',
  token: 'tokenError',
  duplicate: 'duplicate',
  text: 'textError',
  poll: 'pollError',
  placeholder: 'placeholderError',
  tag: 'tagError',
  link: 'linkError',
  timezone: 'timezoneError',
  day: 'dayError',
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
  const weekday = WEEKDAYS[new Date(Date.UTC(+y, m - 1, +d)).getUTCDay()];
  return `${t(weekday)}, ${d}.${m}`;
}
export const hourLabel = (h) => String(h).padStart(2, '0') + ':00';

export function postBadge(post, settings) {
  switch (post.status) {
    case 'published':
      return [t('published'), 'green'];
    case 'publishing':
      return [t('publishing'), 'blue'];
    case 'skipped':
      return [t('skipStatus'), ''];
    case 'failed':
      return [t('error'), 'red'];
    case 'blocked':
      return [t('blocked'), 'red'];
    case 'missed':
      return post.error === 'dry_run' ? [t('testMode'), 'gold'] : [t('missed'), ''];
    default:
      if (post.kind === 'saturday') return [t('publishManually'), 'gold'];
      if (!settings.posts_enabled) return [t('autoOff'), 'gold'];
      return [t('scheduled') + hourLabel(settings.post_hour), 'blue'];
  }
}

export function postNote(post) {
  if (!post.error) return post.status === 'failed' && post.container_id ? t(POST_NOTES.interrupted) : '';
  if (POST_NOTES[post.error]) return t(POST_NOTES[post.error]);
  const detail = post.error.startsWith('github: ') ? 'GitHub: ' + post.error.slice(8) : 'Threads: ' + post.error;
  return post.status === 'failed' && post.container_id
    ? detail + t('uncertain')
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
  if (post.source?.topic_error) return t('topicError');
  return post.topic ? t('topic') + post.topic : '';
}

export function sourceNote(post) {
  const s = post.source || {};
  if (post.kind === 'tuesday' && s.country_name) return t('country') + s.country_name + topicNote(post);
  if (post.kind === 'friday' && s.city) return t('city') + s.city + (s.country_name ? ', ' + s.country_name : '') + topicNote(post);
  if (post.kind === 'thursday' && s.tag) return t('tagLabel') + (TAGS[s.tag] || s.tag);
  if (post.kind === 'saturday' && Array.isArray(s.commits)) {
    const count = t('commitCount') + s.commits.length;
    if (s.composer !== 'list') return count;
    return count + t('commitList') + (s.compose_error ? ' (OpenAI: ' + s.compose_error + ')' : '') + t('editBefore');
  }
  if (post.kind === 'sunday') return t('refreshStats');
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
      return [t('sentStatus'), 'green'];
    case 'preview':
      return [t('previewStatus'), 'gold'];
    case 'sending':
      return [t('sending'), 'blue'];
    case 'failed':
      return [t('error'), 'red'];
    default:
      return [t(REPLY_REASONS[reply.error] || 'skipStatus'), ''];
  }
}

export function message(code, status) {
  if (status === 401) return t('wrongKey');
  return t(MESSAGES[code] || 'genericError');
}

// A local preview may point at a stub: /threads/?api=http://localhost:8787/threads
export function apiFrom(location) {
  const local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  const override = local && new URLSearchParams(location.search).get('api');
  return override && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(override) ? override : PROD_API;
}
