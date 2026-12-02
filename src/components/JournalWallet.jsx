import { localizedDateFormat, localizedNumberFormat } from '../i18n.js';
import useTranslation from '../useTranslation.js';
import { useId, useRef, useState } from 'react';
import { formatPnl, formatPrice } from '../format.js';
import { walletMovementLabels } from '../wallet.js';
import JournalDialog from './JournalDialog.jsx';

const movementDate = localizedDateFormat({ dateStyle: 'medium', timeStyle: 'medium' });
const allocationPercent = localizedNumberFormat({ style: 'percent', maximumFractionDigits: 2 });

function CapitalAllocation({ wallet }) {
  const { t } = useTranslation();
  if (wallet.availableCents < 0 || wallet.reservedCents < 0) {
    return <p className="journal-help">{t("Alokasi tidak ditampilkan saat saldo wallet atau dana di posisi negatif.")}</p>;
  }
  if (wallet.equityCents === 0) return <p className="journal-help">{t("Belum ada dana untuk ditampilkan dalam alokasi.")}</p>;

  const available = wallet.availableCents / wallet.equityCents;
  const reserved = wallet.reservedCents / wallet.equityCents;
  return (
    <div className="journal-allocation">
      <div className="journal-allocation-labels">
        <span>{t("Tersedia {0}", allocationPercent.format(available))}</span>
        <span>{t("Di posisi {0}", allocationPercent.format(reserved))}</span>
      </div>
      <div className="journal-allocation-track" aria-hidden="true">
        <div style={{ '--allocation-available': available * 100 + '%' }} />
      </div>
    </div>
  );
}

export function JournalWalletSummary({ wallet, ready, readError, disabled, onMove, onViewHistory, overview = false }) {
  const { t } = useTranslation();
  const noteId = useId();
  if (!ready) return (
    <div className="journal-wallet-status" aria-busy={!readError}>
      {!readError && <span className="journal-loading-bar" aria-hidden="true" />}
      <p className="journal-help" role="status">{t(readError ? 'Wallet gagal dimuat.' : 'Memuat saldo wallet…')}</p>
    </div>
  );

  return (
    <div className={overview ? 'journal-overview-wallet' : 'journal-wallet-summary'}>
      <dl className="journal-wallet-totals" aria-describedby={noteId}>
        <div>
          <dt>{t('Saldo tersedia')}</dt>
          <dd className={wallet.availableCents < 0 ? 'trend--down' : undefined}>{availableBalance(wallet)}</dd>
        </div>
        <div><dt>{t('Dana di posisi')}</dt><dd>{formatPrice(wallet.reservedCents / 100, 'USD')}</dd></div>
        <div className="journal-wallet-equity"><dt>{t('Ekuitas tercatat')}</dt><dd>{formatPrice(wallet.equityCents / 100, 'USD')}</dd></div>
      </dl>
      <div className="journal-wallet-context">
        <CapitalAllocation wallet={wallet} />
        <div className="journal-wallet-actions">
          <button type="button" className="scan-button" aria-haspopup="dialog" disabled={disabled}
            onClick={() => onMove('deposit')}>{t('Tambah saldo')}</button>
          <button type="button" className="journal-secondary-button" aria-haspopup="dialog" disabled={disabled || wallet.availableCents <= 0}
            onClick={() => onMove('withdraw')}>{t('Tarik saldo')}</button>
          {onViewHistory && <button type="button" className="journal-secondary-button" onClick={onViewHistory}>{t('Riwayat wallet')}</button>}
        </div>
        <details className="journal-inline-help">
          <summary>{t('Basis ekuitas')}</summary>
          <p className="journal-help" id={noteId}>{t('Ekuitas tercatat adalah saldo tersedia ditambah dana yang tercatat di posisi. PnL berjalan ditampilkan terpisah di Posisi terbuka.')}</p>
        </details>
      </div>
    </div>
  );
}

function availableBalance(wallet) {
  return wallet.availableCents < 0
    ? formatPnl(wallet.availableCents / 100, 'USD') : formatPrice(wallet.availableCents / 100, 'USD');
}

export function JournalWalletMovement({ kind, wallet, disabled, saving, onMove, onClose, children }) {
  const { t } = useTranslation();
  const [amount, setAmount] = useState('');
  const label = kind === 'deposit' ? 'Tambah saldo' : 'Tarik saldo';

  async function handleSubmit(event) {
    event.preventDefault();
    if (!disabled && await onMove(kind, amount)) onClose();
  }

  return (
    <JournalDialog title={t(label)} busy={saving} onClose={onClose} onSubmit={handleSubmit}
      action={<button type="submit" className="scan-button" disabled={disabled}>
        {t(saving ? kind === 'deposit' ? 'Menambah saldo…' : 'Menarik saldo…' : label)}
      </button>}>
      <div className="journal-movement-balance">
        <span>{t('Saldo tersedia')}</span><strong>{availableBalance(wallet)}</strong>
      </div>
      <p className="journal-help">{t('Aktivitas ini dicatat di wallet jurnal.')}</p>
      <label>{t('Jumlah wallet (USD)')}
        <input type="text" inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)}
          placeholder={t('150 atau 125,50')} maxLength={17} disabled={disabled} required />
      </label>
      {children}
    </JournalDialog>
  );
}

export default function JournalWallet({ wallet, ready, readError, disabled, onMove, onViewChart, children }) {
  const { t } = useTranslation();
  const historyTitle = useRef(null);
  return (
    <>
      <section id="journal-wallet" className="journal-section journal-wallet" aria-labelledby="journal-wallet-title">
        <div className="journal-section-header">
          <div>
            <h2 id="journal-wallet-title">{t('Wallet jurnal')}</h2>
            <p className="journal-help">{t('Catat dana dalam USD untuk mendanai posisi baru.')}</p>
          </div>
          {ready && <button type="button" className="journal-secondary-button" onClick={onViewChart}>{t('Lihat grafik')}</button>}
        </div>
        <JournalWalletSummary wallet={wallet} ready={ready} readError={readError} disabled={disabled} onMove={onMove}
          onViewHistory={() => historyTitle.current?.focus()} />
        {children}
      </section>
      {ready && <section id="journal-wallet-history" className="journal-section" aria-labelledby="journal-wallet-history-title">
        <h2 id="journal-wallet-history-title" ref={historyTitle} tabIndex={-1}>{t('Riwayat wallet')}</h2>
        {wallet.history.length > 0 ? (
          <ul className="journal-wallet-timeline" role="list">
            {[...wallet.history].reverse().map((movement) => (
              <li key={movement.id}>
                <div>
                  <strong>{t(walletMovementLabels[movement.kind])}{movement.symbol ? ' · ' + movement.symbol : ''}</strong>
                  <small className="journal-trade-note"><time dateTime={new Date(movement.at).toISOString()}>{movementDate.format(movement.at)}</time></small>
                  {movement.kind === 'close' && <small className="journal-trade-note">{t('PnL')} {formatPnl((movement.cashDelta + movement.reservedDelta) / 100, 'USD')}</small>}
                </div>
                <div className="journal-timeline-amount">
                  <strong className={movement.cashDelta > 0 ? 'trend--up' : movement.cashDelta < 0 ? 'trend--down' : undefined}>
                    {formatPnl(movement.cashDelta / 100, 'USD')}
                  </strong>
                  <small className="journal-trade-note">{t('Saldo tersedia')} {formatPrice(movement.availableCents / 100, 'USD')}</small>
                </div>
              </li>
            ))}
          </ul>
        ) : <p className="journal-empty">{t('Belum ada aktivitas wallet.')}</p>}
      </section>}
    </>
  );
}
