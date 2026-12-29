import {
  calculateTradePnl, holdingPeriodDays, parseJournalLeverage, positionPnlUsd, realizedTradeDate,
  realizedTradePnl, summarizeJournal, summarizeRealizedPnl, tradeQuoteError,
} from '../../../src/journal.js';
import { estimateTradeRisk } from '../../../src/journalValuation.js';
import { journalSetupsCollection, tradeFromTriggeredSetup } from '../../../src/journalSetups.js';
import { sizeByRisk } from '../../../src/shareRisk.js';
import { parseWalletUsd, summarizeWallet } from '../../../src/wallet.js';
import { tickerMarket } from '../../../src/tickers.js';
import { tradingPeriod } from './assistantIntent.js';
import { readAssistantTickers } from './assistantMarket.js';

const sum = (rows, field) => rows.reduce((total, row) => total + (row[field] ?? 0), 0);
const mean = (values) => values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
const percentage = (amount, basis) => Number.isFinite(amount) && basis > 0 ? 100 * amount / basis : null;
const isPositive = (value) => Number.isFinite(value) && value > 0;

function selectTrade(trade, intent) {
  return (!intent.positionId || trade.id === intent.positionId)
    && (!intent.symbols.length || intent.symbols.includes(trade.pair))
    && (!intent.side || trade.side === intent.side) && (!intent.positionType || trade.type === intent.positionType)
    && (!intent.market || tickerMarket(trade.pair) === intent.market);
}

function priceRisk({ side, entryPrice, stopLoss, takeProfit, positionUsd, type, leverage }, equityCents) {
  return estimateTradeRisk(
    { side, type, leverage: String(leverage ?? 1), positionUsd: typeof positionUsd === 'number' ? positionUsd.toFixed(2) : '' },
    { entryPrice, stopLoss, takeProfit }, equityCents,
  );
}

function stopDistance(side, price, stop) {
  return isPositive(price) && isPositive(stop) ? percentage(side === 'short' ? stop - price : price - stop, price) : null;
}

