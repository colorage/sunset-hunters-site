// Reads daily exports from App Store Connect and Google Play Console (tested in store-csv.test.mjs).
// Their columns change with language and report, so names are only guessed: the page shows the guess
// and lets the administrator correct it before anything is saved.
export const METRICS = ['impressions', 'page_views', 'downloads'];

/** Google Play exports some reports as UTF-16. */
export function decode(bytes) {
  const utf16 = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8';
  return new TextDecoder(utf16).decode(bytes);
}

function split(text, separator) {
  const rows = [[]];
  let cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === separator) { rows.at(-1).push(cell.trim()); cell = ''; }
    else if (c === '\n') { rows.at(-1).push(cell.trim()); cell = ''; rows.push([]); }
    else if (c !== '\r') cell += c;
  }
  rows.at(-1).push(cell.trim());
  return rows.filter(row => row.some(Boolean));
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
function iso(y, m, d) {
  const year = y < 100 ? 2000 + y : y, date = new Date(Date.UTC(year, m - 1, d));
  return year >= 2000 && date.getUTCMonth() === m - 1 && date.getUTCDate() === d ? date.toISOString().slice(0, 10) : null;
}
/** Both readings of a date: 12/1/26 is 1 December in the US and 12 January elsewhere. */
function readDate(value = '') {
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(value);
  if (m) { const day = iso(+m[1], +m[2], +m[3]); return [day, day]; }
  m = /^([A-Za-z]{3})[a-z]*\.? (\d{1,2}),? (\d{4})$/.exec(value);
  if (m) { const day = iso(+m[3], MONTHS.indexOf(m[1].toLowerCase()) + 1, +m[2]); return [day, day]; }
  m = /^(\d{1,2}) ([A-Za-z]{3})[a-z]*\.? (\d{4})$/.exec(value);
  if (m) { const day = iso(+m[3], MONTHS.indexOf(m[2].toLowerCase()) + 1, +m[1]); return [day, day]; }
  m = /^(\d{1,2})[/.](\d{1,2})[/.](\d{2}|\d{4})$/.exec(value);
  return m ? [iso(+m[3], +m[1], +m[2]), iso(+m[3], +m[2], +m[1])] : [null, null];
}

function readNumber(value = '') {
  if (!value || /^[-–—]$/.test(value)) return null;
  const clean = value.replace(/[\s\u00a0\u202f]/g, '').replace(/^(\d{1,3}(?:[,.]\d{3})+)$/, all => all.replace(/[,.]/g, '')).replace(/[.,]0+$/, '');
  return /^\d+$/.test(clean) ? Number(clean) : NaN;
}

function guess(names) {
  const find = (...patterns) => {
    for (const pattern of patterns) {
      const i = names.findIndex(name => pattern.test(name) && !/rate|%|conversion|канверс|конверс/i.test(name));
      if (i >= 0) return i;
    }
    return null;
  };
  return {
    impressions: find(/impression|паказ|показ/i),
    page_views: find(/page view|прагляд|просмотр/i, /visitor|наведвальн|посетител/i),
    downloads: find(/first[- ]time download/i, /download|спампо|загруз|скачив/i, /acquisition|install|прыцягн|привлеч|установ/i),
  };
}

/** { columns, days, cells, columnFor }; throws an Error whose message is shown to the administrator. */
export function parseStoreCsv(text) {
  const clean = text.replace(/^\ufeff/, '');
  // The separator is the one that finds dates in the first column of the most rows.
  const [rows] = [',', ';', '\t'].map(s => split(clean, s))
    .map(all => [all, all.filter(row => row.length > 1 && readDate(row[0]).some(Boolean)).length])
    .sort((a, b) => b[1] - a[1])[0];
  const first = rows.findIndex(row => row.length > 1 && readDate(row[0]).some(Boolean));
  if (first < 1) throw new Error('Не знайшоў у файле дат у першым слупку. Патрэбны CSV з лічбамі па днях.');
  const header = rows[first - 1];
  // Totals and notes under the table have no date.
  const data = rows.slice(first).filter(row => readDate(row[0]).some(Boolean));

  const readings = [0, 1].map(i => data.map(row => readDate(row[0])[i])).filter(days => days.every(Boolean));
  if (!readings.length) throw new Error('Не магу прачытаць некаторыя даты ў файле.');
  // Daily exports have no gaps, so the right reading of an ambiguous date covers the shorter span.
  const span = days => { const sorted = [...days].sort(); return Date.parse(sorted.at(-1)) - Date.parse(sorted[0]); };
  const days = readings.sort((a, b) => span(a) - span(b))[0];
  if (new Set(days).size !== days.length) throw new Error('У файле некалькі радкоў на адзін дзень. Экспартуй справаздачу без разбіўкі па краінах або прыладах.');
  if (days.length > 1000) throw new Error('У файле больш за 1000 дзён. Выберы карацейшы перыяд.');

  return { columns: header.slice(1), days, cells: data.map(row => row.slice(1)), columnFor: guess(header.slice(1)) };
}

/** Rows for admin-store from the confirmed columns; days without any number are left out. */
export function storeRows({ days, cells }, columnFor) {
  const chosen = METRICS.filter(metric => columnFor[metric] != null);
  if (!chosen.length) throw new Error('Выберы хаця б адзін слупок.');
  if (new Set(chosen.map(metric => columnFor[metric])).size !== chosen.length) throw new Error('Адзін слупок выбраны для некалькіх паказчыкаў.');
  const rows = [];
  days.forEach((day, i) => {
    const row = { day };
    for (const metric of chosen) {
      const value = readNumber(cells[i][columnFor[metric]]);
      if (Number.isNaN(value)) throw new Error(`Не лік у радку за ${day}: «${cells[i][columnFor[metric]]}».`);
      if (value !== null) row[metric] = value;
    }
    if (Object.keys(row).length > 1) rows.push(row);
  });
  if (!rows.length) throw new Error('У выбраных слупках няма лічбаў.');
  return rows;
}
