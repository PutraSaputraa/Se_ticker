import assert from 'node:assert/strict';
import test from 'node:test';
import { assistantIntent } from '../netlify/functions/shared/assistantIntent.js';
import { answerStockQuestion } from '../netlify/functions/shared/scannerStockAssistant.js';
import { assistantPerformance } from '../netlify/functions/shared/assistantJournal.js';
import { rememberAssistantScan, summarizeAssistantScans } from '../netlify/functions/shared/assistantScanner.js';
import { assistantConversationRef, assistantMemory, resetAssistantMemory, saveAssistantMemory } from '../netlify/functions/shared/assistantConversation.js';
import { scannerSnapshot } from '../netlify/functions/shared/scannerWhatsAppReports.js';

const now = Date.parse('2026-12-29T04:00:00.000Z');
const day = '2026-12-29';
const close = 9_425;
const sample = (symbol, strong = symbol === 'BBCA.JK') => {
  const sessions = Array.from({ length: 270 }, (_, index) => {
    const date = new Date(now - (269 - index) * 86_400_000).toISOString().slice(0, 10);
    const price = strong ? close - (269 - index) * 10 : 6_000 + (269 - index) * 10;
    return { date, close: price, open: price - 10, high: price + 1, low: price - 11, volume: strong && index === 269 ? 1800 : 1000 };
  });
  return { symbol, name: symbol === 'BBCA.JK' ? 'Bank Central Asia' : symbol, currency: 'IDR', sessions, index: 269 };
};
const noModel = async () => null;
const snapshot = (value) => ({ data: () => value });
const mockDb = (account) => ({
  doc: (path) => {
    assert.equal(path, 'users/member');
    return { get: async () => snapshot(account) };
  },
  collection: () => ({ where: (_, op, uid) => {
    assert.equal(op, '==');
    assert.equal(uid, 'member');
    return { get: async () => ({ docs: [] }) };
  } }),
});
const deps = {
  complete: noModel,
  market: {
    history: async (symbol) => sample(symbol), fundamentals: async () => null,
    latestQuote: async (symbol) => ({ name: symbol, symbol, currency: 'IDR', price: symbol === 'BBCA.JK' ? close : 6000, date: day, timestamp: now / 1000 }),
    stage2: async () => ({ date: day, rows: [], benchmark: { current: [5, 10, 12], previous: [5, 10, 12] } }),
  },
};

function marketWithTrends(entries, index, rising = false) {
  const history = new Map();
  const rows = entries.map(({ symbol, rules, rsRating, volume }) => {
    const market = sample(symbol, rising);
    market.sessions[index].volume = volume;
    history.set(symbol, { ...market, index });
    const { date, close: price } = market.sessions[index];
    return { symbol, currency: market.currency, current: { date, close: price, rules, rsRating } };
  });
  return {
    ...deps.market,
    history: async (symbol) => history.get(symbol),
    stage2: async () => ({ date: day, rows, benchmark: { current: [], previous: [] } }),
  };
}

test('scores the entire watchlist, explains the selected result, and re-reads market data on a follow-up', async () => {
  let reads = 0;
  const market = { ...deps.market, history: async (symbol) => { reads++; return sample(symbol); } };
  const filler = Array.from({ length: 13 }, (_, index) => ({ symbol: 'FAKE' + index + '.JK', priceToWatch: 100_000 }));
  const db = mockDb({ watchlist: [...filler, { symbol: 'BBCA.JK', priceToWatch: 9400, rating: 5 }] });
  const first = await answerStockQuestion(db, { uid: 'member', question: 'Saham watchlist-ku yang paling menarik apa?', now }, { ...deps, market });
  assert.equal(reads, 14);
  assert.equal(first.context.stocks[0].symbol, 'BBCA.JK');
  assert.equal(first.context.stocks[0].watch.status, 'breakout');
  assert.match(first.answer, /1,8×/);
  assert.equal(first.context.watchlistSummary.checked, 14);
  const second = await answerStockQuestion(db, { uid: 'member', question: 'Kenapa?', previous: first.memory, now }, { ...deps, market });
  assert.equal(second.context.stocks[0].symbol, 'BBCA.JK');
  assert.match(second.answer, /ambang volume 1,4×/);
  assert.ok(reads > 14);
  assert.doesNotMatch(second.answer, /\|.*\|/);
});

