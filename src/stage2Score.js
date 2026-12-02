export const trendRuleFields = {
  'above-ma150-200': ['close', 'ma150', 'ma200'],
  'ma150-above-ma200': ['ma150', 'ma200'],
  'ma200-rising': ['ma200', 'ma200Prev'],
  'ma50-above': ['ma50', 'ma150', 'ma200'],
  'above-ma50': ['close', 'ma50'],
  'above-low52': ['aboveLow52Pct', 'low52'],
  'below-high52': ['belowHigh52Pct', 'high52'],
  'rs-rating': ['rsRating'],
};

export const trendRuleStatusLabels = { pass: 'Lolos', fail: 'Gagal', missing: 'Belum tersedia' };

export function getTrendRuleStatus(rule, values) {
  if (rule.passed) return 'pass';
  const fields = trendRuleFields[rule.key] ?? [];
  return fields.some((field) => !Number.isFinite(values?.[field])) ? 'missing' : 'fail';
}

export function getStage2Score(passed, total) {
  if (!Number.isSafeInteger(passed) || !Number.isSafeInteger(total)
    || total <= 0 || passed < 0 || passed > total) return null;

  const ratio = passed / total;
  let tone = 'negative';
  if (ratio >= 0.75) tone = 'positive';
  else if (ratio >= 0.5) tone = 'warning';
  return { ratio, tone };
}
