import { buildAnalysis } from '../stock.js';
import { tickerMarket } from '../../../src/tickers.js';
import { strongWatchStage2, watchPriceStatus, watchVolumePass } from '../../../src/watchlistSignals.js';
import { describeStage2, readStage2Day, scoreStage2, stockTrendSample } from './assistantStage2.js';
import { assistantTickerPattern, validAssistantDate } from './assistantIntent.js';
import { analyzeBaseBreakout } from './breakoutLogic.js';
import { fetchFundamentals } from './fundamentals.js';
import { latestJournalQuote } from './journalQuote.js';
import { analyzePivot, analyzeVCP } from './minervini.js';
import { fetchPriceSessions } from './scanCore.js';
import { calculateBuyTrigger } from './sessionLogic.js';

const emptyTrend = { date: null, rows: [], benchmark: { current: [], previous: [] } };
const concurrency = 10;

export async function readAssistantTickers(symbols, getValue) {
  const unique = [...new Set(symbols)].filter((symbol) => assistantTickerPattern.test(symbol ?? ''));
  const results = new Map();
  let index = 0;
  async function read() {
    while (index < unique.length) {
      const symbol = unique[index++];
      const value = await getValue(symbol);
      if (value) results.set(symbol, value);
    }
  }
  await Promise.all(Array.from({ length: Math.min(unique.length, concurrency) }, read));
  return results;
}

function cached(map, key, getValue) {
  if (!map.has(key)) map.set(key, Promise.resolve().then(getValue).catch(() => null));
  return map.get(key);
}

const available = (value) => Number.isFinite(value) ? value : null;
const ratioChange = (value, reference) => Number.isFinite(value) && reference > 0 ? (value / reference - 1) * 100 : null;

function stockReference(row, data, index) {
  const session = data?.sessions[index];
  return {
    date: session?.date ?? row.current?.date ?? null,
    open: available(session?.open), high: available(session?.high), low: available(session?.low),
    close: available(session?.close ?? row.current?.close), volume: available(session?.volume),
    changePct: ratioChange(session?.close ?? row.current?.close, data?.sessions[index - 1]?.close ?? row.previous?.close),
  };
}

function levelsFor(data, index, extended) {
  if (!data?.sessions[index]) return null;
  const { sessions } = data;
  const trigger = calculateBuyTrigger(sessions, index);
  const breakout = analyzeBaseBreakout(sessions, index);
  const analysis = buildAnalysis(sessions, index, trigger, breakout);
  const vcp = extended ? analyzeVCP(sessions, index) : null;
  const pivot = extended ? analyzePivot(sessions, index, vcp) : null;
  return {
    buyTrigger: trigger.level, sellTrigger: trigger.sellLevel, trueRange: trigger.trueRange,
    averageVolume: trigger.averageVolume, volumeChecks: trigger.volumeChecks,
    ...analysis, status: analysis.resistance50 != null ? analysis.status : null,
    resistanceBroken: breakout?.breaksResistance ?? null,
    breakoutVolumeConfirmed: breakout?.volumeOk ?? null,
    vcp, pivot,
  };
}

function selectIndex(data, date) {
  if (!data) return -1;
  return date ? data.sessions.findIndex((session, i) => i <= data.index && session.date === date) : data.index;
}

function latestStatement(series, date) {
  const rows = (series ?? []).filter((row) => !date || row.date <= date);
  const point = rows.at(-1);
  const prior = rows.at(-2);
  if (!point) return null;
  const growthPct = prior?.value && point.currency === prior.currency ? (point.value - prior.value) / Math.abs(prior.value) * 100 : null;
  return { ...point, growthPct, previousDate: prior?.date ?? null };
}