export function assistantPortfolio(positions, stocks, wallet = null, now = Date.now()) {
  const bySymbol = new Map(stocks.map((stock) => [stock.symbol, stock]));
  const rows = positions.map((trade) => {
    const stock = bySymbol.get(trade.pair);
    const quote = stock?.quote;
    const price = isPositive(quote?.price) && !tradeQuoteError(trade, quote) ? quote.price : null;
    const pnlPct = price !== null && isPositive(trade.entryPrice) ? calculateTradePnl(trade, price).pnlPct : null;
    const pnlUsd = pnlPct !== null && isPositive(trade.positionUsd) ? positionPnlUsd(trade, pnlPct) : null;
    const valueUsd = Number.isFinite(pnlUsd) ? trade.positionUsd + pnlUsd : null;
    const leverage = trade.type === 'futures' ? trade.leverage ?? 1 : 1;
    const notionalUsd = isPositive(trade.positionUsd) ? trade.positionUsd * leverage : null;
    const planned = priceRisk(trade, wallet?.equityCents);
    const stopDistancePct = stopDistance(trade.side, price, trade.stopLoss);
    const stopPnl = isPositive(trade.stopLoss) && pnlUsd !== null
      ? positionPnlUsd(trade, calculateTradePnl(trade, trade.stopLoss).pnlPct) : null;
    return {
      id: trade.id, symbol: trade.pair, name: stock?.name || quote?.name || null, sector: stock?.sector || null,
      side: trade.side, type: trade.type, leverage, entry: trade.entryPrice, quoteCurrency: trade.quoteCurrency,
      setup: trade.setup ?? null, date: trade.date, holdingDays: holdingPeriodDays(trade, new Date(now)),
      quote: price, quoteDate: price !== null ? quote.date : null, quoteTimestamp: price !== null ? quote.timestamp : null,
      stopLoss: trade.stopLoss ?? null, takeProfit: trade.takeProfit ?? null, pnlPct, pnlUsd, valueUsd,
      capitalUsd: trade.positionUsd ?? null, notionalUsd,
      walletFunded: wallet?.positions.has(trade.id) ?? false,
      planRiskUsd: planned.loss, rewardRatio: planned.reward, stopDistancePct,
      remainingRiskUsd: stopDistancePct > 0 && Number.isFinite(stopPnl) ? Math.max(0, pnlUsd - stopPnl) : null,
      aboveMa200: stock?.current?.ma200 > 0 ? stock.current.close > stock.current.ma200 : null,
    };
  });
  const valued = rows.filter(({ valueUsd }) => valueUsd !== null);
  const exposure = rows.filter(({ notionalUsd }) => isPositive(notionalUsd));
  const grossExposureUsd = exposure.length ? sum(exposure, 'notionalUsd') : null;
  const issuers = new Map();
  const sectors = new Map();
  for (const row of rows) {
    const total = issuers.get(row.symbol) ?? { symbol: row.symbol, name: row.name, value: 0, pnl: null, exposureUsd: 0 };
    issuers.set(row.symbol, {
      ...total, value: total.value + Math.max(row.valueUsd ?? 0, 0), exposureUsd: total.exposureUsd + (row.notionalUsd ?? 0),
      pnl: row.pnlUsd !== null ? (total.pnl ?? 0) + row.pnlUsd : total.pnl,
    });
    if (isPositive(row.notionalUsd)) sectors.set(row.sector, (sectors.get(row.sector) ?? 0) + row.notionalUsd);
  }
  const owned = [...issuers.values()];
  const walletValued = valued.filter(({ walletFunded }) => walletFunded);
  const walletEquityUsd = wallet ? wallet.equityCents / 100 : null;
  const allWalletPositionsValued = Boolean(wallet && walletValued.length === wallet.positions.size);
  const plannedRows = rows.filter(({ planRiskUsd }) => isPositive(planRiskUsd));
  const remainingRows = rows.filter(({ remainingRiskUsd }) => Number.isFinite(remainingRiskUsd));
  const pnlUsd = valued.length ? sum(valued, 'pnlUsd') : null;
  const costUsd = valued.length ? sum(valued, 'capitalUsd') : null;
  return {
    currency: 'USD', openPositions: rows.length, valuedPositions: valued.length,
    costUsd, valueUsd: valued.length ? sum(valued, 'valueUsd') : null, pnlUsd,
    returnPct: percentage(pnlUsd, costUsd),
    asOf: Math.max(0, ...valued.map(({ quoteTimestamp }) => quoteTimestamp ?? 0)) || null,
    walletEquityUsd, availableUsd: wallet ? wallet.availableCents / 100 : null, allocatedUsd: wallet ? wallet.reservedCents / 100 : null,
    markedEquityUsd: allWalletPositionsValued ? walletEquityUsd + sum(walletValued, 'pnlUsd') : null,
    strongest: owned.filter((row) => row.pnl > 0).sort((a, b) => b.pnl - a.pnl)[0] || null,
    weakest: owned.filter((row) => row.pnl < 0).sort((a, b) => a.pnl - b.pnl)[0] || null,
    grossExposureUsd, exposureCount: exposure.length,
    longExposureUsd: sum(exposure.filter(({ side }) => side === 'long'), 'notionalUsd'),
    shortExposureUsd: sum(exposure.filter(({ side }) => side === 'short'), 'notionalUsd'),
    spotCount: rows.filter(({ type }) => type === 'spot').length,
    futuresCount: rows.filter(({ type }) => type === 'futures').length,
    concentratedIssuers: owned.filter(({ exposureUsd }) => exposureUsd > 0).sort((a, b) => b.exposureUsd - a.exposureUsd)
      .map((row) => ({ ...row, sharePct: percentage(row.exposureUsd, grossExposureUsd) })),
    sectors: [...sectors].sort((a, b) => b[1] - a[1]).map(([name, amount]) => ({ name, value: amount, sharePct: percentage(amount, grossExposureUsd) })),
    winPositions: valued.filter(({ pnlUsd }) => pnlUsd > 0).length, lossPositions: valued.filter(({ pnlUsd }) => pnlUsd < 0).length,
    belowMa200: new Set(rows.filter(({ aboveMa200 }) => aboveMa200 === false).map(({ symbol }) => symbol)).size,
    plannedRiskUsd: plannedRows.length ? sum(plannedRows, 'planRiskUsd') : null, plannedRiskCount: plannedRows.length,
    remainingRiskUsd: remainingRows.length ? sum(remainingRows, 'remainingRiskUsd') : null, remainingRiskCount: remainingRows.length,
    rows,
  };
}

