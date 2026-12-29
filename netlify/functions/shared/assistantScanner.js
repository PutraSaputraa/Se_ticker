import { tickerMarket } from '../../../src/tickers.js';
import { scannerDay, dailyScannerModes } from '../../../src/scannerDaily.js';
import { getScanSignal } from '../../../src/scannerReportView.js';
import { reportDateFor, validAssistantDate } from './assistantIntent.js';
import { getScannerReport, savedScannerSnapshot } from './scannerWhatsAppReports.js';
import { scanJobs } from './scanJobs.js';

const labels = {
  scan: 'Scan matematis', consolidation: 'Konsolidasi', 'falling-wedge': 'Falling Wedge Pattern',
  'golden-cross': 'Golden Cross / Death Cross', 'hh-hl': 'HH-HL',
};
const dailyRunRef = (db) => db.doc('scannerWhatsAppBot/daily-run');
const stockMarkets = ['auto', 'us', 'jp', 'hk', 'ks', 'kq', 'ss', 'sz'];
const maxDailyRuntime = 90 * 60_000;

export async function noteDailyScannerStarted(db, date) {
  await dailyRunRef(db).set({ date, startedAt: Date.now() });
}

function categoryOfMode(mode) {
  return Object.keys(labels).find((category) => mode === category || mode?.startsWith(category + '-')) ?? null;
}

function scanKeys(intent) {
  let category = intent.category;
  if (category === 'quantitative') category = 'scan';
  if (category === 'death-cross') category = 'golden-cross';
  if (category && !Object.hasOwn(labels, category)) return [];
  const possible = category ? [category] : Object.keys(labels);
  const market = intent.market ?? 'auto';
  const timeframe = intent.timeframe ?? 'daily';
  return possible.flatMap((mode) => {
    if (mode === 'scan') return timeframe === 'daily' && stockMarkets.includes(market) ? [mode] : [];
    if (!stockMarkets.includes(market) && market !== 'crypto') return [];
    if (mode === 'falling-wedge') {
      if (timeframe === 'daily') return [mode];
      return market === 'crypto' && ['1h', '2h', '4h'].includes(timeframe) ? [mode + '-' + timeframe] : [];
    }
    const frames = mode === 'consolidation' ? ['daily', 'weekly', 'monthly'] : ['daily', 'weekly'];
    return frames.includes(timeframe) ? [mode + '-' + timeframe] : [];
  });
}

const scanKey = (mode, region, date) => ['assistant-scans', mode, region, date].join('/');

export async function rememberAssistantScan(store, job) {
  const category = categoryOfMode(job.mode);
  const supported = category && scanKeys({ category, market: job.region, timeframe: job.result?.timeframe }).includes(job.mode);
  if (!supported || job.status !== 'done' || !Number.isFinite(job.finishedAt)) return;
  const scan = savedScannerSnapshot({ mode: job.mode, label: labels[category] }, job);
  if (scan.status === 'failed') return;
  const date = scannerDay(job.finishedAt);
  const snapshot = { date, createdAt: job.finishedAt, region: job.region, scans: [scan] };
  await Promise.all(['latest', date].map(async (keyDate) => {
    const key = scanKey(job.mode, job.region, keyDate);
    for (let attempt = 0; attempt < 4; attempt++) {
      const stored = await store.getWithMetadata(key, { type: 'json' });
      if (stored?.data?.createdAt >= snapshot.createdAt) return;
      const updated = await store.setJSON(key, snapshot, stored?.etag ? { onlyIfMatch: stored.etag } : { onlyIfNew: true });
      if (updated.modified) return;
    }
  }));
}

async function lookupScans(intent, date, store) {
  const region = intent.market ?? 'auto';
  const attempts = scanKeys(intent);
  if (!attempts.length) return null;
  const output = await Promise.all(attempts.map((mode) => store.get(scanKey(mode, region, date ?? 'latest'), { type: 'json' })));
  const reports = output.filter(Boolean);
  if (!reports.length) return null;
  const newest = reports.reduce((a, b) => a.createdAt >= b.createdAt ? a : b);
  return {
    ...newest,
    scans: reports.filter((report) => report.date === newest.date).flatMap(({ scans }) => scans),
  };
}

function matchesMarket(row, market) {
  if (!market || market === 'auto') return true;
  return tickerMarket(row.symbol) === market;
}

