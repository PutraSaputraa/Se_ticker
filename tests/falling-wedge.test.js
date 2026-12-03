import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findFallingWedge, latestCompletedWedgeWeek } from '../netlify/functions/shared/fallingWedgeLogic.js';
import { runScan } from '../netlify/functions/shared/scanCore.js';

const breakoutDate = '2026-11-18';
const friday = '2026-11-20';

function fixture({ upperSlope = -0.55, lowerSlope = -0.16, volume = 1500, closeAtBreakout, weeklyClose, includeWeekends = false } = {}) {
  const sessions = [];
  const day = new Date(includeWeekends ? '2026-09-21T00:00:00Z' : '2026-08-24T00:00:00Z');
  const weekEnd = includeWeekends ? '2026-11-22' : friday;
  const breakoutDay = includeWeekends ? '2026-11-21' : breakoutDate;
  let breakoutIndex = 0;
  let level = 0;
  while (day.toISOString().slice(0, 10) <= weekEnd) {
    if (includeWeekends || (day.getUTCDay() > 0 && day.getUTCDay() < 6)) {
      const date = day.toISOString().slice(0, 10);
      const index = sessions.length;
      const upper = 148 + index * upperSlope;
      const lower = 100 + index * lowerSlope;
      const width = upper - lower;
      const wave = (1 + Math.cos(index * Math.PI / 5)) / 2;
      const center = lower + 0.6 + (width - 1.2) * wave;
      if (date < breakoutDay) {
        const close = Math.min(upper, Math.max(lower, center));
        sessions.push({ date, open: close - 0.3, high: close + 0.6, low: close - 0.6, close, volume: 1000 });
      } else {
        if (date === breakoutDay) {
          breakoutIndex = index;
          level = upper;
        }
        const close = date === breakoutDay ? closeAtBreakout ?? level + 3
          : date === weekEnd ? weeklyClose ?? level + 4 : level + 4;
        sessions.push({
          date, open: close - 0.3, high: close + 1.5, low: close - 0.6, close,
          volume: date === breakoutDay ? volume : 1000,
        });
      }
    }
    day.setUTCDate(day.getUTCDate() + 1);
  }
  const endIndex = sessions.length - 1;
  const week = includeWeekends ? null : latestCompletedWedgeWeek(sessions, endIndex, weekEnd);
  return { sessions, level, breakoutIndex, week };
}

test('accepts converging lower highs and lower lows with a volume breakout and a finished weekly confirmation', () => {
  const { sessions, week, breakoutIndex, level } = fixture();
  const result = findFallingWedge(sessions, week);
  assert.ok(result);
  assert.equal(result.date, breakoutDate);
  assert.equal(result.close, sessions[breakoutIndex].close);
  assert.ok(result.resistance.slope < result.support.slope && result.support.slope < 0);
  assert.ok(Math.abs(result.resistance.end - level) < 1e-10);
  assert.ok(result.contractionPct > 0 && result.contractionPct < 100);
  assert.equal(result.volumeRatio, 1.5);
  assert.equal(result.averageVolume, 1000);
  assert.deepEqual(result.confirmation, { date: friday, close: week.close });
  assert.equal(result.candles[result.duration].date, breakoutDate);
  assert.equal(result.candles.at(-1).date, friday);
});

test('rejects parallel and widening ranges and support that does not descend', () => {
  for (const slopes of [
    { upperSlope: -0.25, lowerSlope: -0.25 },
    { upperSlope: -0.2, lowerSlope: -0.4 },
    { upperSlope: -0.55, lowerSlope: 0.05 },
  ]) {
    const { sessions, week } = fixture(slopes);
    assert.equal(findFallingWedge(sessions, week), null);
  }
});

test('requires a close above resistance, strictly above-average volume, and a week that holds the breakout level', () => {
  const { level } = fixture();
  for (const options of [{ volume: 1000 }, { volume: null }, { closeAtBreakout: level }, { weeklyClose: level - 0.5 }]) {
    const { sessions, week } = fixture(options);
    assert.equal(findFallingWedge(sessions, week), null);
  }
  const { sessions, week, breakoutIndex } = fixture({ volume: 1001 });
  assert.ok(findFallingWedge(sessions, week));
  sessions[breakoutIndex - 12].volume = null;
  assert.equal(findFallingWedge(sessions, week), null);
});

test('uses exchange-local completed weeks, including holidays and incomplete Friday data', () => {
  const { sessions, breakoutIndex, week } = fixture();
  const unfinishedFriday = latestCompletedWedgeWeek(sessions, sessions.length - 2, friday);
  assert.equal(unfinishedFriday.date, '2026-11-13');
  assert.equal(findFallingWedge(sessions, unfinishedFriday), null);
  assert.equal(latestCompletedWedgeWeek(sessions, breakoutIndex, breakoutDate).date, '2026-11-13');
  assert.equal(latestCompletedWedgeWeek(sessions, sessions.length - 1, '2026-11-23').date, friday);
  assert.equal(findFallingWedge(sessions, week).date, breakoutDate);

  const holiday = sessions.slice(0, -1);
  assert.equal(latestCompletedWedgeWeek(holiday, holiday.length - 1, '2026-11-21').date, '2026-11-19');
  const incomplete = [...holiday, { ...sessions.at(-1), close: null }];
  assert.equal(latestCompletedWedgeWeek(incomplete, incomplete.length - 2, '2026-11-21'), null);
  assert.equal(latestCompletedWedgeWeek(sessions, sessions.length - 1, '2026-11-30'), null);
});