export async function readAssistantPortfolio(account, market, intent, now) {
  const trades = account.journal.filter((trade) => trade.status === 'open' && selectTrade(trade, intent));
  const quotes = await readAssistantTickers(trades.map(({ pair }) => pair), market.quote);
  const { bySymbol } = await market.trends();
  const stocks = [...new Set(trades.map(({ pair }) => pair))].map((symbol) => ({
    symbol, quote: quotes.get(symbol), name: quotes.get(symbol)?.name ?? bySymbol.get(symbol)?.name,
    sector: bySymbol.get(symbol)?.sector, current: bySymbol.get(symbol)?.current,
  }));
  const portfolio = assistantPortfolio(trades, stocks, summarizeWallet(account.wallet), now);
  portfolio.rows.sort((a, b) => intent.stop
    ? (a.stopDistancePct ?? Infinity) - (b.stopDistancePct ?? Infinity)
    : Math.abs(b.pnlUsd ?? 0) - Math.abs(a.pnlUsd ?? 0));
  const realized = account.journal.filter((trade) => trade.status !== 'open' && selectTrade(trade, intent));
  return { ...portfolio, realized: summarizeRealizedPnl(realized, account.currency).map(({ currency, count, netProfit }) => ({ currency, count, netProfit })) };
}

export async function readAssistantSetups(db, uid, account, market, intent, withQuotes = true) {
  const snapshot = await db.collection(journalSetupsCollection).where('uid', '==', uid).get();
  const setups = snapshot.docs.flatMap((doc) => {
    const setup = doc.data();
    return setup.uid === uid && isPositive(setup.positionCents) && isPositive(setup.limitPrice) ? [{ ...setup, id: doc.id }] : [];
  });
  const availableCents = summarizeWallet(account.wallet).availableCents;
  const availableUsd = availableCents / 100;
  const selected = setups.filter((setup) => selectTrade(setup, intent)
    && (!intent.timeframe || setup.timeframe?.toLowerCase() === intent.timeframe));
  const quotes = withQuotes ? await readAssistantTickers(selected.map(({ pair }) => pair), market.quote) : new Map();
  const rows = selected.map((setup) => {
    const { id, pair, side, type, leverage, quoteCurrency, limitPrice, stopLoss, takeProfit, triggerAbove, timeframe } = setup;
    const quote = quotes.get(pair);
    const quoteIsValid = isPositive(quote?.price) && quote.currency === quoteCurrency && quote.symbol === pair
      && Number.isSafeInteger(quote.timestamp) && quote.timestamp * 1000 >= setup.createdAt?.toMillis?.();
    const positionUsd = setup.positionCents / 100;
    const distancePct = quoteIsValid ? percentage(limitPrice - quote.price, quote.price) : null;
    const triggered = quoteIsValid ? Boolean(tradeFromTriggeredSetup(setup, quote)) : null;
    const risk = priceRisk({ side, type, leverage, positionUsd, entryPrice: limitPrice, stopLoss, takeProfit });
    return {
      id, symbol: pair, name: quote?.name ?? null, side, type, leverage: leverage ?? 1, timeframe, currency: quoteCurrency,
      limitPrice, stopLoss, takeProfit, positionUsd, triggerAbove, distancePct, triggered,
      quotePrice: quoteIsValid ? quote.price : null, quoteDate: quoteIsValid ? quote.date : null, quoteTimestamp: quoteIsValid ? quote.timestamp : null,
      riskUsd: risk.loss, rewardRatio: risk.reward,
      sufficient: availableUsd >= positionUsd, setup: setup.setup,
    };
  }).sort((a, b) => Number(b.triggered === true) - Number(a.triggered === true)
    || Math.abs(a.distancePct ?? Infinity) - Math.abs(b.distancePct ?? Infinity));
  const neededCents = sum(selected, 'positionCents');
  const activated = account.journal.filter((trade) => trade.setupPlan && selectTrade(trade, intent))
    .map(({ pair, date, side, status }) => ({ symbol: pair, date, side, status }));
  return {
    availableUsd, count: rows.length, totalUsd: neededCents / 100,
    shortfallUsd: Math.max(0, neededCents - availableCents) / 100, rows, activated,
    quotesChecked: rows.filter(({ quotePrice }) => quotePrice !== null).length,
    riskUsd: rows.some(({ riskUsd }) => isPositive(riskUsd)) ? sum(rows, 'riskUsd') : null,
    riskCount: rows.filter(({ riskUsd }) => isPositive(riskUsd)).length,
  };
}

function realizedDrawdown(days) {
  if (days.length < 2) return null;
  let cumulative = 0;
  let peak = 0;
  let drawdown = 0;
  for (const { pnl } of days) {
    cumulative += pnl;
    peak = Math.max(peak, cumulative);
    drawdown = Math.max(drawdown, peak - cumulative);
  }
  return drawdown;
}

