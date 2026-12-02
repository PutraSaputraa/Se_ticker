import { getLocale } from '../i18n.js';
import useTranslation from '../useTranslation.js';
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import JournalCharts from '../components/JournalCharts.jsx';
import JournalPnlCalendar from '../components/JournalPnlCalendar.jsx';
import { ExitPlanFields, JournalDirection, LeverageFields, PriceField } from '../components/JournalOrderFields.jsx';
import { JournalScreenshotDialog, JournalScreenshotField } from '../components/JournalScreenshot.jsx';
import JournalTradeSetups, { PendingSetup } from '../components/JournalTradeSetups.jsx';
import TickerField from '../components/TickerField.jsx';
import JournalWallet, { JournalWalletMovement, JournalWalletSummary } from '../components/JournalWallet.jsx';
import JournalPositions from '../components/JournalPositions.jsx';
import JournalDialog from '../components/JournalDialog.jsx';
import { JournalHistoryPositions, JournalPerformanceMetrics, JournalTabs, JournalTradeDistribution, journalViews } from '../components/JournalWorkspace.jsx';
import TradeRiskPreview from '../components/TradeRiskPreview.jsx';
import UpdatedValue from '../components/UpdatedValue.jsx';
import WorkspaceIcon from '../components/WorkspaceIcon.jsx';
import { accountTickerSymbols, normalizeTicker } from '../tickers.js';
import {
  calculateTradePnl,
  interpretProfitFactor,
  journalCurrencies,
  journalSetupOptions,
  journalSides,
  journalTypes,
  lastManualExitDate,
  normalizeTrade,
  parseJournalLeverage,
  positionPnlUsd,
  summarizeJournal,
  summarizeRealizedPnl,
  tradeQuoteError,
} from '../journal.js';
import { formatPct, formatPnl, formatPrice } from '../format.js';
import { calculateLevels, levelPrecision, parseJournalPrice, validateLevels } from '../journalLevels.js';
import { formatJournalPrice, pnlTone, quoteTimeFormat } from '../journalPresentation.js';
import { deleteJournalScreenshot, uploadJournalScreenshot } from '../journalScreenshot.js';
import { estimateTradeRisk, summarizeOpenPositions } from '../journalValuation.js';
import useJournalQuotes, { fetchJournalInstrument, fetchJournalQuote } from '../useJournalQuotes.js';
import useJournalSetups from '../useJournalSetups.js';
import useMobileLayout from '../useMobileLayout.js';
import {
  closeWalletPosition,
  openWalletPosition,
  parseWalletUsd,
  recordInitialPositionValue,
  recordWalletCash,
  removeWalletPosition,
  summarizeWallet,
} from '../wallet.js';
import '../styles/journal.css';
import '../styles/journal-workspace.css';

const journalHashTabs = {
  '#journal-wallet': 'wallet', '#journal-setups': 'setups', '#journal-open': 'positions',
  '#journal-closed': 'history', '#journal-charts': 'overview', '#journal-wallet-history': 'wallet',
};

function emptyForm() {
  return {
    date: new Date().toLocaleDateString('sv-SE'),
    ticker: '',
    tickerSymbol: null,
    setup: '',
    notes: '',
    screenshot: null,
    positionUsd: '',
    leverage: '1',
    side: 'long',
    type: 'spot',
    entryPrice: '',
    stopLossPct: '',
    stopLoss: '',
    rewardMultiple: '',
    takeProfit: '',
  };
}

function hasManualPnl(trades) {
  return trades.some((trade) => trade.status !== 'open' && !trade.quoteCurrency && Number.isFinite(trade.pnl));
}