test('carries the first comparison ticker and resolves ordinal references in Indonesian and English', async () => {
  const db = mockDb({});
  const ask = (question, previous) => answerStockQuestion(db, { uid: 'member', question, previous, now }, deps);
  const first = await ask('BBCA gimana?');
  assert.deepEqual(first.memory.subjects, ['BBCA.JK']);
  const second = await ask('Kalau dibandingkan BMRI?', first.memory);
  assert.deepEqual(second.memory.subjects, ['BBCA.JK', 'BMRI.JK']);
  assert.equal(second.context.view, 'comparison');
  const third = await ask('How is the second one?', second.memory);
  assert.equal(third.language, 'en');
  assert.equal(third.context.stocks[0].symbol, 'BMRI.JK');
});

test('keeps a daily overview concise and explains the second ticker in a tied comparison', async () => {
  const db = mockDb({});
  const market = marketWithTrends([
    { symbol: 'BBCA.JK', rules: 'pfffffff', rsRating: 20, volume: 340 },
    { symbol: 'BMRI.JK', rules: 'pfffffff', rsRating: 28, volume: 320 },
  ], 268);
  let fundamentalRequests = 0;
  market.fundamentals = async () => { fundamentalRequests++; return null; };
  const ask = (question, previous) => answerStockQuestion(db, { uid: 'member', question, previous, now }, { ...deps, market });
  const first = await ask('1. BBCA gimana hari ini?');
  assert.equal(fundamentalRequests, 0);
  assert.match(first.answer, /Kuotasi: Rp.*29 Des/);
  assert.match(first.answer, /Sesi teknikal: 2026-12-28 · Stage 2 1\/8/);
  assert.doesNotMatch(first.answer, /EPS kuartalan|Kedalaman kontraksi/);
  const second = await ask('Kalau dibandingkan BMRI?', first.memory);
  const why = await ask('Kenapa yang kedua?', second.memory);
  assert.match(why.answer, /Alasan penilaian BMRI\.JK/);
  assert.match(why.answer, /BMRI\.JK memiliki RS Rating lebih tinggi/);
  assert.match(why.answer, /RS Rating: BMRI\.JK 28 · BBCA\.JK 20/);
  assert.match(why.answer, /Volume relatif pivot: BMRI\.JK 0,32× · BBCA\.JK 0,34×/);
  assert.doesNotMatch(why.answer, /Kuotasi:/);
  assert.match((await ask('Kenapa BMRI?', second.memory)).answer, /Alasan penilaian BMRI\.JK/);
  const watchlist = await ask('Bagaimana watchlist-ku?', second.memory);
  const resumed = await ask('Kembali ke perbandingan tadi, kenapa yang kedua?', watchlist.memory);
  assert.match(resumed.answer, /Alasan penilaian BMRI\.JK/);
  assert.match((await ask('Apa EPS BBCA?', first.memory)).answer, /EPS kuartalan/);
  assert.equal(fundamentalRequests, 1);
});

test('explains the actual Watchlist tiebreaker for equally rated trends without calling them breakouts', async () => {
  const market = marketWithTrends([
    { symbol: '4502.T', rules: 'pppppppp', rsRating: 93, volume: 370 },
    { symbol: 'ABBV', rules: 'pppppppp', rsRating: 81, volume: 620 },
  ], 269, true);
  const db = mockDb({ watchlist: ['4502.T', 'ABBV'] });
  const first = await answerStockQuestion(db, { uid: 'member', question: 'Dari watchlist-ku, saham mana yang paling menarik secara teknikal?', now }, { ...deps, market });
  assert.match(first.answer, /2 ticker memenuhi 8\/8 Stage 2/);
  assert.match(first.answer, /belum menunjukkan breakout Pantauan/);
  assert.match(first.answer, /4502\.T berada di atas ABBV berdasarkan RS Rating \(93 \/ 81\)/);
  assert.doesNotMatch(first.answer, /cocok dengan permintaanmu/);
  const why = await answerStockQuestion(db, { uid: 'member', question: 'Kenapa?', previous: first.memory, now }, { ...deps, market });
  assert.match(why.answer, /berdasarkan RS Rating \(93 \/ 81\)/);
  assert.doesNotMatch(why.followUps.join(' '), /Kenapa 4502\.T/);
});