export function assistantMarket(db, {
  history = fetchPriceSessions, latestQuote = latestJournalQuote, fundamentals = fetchFundamentals,
  stage2 = readStage2Day, signal = AbortSignal.timeout(12_000),
} = {}) {
  const historyCache = new Map();
  const quoteCache = new Map();
  const statements = new Map();
  let snapshot;

  function trends() {
    snapshot ??= Promise.resolve().then(() => stage2(db)).catch(() => emptyTrend)
      .then((day) => ({ ...day, bySymbol: new Map(day.rows.map((row) => [row.symbol, row])) }));
    return snapshot;
  }

  function series(symbol, timeframe = 'daily') {
    const interval = timeframe === 'weekly' ? '1wk' : timeframe === 'monthly' ? '1mo' : '1d';
    const range = interval === '1d' ? '2y' : '5y';
    return cached(historyCache, symbol + ':' + interval, () => signal.aborted ? null : history(symbol, range, { interval, signal }));
  }

  function quote(symbol, date = null) {
    return cached(quoteCache, symbol + ':' + (date ?? 'latest'), () => signal.aborted ? null : latestQuote(symbol, date, signal));
  }

  async function stock(symbol, { currentQuote = false, detail = false, date = null, timeframe = null, withFundamentals = false } = {}) {
    const [day, daily, live, fundamental, other] = await Promise.all([
      trends(), series(symbol), currentQuote ? quote(symbol, date) : null,
      withFundamentals ? cached(statements, symbol, () => signal.aborted ? null : fundamentals(symbol)) : null,
      ['weekly', 'monthly'].includes(timeframe) ? series(symbol, timeframe) : null,
    ]);
    const index = selectIndex(daily, date);
    const sample = index >= 0 ? stockTrendSample({ ...daily, symbol, index }) : null;
    const saved = day.bySymbol.get(symbol);
    const sameSession = sample && saved?.current.date === sample.current.date;
    const row = date && !sample ? { symbol } : (sameSession || !sample ? saved : null)
      ?? (sample ? scoreStage2(sample, date ? emptyTrend.benchmark : day.benchmark) : { symbol });
    const current = describeStage2(row.current);
    const previous = describeStage2(row.previous);
    const reference = stockReference(row, daily, index);
    const alternateIndex = other ? selectIndex(other, date) : -1;
    const alternate = alternateIndex >= 0 ? stockReference({}, other, alternateIndex) : null;
    return {
      symbol, name: daily?.name || row.name || live?.name || null,
      currency: daily?.currency || row.currency || live?.currency || null, sector: row.sector || daily?.sector || null,
      market: tickerMarket(symbol), marketState: daily?.marketState ?? null,
      quoteDelayMinutes: daily?.quoteDelayMinutes ?? null,
      current, previous, quote: live, reference, alternate, timeframe: timeframe ?? 'daily',
      sessionChangePercent: reference.changePct, levels: levelsFor(daily, index, detail),
      previousLevels: detail && index > 0 ? levelsFor(daily, index - 1, false) : null,
      fundamentals: withFundamentals ? {
        eps: latestStatement(fundamental?.quarterlyEps, date),
        revenue: latestStatement(fundamental?.annualRevenue, date),
      } : null,
      trendSampleDate: current?.rsRating == null ? null : day.date,
    };
  }

  return { stock, quote, trends };
}

function watchSignal(entry, reference, levels) {
  if (!(reference?.close > 0)) return { volumePass: null, status: 'unavailable', distancePct: null, dayVolumeRatio: null };
  const buyTrigger = { volumeChecks: levels?.volumeChecks ?? [] };
  const volumePass = watchVolumePass({ buyTrigger });
  const volumeRatio = levels?.averageVolume > 0 && Number.isFinite(reference.volume) ? reference.volume / levels.averageVolume : null;
  const hasLevel = entry.priceToWatch > 0;
  const distancePct = hasLevel ? ratioChange(reference.close, entry.priceToWatch) : null;
  return { volumePass, status: watchPriceStatus(reference, entry.priceToWatch, volumePass), distancePct, dayVolumeRatio: volumeRatio };
}

const watchStrength = { breakout: 3, near: 1, none: 0, unavailable: -1 };

function signalEvidence({ watch, levels }) {
  return (watch ? (watchStrength[watch.status] ?? 0) + (watch.volumePass ? 2 : 0) : 0)
    + (levels?.pivot?.rvolOk && levels.pivot.breakout ? 2 : 0)
    - (levels?.pivot?.chaseOk === false ? 2 : 0)
    + (levels?.breakoutVolumeConfirmed && levels.resistanceBroken ? 1 : 0);
}