function formatProfitFactor(value) {
  if (value == null) return '–';
  if (value === Infinity) return '∞';
  const rounded = Math.round(value * 100) / 100;
  const text = rounded.toLocaleString(getLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (interpretProfitFactor(rounded) === interpretProfitFactor(value)) return text;
  return `${value < rounded ? '<' : '>'}${text}`;
}

function valueOpenTrade(trade, quoteState) {
  const quote = quoteState?.quote;
  if (!quote) return { message: quoteState?.error ?? 'Memuat harga…' };
  const error = tradeQuoteError(trade, quote);
  if (error) return { message: error };
  const result = calculateTradePnl(trade, quote.price);
  return { quote, ...result, pnlUsd: positionPnlUsd(trade, result.pnlPct) };
}

function StatCard({ label, value, tone }) {
  const { t } = useTranslation();
  return (
    <div className={`metric-card${tone ? ` metric-card--${tone}` : ''}`}>
      <span className="metric-label">{t(label)}</span>
      <strong className="metric-value">{value}</strong>
    </div>
  );
}

function OpenPositionSummary({ summary, count, refreshing }) {
  const { t } = useTranslation();
  const { total, priced, returnPct, timestamp } = summary;
  const quoteTime = timestamp == null ? null : new Date(timestamp * 1000);
  return (
    <div className="journal-running">
      <dl className="journal-running-values">
        <div>
          <dt>{t(priced > 0 && priced < count ? "PnL berjalan parsial (USD)" : "Total PnL berjalan (USD)")}</dt>
          <dd className={pnlTone(total)}>
            <UpdatedValue value={total} format={(amount) => formatPnl(amount, 'USD')} />
          </dd>
        </div>
        <div><dt>{t("Return gabungan")}</dt><dd className={pnlTone(returnPct)}>{formatPct(returnPct)}</dd></div>
        <div><dt>{t("Posisi terbuka")}</dt><dd>{count.toLocaleString(getLocale())}</dd></div>
        <div>
          <dt>{t("Kuotasi terbaru")}</dt>
          <dd>{quoteTime ? <time dateTime={quoteTime.toISOString()}>{quoteTimeFormat.format(quoteTime)}</time> : '–'}</dd>
        </div>
      </dl>
      <p className="journal-help">
        {t("{0} dari {1} posisi memiliki PnL USD.", priced.toLocaleString(getLocale()), count.toLocaleString(getLocale()))}{' '}
        {refreshing ? t("Pembaruan kuotasi berlangsung.") : priced < count ? t("Return gabungan memerlukan PnL dan nilai awal untuk semua posisi.") : ''}
      </p>
      <details className="journal-inline-help">
        <summary>{t("Basis return dan kuotasi")}</summary>
        <p className="journal-help">{t("Return gabungan membagi total PnL USD dengan jumlah nilai awal spot dan margin futures. Return tiap futures sudah memperhitungkan leverage. Waktu menunjukkan kuotasi Yahoo Finance terbaru yang dipakai; kuotasi tiap ticker bisa berbeda.")}</p>
      </details>
    </div>
  );
}

function RealizedTotals({ series, closedCount }) {
  const { t } = useTranslation();
  return (
    <div className="journal-realized-totals">
      <h3>{t("PnL terealisasi")}</h3>
      {series.length > 0 ? (
        series.map(({ currency, count, grossProfit, grossLoss, netProfit, profitFactor }) => (
          <section key={currency} className="journal-pnl-currency" aria-label={t("PnL terealisasi {0}", currency)}>
            <div className="journal-pnl-currency-heading">
              <h4>{currency}</h4>
              <span className="journal-help">{count} {t("dari")} {closedCount} {t("posisi")}</span>
            </div>
            <dl className="journal-pnl-values">
              <div><dt>{t("Net profit")}</dt><dd className={pnlTone(netProfit)}>{formatPnl(netProfit, currency)}</dd></div>
              <div><dt>{t("Total untung")}</dt><dd className={pnlTone(grossProfit)}>{formatPnl(grossProfit, currency)}</dd></div>
              <div><dt>{t("Total rugi")}</dt><dd className={pnlTone(-grossLoss)}>{formatPnl(-grossLoss, currency)}</dd></div>
              <div>
                <dt>{t("Profit Factor")}</dt>
                <dd>{formatProfitFactor(profitFactor)}</dd>
                <small className="journal-trade-note">{t(interpretProfitFactor(profitFactor))}</small>
              </div>
            </dl>
          </section>
        ))
      ) : <p className="journal-help">{t("Total PnL dan Profit Factor tersedia setelah ada PnL nominal yang tercatat.")}</p>}
    </div>
  );
}

function JournalFeedback({ feedback, section }) {
  const { t } = useTranslation();
  if (feedback?.section !== section) return null;
  return (
    <p className={`journal-feedback journal-feedback--${feedback.type}`} role={feedback.type === 'error' ? 'alert' : 'status'}>
      {t(feedback.message)}
    </p>
  );
}

function PositionValueDialog({ trade, disabled, saving, feedback, onSave, onClose }) {
  const { t } = useTranslation();
  const dialog = useRef(null);
  const titleId = useId();

  useEffect(() => {
    if (!dialog.current.open) dialog.current.showModal();
  }, []);

  async function handleSubmit(event) {
    event.preventDefault();
    const amount = new FormData(event.currentTarget).get('amount');
    if (await onSave(trade, amount)) dialog.current?.close();
  }

  return (
    <dialog ref={dialog} className="journal-position-value-dialog" aria-labelledby={titleId} onClose={onClose}
      onCancel={(event) => { if (saving) event.preventDefault(); }}>
      <form className="journal-form" onSubmit={handleSubmit}>
        <h2 id={titleId}>{t("Isi nilai awal")} {trade.pair}</h2>
        <label>
          {trade.type === 'futures' ? t("Margin awal (USD)") : t("Nilai awal posisi (USD)")}
          <input name="amount" type="text" inputMode="decimal" placeholder={"125,50"} disabled={disabled} required />
        </label>
        <p className="journal-help">{t("Nilai ini dipakai untuk menghitung PnL posisi di jurnal.")}</p>
        <JournalFeedback feedback={feedback} section="open" />
        <div className="journal-position-value-actions">
          <button type="submit" className="scan-button" disabled={disabled}>{saving ? t("Menyimpan…") : t("Simpan")}</button>
          <button type="button" className="journal-secondary-button" disabled={saving} onClick={() => dialog.current.close()}>{t("Batal")}</button>
        </div>
      </form>
    </dialog>
  );
}

function TradeActionDialog({ action, quote, busy, disabled, feedback, onClearFeedback, onConfirm, onClose }) {
  const { t } = useTranslation();
  const dialog = useRef(null);
  const titleId = useId();
  const hintId = useId();
  const [closeMethod, setCloseMethod] = useState('market');
  const [priceInput, setPriceInput] = useState('');
  const [priceInvalid, setPriceInvalid] = useState(false);
  const [exitDate, setExitDate] = useState(null);
  const closePosition = action.kind === 'close';
  const manualClose = closePosition && closeMethod === 'manual';
  const maxExitDate = manualClose ? lastManualExitDate(action.trade) : undefined;
  const actionLabel = closePosition ? "Tutup posisi" : "Hapus posisi";
  const busyLabel = closePosition ? (manualClose ? "Menyimpan…" : "Mengambil harga…") : "Menghapus…";
  const { trade } = action;
  const exitPrice = manualClose ? parseJournalPrice(priceInput) : quote?.price;
  const estimatedPnl = closePosition && Number.isFinite(exitPrice)
    ? positionPnlUsd(trade, calculateTradePnl(trade, exitPrice).pnlPct) : null;

  useEffect(() => {
    if (!dialog.current.open) dialog.current.showModal();
  }, []);

  function changeCloseMethod(event) {
    setCloseMethod(event.target.value);
    onClearFeedback();
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (disabled) return;

    let exit;
    if (manualClose) {
      const price = parseJournalPrice(priceInput);
      if (price === null) {
        setPriceInvalid(true);
        return;
      }
      exit = { source: 'manual', price, date: exitDate ?? maxExitDate };
    }
    if (!await onConfirm(exit)) return;
    dialog.current?.close();
    document.getElementById('journal-' + action.section + '-title')?.focus({ preventScroll: true });
  }

  return (
    <dialog ref={dialog} className="journal-position-value-dialog" aria-labelledby={titleId}
      aria-describedby={manualClose ? undefined : hintId} onClose={onClose} onCancel={(event) => { if (busy) event.preventDefault(); }}>
      <form className="journal-form" onSubmit={handleSubmit} aria-busy={busy}>
        <h2 id={titleId}>{t(closePosition ? "Tutup posisi {0}?" : "Hapus posisi {0}?", action.trade.pair)}</h2>
        <p className="journal-card-meta">{t(journalSides[trade.side].label)} · {t(journalTypes[trade.type])}</p>
        {closePosition ? (
          <>
            <dl className="journal-close-context">
              <div><dt>{t('Harga masuk')}</dt><dd>{formatJournalPrice(trade.entryPrice, trade.quoteCurrency, levelPrecision)}</dd></div>
              <div><dt>{t(trade.type === 'futures' ? 'Margin awal (USD)' : 'Nilai awal posisi (USD)')}</dt>
                <dd>{formatJournalPrice(trade.positionUsd, 'USD')}</dd></div>
              {!manualClose && <div><dt>{t('Harga terbaru')}</dt><dd>{formatJournalPrice(exitPrice, trade.quoteCurrency)}</dd></div>}
            </dl>
            <fieldset className="journal-close-options" disabled={disabled}>
              <legend>{t("Cara tutup posisi")}</legend>
              <label>
                <input type="radio" name="closeMethod" value="market" checked={!manualClose} onChange={changeCloseMethod} />
                {t("Harga pasar")}
              </label>
              <label>
                <input type="radio" name="closeMethod" value="manual" checked={manualClose} onChange={changeCloseMethod} />
                {t("Input manual")}
              </label>
            </fieldset>
            {manualClose ? (
              <>
                <div className="journal-manual-exit">
                  <PriceField label={t("Harga keluar ({0})", action.trade.quoteCurrency)} value={priceInput}
                    onChange={(value) => { setPriceInput(value); setPriceInvalid(false); }}
                    describedBy={hintId} disabled={disabled}
                    error={priceInvalid && t("Gunakan angka positif hingga {0} desimal untuk harga yang diisi manual.", levelPrecision)} />
                  <label>
                    {t("Tanggal keluar")}
                    <input type="date" value={exitDate ?? maxExitDate} min={action.trade.date} max={maxExitDate}
                      onChange={(event) => setExitDate(event.target.value)} disabled={disabled} required />
                  </label>
                </div>
                <p className="journal-help" id={hintId}>{t("Tulis desimal dengan titik atau koma tanpa pemisah ribuan.")}</p>
              </>
            ) : <p className="journal-help" id={hintId}>{t("Harga dan tanggal keluar mengikuti kuotasi terbaru Yahoo Finance.")}</p>}
            <div className="journal-close-estimate">
              <span>{t('Perkiraan PnL terealisasi')}</span>
              <strong className={pnlTone(estimatedPnl)}>{formatPnl(estimatedPnl, 'USD')}</strong>
            </div>
          </>
        ) : (
          <p className="journal-help" id={hintId}>{t(action.returnsFunds
            ? "Catatan posisi akan dihapus dan dana yang dialokasikan akan kembali ke wallet."
            : "Catatan posisi akan dihapus secara permanen dari jurnal.")}</p>
        )}
        <JournalFeedback feedback={feedback} section={action.section} />
        <div className="journal-position-value-actions">
          <button type="button" className="journal-secondary-button" autoFocus={!closePosition} disabled={busy}
            onClick={() => dialog.current.close()}>{t("Batal")}</button>
          <button type="submit" className={closePosition ? 'scan-button' : 'journal-secondary-button journal-danger-button'} disabled={disabled}>
            {t(busy ? busyLabel : actionLabel)}
          </button>
        </div>
      </form>
    </dialog>
  );
}

export default function JournalPage({ account, uid }) {
  const { t } = useTranslation();
  const mobile = useMobileLayout();
  const { journal, currency, capital, ready, readError } = account;
  const [form, setForm] = useState(emptyForm);
  const [capitalDraft, setCapitalDraft] = useState(null);
  const [activeAction, setActiveAction] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const [viewingScreenshot, setViewingScreenshot] = useState(null);
  const [positionValueTrade, setPositionValueTrade] = useState(null);
  const [tradeAction, setTradeAction] = useState(null);
  const running = useRef(false);

  const { hash } = useLocation();
  const firstTab = journalHashTabs[hash] ?? 'overview';
  const [tab, setTab] = useState(firstTab);
  const [visitedTabs, setVisitedTabs] = useState(() => new Set([firstTab]));
  const [tabFocus, setTabFocus] = useState(null);
  const [recordOpen, setRecordOpen] = useState(hash === '#journal-entry');
  const [setupOpen, setSetupOpen] = useState(false);
  const [walletMovement, setWalletMovement] = useState(null);
  const setupManager = useJournalSetups(uid);

  function showTab(next, target) {
    setVisitedTabs((current) => current.has(next) ? current : new Set(current).add(next));
    setTab(next);
    if (target) setTabFocus({ target });
    else if (next !== tab) window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }

  useLayoutEffect(() => {
    if (!tabFocus) return;
    const element = document.getElementById(tabFocus.target);
    element?.focus({ preventScroll: true });
    element?.scrollIntoView({ block: 'start', behavior: 'instant' });
  }, [tabFocus]);

  useEffect(() => {
    if (hash === '#journal-entry') setRecordOpen(true);
    if (Object.hasOwn(journalHashTabs, hash)) {
      showTab(journalHashTabs[hash], hash === '#journal-charts' ? 'journal-chart-title' : hash.slice(1) + '-title');
    }
  }, [hash]);
  const disabled = !account.ready || account.pending || activeAction !== null;
  const { side, type, rewardMultiple } = form;
  const levels = calculateLevels(form);
  const wallet = useMemo(() => summarizeWallet(account.wallet), [account.wallet]);
  const equityCents = ready ? wallet.equityCents : null;
  const risk = estimateTradeRisk(form, levels, equityCents);
  const exceedsWallet = ready && risk.positionCents != null && risk.positionCents > wallet.availableCents;
  const knownTickers = accountTickerSymbols(account);

  const openTrades = useMemo(() => journal.filter((trade) => trade.status === 'open'), [journal]);
  const { quotes, refresh } = useJournalQuotes(openTrades);
  const runningValues = useMemo(() => new Map(openTrades.map((trade) => [trade.id, valueOpenTrade(trade, quotes[trade.pair])])), [openTrades, quotes]);
  const openSummary = useMemo(() => summarizeOpenPositions(openTrades, runningValues), [openTrades, runningValues]);
  const refreshing = openTrades.some(({ pair }) => !quotes[pair] || quotes[pair].loading);
  const closedTrades = useMemo(() => journal.filter((trade) => trade.status !== 'open')
    .sort((a, b) => (b.exitDate ?? b.date).localeCompare(a.exitDate ?? a.date)), [journal]);
  const quoted = useMemo(() => summarizeJournal(closedTrades.filter((trade) => trade.quoteCurrency), 'pnlPct'), [closedTrades]);
  const manual = useMemo(() => summarizeJournal(closedTrades.filter((trade) => !trade.quoteCurrency)), [closedTrades]);
  const wins = quoted.wins + manual.wins;
  const losses = quoted.losses + manual.losses;
  const decided = quoted.closedTrades + manual.closedTrades;
  const winRate = decided ? (wins / decided) * 100 : null;
  const manualStats = !quoted.totalTrades && manual.totalTrades > 0;
  const stats = manualStats ? manual : quoted;
  const realizedPnl = useMemo(() => summarizeRealizedPnl(closedTrades, currency), [closedTrades, currency]);
  const currencyLocked = hasManualPnl(closedTrades);

  function statValue(value) {
    if (value == null) return '–';
    return manualStats ? formatPrice(value, currency) : formatPct(value);
  }

  function setField(field, value) {
    setForm((previous) => ({ ...previous, [field]: value }));
    if (field === 'leverage' || field === 'positionUsd') {
      setFeedback((current) => current?.section === 'entry' && current.type === 'error' ? null : current);
    }
  }

  function setTicker(ticker, tickerSymbol = null) {
    setForm((previous) => ({ ...previous, ticker, tickerSymbol }));
  }

  async function runAction(action, section, operation) {
    if (disabled || running.current) return false;
    running.current = true;
    setActiveAction(action);
    setFeedback(null);
    try {
      const message = await operation();
      setFeedback(typeof message === 'string' ? { section, type: 'success', message } : { section, ...message });
      return true;
    } catch (failure) {
      setFeedback({ section, type: 'error', message: failure.message || 'Jurnal gagal diperbarui. Coba lagi.' });
      return false;
    } finally {
      running.current = false;
      setActiveAction(null);
    }
  }

  function handleWalletMove(kind, amount) {
    return runAction('wallet', 'wallet', async () => {
      const cents = parseWalletUsd(amount);
      if (cents == null) throw new Error('Isi jumlah USD lebih dari nol dengan maksimal dua desimal.');
      const movement = { id: crypto.randomUUID(), kind, cents, at: Date.now() };
      const saved = await account.update((current) => recordWalletCash(current, movement));
      if (!saved) throw new Error('Perubahan saldo gagal disimpan. Coba lagi.');
      return kind === 'deposit' ? 'Saldo ditambahkan.' : 'Penarikan saldo tercatat.';
    });
  }

  function handleCapital(event) {
    event.preventDefault();
    return runAction('capital', 'capital', async () => {
      const amount = capitalDraft.amount.trim();
      const nextCapital = Number(amount.replace(',', '.'));
      const nextCurrency = capitalDraft.currency;
      if (!/^\d+(?:[.,]\d+)?$/.test(amount) || !Number.isFinite(nextCapital)) {
        throw new Error('Isi modal dengan angka nol atau lebih, misalnya 1000000 atau 125,50.');
      }
      const saved = await account.update((current) => {
        if (nextCurrency !== current.currency && hasManualPnl(current.journal)) {
          throw new Error('Mata uang akun digunakan oleh PnL manual.');
        }
        return { ...current, capital: nextCapital, currency: nextCurrency };
      });
      if (!saved) throw new Error('Modal gagal disimpan. Coba lagi.');
      setCapitalDraft(null);
      return 'Modal trading tersimpan.';
    });
  }

  function handleOpen(event) {
    event.preventDefault();

    return runAction(side, 'entry', async () => {
      const input = form.ticker.trim().toUpperCase();
      const symbol = form.tickerSymbol ?? normalizeTicker(input);
      const fallback = symbol !== input && /^[A-Z0-9]+$/.test(input) ? input : null;
      const { setup, notes, screenshot } = form;
      if (!symbol || !journalSetupOptions.includes(setup)) throw new Error('Isi kode ticker dan pilih setup posisi.');

      const positionCents = parseWalletUsd(form.positionUsd);
      if (positionCents == null) {
        throw new Error('Isi nilai posisi USD lebih dari 0, misalnya 500 atau 125,50.');
      }
      if (positionCents > wallet.availableCents) throw new Error('Saldo wallet tidak cukup untuk nilai posisi ini.');
      const positionUsd = positionCents / 100;

      const { entryPrice, stopLoss, takeProfit } = validateLevels(levels, form);

      const futures = type === 'futures';
      const leverage = futures ? parseJournalLeverage(form.leverage, positionCents) : 1;
      if (leverage == null) throw new Error('Gunakan leverage minimal 1× dengan nilai posisi yang valid.');
      if (futures && form.date > new Date().toLocaleDateString('sv-SE')) {
        throw new Error('Tanggal masuk belum tiba di zona waktu perangkat.');
      }
      const reference = futures
        ? await fetchJournalInstrument(symbol, fallback)
        : await fetchJournalQuote(symbol, { date: form.date, fallback });
      const trade = normalizeTrade({
        date: futures ? form.date : reference.date,
        pair: reference.symbol ?? symbol,
        side,
        type,
        ...(futures && { entryTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }),
        setup,
        notes,
        chartScreenshot: Boolean(screenshot),
        positionUsd,
        leverage,
        status: 'open',
        entryPrice,
        stopLoss,
        rewardMultiple,
        takeProfit,
        quoteCurrency: reference.currency,
      });
      const at = Date.now();
      let saved;
      let uploaded = false;
      try {
        if (screenshot) {
          await uploadJournalScreenshot(uid, trade.id, screenshot);
          uploaded = true;
        }
        saved = await account.update((current) => openWalletPosition(current, trade, at));
      } catch (error) {
        if (uploaded) await deleteJournalScreenshot(uid, trade.id);
        throw error;
      }
      if (!saved && screenshot) {
        // Pastikan hasil di server sebelum menghapus file ketika Firestore gagal mengonfirmasi simpan.
        const recorded = await account.hasJournalTrade(trade.id).catch(() => null);
        if (recorded === false) await deleteJournalScreenshot(uid, trade.id);
        saved = recorded === true;
      }
      if (!saved) throw new Error('Posisi gagal disimpan. Coba lagi.');
      setForm(emptyForm());
      return `Posisi ${trade.pair} tersimpan.`;
    });
  }

  function handleClose(trade, manualExit) {
    return runAction(trade.id, 'open', async () => {
      const exit = manualExit ?? await fetchJournalQuote(trade.pair);
      const at = Date.now();
      const saved = await account.update((current) => closeWalletPosition(current, trade.id, exit, at));
      if (!saved) throw new Error('Posisi gagal ditutup. Coba lagi.');
      return `Posisi ${trade.pair} ditutup.`;
    });
  }

  function handleSavePositionValue(trade, amount) {
    return runAction('position-value', 'open', async () => {
      const saved = await account.update((current) => recordInitialPositionValue(current, trade.id, amount));
      if (!saved) throw new Error('Nilai awal posisi gagal disimpan. Coba lagi.');
      return `Nilai awal ${trade.pair} tersimpan.`;
    });
  }

  function handleRemove({ id, chartScreenshot }, section) {
    return runAction(`remove:${id}`, section, async () => {
      const at = Date.now();
      const saved = await account.update((current) => removeWalletPosition(current, id, at));
      if (!saved) throw new Error('Posisi gagal dihapus. Coba lagi.');
      const message = section === 'open' && wallet.positions.has(id)
        ? 'Posisi dibatalkan dan dana dikembalikan ke wallet.'
        : 'Posisi dihapus dari jurnal.';
      if (chartScreenshot && !await deleteJournalScreenshot(uid, id)) {
        return { type: 'warning', message: `${message} Screenshot chart gagal dihapus.` };
      }
      return message;
    });
  }

  function confirmTradeAction(kind, trade, section) {
    setFeedback(null);
    setTradeAction({ kind, trade, section, returnsFunds: kind === 'remove' && section === 'open' && wallet.positions.has(trade.id) });
  }


  const primaryRealized = realizedPnl.find((item) => item.currency === 'USD') ?? realizedPnl[0];
  const performanceMetrics = {
    realized: primaryRealized, closedCount: closedTrades.length, winRate,
    profitFactor: formatProfitFactor(primaryRealized?.profitFactor),
  };
  const commonPositions = { manualCurrency: currency, ready, readError, disabled, onViewScreenshot: setViewingScreenshot };

  function requestWalletMovement(kind) {
    setFeedback(null);
    setWalletMovement(kind);
  }

  async function submitTrade(event) {
    if (await handleOpen(event)) {
      setRecordOpen(false);
      showTab('positions', 'journal-open-title');
    }
  }

  const setupPreview = (
    <section className="journal-section journal-overview-setups" aria-labelledby="journal-preview-setups-title">
      <header className="journal-section-header">
        <h2 id="journal-preview-setups-title">{t('Trade Setups')} <span className="journal-count">{setupManager.setups.length}</span></h2>
        <button type="button" className="journal-secondary-button" aria-haspopup="dialog" disabled={disabled} onClick={() => {
          showTab('setups');
          setSetupOpen(true);
        }}><WorkspaceIcon name="plus" size={16} />{t('Tambah setup')}</button>
      </header>
      {setupManager.setups.length > 0 ? (
        <>
          <ul className="journal-pending-setups" role="list">
            {setupManager.setups.slice(0, 2).map((item) => <PendingSetup key={item.id} item={item}
              availableCents={ready ? wallet.availableCents : null} quote={quotes[item.pair]?.quote} preview />)}
          </ul>
          <button type="button" className="text-button journal-view-all" onClick={() => showTab('setups', 'journal-setups-title')}>
            {t('Lihat semua')} <WorkspaceIcon name="arrow" size={16} />
          </button>
        </>
      ) : <div className="journal-empty journal-list-status" role="status">
        <WorkspaceIcon name="journal" size={19} />
        <p>{t(setupManager.failed ? 'Daftar setup gagal dimuat. Muat ulang Jurnal.'
          : setupManager.loading ? 'Memuat setup…' : 'Belum ada setup yang menunggu.')}</p>
      </div>}
    </section>
  );

  return (
    <div className="journal-page">
      <header className="page-heading journal-page-header">
        <div>
          <h1><span className="journal-title-wide">{t('Jurnal trading')}</span><span className="journal-title-small">{t('Jurnal')}</span></h1>
          <p className="journal-help">{t('Pantau posisi dan evaluasi hasil trading.')}</p>
        </div>
        <button type="button" className="scan-button journal-new-trade" aria-haspopup="dialog" onClick={() => {
          setFeedback((current) => current?.section === 'entry' ? null : current);
          setRecordOpen(true);
        }}><WorkspaceIcon name="plus" size={18} />{t('Posisi baru')}</button>
      </header>
      <JournalTabs active={tab} count={openTrades.length} onSelect={showTab} />
      {!recordOpen && feedback?.section === 'entry' && feedback.type === 'success' && <JournalFeedback feedback={feedback} section="entry" />}
      {!walletMovement && tab !== 'wallet' && <JournalFeedback feedback={feedback} section="wallet" />}
      {journalViews.map(([id]) => (
        <div key={id} className="journal-tab-panel" id={'journal-panel-' + id} role="tabpanel"
          aria-labelledby={'journal-tab-' + id} hidden={tab !== id} tabIndex={0}>
          {visitedTabs.has(id) && id === 'overview' && (
            <>
              <section className="journal-overview-kpis" aria-label={t('Ringkasan akun')}>
                <JournalWalletSummary wallet={wallet} ready={ready} readError={readError} disabled={disabled}
                  onMove={requestWalletMovement} overview />
                <div className="journal-kpi">
                  <span>{t(openSummary.priced > 0 && openSummary.priced < openTrades.length
                    ? 'PnL berjalan parsial (USD)' : 'PnL berjalan (USD)')}</span>
                  <strong className={pnlTone(openSummary.total)}>{formatPnl(openSummary.total, 'USD')}</strong>
                  <small>{t('Return gabungan')} {formatPct(openSummary.returnPct)}</small>
                </div>
                <div className="journal-kpi">
                  <span>{t('PnL terealisasi')}{primaryRealized ? ' (' + primaryRealized.currency + ')' : ''}</span>
                  <strong className={pnlTone(primaryRealized?.netProfit)}>{primaryRealized ? formatPnl(primaryRealized.netProfit, primaryRealized.currency) : '–'}</strong>
                  <small>{t('{0} posisi tertutup', primaryRealized?.count ?? 0)}</small>
                </div>
              </section>
              <section className="journal-section" aria-labelledby="journal-preview-positions-title">
                <header className="journal-section-header">
                  <h2 id="journal-preview-positions-title">{t('Posisi terbuka')} <span className="journal-count">{openTrades.length}</span></h2>
                  <button type="button" className="text-button journal-view-all" onClick={() => showTab('positions', 'journal-open-title')}>
                    {t('Lihat semua')} <WorkspaceIcon name="arrow" size={16} />
                  </button>
                </header>
                <JournalPositions {...commonPositions} trades={openTrades.slice(0, 3)} runningValues={runningValues} preview />
              </section>
              {mobile && setupPreview}
              <div className="journal-overview-analysis">
                <JournalCharts series={realizedPnl} preferredCurrency={currency} walletHistory={wallet.history}
                  ready={ready || closedTrades.length > 0} readError={readError} />
                <section className="journal-section" aria-labelledby="journal-preview-performance-title">
                  <h2 id="journal-preview-performance-title">{t('Performa trading')}</h2>
                  <JournalPerformanceMetrics {...performanceMetrics} />
                  <button type="button" className="text-button journal-view-all" onClick={() => showTab('history', 'journal-performance-title')}>
                    {t('Lihat performa')} <WorkspaceIcon name="arrow" size={16} />
                  </button>
                </section>
              </div>
              {!mobile && setupPreview}
            </>
          )}
          {visitedTabs.has(id) && id === 'positions' && (
            <section id="journal-open" className="journal-section journal-open" aria-labelledby="journal-open-title">
              <div className="journal-section-header">
                <div>
                  <h2 id="journal-open-title" tabIndex={-1}>{t("Posisi terbuka")} <span className="journal-count">{openTrades.length}</span></h2>
                </div>
                {openTrades.length > 0 && (
                  <button type="button" className="journal-secondary-button" onClick={refresh} disabled={refreshing} aria-busy={refreshing || undefined}>
                    <WorkspaceIcon name="refresh" size={17} /> {refreshing ? t("Memperbarui harga…") : t("Perbarui harga")}
                  </button>
                )}
              </div>
              {!positionValueTrade && tradeAction?.section !== 'open' && <JournalFeedback feedback={feedback} section="open" />}
              {openTrades.length > 0 && (
                <OpenPositionSummary summary={openSummary} count={openTrades.length} refreshing={refreshing} />
              )}
              <JournalPositions
                trades={openTrades}
                runningValues={runningValues}
                manualCurrency={currency}
                ready={ready}
                readError={readError}
                disabled={disabled}
                onClose={(trade) => confirmTradeAction('close', trade, 'open')}
                onRemove={(trade) => confirmTradeAction('remove', trade, 'open')}
                onViewScreenshot={setViewingScreenshot}
                onFillPositionValue={(trade) => {
                  setFeedback(null);
                  setPositionValueTrade(trade);
                }}
              />
              {positionValueTrade && (
                <PositionValueDialog trade={positionValueTrade} disabled={disabled} saving={activeAction === 'position-value'}
                  feedback={feedback} onSave={handleSavePositionValue} onClose={() => {
                    setPositionValueTrade(null);
                    setFeedback((current) => current?.type === 'error' ? null : current);
                  }} />
              )}
            </section>
          )}
          {visitedTabs.has(id) && id === 'setups' && <JournalTradeSetups manager={setupManager} knownTickers={knownTickers}
            availableCents={ready ? wallet.availableCents : null} disabled={disabled} quotes={quotes} editing={setupOpen} setEditing={setSetupOpen} />}
          {visitedTabs.has(id) && id === 'history' && (
            <>
              <section className="journal-section journal-performance" aria-labelledby="journal-performance-title">
                <h2 id="journal-performance-title" tabIndex={-1}>{t('Performa trading')}</h2>
                {ready || closedTrades.length > 0 ? (
                  <>
                    <JournalPerformanceMetrics {...performanceMetrics} />
                    <JournalTradeDistribution wins={wins} losses={losses} be={quoted.be + manual.be} />
                    {decided > 0 && decided < 20 && <p className="journal-help">
                      {t('Win rate memakai {0} posisi menang atau kalah. Sampel masih kecil dan persentase mudah berubah.', decided.toLocaleString(getLocale()))}
                    </p>}
                    <details className="journal-advanced-metrics">
                      <summary>{t('Statistik lanjutan')}</summary>
                      <RealizedTotals series={realizedPnl} closedCount={closedTrades.length} />
                      <div className="journal-stat-grid journal-stat-grid--secondary">
                        <StatCard label={t("Rata-rata untung")} value={statValue(stats.avgWin)} tone="gain" />
                        <StatCard label={t("Rata-rata rugi")} value={statValue(stats.avgLoss == null ? null : -stats.avgLoss)} tone="risk" />
                        <StatCard label={t("Expectancy ratio")} value={stats.expectancyRatio?.toLocaleString(getLocale()) ?? '–'} />
                        <StatCard label={t("Net expectancy")} value={statValue(stats.netExpectancy)} />
                        {manual.totalTrades > 0 && <StatCard label={t("Total PnL manual")} value={formatPnl(manual.totalPnl, currency)} />}
                      </div>
                      <p className="journal-help">{t("PnL posisi USD adalah nilai posisi dikali PnL %. Perhitungan memakai kurs tetap untuk ticker non-USD. Profit Factor membagi total untung dengan nilai absolut total rugi.")}</p>
                    </details>
                    <details className="journal-capital-settings">
                      <summary>{t('Pengaturan performa')}</summary>
                      <div className="journal-capital">
                        <div className="journal-section-header">
                          <StatCard label={t("Modal acuan ({0})", currency)} value={formatJournalPrice(capital, currency)} />
                          {!capitalDraft && (
                            <button type="button" className="journal-secondary-button" disabled={disabled}
                              onClick={() => {
                                setFeedback(null);
                                setCapitalDraft({ amount: String(capital), currency });
                              }}>{t("Atur modal")}</button>
                          )}
                        </div>
                        {capitalDraft && (
                          <form className="journal-form journal-capital-form" onSubmit={handleCapital}>
                            <label>{t("Jumlah modal")}<input type="text" inputMode="decimal" value={capitalDraft.amount} disabled={disabled} required
                                onChange={(event) => setCapitalDraft({ ...capitalDraft, amount: event.target.value })} />
                            </label>
                            <label>{t("Mata uang modal")}<select value={capitalDraft.currency} disabled={disabled || currencyLocked}
                                onChange={(event) => setCapitalDraft({ ...capitalDraft, currency: event.target.value })}>
                                {journalCurrencies.map((item) => <option key={item} value={item}>{item}</option>)}
                              </select>
                            </label>
                            <div className="journal-capital-actions">
                              <button type="submit" className="scan-button" disabled={disabled}>
                                {activeAction === 'capital' ? t("Menyimpan…") : t("Simpan modal")}
                              </button>
                              <button type="button" className="journal-secondary-button" disabled={disabled}
                                onClick={() => {
                                  setCapitalDraft(null);
                                  setFeedback(null);
                                }}>{t("Batal")}</button>
                            </div>
                            {currencyLocked && <p className="journal-help">{t("Mata uang akun digunakan oleh PnL manual yang sudah tercatat.")}</p>}
                          </form>
                        )}
                        <JournalFeedback feedback={feedback} section="capital" />
                      </div>
                    </details>
                  </>
                ) : <p className="journal-help" role="status">{t(readError ? 'Data akun belum bisa dimuat.' : 'Menyiapkan data akun…')}</p>}
              </section>
              {(ready || closedTrades.length > 0) && <JournalPnlCalendar series={realizedPnl} preferredCurrency={currency} trades={closedTrades} />}
              <JournalHistoryPositions {...commonPositions} trades={closedTrades}
                onRemove={(trade) => confirmTradeAction('remove', trade, 'closed')}>
                {tradeAction?.section !== 'closed' && <JournalFeedback feedback={feedback} section="closed" />}
              </JournalHistoryPositions>
            </>
          )}
          {visitedTabs.has(id) && id === 'wallet' && <JournalWallet wallet={wallet} ready={ready} readError={readError}
            disabled={disabled} onMove={requestWalletMovement} onViewChart={() => showTab('overview', 'journal-chart-title')}>
            {!walletMovement && <JournalFeedback feedback={feedback} section="wallet" />}
          </JournalWallet>}
        </div>
      ))}
      {recordOpen && (
        <JournalDialog variant="drawer" title={t('Posisi baru')} busy={activeAction === side}
          onClose={() => setRecordOpen(false)} onSubmit={submitTrade}
          action={<button type="submit" className="scan-button" disabled={disabled}>
            {activeAction === side ? t('Menyimpan…') : t('Catat posisi {0}', t(journalSides[side].label))}
          </button>}>
          {ready && <dl className="journal-account-context">
            <div><dt>{t('Saldo tersedia')}</dt><dd>{formatPrice(wallet.availableCents / 100, 'USD')}</dd></div>
            <div><dt>{t('Mata uang akun')}</dt><dd>{currency}</dd></div>
          </dl>}
          <div className="journal-form-groups">
            <fieldset className="journal-form-group">
              <legend>{t("Rincian posisi")}</legend>
              <div className="journal-form-grid">
                <TickerField
                  className="journal-ticker-field"
                  placeholder={t("BBCA, NVDA, BTC-USD")}
                  describedBy="journal-ticker-note"
                  value={form.ticker}
                  onChange={setTicker}
                  onSelect={(symbol) => setTicker(symbol, symbol)}
                  knownSymbols={knownTickers}
                  maxLength={39}
                  disabled={disabled}
                />
                <label className="journal-date-field">{t("Tanggal masuk")}<input type="date" value={form.date} onChange={(event) => setField('date', event.target.value)} disabled={disabled} required />
                </label>
                <JournalDirection value={side} onChange={(value) => setField('side', value)} disabled={disabled} />
                <label>{t("Jenis posisi")}<select value={type} onChange={(event) => {
                    setField('type', event.target.value);
                    setFeedback((current) => current?.section === 'entry' ? null : current);
                  }} disabled={disabled}>
                    {Object.entries(journalTypes).map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}
                  </select>
                </label>
                <label>{t(type === 'futures' ? "Margin awal (USD)" : "Nilai posisi (USD)")}<input
                    type="text"
                    inputMode="decimal"
                    value={form.positionUsd}
                    onChange={(event) => setField('positionUsd', event.target.value)}
                    placeholder={t("500 atau 125,50")}
                    maxLength={13}
                    aria-describedby={exceedsWallet ? 'journal-wallet-note journal-wallet-error' : 'journal-wallet-note'}
                    aria-invalid={exceedsWallet || undefined}
                    disabled={disabled}
                    required
                  />
                </label>
                <PriceField label={t("Harga masuk")} value={form.entryPrice} onChange={(value) => setField('entryPrice', value)}
                  describedBy="journal-level-note" disabled={disabled} />
                <label className="journal-setup-field">{t("Setup")}<select
                    value={form.setup}
                    onChange={(event) => setField('setup', event.target.value)}
                    disabled={disabled}
                    required
                  >
                    <option value="" disabled>{t("Pilih setup")}</option>
                    {journalSetupOptions.map((setup) => <option key={setup} value={setup}>{setup}</option>)}
                  </select>
                </label>
              </div>
              <p className="journal-help" id="journal-wallet-note">{t("Nilai posisi diambil dari")} <button type="button" className="text-button" onClick={() => {
                setRecordOpen(false);
                showTab('wallet', 'journal-wallet-title');
              }}>{t('saldo wallet USD')}</button>.</p>
              {exceedsWallet && <p className="journal-field-error" id="journal-wallet-error">{t("Saldo wallet tidak cukup untuk nilai posisi ini.")}</p>}
              <details className="journal-inline-help">
                <summary>{t("Format ticker dan tanggal")}</summary>
                <p className="journal-help" id="journal-ticker-note">{t("Untuk kripto, gunakan")} <code>{t("BTC-USD")}</code> {t("atau")} <code>{t("CRYPTO:BTC")}</code>{t(". Awali dengan")} <code>{t("US:")}</code> {t("untuk memilih ticker AS jika kodenya sama.")}{' '}
                  {type === 'futures' ? t("Tanggal masuk mengikuti zona waktu perangkat. Gunakan kode kontrak untuk kuotasi futures.") : t("Tanggal masuk mengikuti zona waktu bursa.")}
                </p>
              </details>
            </fieldset>
            <fieldset className="journal-form-group">
              <legend>{t("Rencana keluar")}</legend>
              <div className="journal-form-grid">
                <ExitPlanFields form={form} levels={levels} setField={setField} disabled={disabled} describedBy="journal-level-note"
                  stopError={risk.invalidStop && (side === 'long' ? 'Untuk Long, Stop Loss harus di bawah harga masuk.' : 'Untuk Short, Stop Loss harus di atas harga masuk.')}
                  targetError={risk.invalidTarget
                    ? (side === 'long' ? 'Untuk Long, Take Profit harus di atas harga masuk.' : 'Untuk Short, Take Profit harus di bawah harga masuk.')
                    : rewardMultiple && levels.entryPrice && levels.stopLoss && !risk.invalidStop && !levels.takeProfit
                      ? 'Take Profit otomatis harus lebih dari 0. Sesuaikan Stop Loss atau Risk Reward Ratio.' : undefined} />
              </div>
              {type === 'futures' && <LeverageFields form={form} setField={setField} disabled={disabled} />}
              <details className="journal-inline-help">
                <summary>{t("Cara mengisi level harga")}</summary>
                <p className="journal-help" id="journal-level-note">{t("Stop loss otomatis dihitung dari harga masuk. Pilih rasio untuk menghitung take profit. Gunakan mata uang ticker. Tulis desimal dengan titik atau koma tanpa pemisah ribuan.")}</p>
              </details>
            </fieldset>
          </div>
          <details className="journal-more-fields">
            <summary>{t('Informasi tambahan')}</summary>
            <div className="journal-form-grid">
                <label className="journal-notes-field">{t("Notes (opsional)")}<textarea
                    rows={2}
                    value={form.notes}
                    onChange={(event) => setField('notes', event.target.value)}
                    placeholder={t("Mis. alasan membuka posisi")}
                    disabled={disabled}
                  />
                </label>
              <JournalScreenshotField file={form.screenshot} disabled={disabled} onChange={(file) => {
                setField('screenshot', file);
                setFeedback((current) => current?.section === 'entry' ? null : current);
              }} />
            </div>
          </details>
          <TradeRiskPreview form={form} levels={levels} risk={risk} equityCents={equityCents} />
          <JournalFeedback feedback={feedback} section="entry" />
          {!ready && <span className="journal-help" role="status">{t(readError ? 'Data akun belum bisa dimuat.' : 'Menyiapkan data akun…')}</span>}
          {ready && account.pending && activeAction === null && <span className="journal-help" role="status">{t('Menyinkronkan data akun…')}</span>}
        </JournalDialog>
      )}
      {walletMovement && <JournalWalletMovement kind={walletMovement} wallet={wallet} disabled={disabled}
        saving={activeAction === 'wallet'} onMove={handleWalletMove} onClose={() => setWalletMovement(null)}>
        <JournalFeedback feedback={feedback} section="wallet" />
      </JournalWalletMovement>}
      {tradeAction && (
        <TradeActionDialog action={tradeAction} quote={runningValues.get(tradeAction.trade.id)?.quote}
          busy={activeAction != null} disabled={disabled} feedback={feedback}
          onClearFeedback={() => setFeedback(null)}
          onConfirm={(exit) => tradeAction.kind === 'close' ? handleClose(tradeAction.trade, exit) : handleRemove(tradeAction.trade, tradeAction.section)}
          onClose={() => setTradeAction(null)} />
      )}
      {viewingScreenshot && (
        <JournalScreenshotDialog uid={uid} trade={viewingScreenshot} onClose={() => setViewingScreenshot(null)} />
      )}
    </div>
  );
}
