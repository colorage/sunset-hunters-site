// Checks authors one after another in a separate background tab and passes photos to the local model.
importScripts('phrases.js', 'collect-logic.js');

const C = globalThis.SHCCollect;
const P = globalThis.SHCPhrases;
const RUN_KEY = 'shc_check_run';
const STUCK_MS = 4 * 60000;

// --- photos
let opening = null;
async function score(srcs) {
  if (!(await chrome.offscreen.hasDocument())) {
    opening ??= chrome.offscreen
      .createDocument({ url: 'offscreen.html', reasons: ['BLOBS'], justification: 'Finds sunsets on photos locally' })
      .finally(() => (opening = null));
    await opening;
  }
  return chrome.runtime.sendMessage({ to: 'offscreen', srcs });
}

// --- the run: { tabId, name, manual, endsAt, ready, low, unclear, misses, at }
const getRun = async () => (await chrome.storage.session.get(RUN_KEY))[RUN_KEY] ?? null;
const saveRun = (run) => chrome.storage.session.set({ [RUN_KEY]: { ...run, at: Date.now() } });
let chain = Promise.resolve();
const inTurn = (work) => (chain = chain.then(work).catch((error) => console.warn(error)));

async function pick(run) {
  const state = await C.read();
  if (!state.enabled || state.paused) return null;
  if (state.checks.n >= C.DAILY_CHECKS) return null;
  const queue = C.checkQueue(state);
  const asked = queue.find((name) => state.authors[name].asked);
  if (asked) return { name: asked, manual: run.manual };
  if (run.manual > 0 && Date.now() < run.endsAt && queue.length) return { name: queue[0], manual: run.manual - 1 };
  return null;
}

async function next(run) {
  const choice = await pick(run);
  if (!choice) return finish(run, `Праверка скончана: гатовых ${run.ready}, мала ${run.low}, няясна ${run.unclear}`);
  const url = C.checkUrl(choice.name);
  Object.assign(run, choice);
  try {
    if (run.tabId == null) throw new Error('No tab yet');
    await saveRun(run);
    await chrome.tabs.update(run.tabId, { url });
  } catch {
    // The page asks for its name through inTurn, so it gets the answer after this id is saved.
    run.tabId = (await chrome.tabs.create({ url, active: false })).id;
    await saveRun(run);
  }
  chrome.alarms.create('shc-check', { periodInMinutes: 1 });
  await C.update((s) => ({ ...s, checkNote: `Правяраецца @${choice.name}` }));
}

async function finish(run, note, problem = false) {
  await chrome.storage.session.remove(RUN_KEY);
  chrome.alarms.clear('shc-check');
  const done = run.ready + run.low + run.unclear;
  await C.update((s) => ({ ...s, checkNote: done || problem ? note : '', paused: problem ? note : s.paused }));
  if (problem || run.tabId == null) return; // A page with a warning stays open for the person.
  const tab = await chrome.tabs.get(run.tabId).catch(() => null);
  if (tab && !tab.active) await chrome.tabs.remove(tab.id);
}

async function start(batch = 0) {
  if (await getRun()) return;
  const run = { tabId: null, manual: 0, endsAt: 0, ready: 0, low: 0, unclear: 0, misses: 0 };
  if (batch) {
    run.manual = batch;
    run.endsAt = Date.now() + (await C.read()).auto.minutes * 60000;
  }
  if (await pick(run)) await next(run);
}

async function record(run, name, result) {
  await C.update((s) => C.finishCheck(s, name, result));
  run[result] += 1;
  run.misses = result === 'unclear' ? run.misses + 1 : 0;
  await saveRun(run);
}
async function proceed(run) {
  if (run.misses >= C.MAX_UNCLEAR) return finish(run, 'Тры няясныя праверкі запар: Threads не догружае профілі ў фонавай укладцы або абмежаваў прагляд', true);
  return next(run);
}

const handlers = {
  'check-start': async ({ batch }) => {
    if ((await C.read()).paused) await C.update((s) => ({ ...s, paused: '', checkNote: '' }));
    await start(batch > 0 ? C.autoSettings({ batch }).batch : 0);
  },
  'check-mine': async (message, tabId) => {
    const run = await getRun();
    return run && run.tabId === tabId ? { name: run.name } : {};
  },
  'check-done': async ({ name, result }, tabId) => {
    const run = await getRun();
    if (run?.tabId === tabId && run.name === name && ['ready', 'low', 'unclear'].includes(result)) await record(run, name, result);
  },
  'check-next': async (message, tabId) => {
    const run = await getRun();
    if (run?.tabId === tabId) await proceed(run);
  },
  'check-stop': async ({ reason }, tabId) => {
    const run = await getRun();
    if (run?.tabId === tabId) await finish(run, reason, true);
  },
};

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id) return;
  if (message.type === 'score') {
    score(message.srcs).then(reply, (error) => reply({ error: String(error) }));
    return true;
  }
  const handler = handlers[message.type];
  if (!handler) return;
  inTurn(() => handler(message, sender.tab?.id)).then((result) => reply(result ?? {}));
  return true;
});

chrome.tabs.onRemoved.addListener((tabId) =>
  inTurn(async () => {
    const run = await getRun();
    if (run?.tabId === tabId) await finish({ ...run, tabId: null }, 'Укладка праверкі закрытая');
  }),
);

// A page that never answered counts as an unclear check.
chrome.alarms.onAlarm.addListener(() =>
  inTurn(async () => {
    const run = await getRun();
    if (!run || Date.now() - run.at < STUCK_MS) return;
    await record(run, run.name, 'unclear');
    await proceed(run);
  }),
);

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  // Compliments sent from the other part of the extension.
  const sent = changes[P.STORAGE_KEY];
  if (sent) {
    const before = sent.oldValue?.authors ?? {};
    const names = Object.entries(sent.newValue?.authors ?? {})
      .filter(([name, author]) => sent.oldValue && author.lastAt > (before[name]?.lastAt ?? 0) && name !== P.OWN_USERNAME)
      .map(([name]) => name);
    if (names.length) C.update((s) => (s.enabled && s.autoCheck ? names.reduce((state, name) => C.ask(state, name), s) : s));
  }
  const change = changes[C.STORAGE_KEY];
  if (change) {
    const asked = (raw) => Object.values(raw?.authors ?? {}).filter((a) => a.asked).length;
    if (asked(change.newValue) > asked(change.oldValue)) inTurn(() => start());
  }
});
