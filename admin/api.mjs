// Where the dashboards find Supabase (tested in api.test.mjs).
export const PROD_URL = 'https://jmanqrkidhlrdpxyzzno.supabase.co';

// A local preview may point at a stub of Supabase Auth and the functions: /admin/?api=http://localhost:8787
export function previewUrl(location) {
  if (!/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) return null;
  const value = new URLSearchParams(location.search).get('api') ?? '';
  return /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(value) ? value : null;
}
