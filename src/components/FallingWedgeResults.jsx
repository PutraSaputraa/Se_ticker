import { useEffect, useId, useRef, useState } from 'react';
import { volumeLookback as dailyVolumeLookback } from '../../netlify/functions/shared/sessionLogic.js';
import CandlestickChart from '../CandlestickChart.jsx';
import { consolidationPrice, countFormat, validCount } from '../consolidationView.js';
import { formatDate, formatVolume } from '../format.js';
import { localizedNumberFormat } from '../i18n.js';
import useTranslation from '../useTranslation.js';
import { SessionTime } from './ConsolidationInfo.jsx';
import ScannerWatchAction from './ScannerWatchAction.jsx';
import TickerLink from './TickerLink.jsx';
import WorkspaceIcon from './WorkspaceIcon.jsx';
import '../styles/falling-wedge.css';

const ratioFormat = localizedNumberFormat({ maximumFractionDigits: 2 });

function relativeVolume(value, t) {
  if (!Number.isFinite(value)) return t('Tidak tersedia');
  const rounded = ratioFormat.format(value);
  return value > 1 && rounded === '1' ? t('Lebih dari 1×') : rounded + '×';
}

function wedgePrice(value, currency) {
  const fractionalCryptoPrice = (currency === 'USD' || currency === 'USDT') && value > 0 && value < 1;
  const digits = fractionalCryptoPrice ? Math.min(20, Math.max(6, 2 - Math.floor(Math.log10(value)))) : undefined;
  return consolidationPrice(value, currency, digits);
}

function WedgeFacts({ pick, timeframe, breakoutLabel }) {
  const { t } = useTranslation();
  return (
    <dl className="consolidation-facts wedge-facts">
      <div><dt>{breakoutLabel}</dt><dd><SessionTime date={pick.date} timeframe={timeframe} compact /></dd></div>
      <div><dt>{t('Resistance saat breakout')}</dt><dd>{wedgePrice(pick.resistance?.end, pick.currency)}</dd></div>
      <div><dt>{t('Volume vs rata-rata')}</dt><dd>{relativeVolume(pick.volumeRatio, t)}</dd></div>
      {timeframe === 'daily' && <>
        <div><dt>{t('Tutup pekan 1W')}</dt><dd>{wedgePrice(pick.confirmation?.close, pick.currency)}</dd></div>
        <div><dt>{t('Sesi konfirmasi')}</dt><dd><SessionTime date={pick.confirmation?.date} timeframe="daily" compact /></dd></div>
      </>}
      <div><dt>{t('Penyempitan rentang')}</dt><dd>{Number.isFinite(pick.contractionPct) ? t('{0}%', ratioFormat.format(pick.contractionPct)) : t('Tidak tersedia')}</dd></div>
    </dl>
  );
}