test('resolves positions in displayed order even when they share the same ticker', async () => {
  const base = { status: 'open', pair: 'BBCA.JK', type: 'spot', quoteCurrency: 'IDR', date: day, positionUsd: 100 };
  const db = mockDb({ journal: [
    { ...base, id: 'long-pos', side: 'long', entryPrice: 10000 },
    { ...base, id: 'short-pos', side: 'short', entryPrice: 15000 },
  ] });
  const first = await answerStockQuestion(db, { uid: 'member', question: 'Portoku gimana?', now }, deps);
  assert.deepEqual(first.memory.choices.map(({ id }) => id), ['short-pos', 'long-pos']);
  const next = await answerStockQuestion(db, { uid: 'member', question: 'Posisi kedua berapa PnL?', previous: first.memory, now }, deps);
  assert.deepEqual(next.context.portfolio.rows.map(({ id }) => id), ['long-pos']);
});

test('supports model-based intent for mixed phrasing and rejects unsupported returned tools', async () => {
  const tools = [];
  const result = await assistantIntent('Waktunya lihat apa yang bocor di kapal ini?', null, [], async (messages) => {
    tools.push(messages[1].content);
    return { text: '{"view":"portfolio","market":"another-account","timeframe":"never"}' };
  });
  assert.equal(result.view, 'portfolio');
  assert.equal(result.market, null);
  assert.equal(result.timeframe, null);
  assert.equal(tools.length, 1);
});

test('shows a position-size simulation with deterministic IDX lot sizing and no invented FX', async () => {
  const db = mockDb({});
  const value = await answerStockQuestion(db, {
    uid: 'member', question: 'Kalau modal Rp5 juta dan risk 1%, berapa lot BBCA dengan entry 9500 dan stop-loss 9300?', now,
  }, deps);
  assert.equal(value.context.risk.size.lots, 2);
  assert.equal(value.context.risk.size.estimatedLoss, 40_000);
  const mismatch = await answerStockQuestion(db, {
    uid: 'member', question: 'Kalau modal USD 500 dan risk 1%, berapa lot BBCA dengan entry 9500 dan stop-loss 9300?', now,
  }, deps);
  assert.equal(mismatch.context.risk.size, null);
  assert.match(mismatch.answer, /mata uang ticker/);
});

test('separates realized performance by currency, excludes undated records from dated periods, and computes realized drawdown', () => {
  const journal = [
    { status: 'win', setup: 'Breakout', side: 'long', type: 'spot', pair: 'AAA', date: '2026-12-01', exitDate: '2026-12-02', quoteCurrency: 'USD', walletPnlCents: 3000 },
    { status: 'loss', setup: 'Breakout', side: 'short', type: 'futures', pair: 'BBB', date: '2026-12-02', exitDate: '2026-12-05', quoteCurrency: 'USD', walletPnlCents: -1400 },
    { status: 'win', setup: 'VCP', side: 'long', type: 'spot', pair: 'CCC', date: '2026-12-08', pnl: 750_000 },
    { status: 'win', side: 'short', pair: 'DDD', date: '2026-12-01', quoteCurrency: 'USD', walletPnlCents: 100_000 },
  ];
  const result = assistantPerformance({ journal, currency: 'IDR' }, { symbols: [], period: 'this-month', compare: true }, now);
  assert.equal(result.count, 3);
  assert.equal(result.undated, 1);
  assert.equal(result.money.find(({ currency }) => currency === 'USD').netProfit, 16);
  assert.equal(result.money.find(({ currency }) => currency === 'USD').drawdown, 14);
  assert.equal(result.money.find(({ currency }) => currency === 'IDR').netProfit, 750_000);
});

