import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { dailyScannerModes, dailyScannerRegion, scannerDay } from '../../src/scannerDaily.js';
import { scannerApi, stateDirectory } from './api.js';

const api = scannerApi();
const checkpoint = path.join(stateDirectory, 'daily.json');
const maxWaitMs = 15 * 60_000;

function loadCheckpoint(date) {
  try {
    const saved = JSON.parse(fs.readFileSync(checkpoint, 'utf8'));
    if (saved?.date === date && saved.jobs && typeof saved.jobs === 'object') return saved;
  } catch (error) {
    if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
  }
  return { date, jobs: {} };
}

function saveCheckpoint(state) {
  fs.mkdirSync(stateDirectory, { recursive: true, mode: 0o700 });
  const temporary = `${checkpoint}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(state), { mode: 0o600 });
  fs.renameSync(temporary, checkpoint);
}

async function runMode(state, mode) {
  const collectStage2 = mode === 'scan';
  const saved = state.jobs[mode];
  const previous = collectStage2 && !saved?.collectStage2 ? null : saved;
  if (previous?.done) return previous.id;
  let current = previous;
  if (!current || current.deadline <= Date.now()) {
    const job = await api.start(mode, dailyScannerRegion, collectStage2);
    if (typeof job.jobId !== 'string') throw new Error('Server tidak mengembalikan ID job.');
    const wait = Number(job.waitMs);
    const deadline = Date.now() + (wait > 0 ? Math.min(maxWaitMs, wait + 30_000) : maxWaitMs);
    current = { id: job.jobId, deadline, collectStage2 };
    state.jobs[mode] = current;
    saveCheckpoint(state);
  }

  let pollingFailures = 0;
  while (Date.now() < current.deadline) {
    let status;
    try {
      status = await api.status(current.id);
      pollingFailures = 0;
    } catch (error) {
      if (++pollingFailures >= 3 || (error.status && error.status < 500)) throw error;
    }
    if (status?.status === 'done' && status.result?.checked > 0) {
      current.done = true;
      saveCheckpoint(state);
      return current.id;
    }
    if (['error', 'cancelled', 'done'].includes(status?.status)) {
      current.deadline = 0;
      saveCheckpoint(state);
      throw new Error(status.error || 'Data harga tidak tersedia.');
    }
    await delay(6_000);
  }
  throw new Error('Job melampaui batas waktu.');
}

try {
  const date = scannerDay();
  const report = await api.worker('report-state');
  if (report.date !== date) throw new Error('Tanggal WIB VPS berbeda dari server SETicker.');
  if (report.published && report.upgraded && report.model) {
    console.info(`Laporan Scanner ${date} sudah tersedia.`);
  } else {
    const state = loadCheckpoint(date);
    const jobs = {};
    for (const { mode } of report.upgraded ? [] : dailyScannerModes) {
      try {
        jobs[mode] = await runMode(state, mode);
        console.info(`Scanner ${mode} selesai.`);
      } catch (error) {
        console.warn(`Scanner ${mode} gagal. ${error.message}`);
      }
    }
    const result = await api.worker('publish', { date, jobs }, 55_000);
    console.info('Laporan Scanner tersimpan.', { date, model: result.model, stage2Count: result.stage2Count, scans: result.scans });
    if (!result.model) process.exitCode = 1;
  }
} catch (error) {
  console.error('Jadwal Scanner gagal.', error.message);
  process.exitCode = 1;
}
