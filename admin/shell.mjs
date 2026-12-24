// The navigation bar and Google sign-in shared by every page under /admin.
// Signing in only identifies the visitor: each Edge Function decides who is an administrator.
import { PROD_URL, previewUrl } from './api.mjs';

// The publishable key from the web app. It gives no access by itself.
const ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImptYW5xcmtpZGhscmRweHl6em5vIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjE3NTk0OTEsImV4cCI6MjA3NzMzNTQ5MX0.sLhqfc3i2NEon_4ulCVx9Vro_Y8HmDFEJVvwutJbvqI';
const PAGES = [
  ['/admin/', 'Статыстыка', 'Statistics'],
  ['/admin/moderate/', 'Скаргі', 'Reports'],
  ['/admin/insta/', 'Instagram', 'Instagram'],
  ['/admin/threads/', 'Threads', 'Threads'],
  ['/admin/collab/', 'Калабарацыі', 'Collaborations'],
];
const COPY = {
  title: ['Уваход для адміністратара', 'Administrator sign-in'],
  hint: ['Увайдзіце праз Google-акаўнт, які мае доступ да адмінкі.', 'Use a Google account that has access to the dashboards.'],
  google: ['Увайсці праз Google', 'Sign in with Google'],
  another: ['Выбраць іншы акаўнт', 'Choose another account'],
  expired: ['Сесія скончылася. Увайдзіце яшчэ раз.', 'Your session has ended. Sign in again.'],
  denied: ['Акаўнт {email} не мае доступу да адмінкі.', '{email} doesn’t have access to the dashboards.'],
  failed: ['Не ўдалося ўвайсці праз Google. Паспрабуйце яшчэ раз.', 'Google sign-in didn’t work. Try again.'],
  offline: ['Не ўдалося праверыць сесію. Абнавіце старонку.', 'Your session couldn’t be checked. Reload the page.'],
};
const text = (key) => COPY[key][document.documentElement.lang === 'en' ? 1 : 0];

const preview = previewUrl(location);
const suffix = preview ? '?api=' + encodeURIComponent(preview) : '';
const base = preview ?? PROD_URL;
// A separate storage key keeps this session apart from the member's own one in the web app at /app.
const { auth } = window.supabase.createClient(base, ANON_KEY, {
  auth: { storageKey: 'shc-admin-auth', flowType: 'pkce' },
});

// The access keys these pages used before Google sign-in must not stay in the browser.
for (const key of ['shc-stats-key', 'insta-key', 'threads-key', 'collab-key', 'report-review-key']) {
  localStorage.removeItem(key);
  sessionStorage.removeItem(key);
}

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

const nav = el('nav', { className: 'adm-tabs', ariaLabel: 'Адмінка' });
nav.dataset.enLabel = 'Admin';
for (const [path, be, en] of PAGES) {
  const link = el('a', { href: path + suffix, textContent: be });
  link.dataset.en = en;
  if (location.pathname.replace(/index\.html$/, '') === path) link.setAttribute('aria-current', 'page');
  nav.append(link);
}
const email = el('span', { className: 'adm-email' });
const signOutButton = el('button', { type: 'button', textContent: 'Выйсці' });
signOutButton.dataset.en = 'Sign out';
const account = el('div', { className: 'adm-account', hidden: true }, email, signOutButton);
const bar = el(
  'header',
  { className: 'adm-bar' },
  el('a', { className: 'adm-logo', href: '/' }, el('img', { src: '/LogotypeRectangle.svg', alt: 'Sunset Hunters Club' })),
  nav,
  account,
);

const title = el('h2');
const hint = el('p');
const status = el('p', { className: 'adm-status' });
status.setAttribute('role', 'alert');
const google = el('button', { type: 'button', className: 'adm-google' });
const login = el('section', { className: 'adm-login', hidden: true }, title, hint, google, status);
document.body.prepend(bar, login);

let page;
let user = null;

function showLogin(message = '', { denied = false } = {}) {
  page?.reset();
  if (page) page.content.hidden = true;
  title.textContent = text('title');
  hint.textContent = text('hint');
  google.textContent = text(denied ? 'another' : 'google');
  google.disabled = false;
  status.textContent = message;
  account.hidden = !denied;
  login.hidden = false;
}

google.onclick = async () => {
  google.disabled = true;
  status.textContent = '';
  const { error } = await auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: location.origin + location.pathname + suffix, queryParams: { prompt: 'select_account' } },
  });
  if (error) showLogin(text('failed'));
};

async function signOut(message) {
  user = null;
  await auth.signOut({ scope: 'local' }).catch(() => {});
  showLogin(message);
}
signOutButton.onclick = () => signOut();

/** Thrown after the shell has already replaced the page with the sign-in panel. */
export class SignedOut extends Error {}

/** Calls an Edge Function as the signed-in administrator. */
export async function adminFetch(path, init = {}) {
  const { data, error } = await auth.getSession();
  if (error && window.supabase.isAuthRetryableFetchError(error)) throw error;
  if (!data.session) {
    await signOut(text('expired'));
    throw new SignedOut();
  }
  const res = await fetch(`${base}/functions/v1/${path}`, {
    ...init,
    headers: { ...init.headers, Authorization: 'Bearer ' + data.session.access_token },
    cache: 'no-store',
    redirect: 'error',
  });
  if (!user) throw new SignedOut(); // Signed out while the request was running.
  if (res.status === 401) {
    await signOut(text('expired'));
    throw new SignedOut();
  }
  if (res.status === 403) {
    showLogin(text('denied').replace('{email}', user?.email ?? ''), { denied: true });
    throw new SignedOut();
  }
  return res;
}

/**
 * Shows `content` to a signed-in visitor and calls `load`. `reset` must clear everything private
 * from the page: it runs on sign-out, when the session ends, and when the account has no access.
 */
export async function startAdmin({ content, load, reset }) {
  page = { content, reset };
  const { error: callbackError } = await auth.initialize();
  const { data, error } = await auth.getSession();
  if (!data.session) {
    showLogin(callbackError ? text('failed') : error ? text('offline') : '');
    if (callbackError) history.replaceState(null, '', location.pathname + suffix);
    return;
  }
  user = data.session.user;
  email.textContent = user.email ?? '';
  account.hidden = false;
  content.hidden = false;
  // Signing out in another tab signs out here too.
  auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_OUT' && user) {
      user = null;
      showLogin();
    }
  });
  load();
}