function WedgeAnalysis({ pick, timeframe, breakoutLabel, volumeLookback, isCrypto, onClose }) {
  const { t } = useTranslation();
  const dialog = useRef(null);
  const titleId = useId();
  const sessions = pick.candles;
  const intraday = timeframe !== 'daily';
  const instrument = pick.marketPair ?? pick.name;
  const displayVolume = value => formatVolume(value, { includeUnit: !isCrypto });
  const chartReady = Array.isArray(sessions) && Number.isInteger(pick.duration)
    && sessions[pick.duration]?.date === pick.date && sessions.at(-1)?.date === pick.confirmation?.date
    && sessions[pick.duration]?.close === pick.close && sessions.at(-1)?.close === pick.confirmation?.close
    && sessions.every(bar => bar?.date && [bar.open, bar.high, bar.low, bar.close].every(Number.isFinite));
  const trendLines = [
    { ...pick.resistance, kind: 'resistance', label: 'Resistance menurun', from: 0, to: pick.duration },
    { ...pick.support, kind: 'support', label: 'Support menurun', from: 0, to: pick.duration },
  ];

  useEffect(() => {
    if (!dialog.current.open) dialog.current.showModal();
  }, []);

  return (
    <dialog ref={dialog} className="consolidation-analysis wedge-analysis" aria-labelledby={titleId} onClose={onClose}>
      <header className="consolidation-analysis-heading">
        <div>
          <h2 id={titleId}>{t('Falling Wedge pada {0}', pick.symbol)}</h2>
          {instrument && <p className="research-company">{instrument}</p>}
        </div>
        <button type="button" className="research-watch" autoFocus onClick={() => dialog.current.close()}>{t('Tutup')}</button>
      </header>
      <div className="consolidation-analysis-body">
        {chartReady ? (
          <CandlestickChart sessions={sessions} timeframe={intraday ? timeframe : '1d'} referenceDate={pick.date}
            referenceLabel={breakoutLabel} highlightHistoricalReference averageVolume={pick.averageVolume} trendLines={trendLines} formatDate={formatDate}
            formatPrice={price => wedgePrice(price, pick.currency)} formatVolume={displayVolume} />
        ) : <p className="research-empty">{t('Riwayat harga belum tersedia.')}</p>}
        <section className="consolidation-analysis-facts" aria-label={t('Rincian breakout')}>
          <h3>{t('Rincian breakout')}</h3>
          <WedgeFacts pick={pick} timeframe={timeframe} breakoutLabel={breakoutLabel} />
          <dl className="consolidation-facts wedge-evidence">
            <div><dt>{t('Volume breakout')}</dt><dd>{displayVolume(pick.volume)}</dd></div>
            <div><dt>{t(intraday ? 'Volume rata-rata {0} candle' : 'Volume rata-rata {0} sesi', volumeLookback)}</dt><dd>{displayVolume(pick.averageVolume)}</dd></div>
            {validCount(pick.duration) && <div><dt>{t('Durasi pola')}</dt><dd>{t(intraday ? '{0} candle' : '{0} sesi', countFormat.format(pick.duration))}</dd></div>}
          </dl>
          <p className="consolidation-muted">{t('Garis resistance dan support sama-sama menurun. Resistance turun lebih curam sehingga jarak antar garis menyempit.')}</p>
          <p className="consolidation-muted">{intraday
            ? t('Breakout terkonfirmasi saat candle {0} terakhir ditutup di atas resistance dengan volume di atas rata-rata.', timeframe.toUpperCase())
            : t('Konfirmasi 1W memakai penutupan pekan terakhir yang sudah selesai. Harga tutup pekan harus berada di atas resistance saat breakout 1D.')}</p>
        </section>
      </div>
    </dialog>
  );
}

