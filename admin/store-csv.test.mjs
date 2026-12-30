import test from 'node:test';
import assert from 'node:assert/strict';
import { decode, parseStoreCsv, storeRows } from './store-csv.mjs';

const read = text => { const file = parseStoreCsv(text); return storeRows(file, file.columnFor); };

test('reads an App Store style export with a preamble, US dates and grouped numbers', () => {
  const rows = read('\ufeffName,Sunset Hunters Club\nStart Date,12/1/26\n\nDate,Impressions,Product Page Views,Conversion Rate,Total Downloads,First-Time Downloads\n'
    + '12/1/26,"1,204",31,2.1%,9,7\n12/2/26,980,-,1%,5,4.0\n');
  assert.deepEqual(rows, [
    { day: '2026-12-01', impressions: 1204, page_views: 31, downloads: 7 },
    { day: '2026-12-02', impressions: 980, downloads: 4 },
  ]);
});

test('reads a Google Play style export in UTF-16 with month names and a total', () => {
  const text = '\ufeffDate\tStore listing visitors\tStore listing acquisitions\tStore listing conversion rate\n"Dec 9, 2026"\t12\t3\t25%\n10 Dec 2026\t8\t0\t0%\nTotal\t20\t3\t\n';
  const bytes = new Uint8Array(new Uint16Array([...text].map(c => c.charCodeAt(0))).buffer);
  assert.deepEqual(read(decode(bytes)), [
    { day: '2026-12-09', page_views: 12, downloads: 3 }, { day: '2026-12-10', page_views: 8, downloads: 0 }]);
});

test('ambiguous dates use the reading without gaps', () => {
  const file = parseStoreCsv('Дата;Паказы\n01.12.2026;5\n02.12.2026;6\n03.12.2026;7');
  assert.deepEqual(file.days, ['2026-12-01', '2026-12-02', '2026-12-03']);
  assert.equal(file.columnFor.impressions, 0);
  assert.equal(file.columnFor.downloads, null);
});

test('refuses files that would save wrong numbers', () => {
  assert.throws(() => parseStoreCsv('hello'), /дат/);
  assert.throws(() => parseStoreCsv('Date,Country,Downloads\n2026-12-01,PL,1\n2026-12-01,US,2'), /без разбіўкі/);
  const file = parseStoreCsv('Date,A,B\n2026-12-01,1,many');
  assert.throws(() => storeRows(file, file.columnFor), /хаця б адзін/);
  assert.throws(() => storeRows(file, { impressions: 0, downloads: 0 }), /некалькіх/);
  assert.throws(() => storeRows(file, { downloads: 1 }), /Не лік/);
});
