export function sizeByRisk({ capital, riskPct, entry, stop, units = 100, capByCapital = false }) {
  const unitRisk = Math.abs(entry - stop);
  if (![capital, riskPct, entry, stop, units].every(Number.isFinite) || capital < 0 || riskPct < 0
    || entry <= 0 || stop <= 0 || units <= 0 || unitRisk <= 0) return null;
  const budget = capital * riskPct / 100;
  const fromRisk = Math.floor(budget / unitRisk / units);
  const lots = capByCapital ? Math.min(fromRisk, Math.floor(capital / entry / units)) : fromRisk;
  return {
    units, lots, budget, unitRisk,
    quantity: lots * units, value: lots * units * entry, estimatedLoss: lots * units * unitRisk,
    capitalRiskPct: capital > 0 ? lots * units * unitRisk / capital * 100 : null, budgetCapped: lots < fromRisk,
  };
}
