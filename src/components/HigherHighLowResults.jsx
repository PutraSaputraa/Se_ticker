import { useEffect, useId, useRef, useState } from 'react';
import CandlestickChart from '../CandlestickChart.jsx';
import { consolidationPrice, countFormat, dailyWeeklyTimeframes, validCount } from '../consolidationView.js';
import { formatDate, formatVolume } from '../format.js';
import { localizedNumberFormat } from '../i18n.js';
import useTranslation from '../useTranslation.js';
import { SessionTime } from './ConsolidationInfo.jsx';
import ScannerWatchAction from './ScannerWatchAction.jsx';
import TickerLink from './TickerLink.jsx';
import WorkspaceIcon from './WorkspaceIcon.jsx';
import '../styles/higher-high-low.css';

const ratioFormat = localizedNumberFormat({ maximumFractionDigits: 3 });
const fibonacciRatios = [
  { ratio: 0.618, kind: 'fibonacci-618' },
  { ratio: 0.786, kind: 'fibonacci-786' },
  { ratio: 1, kind: 'fibonacci-anchor' },
];

function retracementPrice(level, currency) {
  return consolidationPrice(level, currency, level < 1 ? 8 : 2);
}

function HigherHighLowAnalysis({ pick, timeframe, isCrypto, onClose }) {
  const { t } = useTranslation();
  const dialog = useRef(null);
  const titleId = useId();
  const sessions = Array.isArray(pick.candles) ? pick.candles : [];
  const swings = Array.isArray(pick.swings) ? pick.swings : [];
  const latest = sessions.at(-1);
  const lastIndex = sessions.length - 1;
  const higherLow = swings[2];
  const higherHigh = swings[3];
  const scanLevel = pick.retracementLevel;
  const price = value => consolidationPrice(value, pick.currency);
  const chartReady = latest?.date === pick.date && latest?.close === pick.close
    && sessions.every(bar => bar?.date && [bar.open, bar.high, bar.low, bar.close].every(Number.isFinite))
    && swings.length === 4 && swings.every((point, index) => Number.isInteger(point?.index)
      && point.index > (swings[index - 1]?.index ?? -1) && point.index < lastIndex && Number.isFinite(point.price))
    && higherHigh.price > higherLow.price && Number.isFinite(scanLevel);
  const fibonacciLevels = chartReady ? fibonacciRatios.map(({ ratio, kind }) => ({
    kind,
    label: ratioFormat.format(ratio),
    price: higherLow.price + (higherHigh.price - higherLow.price) * (1 - ratio),
  })) : [];
  const trendLines = chartReady ? [
    ...fibonacciLevels.map(({ kind, label, price: fibPrice }) => ({
      kind, label: t('Fibonacci {0}', label), from: higherLow.index, to: lastIndex, start: fibPrice, end: fibPrice,
    })),
    ...swings.slice(1).map((point, index) => ({
      kind: 'swing', label: index === 0 ? 'Struktur swing HH-HL' : undefined,
      from: swings[index].index, to: point.index, start: swings[index].price, end: point.price,
    })),
    { kind: 'pullback', label: 'Pullback ke pemicu scan', from: higherHigh.index, to: lastIndex, start: higherHigh.price, end: scanLevel },
  ] : [];
  const trendMarkers = chartReady ? [
    { ...higherLow, label: 'HL', position: 'below' },
    { ...higherHigh, label: 'HH', position: 'above' },
  ] : [];

  useEffect(() => {
    if (!dialog.current.open) dialog.current.showModal();
  }, []);

  return (
    <dialog ref={dialog} className="consolidation-analysis hh-hl-analysis" aria-labelledby={titleId} onClose={onClose}>
      <header className="consolidation-analysis-heading">
        <div>
          <h2 id={titleId}>{t('HH-HL pada {0}', pick.symbol)}</h2>
          <p className="consolidation-muted">{[pick.name, t(dailyWeeklyTimeframes[timeframe])].filter(Boolean).join(' · ')}</p>
        </div>
        <button type="button" className="research-watch" autoFocus onClick={() => dialog.current.close()}>{t('Tutup')}</button>
      </header>
      <div className="consolidation-analysis-body">
        {chartReady ? (
          <CandlestickChart sessions={sessions} timeframe={timeframe === 'weekly' ? '1wk' : '1d'}
            referenceDate={pick.date} referenceLabel="Candle retracement" trendLines={trendLines} trendMarkers={trendMarkers}
            formatDate={formatDate} formatPrice={price} formatVolume={value => formatVolume(value, { includeUnit: !isCrypto })} />
        ) : <p className="research-empty">{t('Riwayat harga belum tersedia.')}</p>}
        <section className="consolidation-analysis-facts" aria-label={t('Rincian retracement')}>
          <h3>{t('Rincian retracement')}</h3>
          <p className="consolidation-muted">{t('Tarik Fibonacci dari HL sebelum HH terakhir ke HH tersebut. Ukur retracement turun dari HH, dengan level 1 tepat di harga HL awal.')}</p>
          {fibonacciLevels.length > 0 && (
            <dl className="consolidation-facts hh-hl-fibonacci-levels" aria-label={t('Level Fibonacci')}>
              {fibonacciLevels.map(({ kind, label, price: fibPrice }) => (
                <div key={kind}><dt>{label}</dt><dd>{retracementPrice(fibPrice, pick.currency)}</dd></div>
              ))}
            </dl>
          )}
          <dl className="consolidation-facts">
            <div><dt>{t('HL awal')}</dt><dd>{retracementPrice(higherLow?.price, pick.currency)}</dd></div>
            <div><dt>Higher high (HH)</dt><dd>{retracementPrice(higherHigh?.price, pick.currency)}</dd></div>
          </dl>
        </section>
      </div>
    </dialog>
  );
}