export function summarizeAssistantScans(report, intent, watchlist = [], stage2 = new Map()) {
  const inWatchlist = new Set(watchlist.map(({ symbol }) => symbol));
  // A daily global report can also be filtered to IDX, which has no standalone selector.
  const modeKeys = scanKeys({ ...intent, market: report.region === 'auto' ? 'auto' : report.region ?? 'auto' });
  const scans = (report.scans ?? []).filter(({ mode }) => modeKeys.includes(mode));
  const groups = new Map();
  for (const scan of scans) {
    const raw = Array.isArray(scan.rows) ? scan.rows : [];
    const seen = new Map();
    for (const row of raw) {
      if ((intent.symbols.length && !intent.symbols.includes(row.symbol)) || !matchesMarket(row, intent.market)) continue;
      const inList = inWatchlist.has(row.symbol);
      if ((intent.membership === 'inside' && !inList) || (intent.membership === 'outside' && inList)) continue;
      const signal = getScanSignal(row);
      const average = row.average ?? row.method ?? null;
      if (intent.category === 'death-cross' && signal !== 'Death Cross') continue;
      if (intent.category === 'golden-cross' && signal !== 'Golden Cross') continue;
      if (intent.average && average !== intent.average) continue;
      const identity = [row.symbol, scan.mode, signal].join(':');
      const existing = seen.get(identity);
      if (existing) {
        if (average && !existing.averages.includes(average)) existing.averages.push(average);
        continue;
      }
      const item = groups.get(row.symbol) ?? {
        symbol: row.symbol, name: row.name ?? null, currency: row.currency ?? null, inWatchlist: inList, signals: [],
        stage2: stage2.get(row.symbol) ?? null,
      };
      const detail = {
        mode: scan.mode, label: signal || scan.label, averages: average ? [average] : [],
        date: row.breakoutDate ?? row.date ?? null, confirmationDate: row.confirmationDate ?? null,
        close: row.close ?? null, volumeRatio: row.volumeRatio ?? null,
        retracementRatio: row.retracementRatio ?? null, retracementLevel: row.retracementLevel ?? null,
        resistance: row.resistance ?? null, support: row.support ?? null,
      };
      item.signals.push(detail);
      seen.set(identity, detail);
      groups.set(row.symbol, item);
    }
  }

  const candidates = [...groups.values()].map((row) => ({ ...row, independentModes: new Set(row.signals.map(({ mode }) => mode)).size }))
    .filter(({ independentModes }) => !intent.multi || independentModes > 1)
    .sort((a, b) => b.independentModes - a.independentModes
      || Number(b.signals.some(({ mode }) => mode === 'scan' || mode.startsWith('falling-wedge')))
      - Number(a.signals.some(({ mode }) => mode === 'scan' || mode.startsWith('falling-wedge')))
      || (b.stage2?.passed ?? -1) - (a.stage2?.passed ?? -1)
      || a.symbol.localeCompare(b.symbol));
  const crossCounts = { golden: 0, death: 0 };
  const rowCounts = new Map();
  for (const { signals } of candidates) {
    for (const mode of new Set(signals.map((signal) => signal.mode))) {
      rowCounts.set(mode, (rowCounts.get(mode) ?? 0) + 1);
    }
    for (const { label } of signals) {
      if (label === 'Golden Cross') crossCounts.golden++;
      if (label === 'Death Cross') crossCounts.death++;
    }
  }
  const modes = scans.map(({ mode, label, status, total, rows, checked, failed }) => ({
    mode, label, status, total: total ?? null, rowsPresent: rows?.length ?? 0, matched: rowCounts.get(mode) ?? 0,
    checked: checked ?? null, failed: failed ?? null,
  }));
  const status = modes.length === 0 ? 'unavailable'
    : modes.every((mode) => mode.status === 'failed') ? 'failed'
    : modes.some((mode) => mode.status !== 'done' || mode.total > mode.rowsPresent) ? 'partial' : 'done';
  return {
    status, date: report.date, region: report.region ?? 'auto', modes, crossCounts, rows: candidates,
    storedHits: modes.reduce((total, mode) => total + mode.matched, 0),
    complete: status === 'done', timeframe: intent.timeframe ?? 'daily',
  };
}

export async function assistantScanner(db, intent, watchlist, stage2, {
  now = Date.now(), archive = getScannerReport, scoped = (options, date) => lookupScans(options, date, scanJobs()),
} = {}) {
  const today = scannerDay(now);
  const [requested, second] = intent.period?.split('/') ?? [];
  const day = reportDateFor(requested, now);
  const specialized = Boolean(intent.market && !['id', 'auto'].includes(intent.market) || intent.timeframe && intent.timeframe !== 'daily');
  if (specialized && !scanKeys(intent).length) return { status: 'unsupported', date: day, rows: [], modes: [] };
  const readArchive = (date) => archive(db, date).catch(() => null);
  async function reportFor(date) {
    const daily = intent.timeframe && intent.timeframe !== 'daily' || intent.market === 'crypto' ? null : await readArchive(date);
    if (!specialized) return daily;
    const manual = await scoped(intent, date).catch(() => null);
    return manual && (!daily || manual.date >= daily.date) ? manual : daily;
  }
  const report = await reportFor(day);
  if (!report) {
    const last = await reportFor(null);
    const run = day === today && !specialized ? (await dailyRunRef(db).get().catch(() => null))?.data() : null;
    const running = run?.date === today && now - run.startedAt < maxDailyRuntime;
    return { status: running ? 'running' : 'unavailable', date: day, latestDate: last?.date ?? null, rows: [], modes: [] };
  }
  const best = summarizeAssistantScans(report, intent, watchlist, stage2);
  if ((day === today || !day) && !specialized && report.date === today && !intent.category && best.modes.length < dailyScannerModes.length) {
    best.complete = false;
    best.status = best.status === 'done' ? 'partial' : best.status;
  }
  if (!intent.compare) return best;
  const otherDate = validAssistantDate(second) ? second
    : report.date === today ? reportDateFor('yesterday', now) : today;
  const otherReport = await reportFor(otherDate);
  const other = otherReport ? summarizeAssistantScans(otherReport, intent, watchlist, stage2) : null;
  const later = other && other.date > best.date ? other : best;
  const earlier = other && other.date > best.date ? best : other;
  const compatible = earlier?.complete && later.complete && earlier.region === later.region
    && earlier.modes.map(({ mode }) => mode).join() === later.modes.map(({ mode }) => mode).join();
  const oldSymbols = new Set(earlier?.rows.map(({ symbol }) => symbol));
  const currentSymbols = new Set(later.rows.map(({ symbol }) => symbol));
  return { ...later, comparison: {
    date: earlier?.date ?? otherDate, count: earlier?.rows.length ?? null, status: earlier?.status ?? 'unavailable',
    newRows: compatible ? later.rows.filter(({ symbol }) => !oldSymbols.has(symbol)).map(({ symbol }) => symbol) : null,
    removedRows: compatible ? earlier.rows.filter(({ symbol }) => !currentSymbols.has(symbol)).map(({ symbol }) => symbol) : null,
  } };
}
