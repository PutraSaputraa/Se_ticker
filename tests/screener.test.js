import assert from 'node:assert/strict';
import { test } from 'node:test';
import { filterLocalRows, finvizFields, finvizUrl } from '../src/screenerFilters.js';
import { screenerRow } from '../netlify/functions/shared/screener.js';
import { runScan } from '../netlify/functions/shared/scanCore.js';

test('Finviz combines supported selections across all five groups and excludes editor commands', () => {
  const categories = Object.fromEntries(['descriptive', 'fundamental', 'technical', 'news', 'etf'].map(group =>
    [group, finvizFields.filter(field => field.category === group).length]));
  assert.deepEqual(categories, { descriptive: 23, fundamental: 37, technical: 20, news: 2, etf: 1 });
  for (const field of finvizFields) {
    assert.equal(new Set(field.options.map(([code]) => code)).size, field.options.length, field.key);
  }
  const url = new URL(finvizUrl({ ta_sma50: 'pa', news_date: 'today', fa_pe: 'frange', ta_rsi: 'wrong' },
    'all', 'msft, AAPL msft', 'price', true, 'ta_newhigh'));
  assert.deepEqual([...url.searchParams.get('f').split(',')].sort(), ['news_date_today', 'ta_sma50_pa']);
  assert.equal(url.searchParams.get('t'), 'MSFT,AAPL');
  assert.equal(url.searchParams.get('o'), '-price');
});

test('native filters use AND, strict thresholds and separate missing data from nonmatches', () => {
  const rows = [
    { symbol: 'TEST-A', sma50: 1, netMargin: 8 }, { symbol: 'TEST-B', sma50: 0, netMargin: 8 },
    { symbol: 'TEST-C', sma50: 1, netMargin: null }, { symbol: 'OTHER', sma50: -1, netMargin: null },
  ];
  assert.deepEqual(filterLocalRows(rows, { sma50: 'gt0', netMargin: 'gt0' }, 'test'), { matches: [rows[0]], missing: 1 });
  assert.equal(filterLocalRows(rows, {}, '').matches.length, rows.length);
});

test('native metrics use the closed session and comparable fiscal periods', () => {
  const sessions = Array.from({ length: 202 }, (_, i) => ({ date: '2024-05-01', close: i + 1, open: i + 1, volume: 10 }));
  const points = [
    { date: '2023-03-31', value: 100, currency: 'USD' }, { date: '2024-03-31', value: 125, currency: 'USD' },
  ];
  const evaluated = { symbol: 'TEST', currency: 'USD', sessions, index: 199 };
  const row = screenerRow(evaluated, { quarterlyRevenue: points, annualRevenue: points,
    annualIncome: [{ date: '2024-03-31', value: 25, currency: 'USD' }] });
  assert.equal(row.close, 200);
  assert.equal(row.rsi, 100);
  assert.equal(row.volumeRatio, 1);
  assert.equal(row.sma50, 100 * ((200 - 175.5) / 175.5));
  assert.equal(row.revenueGrowth, 25);
  assert.equal(row.netMargin, 20);
  assert.equal(row.epsGrowth, null);
  assert.equal(screenerRow({ ...evaluated, index: 49 }, null).sma200, null);
});

test('US screener requires all three SMAs on the latest completed candle', async t => {
  const today = Date.UTC(2026, 5, 1, 16);
  t.mock.timers.enable({ apis: ['Date'], now: new Date(today + 2 * 3_600_000) });
  const closedTimes = Array.from({ length: 100 }, (_, index) => (today - (100 - index) * 86_400_000) / 1000);
  const fails = new Map([
    ['AAPL', [...Array(80).fill(50), ...Array(19).fill(110), 100]], // SMA 20 only
    ['MSFT', [...Array(50).fill(50), ...Array(30).fill(140), ...Array(19).fill(90), 100]], // SMA 50 only
    ['NVDA', [...Array(50).fill(130), ...Array(49).fill(90), 100]], // SMA 100 only
    ['AMZN', Array(100).fill(0.1)], // Equal to the averages
    ['GOOGL', [...Array(98).fill(90), 100]], // Fewer than 100 closed candles
    ['META', [null, ...Array(98).fill(90), 100]], // Missing price inside the SMA 100 window
  ]);
  const passes = [...Array(99).fill(90), 100];
  t.mock.method(globalThis, 'fetch', async input => {
    const url = new URL(input);
    if (!url.pathname.includes('/chart/')) return new Response(null, { status: 503 });
    const symbol = url.pathname.split('/').at(-1);
    const closed = fails.get(symbol) ?? passes;
    const close = [...closed, 200];
    return Response.json({ chart: { result: [{
      meta: { symbol, currency: 'USD', exchangeTimezoneName: 'America/New_York' },
      timestamp: [...closedTimes.slice(-closed.length), today / 1000],
      indicators: { quote: [{ open: close, high: close, low: close, close }] },
    }] } });
  });
  const data = await runScan('screener', 'us');
  assert.equal(data.scanned, 1000);
  assert.equal(data.results.length, 1000 - fails.size);
  const symbols = new Set(data.results.map(row => row.symbol));
  assert.equal(symbols.size, data.results.length);
  for (const symbol of fails.keys()) assert.equal(symbols.has(symbol), false, symbol);
  assert.ok(data.results.every(row => row.close === 100));
  assert.equal(data.results[0].quarterEps, null);
});

test('US Screener and Growth finish with empty results when the SMA filter rejects every stock', async t => {
  const timestamp = Array.from({ length: 100 }, (_, index) => Date.UTC(2025, 0, index + 1, 16) / 1000);
  const close = Array(100).fill(100);
  let companyRequests = 0;
  t.mock.method(globalThis, 'fetch', async input => {
    const url = new URL(input);
    if (!url.pathname.includes('/chart/')) companyRequests += 1;
    if (!url.pathname.endsWith('/chart/AAPL')) return new Response(null, { status: 404 });
    return Response.json({ chart: { result: [{
      meta: { symbol: 'AAPL' }, timestamp,
      indicators: { quote: [{ open: close, high: close, low: close, close }] },
    }] } });
  });
  for (const mode of ['screener', 'growth']) {
    const result = await runScan(mode, 'us');
    assert.equal(result.scanned, 1000);
    assert.deepEqual(result.results, []);
  }
  assert.equal(companyRequests, 0);
});
