import { getTrendRuleStatus } from '../../../src/stage2Score.js';
import { evaluateTrendTemplate, minerviniDefaults } from './minervini.js';
import { assistantLatestRef, latestAssistantDay } from './assistantLatest.js';

const { slowRiseDays, minAboveLow52Pct, maxBelowHigh52Pct, rsMinRating } = minerviniDefaults;
export const stage2Labels = [
  'Harga di atas MA150 & MA200', 'MA150 di atas MA200', `MA200 naik ≥${slowRiseDays} hari`,
  'MA50 di atas MA150 & MA200', 'Harga di atas MA50', `≥${minAboveLow52Pct}% di atas low 52w`,
  `≤${maxBelowHigh52Pct}% di bawah high 52w`, `RS Rating ≥${rsMinRating}`,
];

const compactStatus = { pass: 'p', fail: 'f', missing: 'm' };
const fullStatus = { p: 'pass', f: 'fail', m: 'missing' };

function returnFor(sessions, index) {
  const start = sessions[index - 252]?.close;
  const end = sessions[index]?.close;
  return start > 0 && Number.isFinite(end) ? ((end / start) - 1) * 100 : null;
}

function readSessionTrend(sessions, index) {
  const { date, close } = sessions[index] ?? {};
  if (!Number.isFinite(close) || !date) return null;
  const { rules, values } = evaluateTrendTemplate(sessions, index);
  const { ma50, ma150, ma200, ma200Prev, high52, low52, aboveLow52Pct, belowHigh52Pct } = values;
  return {
    date, close, ma50, ma150, ma200, ma200Prev, high52, low52, aboveLow52Pct, belowHigh52Pct,
    rules: rules.map((rule) => compactStatus[getTrendRuleStatus(rule, values)]).join(''),
    return12m: returnFor(sessions, index), rsRating: null,
  };
}

export function stockTrendSample({ symbol, name, currency, sector, sessions, index }) {
  const current = readSessionTrend(sessions, index);
  if (!current) return null;
  return {
    symbol, name: typeof name === 'string' && name.trim() !== symbol ? name.trim().slice(0, 150) || null : null,
    currency: currency || null, sector: sector || null, current, previous: readSessionTrend(sessions, index - 1),
  };
}

export function stage2Benchmarks(rows) {
  return {
    current: rows.map(({ current }) => current.return12m).filter(Number.isFinite),
    previous: rows.map(({ previous }) => previous?.return12m).filter(Number.isFinite),
  };
}

function rateSession(session, benchmark) {
  if (!session || !Number.isFinite(session.return12m) || !benchmark?.length) return session;
  const rsRating = Math.round(100 * benchmark.filter((result) => result <= session.return12m).length / benchmark.length);
  return { ...session, rsRating, rules: `${session.rules.slice(0, 7)}${rsRating >= rsMinRating ? 'p' : 'f'}` };
}

export function scoreStage2(row, benchmark) {
  return {
    ...row, current: rateSession(row.current, benchmark.current), previous: rateSession(row.previous, benchmark.previous),
  };
}

export function describeStage2(session) {
  if (!session) return null;
  const rules = stage2Labels.map((label, index) => ({ label, status: fullStatus[session.rules[index]] || 'missing' }));
  return {
    ...session,
    passed: rules.filter(({ status }) => status === 'pass').length,
    failed: rules.filter(({ status }) => status === 'fail').length,
    missing: rules.filter(({ status }) => status === 'missing').length,
    rules,
  };
}

const trendDays = (db) => db.collection('scannerStockTrendDays');

export async function storeStage2Day(db, date, rawRows) {
  if (!rawRows?.length) return 0;
  const ref = trendDays(db).doc(date);
  const latestRef = assistantLatestRef(db, 'stage2');
  const benchmark = stage2Benchmarks(rawRows);
  const rows = rawRows.map((row) => scoreStage2(row, benchmark));
  const chunkSize = 200;
  const chunks = Math.ceil(rows.length / chunkSize);
  await db.runTransaction(async (transaction) => {
    const latest = (await transaction.get(latestRef)).data()?.date;
    for (let index = 0; index < chunks; index++) {
      transaction.set(ref.collection('parts').doc(String(index)), { rows: rows.slice(index * chunkSize, (index + 1) * chunkSize) });
    }
    transaction.set(ref, { date, chunks, size: rows.length, benchmark });
    if (!latest || date >= latest) transaction.set(latestRef, { date });
  });
  return rows.length;
}

export async function readStage2Day(db) {
  const day = await latestAssistantDay(db, 'stage2', trendDays(db));
  if (!day) return { date: null, rows: [], benchmark: { current: [], previous: [] } };
  const { date, chunks, benchmark } = day.data();
  const pieces = await db.getAll(...Array.from({ length: chunks }, (_, index) => day.ref.collection('parts').doc(String(index))));
  return { date, benchmark, rows: pieces.flatMap((piece) => piece.data()?.rows ?? []) };
}
