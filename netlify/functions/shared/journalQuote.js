import price from '../price.js';

export async function latestJournalQuote(symbol, date, signal) {
  const params = new URLSearchParams({ mode: 'journal', symbol, instrument: 'true' });
  if (date) params.set('date', date);
  const response = await price(new Request(`https://localhost/price?${params}`, { signal }));
  return response.ok ? response.json() : null;
}

export function journalQuoteCache(getQuote = latestJournalQuote) {
  const quotes = new Map();
  return (symbol) => {
    if (!quotes.has(symbol)) quotes.set(symbol, Promise.resolve().then(() => getQuote(symbol)));
    return quotes.get(symbol);
  };
}
