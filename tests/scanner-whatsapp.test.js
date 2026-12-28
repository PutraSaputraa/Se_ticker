import assert from 'node:assert/strict';
import test from 'node:test';
import { dailyScannerModes, scannerDay } from '../src/scannerDaily.js';
import { digestFacts, formatDailyWhatsApp, scannerSnapshot } from '../netlify/functions/shared/scannerWhatsAppReports.js';
import { digestId, validConnectorSecret } from '../netlify/functions/shared/scannerWhatsAppLinks.js';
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
