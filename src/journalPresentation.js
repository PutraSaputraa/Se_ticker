import { formatPrice, priceDecimals } from './format.js';
import { localizedDateFormat } from './i18n.js';
import { levelPrecision } from './journalLevels.js';

export const quoteTimeFormat = localizedDateFormat({
  day: 'numeric', month: 'short', year: 'numeric',
  hour: '2-digit', minute: '2-digit', timeZoneName: 'short',
});

export function formatJournalPrice(value, currency, precision) {
  return Number.isFinite(value) ? formatPrice(value, currency, precision) : '–';
}

export function pnlTone(value) {
  return value > 0 ? 'trend--up' : value < 0 ? 'trend--down' : '';
}

export function quotePrecision(value, currency) {
  return Math.abs(value) < 10 ** -priceDecimals(currency) ? levelPrecision : undefined;
}