const rankingFactors = [
  ['signals', signalEvidence],
  ['stage', (stock) => stock.current?.passed ?? 0],
  ['coverage', (stock) => -(stock.current?.missing ?? 8)],
  ['rs', (stock) => stock.current?.rsRating ?? -1],
  ['distance', (stock) => -Math.abs(stock.watch?.distancePct ?? Infinity)],
  ['volume', (stock) => stock.watch?.dayVolumeRatio ?? -1],
  ['rating', (stock) => stock.watch?.rating ?? 0],
];

function stockRankDifference(a, b) {
  for (const [factor, value] of rankingFactors) {
    const difference = value(b) - value(a);
    if (difference) return { factor, difference };
  }
  return null;
}

export function rankAssistantStocks(a, b) {
  return stockRankDifference(a, b)?.difference ?? 0;
}

export async function readAssistantWatchlist(entries, market, intent) {
  const bySymbol = await readAssistantTickers(entries.map(({ symbol }) => symbol), (symbol) => market.stock(symbol, { detail: true }));
  const all = entries.map((entry) => {
    const stock = bySymbol.get(entry.symbol) ?? { symbol: entry.symbol, market: tickerMarket(entry.symbol) };
    const watch = {
      priceToWatch: entry.priceToWatch, rating: entry.rating ?? null, categories: entry.categories ?? [],
      ...watchSignal(entry, stock.reference, stock.levels),
      ...(intent.notes && { notes: entry.notes ?? '' }),
    };
    const prior = stock.previous && watchSignal(entry, {
      close: stock.previous.close, volume: stock.previousLevels?.volumeChecks?.[0]?.volume,
    }, stock.previousLevels);
    return { ...stock, watch, previousWatch: stock.previousLevels && prior ? prior : null };
  });
  const ranked = all.filter((stock) => {
    const { watch, current, previous, previousWatch } = stock;
    if (intent.market && stock.market !== intent.market) return false;
    if (intent.category && !watch.categories.includes(intent.category)) return false;
    if (intent.stars && watch.rating !== intent.stars) return false;
    if (intent.stageMin !== null && !(intent.stageMin === 7
      ? strongWatchStage2(current && { ...current, total: current.rules.length })
      : current?.passed >= intent.stageMin)) return false;
    if (intent.priceNear && !(watch.distancePct !== null && watch.distancePct <= 0 && watch.distancePct >= -3)) return false;
    if (intent.status && !intent.priceNear && watch.status !== intent.status) return false;
    if (intent.volume && !intent.symbols.length) {
      if (intent.change ? !Number.isFinite(watch.dayVolumeRatio) || !Number.isFinite(previousWatch?.dayVolumeRatio) || watch.dayVolumeRatio <= previousWatch.dayVolumeRatio
        : !watch.volumePass) return false;
    }
    if (intent.change && !intent.volume) {
      return Boolean(previous && current && (current.passed !== previous.passed || current.failed !== previous.failed
        || (previousWatch && (watch.status !== previousWatch.status || watch.volumePass !== previousWatch.volumePass))));
    }
    return true;
  }).sort(rankAssistantStocks);
  const matches = intent.symbols.length ? ranked.filter(({ symbol }) => intent.symbols.includes(symbol)) : ranked;
  const first = matches[0];
  const peer = ranked.find(({ symbol }) => symbol !== first?.symbol);
  const difference = first && peer ? stockRankDifference(first, peer) : null;
  return {
    total: all.length, checked: all.filter(({ levels }) => levels).length,
    volumeChecked: all.filter(({ watch }) => watch.volumePass !== null).length, withTrend: all.filter(({ current }) => current).length,
    breakouts: all.filter(({ watch }) => watch.status === 'breakout').length,
    near: all.filter(({ watch }) => watch.status === 'near').length,
    fullStage2: matches.filter(({ current }) => current?.passed === 8).length,
    priority: first && peer ? { symbol: first.symbol, peer, factor: difference?.factor, leads: difference?.difference < 0 } : null,
    matches, skipped: all.filter(({ watch }) => watch.status === 'unavailable').length,
  };
}

export function historicalStockDate(period) {
  return validAssistantDate(period) ? period : null;
}
