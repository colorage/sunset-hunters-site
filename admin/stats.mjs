// Conclusions on the statistics page (tested in stats.test.mjs).

// Below this many people a percentage says more about chance than about the product.
export const FEW = 20;

const rate = (part, size) => (size > 0 ? (100 * part) / size : null);

/** Percentages for a chart line: null (a gap) while the week is not complete or nobody is in it. */
export const rates = (weeks, part, size) => weeks.map(w => (w[part] == null ? null : rate(w[part], w[size])));

/**
 * Compares the last four complete weeks with the four before them, pooling people rather than
 * averaging percentages. `sure` is false when a difference this big can easily be chance.
 */
export function trend(weeks, part, size) {
  const ready = weeks.filter(w => w[part] != null);
  const pool = rows => rows.reduce((sum, w) => ({ part: sum.part + w[part], size: sum.size + w[size] }), { part: 0, size: 0 });
  const cur = pool(ready.slice(-4)), prev = pool(ready.slice(-8, -4));
  const result = { cur: { ...cur, rate: rate(cur.part, cur.size) }, prev: { ...prev, rate: rate(prev.part, prev.size) } };
  if (cur.size < FEW || prev.size < FEW) return { ...result, state: 'few' };
  const diff = result.cur.rate - result.prev.rate;
  const p = (cur.part + prev.part) / (cur.size + prev.size);
  const error = 100 * Math.sqrt(p * (1 - p) * (1 / cur.size + 1 / prev.size));
  return { ...result, diff, sure: Math.abs(diff) > 1.96 * error, state: Math.abs(diff) < 0.5 ? 'flat' : diff > 0 ? 'up' : 'down' };
}

/** The funnel over the weeks old enough for its last step. */
export function funnel(weeks) {
  const ready = weeks.filter(w => w.second_photo != null);
  const sum = key => ready.reduce((total, w) => total + w[key], 0);
  return { weeks: ready.length, signups: sum('new_users'), first: sum('first_photo'), second: sum('second_photo') };
}

// Only people with a full 14 days belong in the three bars. The separate 7-day
// result can be more recent, so it must never be the denominator for step two.
export function photoFunnel(weeks, selection) {
  const { signups, first, second } = selection ?? funnel(weeks);
  return {
    steps: signups ? [
      { key: 'Рэгістрацыя', n: signups, percent: 100 },
      { key: 'Першае фота', n: first, percent: rate(first, signups) },
      { key: 'Другое фота', n: second, percent: rate(second, signups) },
    ] : [],
    first, second, lostFirst: signups - first, lostSecond: first - second,
    waiting: selection ? selection.total - signups : null,
  };
}

export const APP_STEPS = [
  ['first_open', 'Адкрылі праграму'], ['onboarding_completed', 'Прайшлі знаёмства'], ['signup_completed', 'Зарэгістраваліся'],
  ['nickname_completed', 'Выбралі нік'], ['reminder_enabled', 'Уключылі напаміны'], ['camera_opened', 'Адкрылі камеру'],
  ['first_photo_published', 'Першае фота'], ['second_photo_published', 'Другое фота'], ['invite_accepted', 'Прыйшлі па запрашэнні'],
];
/** Counts per step for each platform and together, with the share of the first step they have. */
export function stepTable(rows, platforms) {
  const steps = APP_STEPS.filter(([key]) => rows.some(row => row[key] != null));
  const groups = [...platforms.map(p => rows.filter(row => row.platform === p)), rows];
  return steps.map(([key, label]) => ({ key, label, cells: groups.map(group => {
    const sum = k => group.reduce((total, row) => total + row[k], 0);
    return { n: sum(key), size: sum(steps[0][0]) };
  }) }));
}

/** Puts each mark on the chart step its day belongs to. `starts` are ascending ISO days, `last` the final day shown. */
export function marksByStep(marks, starts, last) {
  const steps = new Map();
  for (const mark of marks) {
    if (mark.day > last) continue;
    const i = starts.findLastIndex(start => start <= mark.day);
    if (i >= 0) steps.set(i, [...(steps.get(i) ?? []), mark]);
  }
  return steps;
}
