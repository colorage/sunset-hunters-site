const PROD_API = 'https://jmanqrkidhlrdpxyzzno.supabase.co/functions/v1/admin-collab';
export const MIN_SUNSET_POSTS = 5;
export const lists = {
  sunset: { label: '#sunset', platforms: ['instagram', 'threads'] },
  reviews: { label: 'Агляды аплікацый', platforms: ['youtube', 'instagram'] },
  design: { label: 'Дызайн-блогі', platforms: ['threads', 'dribbble'] },
};
export const platforms = {
  instagram: 'Instagram',
  threads: 'Threads',
  youtube: 'YouTube',
  dribbble: 'Dribbble',
};
export const languages = { en: 'Англійская', pl: 'Польская', be: 'Беларуская', ru: 'Руская' };
export const statuses = {
  new: ['Новы', ''],
  sent: ['Напісалі', 'blue'],
  replied: ['Адказаў', 'gold'],
  agreed: ['Дамовіліся', 'green'],
  published: ['Апублікавана', 'green'],
  declined: ['Адмовіўся', 'red'],
  unfit: ['Не падыходзіць', 'red'],
};
const editable = [
  'list',
  'platform',
  'handle',
  'name',
  'url',
  'followers',
  'language',
  'topic',
  'example_url',
  'contact',
  'sunset_posts',
  'checked_at',
  'status',
  'contacted_at',
  'note',
];

export function apiFrom(location) {
  const local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  const override = local && new URLSearchParams(location.search).get('api');
  return override && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(override) ? override : PROD_API;
}
export function localDay(date = new Date()) {
  const two = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}
export function profileUrl(platform, handle) {
  const h = encodeURIComponent(handle.trim().replace(/^@/, ''));
  return {
    instagram: `https://www.instagram.com/${h}/`,
    threads: `https://www.threads.com/@${h}`,
    youtube: `https://www.youtube.com/@${h}`,
    dribbble: `https://dribbble.com/${h}`,
  }[platform];
}
export function safeUrl(value) {
  return typeof value === 'string' && /^https:\/\//.test(value) ? value : null;
}
export function payload(row) {
  return Object.fromEntries(editable.map((key) => [key, row[key] ?? null]));
}
// The first move to "sent" records the contact date; later changes keep it.
export function withStatus(row, status, today = localDay()) {
  const contacted_at = status === 'sent' && !row.contacted_at ? today : row.contacted_at;
  return { ...row, status, contacted_at };
}
export function belowRule(row) {
  return row.list === 'sunset' && (row.sunset_posts == null || row.sunset_posts < MIN_SUNSET_POSTS);
}
export function filterRows(rows, { list, query = '', status = '', platform = '', language = '' }) {
  const q = query.trim().toLowerCase().replace(/^@/, '');
  return rows.filter(
    (r) =>
      r.list === list &&
      (!status || r.status === status) &&
      (!platform || r.platform === platform) &&
      (!language || r.language === language) &&
      [r.handle, r.name, r.topic, r.note, r.contact].some((v) => (v ?? '').toLowerCase().includes(q)),
  );
}
export function countStatuses(rows, list) {
  const counts = Object.fromEntries(Object.keys(statuses).map((s) => [s, 0]));
  for (const r of rows) if (r.list === list) counts[r.status]++;
  return counts;
}
export function compact(n) {
  if (n == null) return '—';
  const short = (v) => String(Math.floor(v * 10) / 10).replace('.', ',');
  return n >= 1e6 ? short(n / 1e6) + ' млн' : n >= 1000 ? short(n / 1000) + ' тыс.' : String(n);
}
export function showDay(day) {
  return day ? day.split('-').reverse().join('.') : '—';
}
