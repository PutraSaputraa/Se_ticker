const numberFormats = new Map();

export function myouiNumber(value, language, fractionDigits = 0) {
  const key = language + ':' + fractionDigits;
  if (!numberFormats.has(key)) {
    numberFormats.set(key, new Intl.NumberFormat(language === 'en' ? 'en-US' : 'id-ID', {
      minimumFractionDigits: fractionDigits, maximumFractionDigits: 4,
    }));
  }
  return numberFormats.get(key).format(value);
}

export function myouiMoney(value, currency, language) {
  if (!Number.isFinite(value)) return language === 'en' ? 'Unavailable' : 'Belum tersedia';
  if (currency === 'IDR') return (value < 0 ? '-Rp' : 'Rp') + myouiNumber(Math.abs(value), language);
  if (currency === 'USD') return (value < 0 ? '-$' : '$') + myouiNumber(Math.abs(value), language, 2);
  return [currency, myouiNumber(value, language)].filter(Boolean).join(' ');
}
