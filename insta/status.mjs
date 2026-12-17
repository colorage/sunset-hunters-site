export const groups = {
  consent: {
    named: ['Даў дазвол', 'green'],
    anonymous: ['Даў дазвол ананімна', 'blue'],
    no: ['Не даў дазвол', 'red'],
    waiting: ['Чакаем на дазвол', 'gold'],
  },
  collab: {
    yes: ['Хоча калабарацыю', 'green'],
    no: ['Не хоча калабарацыю'],
    waiting: ['Чакаем на калабарацыю', 'gold'],
    none: ['Не датычыцца'],
  },
  state: {
    posted: ['Апублікавана', 'green'],
    pending: ['Не апублікавана'],
    hold: ['Не публікаваць', 'red'],
    busy: ['Публікуецца', 'blue'],
    error: ['Памылка публікацыі', 'red'],
  },
};

export function describe(row, since) {
  const collab =
    row.consent !== 'named' ? 'none' : row.collab == null ? 'waiting' : row.collab ? 'yes' : 'no';
  const uncertain = row.started && !row.finished && !row.post;
  const state = row.post
    ? 'posted'
    : uncertain
      ? 'error'
      : row.decision === 'hold'
        ? 'hold'
        : row.skipped
          ? 'error'
          : row.decision === 'error'
            ? 'error'
            : 'pending';
  const ready =
    row.eligible &&
    ['named', 'anonymous'].includes(row.consent) &&
    !row.started &&
    !row.skipped &&
    ['pending', 'error'].includes(state);
  const invite = state === 'posted' && collab === 'yes' && row.handle && !row.invited;
  let task = '',
    reason = '';
  if (uncertain) task = 'Праверце вынік у Instagram. Паўторная адпраўка заблакаваная.';
  else if (invite) task = 'Адпраўце запрашэнне ў Instagram';
  else if (row.skipped && row.decision !== 'hold' && !row.post)
    task = 'Праверце фота на прысутнасць людзей і адзначце «Не публікаваць»';
  else if (ready)
    task = state === 'error' ? 'Праверце памылку і паўтарыце спробу' : 'Вырашыце, ці публікаваць фота';
  else if (state === 'pending' || state === 'error') {
    reason = row.finished
      ? 'Публікацыя ўжо апрацаваная'
      : row.day < since
        ? 'Да пачатку публікацый клуба'
        : row.consent === 'waiting'
          ? 'Патрэбны адказ аўтара'
          : row.consent === 'no'
            ? 'Аўтар адмовіўся'
            : 'Фота не адпавядае ўмовам публікацыі або няма дазволу на гэты файл';
  }
  return { ...row, collab, state, ready, invite, task, reason };
}
export function postLink(value) {
  return /^https:\/\/(www\.)?instagram\.com\//.test(value) ? value : null;
}