function performanceMetrics(trades, currency) {
  const summary = summarizeJournal(trades);
  const ordered = trades.map((trade, i) => ({ status: trade.status, date: realizedTradeDate(trade), i }))
    .filter(({ date }) => date).sort((a, b) => a.date.localeCompare(b.date) || b.i - a.i);
  let wins = 0;
  let losses = 0;
  let winningStreak = 0;
  let losingStreak = 0;
  for (const { status } of ordered) {
    wins = status === 'win' ? wins + 1 : 0;
    losses = status === 'loss' ? losses + 1 : 0;
    winningStreak = Math.max(winningStreak, wins);
    losingStreak = Math.max(losingStreak, losses);
  }
  const money = summarizeRealizedPnl(trades, currency).map(({ daily, profitFactor, ...row }) => {
    const values = trades.map((trade) => realizedTradePnl(trade, currency)).filter((cash) => cash?.currency === row.currency);
    return {
      ...row, profitFactor: Number.isFinite(profitFactor) ? profitFactor : null, noLosses: profitFactor === Infinity,
      averageWin: mean(values.filter(({ amount }) => amount > 0).map(({ amount }) => amount)),
      averageLoss: mean(values.filter(({ amount }) => amount < 0).map(({ amount }) => -amount)),
      drawdown: realizedDrawdown(daily), daily,
    };
  });
  const ratios = trades.map((trade) => priceRisk(trade).reward).filter(Number.isFinite);
  return {
    count: trades.length, wins: summary.wins, losses: summary.losses, breakEven: summary.be, winRate: summary.winRate,
    money, winningStreak: ordered.length ? winningStreak : null, losingStreak: ordered.length ? losingStreak : null,
    datedCount: ordered.length, averageHoldingDays: mean(trades.map((trade) => holdingPeriodDays(trade)).filter(Number.isFinite)),
    averageReward: mean(ratios), rewardCount: ratios.length,
    minReward: ratios.length ? Math.min(...ratios) : null, maxReward: ratios.length ? Math.max(...ratios) : null,
  };
}

function metricsBy(trades, selector, currency) {
  const groups = new Map();
  for (const trade of trades) {
    const name = selector(trade);
    if (!name) continue;
    const items = groups.get(name) ?? [];
    items.push(trade);
    groups.set(name, items);
  }
  return [...groups].map(([name, items]) => {
    const { money, ...rest } = performanceMetrics(items, currency);
    return { name, ...rest, money: money.map(({ daily, ...row }) => row) };
  });
}

export function assistantPerformance(account, intent, now = Date.now()) {
  const closed = account.journal.filter((trade) => trade.status !== 'open' && selectTrade(trade, intent));
  const period = tradingPeriod(intent.period, now);
  const filter = (range) => range ? closed.filter((trade) => {
    const date = realizedTradeDate(trade);
    return date && date >= range.from && date <= range.to;
  }) : closed;
  const trades = filter(period);
  const comparisonPeriod = { 'this-month': 'last-month', 'last-month': 'this-month', 'this-week': 'last-week',
    'last-week': 'this-week', today: 'yesterday', yesterday: 'today' }[intent.period];
  const comparison = intent.compare && comparisonPeriod ? tradingPeriod(comparisonPeriod, now) : null;
  const recent = intent.tradeHistory ? [...trades].sort((a, b) => (realizedTradeDate(b) ?? '').localeCompare(realizedTradeDate(a) ?? ''))
    .slice(0, intent.more ? 7 : 5).map((trade) => ({
      symbol: trade.pair, side: trade.side, type: trade.type, setup: trade.setup ?? null,
      date: realizedTradeDate(trade), status: trade.status, pnl: realizedTradePnl(trade, account.currency),
    })) : [];
  return {
    period, totalClosed: closed.length, undated: closed.filter((trade) => !realizedTradeDate(trade)).length,
    ...performanceMetrics(trades, account.currency),
    groups: { setup: metricsBy(trades, ({ setup }) => setup, account.currency),
      side: metricsBy(trades, ({ side }) => side, account.currency), type: metricsBy(trades, ({ type }) => type, account.currency),
      leverage: metricsBy(trades, ({ type, leverage }) => type === 'futures' && leverage != null ? String(leverage) + '×' : null, account.currency) },
    comparison: comparison ? { period: comparison, ...performanceMetrics(filter(comparison), account.currency) } : null,
    recent,
  };
}