export default function FallingWedgeResults({ result, stale, watched, watch }) {
  const { t } = useTranslation();
  const [selection, setSelection] = useState(null);
  const title = useRef(null);
  const picks = result.results.filter(pick => typeof pick?.symbol === 'string' && pick.symbol.trim());
  const dates = Array.isArray(result.referenceSessions) ? result.referenceSessions : [];
  const timeframe = result.timeframe ?? 'daily';
  const intraday = timeframe !== 'daily';
  const timeframeLabel = intraday ? timeframe.toUpperCase() : '1D';
  const breakoutLabel = t('Breakout {0}', timeframeLabel);
  const volumeLookback = validCount(result.volumeLookback) && result.volumeLookback > 0 ? result.volumeLookback : dailyVolumeLookback;

  function closeAnalysis() {
    const source = selection?.trigger;
    setSelection(null);
    (source?.isConnected ? source : title.current)?.focus({ preventScroll: true });
  }

  return (
    <section className="research-panel recommend-panel consolidation-results wedge-results" aria-labelledby="wedge-results-title">
      <header className="consolidation-section-heading consolidation-summary-heading">
        <div className="section-accent">
          <h2 id="wedge-results-title" ref={title} tabIndex={-1}>{t('Falling Wedge terkonfirmasi')}</h2>
          <p className="consolidation-muted">
            {intraday ? t('Analisis {0} · Data Gate (UTC)', timeframeLabel) : t('Analisis 1D · Konfirmasi 1W')}
            {result.universe ? ' · ' + t(result.universe) : ''}
          </p>
        </div>
      </header>
      {stale && <p className="consolidation-stale">{t('Menampilkan hasil pemindaian sebelumnya untuk pilihan ini.')}</p>}
      <dl className="consolidation-summary">
        <div className="consolidation-summary-primary"><dt>{t('Kandidat ditampilkan')}</dt><dd>{countFormat.format(picks.length)}</dd></div>
        <div><dt>{t('Aset dalam cakupan')}</dt><dd>{validCount(result.scanned) ? countFormat.format(result.scanned) : t('Tidak tersedia')}</dd></div>
        <div><dt>{t('Aset diperiksa')}</dt><dd>{validCount(result.checked) ? countFormat.format(result.checked) : t('Tidak tersedia')}</dd></div>
        <div><dt>{t(intraday ? 'Candle acuan' : 'Pekan acuan (1W)')}</dt><dd className="consolidation-summary-date">
          {dates.length === 1 ? <SessionTime date={dates[0]} timeframe={timeframe} /> : t(dates.length ? 'Berbeda antar aset' : 'Tidak tersedia')}
        </dd></div>
      </dl>
      {picks.length ? (
        <ul className="consolidation-list" role="list" aria-label={t('Falling Wedge terkonfirmasi')}>
          {picks.map(pick => (
            <li className="consolidation-card wedge-card" key={pick.symbol}>
              <div className="consolidation-card-heading">
                <div>
                  <TickerLink symbol={pick.symbol} />
                  {pick.name && <p className="research-company">{pick.name}</p>}
                  {pick.marketPair && <p className="consolidation-muted">{pick.marketPair}</p>}
                  {pick.universe && <p className="consolidation-muted">{t(pick.universe)}</p>}
                </div>
                <ScannerWatchAction symbol={pick.symbol} entry={watched.get(pick.symbol)} category="falling-wedge" watch={watch} />
              </div>
              <div className="consolidation-price">
                <span>{t('Harga tutup breakout {0}', timeframeLabel)}</span>
                <strong>{wedgePrice(pick.close, pick.currency)}</strong>
                <span className="consolidation-location wedge-confirmed">{t('Terkonfirmasi {0}', intraday ? timeframeLabel : '1W')}</span>
              </div>
              <WedgeFacts pick={pick} timeframe={timeframe} breakoutLabel={breakoutLabel} />
              <button type="button" className="research-watch consolidation-inspect wedge-inspect"
                aria-haspopup="dialog" aria-label={t('Lihat pola {0}', pick.symbol)}
                onClick={event => setSelection({ pick, trigger: event.currentTarget })}>
                {t('Lihat pola')} <WorkspaceIcon name="arrow" size={16} />
              </button>
            </li>
          ))}
        </ul>
      ) : <p className="research-empty">{intraday
        ? t(result.checked === 0 ? 'Data candle {0} belum cukup untuk memeriksa pasar ini.'
          : 'Belum ada Falling Wedge yang terkonfirmasi pada candle {0} terakhir yang sudah tutup.', timeframeLabel)
        : t(result.checked === 0 ? 'Data harian dan penutupan pekan belum cukup untuk memeriksa pasar ini.'
          : 'Belum ada Falling Wedge yang terkonfirmasi pada pekan terakhir yang sudah selesai.')}</p>}
      {selection && <WedgeAnalysis pick={selection.pick} timeframe={timeframe} breakoutLabel={breakoutLabel}
        volumeLookback={volumeLookback} isCrypto={result.region === 'crypto'} onClose={closeAnalysis} />}
    </section>
  );
}
