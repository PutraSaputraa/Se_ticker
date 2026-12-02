// Logika baca sesi dan hitung Buy Trigger, dipakai bersama oleh price.js dan
// breakout-scan.js. Tidak ada dependensi Netlify di sini — murni kalkulasi.

export const dayMilliseconds = 86_400_000;
export const volumeLookback = 50;
export const chartLookback = 20;

export function marketWeekFriday(date) {
  const day = new Date(`${date}T00:00:00Z`);
  if (!Number.isFinite(day.getTime())) return null;
  const weekday = (day.getUTCDay() + 6) % 7;
  day.setUTCDate(day.getUTCDate() + 4 - weekday);
  return day.toISOString().slice(0, 10);
}

// Use exchange-local dates. The current week needs a verified Friday close
// or a date after Friday, including weeks that end early for a holiday.
export function completedMarketWeekFriday(marketDay, lastCompletedDate) {
  const friday = marketWeekFriday(marketDay);
  if (!friday || !lastCompletedDate) return null;
  if (marketDay > friday || (marketDay === friday && lastCompletedDate === friday)) return friday;
  return new Date(Date.parse(friday + 'T00:00:00Z') - 7 * dayMilliseconds).toISOString().slice(0, 10);
}

export function completedCryptoDays(sessions, utcDay) {
  const firstDay = Date.parse(`${sessions[0]?.date}T00:00:00Z`);
  const cutoff = Date.parse(`${utcDay}T00:00:00Z`);
  const byDate = new Map(sessions.map(bar => [bar.date, bar]));
  const days = [];
  for (let time = firstDay; time < cutoff; time += dayMilliseconds) {
    const date = new Date(time).toISOString().slice(0, 10);
    // Preserve gaps in the 24/7 calendar instead of joining nonconsecutive candles.
    days.push(byDate.get(date) ?? { date, close: null });
  }
  return days;
}

export function completedCryptoWeekIndex(days, utcDay) {
  const yesterday = Date.parse(`${utcDay}T00:00:00Z`) - dayMilliseconds;
  if (!Number.isFinite(yesterday)) return -1;
  const sunday = yesterday - new Date(yesterday).getUTCDay() * dayMilliseconds;
  const date = new Date(sunday).toISOString().slice(0, 10);
  return days.findLastIndex(bar => bar.date === date);
}

export function cryptoWeeks(days, endIndex) {
  const weeks = [];
  for (let end = endIndex; end >= 0; end -= 7) {
    weeks.push(days.slice(Math.max(0, end - 6), end + 1));
  }
  return weeks.reverse();
}

export function summarizeWeeklyCandle(bars) {
  const { date, close } = bars.at(-1);
  const { open } = bars[0];
  if (!Number.isFinite(open) || !bars.every(bar => [bar.high, bar.low, bar.close].every(Number.isFinite))) {
    return { date, close };
  }

  return {
    date,
    open,
    high: Math.max(...bars.map(bar => bar.high)),
    low: Math.min(...bars.map(bar => bar.low)),
    close,
    volume: bars.every(bar => Number.isFinite(bar.volume)) ? bars.reduce((sum, bar) => sum + bar.volume, 0) : null,
  };
}

export function readSessions(timestamps, quote, marketDate) {
  const sessions = new Map();

  for (const [index, timestamp] of timestamps.entries()) {
    if (!Number.isFinite(timestamp)) continue;
    const date = marketDate.format(timestamp * 1000);

    // Yahoo dapat menambahkan snapshot pada tanggal yang sudah punya bar harian.
    if (sessions.has(date)) continue;
    const volume = quote.volume?.[index];
    sessions.set(date, {
      date,
      open: quote.open?.[index],
      high: quote.high?.[index],
      low: quote.low?.[index],
      close: quote.close?.[index],
      volume: Number.isSafeInteger(volume) && volume >= 0 ? volume : null,
    });
  }

  return [...sessions.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export function latestCompletedIndex(sessions, meta, marketDate, { includeIncompleteBars = false } = {}) {
  const now = Date.now();
  const today = marketDate.format(now);
  const regularEnd = meta?.currentTradingPeriod?.regular?.end;
  const lastTrade = meta?.regularMarketTime;

  // Jadwal tutup dan waktu kuotasi harus mencakup akhir sesi hari ini.
  const todayClosed = Number.isFinite(regularEnd)
    && Number.isFinite(lastTrade)
    && now >= regularEnd * 1000
    && lastTrade >= regularEnd
    && marketDate.format(regularEnd * 1000) === today;

  // Yahoo bisa mengirim bar sesi yang sudah tutup sebelum semua harga tersedia.
  return sessions.findLastIndex(({ date, open, high, low, close }) =>
    (date < today || (todayClosed && date === today))
    && (includeIncompleteBars || [open, high, low, close].every(Number.isFinite)));
}

export function calculateBuyTrigger(sessions, index) {
  const session = sessions[index];
  const previous = sessions[index - 1];
  const previousClose = Number.isFinite(previous?.close) ? previous.close : null;
  const trueRange = previousClose === null
    ? null
    : Math.max(
      session.high - session.low,
      Math.abs(session.high - previousClose),
      Math.abs(session.low - previousClose),
    );
  const triggerDistance = trueRange === null ? null : 0.4 * trueRange;

  // Ambil 50 sesi yang mendahului kedua sesi yang diuji.
  const baselineEnd = index - 1;
  const baselineStart = baselineEnd - volumeLookback;
  const baseline = baselineStart >= 0 ? sessions.slice(baselineStart, baselineEnd) : [];
  const volumeSum = baseline.length === volumeLookback && baseline.every(({ volume }) => volume !== null)
    ? baseline.reduce((sum, { volume }) => sum + volume, 0)
    : null;
  const averageVolume = volumeSum === null ? null : volumeSum / volumeLookback;
  // Gunakan 14/10 agar ambang minimum lembar tidak bergeser karena pembulatan 1,4.
  const minimumVolume = volumeSum === null ? null : Math.ceil(volumeSum * 14 / (volumeLookback * 10));

  return {
    trueRange,
    level: triggerDistance === null ? null : session.close + triggerDistance,
    sellLevel: triggerDistance === null ? null : session.close - triggerDistance,
    previousClose,
    averageVolume,
    minimumVolume,
    volumeChecks: [session, previous].map((day) => {
      const volume = day?.volume ?? null;
      return {
        date: day?.date ?? null,
        volume,
        meetsThreshold: volume === null || minimumVolume === null ? null : volume >= minimumVolume,
      };
    }),
  };
}
