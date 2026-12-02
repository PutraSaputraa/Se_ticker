import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateHigherHighLow } from '../netlify/functions/shared/higherHighLow.js';

function uptrend() {
  return [100, 97, 92, 95, 103, 110, 106, 104, 100, 105, 112, 120, 117, 111, 107].map((close, index) => ({
    date: new Date(Date.UTC(2026, 0, index + 1)).toISOString().slice(0, 10),
    open: close + 0.5,
    high: close + 1,
    low: close - 1,
    close,
    volume: 1000,
  }));
}

const evaluate = bars => evaluateHigherHighLow(bars, bars.length - 1);

test('HH-HL measures 0.68 down from the higher high and uses the retracement candle range', () => {
  const bars = uptrend();
  const { match } = evaluate(bars);
  assert.equal(match.retracementRatio, 0.68);
  assert.ok(Math.abs(match.retracementLevel - 106.04) < 1e-10);
  assert.deepEqual(match.swings, [
    { index: 2, price: 91 }, { index: 5, price: 111 }, { index: 8, price: 99 }, { index: 11, price: 121 },
  ]);
  assert.deepEqual(match.candles, bars);
  assert.ok(match.candles.at(-1).close > match.retracementLevel);

  bars.at(-1).low = 106.04;
  assert.ok(evaluate(bars).match);
  bars.at(-1).low = 106.05;
  assert.equal(evaluate(bars).match, null);
});

test('HH-HL requires the latest completed candle to touch the level', () => {
  const bars = uptrend();
  bars.push({ date: '2026-01-16', open: 110, high: 111, low: 109, close: 110 });
  assert.equal(evaluate(bars).match, null);
  assert.ok(evaluateHigherHighLow(bars, bars.length - 2).match);
});

test('HH-HL rejects flat swing lows, broken higher lows, and a newer unconfirmed high', () => {
  for (const [index, key, price] of [[8, 'low', 91], [12, 'low', 98], [14, 'high', 122]]) {
    const bars = uptrend();
    bars[index][key] = price;
    assert.equal(evaluate(bars).match, null);
  }
});

test('HH-HL distinguishes an unavailable evaluation from valid data without a signal', () => {
  const bars = uptrend();
  bars[9].open = null;
  assert.equal(evaluate(bars), null);
  const flat = bars.map(({ date }) => ({ date, open: 100, high: 101, low: 99, close: 100 }));
  assert.deepEqual(evaluate(flat), { match: null });
});