test('does not count SMA and EMA as different Scanner methods, and applies account membership locally', () => {
  const math = { mode: 'scan', label: 'Scan matematis', status: 'done', total: 1, rows: [{ symbol: 'NVDA' }] };
  const cross = { mode: 'golden-cross-daily', label: 'Golden Cross', status: 'done', total: 4, rows: [
    { symbol: 'NVDA', signal: 'golden', method: 'SMA' }, { symbol: 'NVDA', signal: 'golden', method: 'EMA' },
    { symbol: 'BBCA.JK', signal: 'golden', method: 'EMA' }, { symbol: 'AAPL', signal: 'death', method: 'SMA' },
  ] };
  const report = { date: day, region: 'auto', scans: [math, cross] };
  const result = summarizeAssistantScans(report, { symbols: [], multi: true, membership: 'outside' }, [{ symbol: 'BBCA.JK' }]);
  assert.deepEqual(result.rows.map(({ symbol, independentModes }) => [symbol, independentModes]), [['NVDA', 2]]);
  assert.deepEqual(result.crossCounts, { golden: 1, death: 0 });
  assert.deepEqual(result.modes.map(({ matched }) => matched), [1, 1]);
  assert.deepEqual(result.rows[0].signals.find(({ mode }) => mode === 'golden-cross-daily').averages, ['SMA', 'EMA']);
  const negative = summarizeAssistantScans(report, { symbols: [], category: 'death-cross' });
  assert.deepEqual(negative.rows.map(({ symbol }) => symbol), ['AAPL']);
  const ema = summarizeAssistantScans(report, { symbols: [], category: 'golden-cross', average: 'EMA' });
  assert.deepEqual(ema.rows.map(({ symbol }) => symbol), ['BBCA.JK', 'NVDA']);
});

test('labels scanner counts within the multi-signal subset and offers a different next question', async () => {
  const wedgeMode = { mode: 'falling-wedge', label: 'Falling Wedge Pattern' };
  const wedge = scannerSnapshot(wedgeMode, {
    mode: wedgeMode.mode, region: 'auto', status: 'done', createdAt: now,
    result: { mode: wedgeMode.mode, checked: 10, failed: 1, results: [
      { symbol: 'RISE.JK', date: '2026-12-22', confirmation: { date: '2026-12-25' } },
    ] },
  }, day);
  const consolidation = { mode: 'consolidation-daily', label: 'Konsolidasi', status: 'done', total: 3, rows: [
    { symbol: 'RISE.JK', date: '2026-12-28' }, { symbol: 'BBCA.JK' }, { symbol: 'BMRI.JK' },
  ] };
  const report = { date: day, region: 'auto', scans: [consolidation, wedge] };
  const db = mockDb({});
  const ask = (question, previous) => answerStockQuestion(db, { uid: 'member', question, previous, now },
    { ...deps, scanner: { archive: async () => report } });
  const overview = await ask('Apa hasil Scanner hari ini?');
  assert.match(overview.answer, /3 ticker unik/);
  assert.match(overview.answer, /Konsolidasi: 3 ticker/);
  const multiple = await ask('Ada saham yang muncul di lebih dari satu Scanner?', overview.memory);
  assert.match(multiple.answer, /1 ticker muncul di minimal dua metode/);
  assert.match(multiple.answer, /Konsolidasi: 1 ticker/);
  assert.match(multiple.answer, /breakout 2026-12-22 · konfirmasi 2026-12-25/);
  assert.doesNotMatch(multiple.answer, /Lanjut\? Ada ticker dari beberapa Scanner/i);
  const drill = await ask(multiple.followUps[0], multiple.memory);
  assert.deepEqual(drill.context.scanner.rows.map(({ symbol }) => symbol), ['RISE.JK']);
});

test('indexes completed crypto scans by scope and day without replacing a newer result', async () => {
  const blobs = new Map();
  const store = {
    getWithMetadata: async (key) => blobs.get(key),
    setJSON: async (key, data, options) => {
      const existing = blobs.get(key);
      if (options.onlyIfNew && existing || options.onlyIfMatch && existing?.etag !== options.onlyIfMatch) return { modified: false };
      blobs.set(key, { etag: String(data.createdAt), data });
      return { modified: true };
    },
  };
  const job = { mode: 'hh-hl-weekly', region: 'crypto', status: 'done', finishedAt: now,
    result: { mode: 'hh-hl-weekly', timeframe: 'weekly', checked: 10, results: [{ symbol: 'BTC-USD', retracementRatio: 0.68 }] } };
  await rememberAssistantScan(store, job);
  await rememberAssistantScan(store, { ...job, finishedAt: now - 1000 });
  const latest = blobs.get('assistant-scans/hh-hl-weekly/crypto/latest').data;
  assert.equal(latest.createdAt, now);
  assert.equal(latest.scans[0].rows[0].symbol, 'BTC-USD');
  assert.equal(blobs.get('assistant-scans/hh-hl-weekly/crypto/' + day).data.createdAt, now);
  const intent = await assistantIntent('GOLDEN CROSS EMA', null, [], noModel);
  assert.equal(intent.view, 'scanner');
  assert.equal(intent.category, 'golden-cross');
  assert.equal(intent.average, 'EMA');
  assert.deepEqual(intent.symbols, []);
  const setup = await assistantIntent('Apakah setup BTC-ku sudah aktif?', null, [], noModel);
  assert.equal(setup.view, 'setups');
  assert.deepEqual(setup.symbols, ['BTC-USD']);
});

