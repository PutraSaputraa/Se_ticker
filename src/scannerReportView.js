import { dailyScannerModes, dailyScannerRegion } from './scannerDaily.js';

const completedStatuses = new Set(['done', 'partial']);
const dailyModes = new Set(dailyScannerModes.map(({ mode }) => mode));
const isCount = (value) => Number.isSafeInteger(value) && value >= 0;

export function summarizeScannerReport(report) {
  const scans = report.scans ?? [];
  const completed = scans.filter(({ status }) => completedStatuses.has(status));
  const measured = completed.filter(({ checked, failed }) => isCount(checked) && isCount(failed));
  const scanCounts = measured.map(({ checked, failed }) => checked + failed);
  // Scheduled modes run on the same universe. Other report shapes can show individual checks.
  const sharedScope = report.region === dailyScannerRegion && measured.length > 0 && measured.length === completed.length
    && measured.every(({ mode }) => dailyModes.has(mode)) && scanCounts.every((count) => count === scanCounts[0]);
  const completeRows = completed.length > 0 && completed.every(({ total, rows }) =>
    isCount(total) && rows?.length === total && rows.every(({ symbol }) => symbol));
  const totalsAvailable = completed.length > 0 && completed.every(({ total }) => isCount(total));

  return {
    status: completed.length === 0 ? 'failed'
      : scans.some(({ status }) => status !== 'done') ? 'partial' : 'done',
    completed: completed.length,
    modes: scans.length,
    scanned: sharedScope ? scanCounts[0] : scanCounts.length ? scanCounts.reduce((sum, count) => sum + count, 0) : null,
    sharedScope,
    matches: completeRows ? new Set(completed.flatMap(({ rows }) => rows.map(({ symbol }) => symbol))).size
      : totalsAvailable ? completed.reduce((sum, { total }) => sum + total, 0) : null,
    uniqueMatches: completeRows,
  };
}

export function getScanSignal(row) {
  if (row.signal === 'golden') return 'Golden Cross';
  if (row.signal === 'death') return 'Death Cross';
  if (typeof row.signal === 'string') return row.signal;
  return typeof row.direction === 'string' ? row.direction : '';
}

export function findReportStocks(rows, { query, market, signal, sort }, locale) {
  const words = query.trim().toLocaleLowerCase(locale).split(/\s+/).filter(Boolean);
  const matches = rows.flatMap((row, index) => {
    const text = [row.symbol, row.name].filter(Boolean).join(' ').toLocaleLowerCase(locale);
    if ((market && row.universe !== market) || (signal && getScanSignal(row) !== signal)
      || !words.every((word) => text.includes(word))) return [];
    return [{ row, index }];
  });

  if (sort === 'ticker') matches.sort((a, b) => a.row.symbol.localeCompare(b.row.symbol, locale, { numeric: true }));
  else if (sort === 'date') matches.sort((a, b) => (b.row.date ?? '').localeCompare(a.row.date ?? ''));
  else if (sort !== 'original') matches.sort((a, b) => {
    const first = Number.isFinite(a.row[sort]) ? a.row[sort] : -Infinity;
    const second = Number.isFinite(b.row[sort]) ? b.row[sort] : -Infinity;
    return first === second ? 0 : second - first;
  });
  return matches;
}