export function assistantRisk(intent, portfolio, setups, stock) {
  const { capital, capitalCurrency, riskPct, entry: manualEntry, stop: manualStop, target: manualTarget, changePct, leverage,
    units: manualUnits, unitType } = intent.hypothetical;
  let size = null;
  let missingSize = [];
  if (capital != null || riskPct != null) {
    const currency = stock?.currency;
    const entry = manualEntry ?? stock?.levels?.buyTrigger;
    const stop = manualStop ?? stock?.levels?.sellTrigger;
    const target = manualTarget ?? stock?.levels?.target;
    if (!(capital > 0)) missingSize.push('capital');
    if (!(riskPct > 0 && riskPct <= 100)) missingSize.push('risk');
    if (!currency) missingSize.push('symbol');
    if (capitalCurrency && currency && capitalCurrency !== currency) missingSize.push('currency');
    if (!(entry > 0 && stop > 0) || (intent.side === 'short' ? stop <= entry : stop >= entry)) missingSize.push('levels');
    const market = stock?.market;
    // Only IDX and US share units are known here. Contract sizes and other exchange lots vary.
    const units = Number.isSafeInteger(manualUnits) && manualUnits > 0 ? manualUnits : market === 'id' ? 100 : market === 'us' ? 1 : null;
    if (stock && !units) missingSize.push('unit');
    if (!missingSize.length) {
      const result = sizeByRisk({ capital, riskPct, entry, stop, units, capByCapital: true });
      if (result) size = { ...result, capital, riskPct, entry, stop, target, currency, symbol: stock.symbol,
        unitType: manualUnits ? unitType : market === 'id' ? 'lot' : 'share',
        source: manualEntry || manualStop ? 'manual' : 'seticker', date: stock.reference?.date ?? null };
    }
  }
  const scenario = Number.isFinite(changePct) || leverage != null;
  const projected = scenario ? (portfolio?.rows ?? []).map((row) => {
    const positionPrice = row.quote > 0 ? row.quote * (1 + (changePct ?? 0) / 100) : null;
    const newLeverage = leverage ?? row.leverage;
    const cents = row.capitalUsd ? parseWalletUsd(String(row.capitalUsd)) : null;
    if (!isPositive(positionPrice) || newLeverage < 1 || (leverage && row.type !== 'futures')
      || parseJournalLeverage(String(newLeverage), cents) == null || !isPositive(row.entry) || cents == null) return null;
    const trade = { side: row.side, type: row.type, entryPrice: row.entry, positionUsd: row.capitalUsd, leverage: newLeverage };
    const pct = calculateTradePnl(trade, positionPrice).pnlPct;
    const pnlUsd = positionPnlUsd(trade, pct);
    return { symbol: row.symbol, side: row.side, currency: row.quoteCurrency, price: positionPrice, pnlUsd, pnlPct: pct,
      changeUsd: row.pnlUsd == null ? null : pnlUsd - row.pnlUsd, leverage: newLeverage };
  }).filter(Boolean) : [];
  const referencePrice = stock?.quote?.price ?? stock?.reference?.close;
  const priceScenario = Number.isFinite(changePct) && changePct > -100 && isPositive(referencePrice)
    ? { symbol: stock.symbol, referencePrice, toPrice: referencePrice * (1 + changePct / 100), currency: stock.currency,
      date: stock.quote?.date ?? stock.reference?.date } : null;
  const planEntry = manualEntry ?? stock?.levels?.buyTrigger;
  const planStop = manualStop ?? stock?.levels?.sellTrigger;
  const planTarget = manualTarget ?? stock?.levels?.target;
  const direction = intent.side === 'short' ? -1 : 1;
  const unitRisk = (planEntry - planStop) * direction;
  const unitReward = (planTarget - planEntry) * direction;
  const plan = stock?.currency && [planEntry, planStop, planTarget].every(isPositive) && unitRisk > 0 && unitReward > 0 ? {
    symbol: stock.symbol, currency: stock.currency, entry: planEntry, stop: planStop, target: planTarget,
    unitRisk, unitReward, rewardRatio: unitReward / unitRisk, setupDate: stock.reference?.date ?? null,
  } : null;
  const haveRisk = portfolio?.plannedRiskUsd != null || setups?.riskUsd != null;
  return {
    size, missingSize, changePct: changePct ?? null, leverage: leverage ?? null, scenario, projected, priceScenario, plan,
    extraRiskUsd: setups?.riskUsd ?? null, extraRiskCount: setups?.riskCount ?? 0,
    combinedPlanRiskUsd: portfolio?.plannedRiskUsd != null && setups?.riskUsd != null ? portfolio.plannedRiskUsd + setups.riskUsd : null,
    combinedPct: haveRisk ? percentage((portfolio?.plannedRiskUsd ?? 0) + (setups?.riskUsd ?? 0), portfolio?.walletEquityUsd) : null,
  };
}
