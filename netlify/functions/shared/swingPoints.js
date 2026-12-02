export function findSwingPoints(bars, radius) {
  const highs = [];
  const lows = [];
  for (let index = radius; index < bars.length - radius; index += 1) {
    const { high, low } = bars[index];
    const left = bars.slice(index - radius, index);
    const right = bars.slice(index + 1, index + 1 + radius);
    // For a flat peak or trough, count its last bar as the pivot.
    if (left.every(bar => high >= bar.high) && right.every(bar => high > bar.high)) {
      highs.push({ index, price: high });
    }
    if (left.every(bar => low <= bar.low) && right.every(bar => low < bar.low)) {
      lows.push({ index, price: low });
    }
  }
  return { highs, lows };
}
