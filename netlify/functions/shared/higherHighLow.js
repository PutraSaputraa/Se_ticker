import { findSwingPoints } from './swingPoints.js';

const lookback = 80;
const pivotRadius = 2;
const minimumCandles = 2 * pivotRadius + 4;
const retracementRatio = 0.68;

function validCandle(bar) {
  return Boolean(bar?.date) && [bar.open, bar.high, bar.low, bar.close].every(Number.isFinite)
    && bar.low > 0 && bar.low <= Math.min(bar.open, bar.close) && Math.max(bar.open, bar.close) <= bar.high;
}

function alternatingSwings(bars) {
  const { highs, lows } = findSwingPoints(bars, pivotRadius);
  const highsByIndex = new Map(highs.map(point => [point.index, point]));
  const lowsByIndex = new Map(lows.map(point => [point.index, point]));
  const swings = [];
  for (let index = pivotRadius; index < bars.length - pivotRadius; index += 1) {
    const high = highsByIndex.get(index);
    const low = lowsByIndex.get(index);
    // An outside candle may confirm both extremes. Their order is unknown.
    if (Boolean(high) === Boolean(low)) continue;
    const swing = { ...(high ?? low), kind: high ? 'high' : 'low' };
    const previous = swings.at(-1);
    if (previous?.kind !== swing.kind) swings.push(swing);
    else if (high ? swing.price >= previous.price : swing.price <= previous.price) swings[swings.length - 1] = swing;
  }
  return swings;
}

export function evaluateHigherHighLow(sessions, index) {
  const first = Math.max(0, index - lookback + 1);
  let start = index;
  // Keep the latest contiguous OHLC data. A gap cannot confirm a pivot or a touch.
  while (start >= first && validCandle(sessions[start])) start -= 1;
  const bars = sessions.slice(start + 1, index + 1);
  if (bars.length < minimumCandles) return null;

  const swings = alternatingSwings(bars);
  if (swings.at(-1)?.kind === 'low') swings.pop();
  if (swings.length < 4) return { match: null };
  const structure = swings.slice(-4);
  const [previousLow, previousHigh, higherLow, higherHigh] = structure;
  if (higherLow.price <= previousLow.price || higherHigh.price <= previousHigh.price
    || higherHigh.price <= higherLow.price) return { match: null };
  if (bars.slice(higherLow.index + 1, higherHigh.index + 1).some(bar => bar.low < higherLow.price)
    || bars.slice(higherHigh.index + 1).some(bar => bar.low <= higherLow.price || bar.high > higherHigh.price)) {
    return { match: null };
  }

  const retracementLevel = higherHigh.price - (higherHigh.price - higherLow.price) * retracementRatio;
  const latest = bars.at(-1);
  const rounding = retracementLevel * Number.EPSILON * 4;
  if (latest.low - rounding > retracementLevel || latest.high + rounding < retracementLevel) return { match: null };

  const chartStart = Math.max(0, previousLow.index - pivotRadius);
  return {
    match: {
      retracementRatio,
      retracementLevel,
      swings: structure.map(({ index: swingIndex, price }) => ({ index: swingIndex - chartStart, price })),
      candles: bars.slice(chartStart).map(({ date, open, high, low, close, volume }) => ({ date, open, high, low, close, volume })),
    },
  };
}
