import useTranslation from '../useTranslation.js';
import { useRef, useState } from 'react';
import { formatDate, formatPrice } from '../format.js';
import { journalSetupOptions, journalSides, journalTypes, parseJournalLeverage } from '../journal.js';
import { calculateLevels, levelPrecision, validateLevels } from '../journalLevels.js';
import { journalSetupMarkets, journalSetupTimeframes } from '../journalSetups.js';
import { normalizeTicker } from '../tickers.js';
import { fetchJournalQuote } from '../useJournalQuotes.js';
import { parseWalletUsd } from '../wallet.js';
import { formatJournalPrice, quoteTimeFormat } from '../journalPresentation.js';
import { ExitPlanFields, JournalDirection, LeverageFields, PriceField } from './JournalOrderFields.jsx';
import JournalDialog from './JournalDialog.jsx';
import TickerField from './TickerField.jsx';
import WorkspaceIcon from './WorkspaceIcon.jsx';

function emptySetup() {
  return {
    ticker: '',
    market: '',
    date: new Date().toLocaleDateString('sv-SE'),
    side: 'long',
    type: 'spot',
    timeframe: 'Daily',
    setup: '',
    thesis: '',
    positionUsd: '',
    leverage: '1',
    entryPrice: '',
    stopLossPct: '',
    stopLoss: '',
    rewardMultiple: '',
    takeProfit: '',
  };
}

export function PendingSetup({ item, availableCents, disabled, onCancel, quote, preview }) {
  const { t } = useTranslation();
  const { pair, market, date, side, type, timeframe, setup, thesis, positionCents, quoteCurrency, triggerAbove,
    limitPrice, stopLoss, takeProfit, leverage = 1 } = item;
  const marginUsd = positionCents / 100;
  const waitingForBalance = availableCents != null && positionCents > availableCents;
  const formatLevel = (value) => formatPrice(value, quoteCurrency, levelPrecision);
  const last = quote?.currency === quoteCurrency ? quote.price : null;
  const createdAt = item.createdAt?.toMillis?.();
  return (
    <li className="journal-pending-setup">
      <div className="journal-section-header">
        <div>
          <h3>{pair} <span className={`journal-badge journal-badge--${side}`}>{t(journalSides[side].label)}</span></h3>
          <p className="journal-help">{setup} · {t(journalTypes[type])} · {timeframe}</p>
        </div>
        <span className={`journal-badge journal-badge--${waitingForBalance ? 'loss' : 'be'}`}>
          {waitingForBalance ? t("Menunggu saldo") : t("Menunggu harga")}
        </span>
      </div>
      <dl className="journal-pending-levels">
        <div><dt>{t("Limit Price")}</dt><dd>{triggerAbove ? '≥ ' : '≤ '}{formatLevel(limitPrice)}</dd></div>
        {last != null && <div><dt>{t('Harga terbaru')}</dt><dd>{formatJournalPrice(last, quoteCurrency, levelPrecision)}</dd></div>}
        <div>
          <dt>{t("Nilai posisi")}</dt>
          <dd>{formatPrice(marginUsd * leverage, 'USD')}</dd>
          {leverage > 1 && <small className="journal-trade-note">{t("Margin")} {formatPrice(marginUsd, 'USD')} · {leverage}×</small>}
        </div>
      </dl>
      {!preview && <details className="journal-setup-details">
        <summary>{t('Rincian')}</summary>
        <p className="journal-help">{t(journalSetupMarkets[market])} · {formatDate(date)}
          {Number.isFinite(createdAt) && ' · ' + t('Dibuat {0}', quoteTimeFormat.format(createdAt))}
        </p>
        <dl className="journal-pending-levels">
          <div><dt>{t('Stop Loss')}</dt><dd>{formatLevel(stopLoss)}</dd></div>
          <div><dt>{t('Take Profit')}</dt><dd>{formatLevel(takeProfit)}</dd></div>
        </dl>
        {thesis && <p className="journal-help journal-position-notes">{thesis}</p>}
        <button type="button" className="journal-secondary-button journal-danger-button" disabled={disabled}
          aria-label={t('Batalkan setup {0}', pair)} onClick={onCancel}>{t('Batalkan setup')}</button>
      </details>}
    </li>
  );
}