test('US Falling Wedge checks the breakout close against the SMAs and waits for weekly confirmation', async t => {
  // The exchange closes at 21:00 UTC, so Friday's reported candle is still open.
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-11-20T18:00:00Z') });
  const { sessions: formation } = fixture({ weeklyClose: 140 });
  const dayMs = 86_400_000;
  const formationStart = Date.parse(formation[0].date);
  const earlierDates = Array.from({ length: 70 }, (_, index) => new Date(formationStart - (70 - index) * dayMs))
    .filter(day => day.getUTCDay() > 0 && day.getUTCDay() < 6);
  const requests = [];
  t.mock.method(globalThis, 'fetch', async input => {
    const url = new URL(input);
    assert.equal(url.hostname, 'query1.finance.yahoo.com');
    assert.equal(url.searchParams.get('interval'), '1d');
    assert.equal(url.searchParams.get('range'), '1y');
    requests.push(url);
    const symbol = url.pathname.split('/').at(-1);
    if (symbol !== 'INTC' && symbol !== 'AAPL') return new Response(null, { status: 404 });
    // AAPL has the same formation and a weekly close above the averages, but its breakout fails SMA 100.
    const close = symbol === 'INTC' ? 80 : 160;
    const earlier = earlierDates.map(day => ({
      date: day.toISOString().slice(0, 10), open: close, high: close + 1, low: close - 1, close, volume: 1000,
    }));
    const sessions = [...earlier, ...formation];
    const regularEnd = Date.parse('2026-11-20T21:00:00Z') / 1000;
    return Response.json({ chart: { result: [{
      meta: {
        symbol, currency: 'USD', exchangeTimezoneName: 'America/New_York',
        currentTradingPeriod: { regular: { end: regularEnd } }, regularMarketTime: regularEnd,
      },
      timestamp: sessions.map(({ date }) => Date.parse(date + 'T14:30:00Z') / 1000),
      indicators: { quote: [Object.fromEntries(['open', 'high', 'low', 'close', 'volume'].map(key => [key, sessions.map(bar => bar[key])]))] },
    }] } });
  });

  const liveFriday = await runScan('falling-wedge', 'us');
  assert.equal(liveFriday.checked, 2);
  assert.equal(liveFriday.scanned, 1000);
  assert.equal(liveFriday.scanned, requests.length);
  assert.equal(new Set(requests.map(url => url.pathname)).size, 1000);
  assert.deepEqual(liveFriday.referenceSessions, ['2026-11-13']);
  assert.deepEqual(liveFriday.results, []);

  t.mock.timers.setTime(Date.parse('2026-11-20T21:01:00Z'));
  const confirmed = await runScan('falling-wedge', 'us');
  assert.equal(confirmed.timeframe, 'daily');
  assert.equal(confirmed.confirmationTimeframe, 'weekly');
  assert.equal(confirmed.volumeLookback, 50);
  assert.deepEqual(confirmed.referenceSessions, [friday]);
  assert.deepEqual(confirmed.results.map(({ symbol, date, confirmation }) => [symbol, date, confirmation.date]), [['INTC', breakoutDate, friday]]);
  assert.equal(confirmed.ai, undefined);
});

