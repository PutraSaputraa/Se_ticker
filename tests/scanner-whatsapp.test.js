import assert from 'node:assert/strict';
import test from 'node:test';
import { dailyScannerModes, namedStock, scannerDay } from '../src/scannerDaily.js';
import { digestFacts, formatDailyWhatsApp, scannerSnapshot } from '../netlify/functions/shared/scannerWhatsAppReports.js';
import { digestId, validConnectorSecret } from '../netlify/functions/shared/scannerWhatsAppLinks.js';
import { describeStage2, scoreStage2, stockTrendSample } from '../netlify/functions/shared/assistantStage2.js';
import { assistantPortfolio, verifiedStockFacts } from '../netlify/functions/shared/scannerStockAssistant.js';
import { stopLossReached } from '../netlify/functions/shared/scannerStopLoss.js';
import worker from '../netlify/functions/scanner-whatsapp-worker.js';
import link from '../netlify/functions/scanner-whatsapp.js';

test('jadwal Scanner memakai kelima mode harian dan tanggal WIB', () => {
  assert.deepEqual(dailyScannerModes.map(({ mode }) => mode), [
    'scan', 'consolidation-daily', 'falling-wedge', 'golden-cross-daily', 'hh-hl-daily',
  ]);
  assert.equal(scannerDay(new Date('2026-12-27T17:04:00Z')), '2026-12-28');
});

test('ringkasan membedakan hasil nihil dengan scan gagal dan data sebagian', () => {
  const createdAt = Date.parse('2026-12-28T00:30:00Z');
  const date = scannerDay(createdAt);
  const [math, consolidation, wedge] = dailyScannerModes;
  const noMatches = scannerSnapshot(math, {
    mode: math.mode, status: 'done', createdAt, region: 'auto',
    result: { mode: math.mode, checked: 180, failed: 0, results: [] },
  }, date);
  const partial = scannerSnapshot(consolidation, {
    mode: consolidation.mode, status: 'done', createdAt, region: 'auto',
    result: { mode: consolidation.mode, checked: 179, failed: 1, results: [{ symbol: 'AAA', candles: [1, 2] }] },
  }, date);
  const missing = scannerSnapshot(wedge, {
    mode: wedge.mode, status: 'done', createdAt: createdAt - 86_400_000, region: 'auto',
    result: { mode: wedge.mode, checked: 180, results: [] },
  }, date);
  const report = { date, scans: [noMatches, partial, missing], summary: 'Rangkuman uji' };
  assert.deepEqual(partial.rows, [{ symbol: 'AAA' }]);
  assert.equal(missing.status, 'failed');
  assert.match(digestFacts(report), /0 temuan/);
  assert.match(digestFacts(report), /179 diperiksa, 1 gagal dimuat/);
  assert.match(digestFacts(report), /Falling Wedge Pattern\* belum berhasil/);
  assert.match(formatDailyWhatsApp(report, 'https://seticker.example/'), /whatsapp\?report=2026-12-28/);
});

test('read-only user and connector entry points reject unverified requests', async () => {
  const secret = 'ab'.repeat(32);
  assert.equal(validConnectorSecret(secret, digestId(secret)), true);
  assert.equal(validConnectorSecret('cd'.repeat(32), digestId(secret)), false);
  assert.equal((await link(new Request('https://seticker.example/.netlify/functions/scanner-whatsapp'))).status, 401);
  assert.equal((await worker(new Request('https://seticker.example/.netlify/functions/scanner-whatsapp-worker', {
    method: 'POST', body: '{"action":"poll"}',
  }))).status, 401);
});

test('Stage 2 membedakan gagal dan tidak tersedia serta menjaga nama emiten', () => {
  const sessions = Array.from({ length: 260 }, (_, index) => ({
    date: new Date(Date.UTC(2026, 0, index + 1)).toISOString().slice(0, 10),
    close: 500 - index, high: 501 - index, low: 499 - index,
  }));
  const sample = stockTrendSample({ symbol: '002352.SZ', name: 'S.F. Holding Co., Ltd.', currency: 'CNY', sessions, index: 259 });
  const before = describeStage2(sample.current);
  assert.equal(before.rules[2].status, 'fail');
  assert.equal(before.rules[7].status, 'missing');
  const scored = describeStage2(scoreStage2(sample, { current: [-90, -80, -70, -60], previous: [] }).current);
  assert.equal(scored.rules[7].status, 'pass');
  assert.equal(scored.passed + scored.failed + scored.missing, 8);
  assert.equal(namedStock(sample), '002352.SZ (S.F. Holding Co., Ltd.)');
  const facts = verifiedStockFacts([{ ...sample, current: before }], true);
  assert.match(facts, /002352\.SZ \(S\.F\. Holding Co\., Ltd\.\)/);
  assert.match(facts, /Kriteria gagal ·/);
  assert.match(facts, /Data belum tersedia · RS Rating/);
});

test('stop-loss menjaga arah, waktu dan mata uang, serta portofolio menilai posisi dengan nominal asli', () => {
  const now = Date.parse('2026-12-28T03:30Z');
  const quote = { symbol: 'AAA', price: 89, currency: 'USD', date: '2026-12-28', timestamp: now / 1_000 };
  const trade = {
    id: 'test', pair: 'AAA', date: '2026-12-28', quoteCurrency: 'USD', status: 'open', side: 'long',
    entryPrice: 100, stopLoss: 90, positionUsd: 200, type: 'spot',
  };
  assert.equal(stopLossReached(trade, quote, now), true);
  assert.equal(stopLossReached({ ...trade, side: 'short', stopLoss: 110 }, quote, now), false);
  assert.equal(stopLossReached(trade, { ...quote, currency: 'IDR' }, now), false);
  assert.equal(stopLossReached(trade, { ...quote, timestamp: quote.timestamp - 3_600 }, now), false);
  const portfolio = assistantPortfolio([trade], [{ symbol: 'AAA', name: 'Example Stock', quote }]);
  assert.equal(portfolio.costUsd, 200);
  assert.equal(portfolio.valueUsd, 178);
  assert.equal(portfolio.weakest.name, 'Example Stock');
});