export default function JournalTradeSetups({ manager, knownTickers, availableCents, disabled, editing, setEditing, quotes }) {
  const { t } = useTranslation();
  const { setups, loading, failed, save, cancel } = manager;
  const [draft, setDraft] = useState(emptySetup);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const action = useRef(false);
  const addButton = useRef(null);
  const levels = calculateLevels(draft);
  const locked = busy || disabled;

  function setField(field, value) {
    setDraft((previous) => ({ ...previous, [field]: value }));
    if (field === 'leverage' || field === 'positionUsd' || field === 'type') {
      setFeedback((current) => current?.error ? null : current);
    }
  }

  async function run(operation) {
    if (locked || action.current) return;
    action.current = true;
    setBusy(true);
    setFeedback(null);
    try {
      setFeedback({ message: await operation() });
    } catch (error) {
      setFeedback({ message: error instanceof Error ? error.message : 'Setup gagal diperbarui.', error: true });
    } finally {
      action.current = false;
      setBusy(false);
    }
  }

  function closeEditor() {
    setEditing(false);
    requestAnimationFrame(() => addButton.current?.focus({ preventScroll: true }));
  }

  function handleSave(event) {
    event.preventDefault();
    return run(async () => {
      const { market, date, side, type, timeframe, setup, thesis, rewardMultiple } = draft;
      const symbol = normalizeTicker(draft.ticker, market);
      const positionCents = parseWalletUsd(draft.positionUsd);
      if (!Object.hasOwn(journalSetupMarkets, market) || !symbol || !journalSetupOptions.includes(setup)) {
        throw new Error('Pilih market, kode ticker, dan identitas setup.');
      }
      if (positionCents == null) throw new Error('Isi nilai posisi USD lebih dari 0, misalnya 500 atau 125,50.');
      const leverage = type === 'futures' ? parseJournalLeverage(draft.leverage, positionCents) : 1;
      if (leverage == null) throw new Error('Gunakan leverage minimal 1× dengan nilai posisi yang valid.');
      const { entryPrice: limitPrice, stopLoss, takeProfit } = validateLevels(levels, draft, 'Limit Price');
      const quote = await fetchJournalQuote(symbol);

      try {
        await save({
          pair: quote.symbol ?? symbol,
          market,
          date,
          side,
          type,
          timeframe,
          setup,
          thesis: thesis.trim(),
          positionCents,
          ...(leverage > 1 && { leverage }),
          limitPrice,
          stopLoss,
          takeProfit,
          rewardMultiple: Number(rewardMultiple) || null,
          quoteCurrency: quote.currency,
          triggerAbove: quote.price <= limitPrice,
          entryTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        });
      } catch {
        throw new Error('Setup gagal disimpan. Periksa koneksi atau coba lagi.');
      }
      setDraft(emptySetup());
      closeEditor();
      return 'Setup sudah disimpan.';
    });
  }

  function handleCancel(item) {
    return run(async () => {
      try {
        await cancel(item.id);
        return `Setup ${item.pair} dibatalkan.`;
      } catch {
        throw new Error('Setup gagal dibatalkan. Muat ulang Jurnal untuk melihat statusnya.');
      }
    });
  }

  return (
    <section id="journal-setups" className="journal-section" aria-labelledby="journal-setups-title">
      <div className="journal-section-header">
        <div>
          <h2 id="journal-setups-title" tabIndex={-1}>{t('Trade Setups')} <span className="journal-count">{setups.length}</span></h2>
          <p className="journal-help">{t("Kuotasi Yahoo Finance diperiksa di latar belakang. Posisi tercatat otomatis saat harga mencapai atau melewati batas dan saldo wallet cukup.")}</p>
        </div>
        <button type="button" className="scan-button" ref={addButton} disabled={locked} aria-haspopup="dialog"
          onClick={() => { setEditing(true); setFeedback(null); }}>
          <WorkspaceIcon name="plus" size={16} />{t('Tambah setup')}
        </button>
      </div>

      {editing && (
        <JournalDialog variant="drawer" title={t('Tambah setup')} busy={busy} onClose={closeEditor} onSubmit={handleSave}
          action={<button type="submit" className="scan-button" disabled={locked}>{t(busy ? 'Menyimpan…' : 'Simpan setup')}</button>}>
          <div className="journal-form-groups">
            <fieldset className="journal-form-group">
              <legend>{t("Rincian setup")}</legend>
              <div className="journal-form-grid">
                <label>{t("Ticker Market")}<select value={draft.market} onChange={(event) => setField('market', event.target.value)} disabled={locked} required>
                    <option value="" disabled>{t("Pilih market")}</option>
                    {Object.entries(journalSetupMarkets).map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}
                  </select>
                </label>
                <TickerField className="journal-ticker-field" placeholder={t("MSFT, 2330, BTC")}
                  value={draft.ticker} onChange={(value) => setField('ticker', value)} onSelect={(value) => setField('ticker', value)}
                  knownSymbols={knownTickers} market={draft.market || 'auto'} maxLength={39} disabled={locked} />
                <label className="journal-date-field">{t("Setup Date")}<input type="date" value={draft.date} onChange={(event) => setField('date', event.target.value)} disabled={locked} required />
                </label>
                <label>{t("Timeframe")}<select value={draft.timeframe} onChange={(event) => setField('timeframe', event.target.value)} disabled={locked}>
                    {journalSetupTimeframes.map((value) => <option key={value} value={value}>{value}</option>)}
                  </select>
                </label>
                <JournalDirection value={draft.side} onChange={(value) => setField('side', value)} disabled={locked} />
                <label>{t("Type")}<select value={draft.type} onChange={(event) => setField('type', event.target.value)} disabled={locked}>
                    {Object.entries(journalTypes).map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}
                  </select>
                </label>
                <label className="journal-setup-field">{t("Identitas setup")}<select value={draft.setup} onChange={(event) => setField('setup', event.target.value)} disabled={locked} required>
                    <option value="" disabled>{t("Pilih setup")}</option>
                    {journalSetupOptions.map((value) => <option key={value} value={value}>{value}</option>)}
                  </select>
                </label>
                <label className="journal-setup-position">{t("Nilai posisi (USD)")}<input type="text" inputMode="decimal" value={draft.positionUsd}
                    onChange={(event) => setField('positionUsd', event.target.value)} placeholder={t("500 atau 125,50")}
                    maxLength={13} disabled={locked} required />
                </label>
                <label className="journal-setup-thesis">{t("Investment Thesis / Alasan masuk")}<textarea rows={2} value={draft.thesis} onChange={(event) => setField('thesis', event.target.value)}
                    maxLength={2000} disabled={locked} />
                </label>
              </div>
            </fieldset>
            <fieldset className="journal-form-group">
              <legend>{t("Harga pemicu dan rencana keluar")}</legend>
              <div className="journal-form-grid">
                <div className="journal-setup-limit">
                  <PriceField label={t("Limit Price")} value={draft.entryPrice} onChange={(value) => setField('entryPrice', value)}
                    describedBy="journal-setup-level-note" disabled={locked} />
                </div>
                <ExitPlanFields form={draft} levels={levels} setField={setField} disabled={locked} describedBy="journal-setup-level-note" />
              </div>
              {draft.type === 'futures' && <LeverageFields form={draft} setField={setField} disabled={locked} />}
              <p id="journal-setup-level-note" className="journal-help">{t("Limit Price menjadi batas harga turun atau naik, tergantung kuotasi saat setup disimpan. SL otomatis memakai Limit Price sebagai dasar. Semua level memakai mata uang ticker.")}</p>
            </fieldset>
          </div>
          {feedback?.error && <p className="journal-feedback journal-feedback--error" role="alert">{t(feedback.message)}</p>}
        </JournalDialog>
      )}

      {!editing && feedback && <p className={`journal-feedback journal-feedback--${feedback.error ? 'error' : 'success'}`}
        role={feedback.error ? 'alert' : 'status'}>{t(feedback.message)}</p>}
      {failed && <p className="journal-feedback journal-feedback--error" role="alert">{t("Daftar setup gagal dimuat. Muat ulang Jurnal.")}</p>}
      {loading && <p className="journal-help" role="status">{t("Memuat setup…")}</p>}
      {!failed && !loading && setups.length === 0 && <div className="journal-empty journal-list-status">
        <WorkspaceIcon name="journal" size={19} /><div><strong>{t('Belum ada setup yang menunggu.')}</strong>
          <p>{t('Tambah setup untuk memantau rencana masuk.')}</p></div>
      </div>}
      {setups.length > 0 && (
        <ul className="journal-pending-setups">
          {setups.map((item) => <PendingSetup key={item.id} item={item} availableCents={availableCents} quote={quotes[item.pair]?.quote}
            disabled={locked} onCancel={() => handleCancel(item)} />)}
        </ul>
      )}
    </section>
  );
}