test('crypto Falling Wedge confirms a Saturday breakout at the Sunday UTC close', async t => {
  const monday = Date.parse('2026-11-23T00:00:00Z');
  t.mock.timers.enable({ apis: ['Date'], now: monday - 60_000 });
  const { sessions } = fixture({ includeWeekends: true });
  sessions.push({ ...sessions.at(-1), date: '2026-11-23', volume: 1800 });
  let missingSunday = false;
  t.mock.method(globalThis, 'fetch', async input => {
    const url = new URL(input);
    assert.equal(url.searchParams.get('interval'), '1d');
    assert.equal(url.searchParams.get('range'), '1y');
    if (!url.pathname.endsWith('/BTC-USD')) return new Response(null, { status: 404 });
    const bars = missingSunday ? sessions.filter(bar => bar.date !== '2026-11-22') : sessions;
    return Response.json({ chart: { result: [{
      meta: { symbol: 'BTC-USD', currency: 'USD', exchangeTimezoneName: 'UTC' },
      timestamp: bars.map(({ date }) => Date.parse(date + 'T00:00:00Z') / 1000),
      indicators: { quote: [Object.fromEntries(['open', 'high', 'low', 'close', 'volume'].map(key => [key, bars.map(bar => bar[key])]))] },
    }] } });
  });

  const openWeek = await runScan('falling-wedge', 'crypto');
  assert.deepEqual(openWeek.referenceSessions, ['2026-11-15']);
  assert.deepEqual(openWeek.results, []);

  t.mock.timers.setTime(monday);
  const confirmed = await runScan('falling-wedge', 'crypto');
  assert.equal(confirmed.region, 'crypto');
  assert.equal(confirmed.universe, 'Kripto');
  assert.equal(confirmed.scanned, 1000);
  assert.equal(confirmed.checked, 1);
  assert.deepEqual(confirmed.referenceSessions, ['2026-11-22']);
  const [pick] = confirmed.results;
  assert.equal(confirmed.results.length, 1);
  assert.equal(pick.symbol, 'BTC-USD');
  assert.equal(pick.date, '2026-11-21');
  assert.equal(pick.confirmation.date, '2026-11-22');
  assert.equal(pick.candles.at(-1).date, pick.confirmation.date);

  missingSunday = true;
  const incomplete = await runScan('falling-wedge', 'crypto');
  assert.equal(incomplete.checked, 0);
  assert.deepEqual(incomplete.referenceSessions, []);
  assert.deepEqual(incomplete.results, []);
});

for (const hours of [4, 2, 1]) {
  test(`crypto Falling Wedge uses complete ${hours}h candles with fractional volume`, async t => {
    const mode = `falling-wedge-${hours}h`;
    const cutoff = Date.parse('2026-11-23T08:00:00Z');
    const hourSeconds = 3600;
    const sourceHours = hours === 2 ? 1 : hours;
    const pieces = hours / sourceHours;
    const sourceSeconds = sourceHours * hourSeconds;
    t.mock.timers.enable({ apis: ['Date'], now: cutoff - 1 });
    const { sessions, breakoutIndex } = fixture({ includeWeekends: true });
    const firstHour = cutoff / 1000 - (breakoutIndex + 1) * hours * hourSeconds;
    const history = sessions.slice(0, breakoutIndex + 1).flatMap((bar, index) =>
      Array.from({ length: pieces }, (_, offset) => {
        const time = firstHour + index * hours * hourSeconds + offset * sourceSeconds;
        const open = offset === 0 ? bar.open : bar.close;
        const close = offset === pieces - 1 ? bar.close : bar.open;
        const high = offset === 0 ? bar.high : Math.max(open, close);
        const low = offset === pieces - 1 ? bar.low : Math.min(open, close);
        return [`${time}`, '50000', `${close}`, `${high}`, `${low}`, `${open}`, `${bar.volume / pieces + 0.125}`];
      }));
    history.push([`${cutoff / 1000}`, '50000', '999', '1000', '100', '105', '99999']);
    let missingHour;
    t.mock.method(globalThis, 'fetch', async input => {
      const url = new URL(input);
      assert.equal(url.hostname, 'api.gateio.ws');
      assert.equal(url.searchParams.get('interval'), `${sourceHours}h`);
      if (url.searchParams.get('currency_pair') !== 'BTC_USDT') return new Response(null, { status: 404 });
      const now = Date.now() / 1000;
      const rows = history.filter(([time]) => Number(time) <= now && Number(time) !== missingHour)
        .map(row => [...row, String(Number(row[0]) + sourceSeconds <= now)]);
      return Response.json(rows);
    });

    const open = await runScan(mode, 'crypto');
    assert.equal(open.checked, 1);
    assert.deepEqual(open.referenceSessions, [new Date(cutoff - hours * hourSeconds * 1000).toISOString()]);
    assert.deepEqual(open.results, []);

    t.mock.timers.setTime(cutoff);
    const closed = await runScan(mode, 'crypto');
    const date = new Date(cutoff).toISOString();
    assert.equal(closed.timeframe, `${hours}h`);
    assert.equal(closed.confirmationTimeframe, `${hours}h`);
    assert.equal(closed.scanned, 1000);
    assert.equal(closed.checked, 1);
    assert.deepEqual(closed.referenceSessions, [date]);
    assert.equal(closed.results.length, 1);
    const [pick] = closed.results;
    const breakout = sessions[breakoutIndex];
    assert.equal(pick.symbol, 'BTC-USD');
    assert.equal(pick.marketPair, 'BTC/USDT');
    assert.equal(pick.currency, 'USDT');
    assert.equal(pick.date, date);
    assert.deepEqual(pick.confirmation, { date, close: breakout.close });
    assert.deepEqual(pick.candles.at(-1), { ...breakout, date, volume: breakout.volume + 0.125 * pieces });
    assert.equal(pick.averageVolume, 1000 + 0.125 * pieces);

    missingHour = cutoff / 1000 - sourceSeconds;
    const incomplete = await runScan(mode, 'crypto');
    assert.equal(incomplete.checked, 0);
    assert.deepEqual(incomplete.referenceSessions, []);
    assert.deepEqual(incomplete.results, []);
  });
}
