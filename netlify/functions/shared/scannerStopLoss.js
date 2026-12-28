import { normalizeJournal, tradeQuoteError } from '../../../src/journal.js';
import { digestId, links } from './scannerWhatsAppLinks.js';
import { latestJournalQuote } from './journalQuote.js';
import { namedStock } from '../../../src/scannerDaily.js';

const pageSize = 12;
const quoteConcurrency = 8;
const quoteMaxAgeMs = 40 * 60_000;
const stockSymbol = /^\^?[A-Z0-9]+(?:[.=-][A-Z0-9]+)*$/;
const cryptoQuote = /-(?:USD|USDT|USDC|EUR|GBP|JPY|IDR|BTC|ETH)$/;

export const scannerDeliveries = (db) => db.collection('scannerWhatsAppDeliveries');

export function openStockStops(journal) {
  return normalizeJournal(journal).filter((trade) => trade.status === 'open' && trade.stopLoss > 0
    && trade.pair.length <= 32 && stockSymbol.test(trade.pair) && !cryptoQuote.test(trade.pair));
}

export function stopLossReached(trade, quote, now = Date.now()) {
  if (!quote || quote.symbol !== trade.pair || !Number.isFinite(quote.price) || quote.price <= 0
    || !Number.isSafeInteger(quote.timestamp) || typeof quote.date !== 'string' || tradeQuoteError(trade, quote)) return false;
  const age = now - quote.timestamp * 1_000;
  if (age < -60_000 || age > quoteMaxAgeMs) return false;
  return trade.side === 'short' ? quote.price >= trade.stopLoss : quote.price <= trade.stopLoss;
}

const formatPrice = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 6 });
const formatQuoteTime = new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', dateStyle: 'medium', timeStyle: 'short' });

function stopLossMessage(trade, quote, origin) {
  const journalUrl = new URL('/jurnal', origin);
  return [
    `*Myoui | Stop-loss ${namedStock({ symbol: trade.pair, name: quote.name })}*`,
    `Posisi ${trade.side === 'short' ? 'short' : 'long'} menyentuh level SL ${quote.currency} ${formatPrice.format(trade.stopLoss)}.`,
    `Harga teramati ${quote.currency} ${formatPrice.format(quote.price)} pada ${formatQuoteTime.format(quote.timestamp * 1_000)} WIB dari Yahoo Finance.`,
    `Buka posisi di ${journalUrl.href}\nBalas STOP SL untuk menghentikan pemberitahuan stop-loss.`,
  ].join('\n\n');
}

async function stopLossAccounts(db) {
  const cursorRef = db.doc('scannerWhatsAppBot/stopLossCursor');
  const cursor = (await cursorRef.get()).data()?.next || null;
  const query = links(db).where('stopLoss', '==', true).orderBy('__name__').limit(pageSize);
  let page = await (cursor ? query.startAfter(cursor) : query).get();
  if (cursor && page.empty) page = await query.get();
  return {
    accounts: page.docs,
    advance: async () => {
      const next = page.size === pageSize ? page.docs.at(-1).id : null;
      if (next !== cursor) await cursorRef.set({ next });
    },
  };
}

export async function monitorScannerStopLosses(db, getQuote = latestJournalQuote, now = Date.now()) {
  const { accounts, advance } = await stopLossAccounts(db);
  if (!accounts.length) {
    await advance();
    return 0;
  }
  const eligible = await Promise.all(accounts.map(async (account) => {
    const link = account.data();
    if (typeof link.uid !== 'string' || link.uid.includes('/') || digestId(link.uid) !== account.id || !link.senderId) return [];
    const data = await db.doc(`users/${link.uid}`).get();
    return openStockStops(data.data()?.journal).map((trade) => ({ trade, link, linkId: account.id }));
  }));
  const candidates = eligible.flat();
  const symbols = [...new Set(candidates.map(({ trade }) => trade.pair))];
  const quotes = new Map();
  for (let index = 0; index < symbols.length; index += quoteConcurrency) {
    const entries = await Promise.all(symbols.slice(index, index + quoteConcurrency).map(async (symbol) => {
      try { return [symbol, await getQuote(symbol)]; } catch { return [symbol, null]; }
    }));
    for (const [symbol, quote] of entries) quotes.set(symbol, quote);
  }
  const matches = candidates.filter(({ trade }) => stopLossReached(trade, quotes.get(trade.pair), now));
  const origin = process.env.URL || 'https://seticker.netlify.app';
  const queued = await Promise.all(matches.map(async ({ trade, link, linkId }) => {
    const id = digestId(`stop-loss:${linkId}:${trade.id}:${trade.stopLoss}`);
    try {
      await scannerDeliveries(db).doc(id).create({
        kind: 'stop-loss', pending: true, linkId, generation: link.generation, tradeId: trade.id,
        stopLoss: trade.stopLoss, createdAt: now, leaseUntil: 0, text: stopLossMessage(trade, quotes.get(trade.pair), origin),
      });
      return 1;
    } catch (error) {
      if (error.code !== 6) throw error;
      return 0;
    }
  }));
  await advance();
  return queued.reduce((sum, count) => sum + count, 0);
}