test('gives an honest scheduled scan status when no report has been published', async () => {
  const db = mockDb({});
  db.doc = (path) => ({ get: async () => snapshot(path === 'scannerWhatsAppBot/daily-run' ? { date: day, startedAt: now - 1000 } : {}) });
  const result = await answerStockQuestion(db, { uid: 'member', question: 'Apa hasil scanner hari ini?', now },
    { ...deps, scanner: { archive: async (_, date) => date ? null : { date: '2026-12-28' } } });
  assert.equal(result.context.scanner.status, 'running');
  assert.match(result.answer, /masih berjalan/);
  assert.match(result.answer, /2026-12-28/);
});

test('keeps web sessions isolated by account and ignores out-of-order memory writes', () => {
  const db = { collection: (name) => ({ doc: (id) => name + '/' + id }) };
  const first = assistantConversationRef(db, 'owner-a', 'web', 'session-1');
  assert.notEqual(first, assistantConversationRef(db, 'owner-b', 'web', 'session-1'));
  assert.notEqual(first, assistantConversationRef(db, 'owner-a', 'whatsapp', 'session-1'));
  assert.notEqual(first, assistantConversationRef(db, 'owner-a', 'web', 'session-2'));
  assert.equal(assistantMemory(snapshot({ updatedAt: now - 86_400_001, memory: { view: 'stock' } }), now), null);
  const calls = [];
  const transaction = { set: (...args) => calls.push(args) };
  const turn = { startedAt: now, resetId: null, now };
  saveAssistantMemory(transaction, first, snapshot({ startedAt: now + 1 }), { view: 'scanner' }, turn);
  assert.equal(calls.length, 0);
  saveAssistantMemory(transaction, first, snapshot({ startedAt: now - 1 }), { view: 'portfolio' }, turn);
  assert.equal(calls[0][1].memory.view, 'portfolio');
});

test('expires conversation context at midnight WIB and drops turns that finish after reset', () => {
  const beforeMidnight = Date.parse('2026-12-29T16:59:59Z');
  const midnight = beforeMidnight + 1000;
  const memory = { view: 'stock', subjects: ['BBCA.JK'] };
  const oldSession = snapshot({ startedAt: beforeMidnight, updatedAt: beforeMidnight, memory });
  const legacySession = snapshot({ updatedAt: beforeMidnight, memory });
  assert.deepEqual(assistantMemory(oldSession, midnight - 1), memory);
  assert.deepEqual(assistantMemory(legacySession, midnight - 1), memory);
  assert.equal(assistantMemory(oldSession, midnight), null);
  assert.equal(assistantMemory(legacySession, midnight), null);

  const writes = [];
  const transaction = { set: (...args) => writes.push(args) };
  const lateTurn = { startedAt: beforeMidnight, resetId: null, now: midnight };
  assert.equal(saveAssistantMemory(transaction, 'session', oldSession, memory, lateTurn), false);
  assert.equal(writes.length, 0);

  resetAssistantMemory(transaction, 'session');
  const resetRecord = writes.at(-1)[1];
  const resetSession = snapshot(resetRecord);
  assert.equal(assistantMemory(resetSession, beforeMidnight), null);
  assert.equal(saveAssistantMemory(transaction, 'session', resetSession, memory, { ...lateTurn, now: beforeMidnight }), false);
  assert.equal(saveAssistantMemory(transaction, 'session', resetSession, memory, {
    startedAt: midnight, resetId: resetRecord.resetId, now: midnight,
  }), true);
  assert.deepEqual(assistantMemory(snapshot(writes.at(-1)[1]), midnight), memory);
});