export default function HigherHighLowResults({ result, stale, watched, watch }) {
  const { t } = useTranslation();
  const [selection, setSelection] = useState(null);
  const title = useRef(null);
  const { timeframe } = result;
  const picks = result.results.filter(pick => typeof pick?.symbol === 'string' && pick.symbol.trim());
  const dates = Array.isArray(result.referenceSessions) ? result.referenceSessions : [];

  function closeAnalysis() {
    const source = selection?.trigger;
    setSelection(null);
    (source?.isConnected ? source : title.current)?.focus({ preventScroll: true });
  }

  return (
    <section className="research-panel recommend-panel consolidation-results" aria-labelledby="hh-hl-results-title">
      <header className="consolidation-section-heading consolidation-summary-heading">
        <div className="section-accent">
          <h2 id="hh-hl-results-title" ref={title} tabIndex={-1}>{t('Kandidat HH-HL')}</h2>
          <p className="consolidation-muted">{[t(dailyWeeklyTimeframes[timeframe]), t(result.universe)].filter(Boolean).join(' · ')}</p>
        </div>
      </header>
      {stale && <p className="consolidation-stale">{t('Menampilkan hasil pemindaian sebelumnya untuk pilihan ini.')}</p>}
      <dl className="consolidation-summary">
        <div className="consolidation-summary-primary"><dt>{t('Kandidat ditampilkan')}</dt><dd>{countFormat.format(picks.length)}</dd></div>
        <div><dt>{t('Aset dalam cakupan')}</dt><dd>{validCount(result.scanned) ? countFormat.format(result.scanned) : t('Tidak tersedia')}</dd></div>
        <div><dt>{t('Aset diperiksa')}</dt><dd>{validCount(result.checked) ? countFormat.format(result.checked) : t('Tidak tersedia')}</dd></div>
        <div><dt>{t('Sesi acuan')}</dt><dd className="consolidation-summary-date">
          {dates.length === 1 ? <SessionTime date={dates[0]} timeframe={timeframe} /> : t(dates.length ? 'Berbeda antar aset' : 'Tidak tersedia')}
        </dd></div>
      </dl>
      {picks.length ? (
        <ul className="consolidation-list" role="list" aria-label={t('Kandidat HH-HL')}>
          {picks.map(pick => (
            <li className="consolidation-card" key={pick.symbol}>
              <div className="consolidation-card-heading">
                <div>
                  <TickerLink symbol={pick.symbol} />
                  {pick.name && <p className="research-company">{pick.name}</p>}
                  {pick.universe && <p className="consolidation-muted">{t(pick.universe)}</p>}
                </div>
                <ScannerWatchAction symbol={pick.symbol} entry={watched.get(pick.symbol)} category="hh-hl" watch={watch} />
              </div>
              <div className="consolidation-price">
                <span>{t('Pemicu scan {0}', ratioFormat.format(pick.retracementRatio))}</span>
                <strong>{retracementPrice(pick.retracementLevel, pick.currency)}</strong>
              </div>
              <dl className="consolidation-facts hh-hl-card-facts">
                <div><dt>{t('Harga tutup acuan')}</dt><dd>{consolidationPrice(pick.close, pick.currency)}</dd></div>
                <div><dt>{t('Sesi acuan')}</dt><dd><SessionTime date={pick.date} timeframe={timeframe} compact /></dd></div>
              </dl>
              <button type="button" className="research-watch consolidation-inspect hh-hl-inspect"
                aria-haspopup="dialog" aria-label={t('Lihat pola {0}', pick.symbol)}
                onClick={event => setSelection({ pick, trigger: event.currentTarget })}>
                {t('Lihat pola')} <WorkspaceIcon name="arrow" size={16} />
              </button>
            </li>
          ))}
        </ul>
      ) : <p className="research-empty">{t('Belum ada kandidat HH-HL yang menyentuh retracement Fibonacci pada candle terakhir.')}</p>}
      {selection && <HigherHighLowAnalysis pick={selection.pick} timeframe={timeframe} isCrypto={result.region === 'crypto'} onClose={closeAnalysis} />}
    </section>
  );
}
