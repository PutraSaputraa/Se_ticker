import { Fragment, useId, useRef, useState } from 'react';
import { getLocale } from '../i18n.js';
import useTranslation from '../useTranslation.js';
import useMobileLayout from '../useMobileLayout.js';
import usePopoverPosition from '../usePopoverPosition.js';
import { holdingPeriodDays, journalSides, journalStatuses, journalTypes, realizedTradePnl } from '../journal.js';
import { formatDate, formatPct, formatPnl, formatPrice } from '../format.js';
import { levelPrecision } from '../journalLevels.js';
import { journalSetupMarkets } from '../journalSetups.js';
import { formatJournalPrice, pnlTone, quotePrecision, quoteTimeFormat } from '../journalPresentation.js';
import TableScroll from './TableScroll.jsx';
import UpdatedValue from './UpdatedValue.jsx';
import WorkspaceIcon from './WorkspaceIcon.jsx';

function TradeMenu({ trade, disabled, onRemove }) {
  const { t } = useTranslation();
  const id = useId();
  const button = useRef(null);
  const menu = useRef(null);
  const [open, setOpen] = useState(false);
  usePopoverPosition(button, menu, open);
  return (
    <>
      <button type="button" className="journal-icon-button" ref={button} popoverTarget={id} aria-controls={id}
        aria-label={t('Aksi untuk {0}', trade.pair)} aria-expanded={open} disabled={disabled}>
        <WorkspaceIcon name="more" size={21} />
      </button>
      <div id={id} className="journal-trade-menu" popover="auto" ref={menu} data-positioned={open}
        onToggle={(event) => setOpen(event.currentTarget.matches(':popover-open'))}>
        <button type="button" className="journal-secondary-button journal-danger-button"
          aria-haspopup="dialog" disabled={disabled} onClick={() => {
            menu.current.hidePopover();
            button.current.focus({ preventScroll: true });
            onRemove(trade);
          }}>{t('Hapus posisi')}</button>
      </div>
    </>
  );
}

function TradeDetails({ trade, currency, value, closed, id, expanded, visited, onViewScreenshot }) {
  const { t } = useTranslation();
  if (!visited) return <div id={id} hidden />;
  const quote = value?.quote;
  const quoteTime = quote?.timestamp > 0 ? new Date(quote.timestamp * 1000) : null;
  const fields = [
    ['Tanggal masuk', <time dateTime={trade.date}>{formatDate(trade.date)}</time>],
    ...(closed ? [
      ['Tanggal keluar', trade.exitDate ? <time dateTime={trade.exitDate}>{formatDate(trade.exitDate)}</time> : '–'],
      ['Sumber harga keluar', trade.exitSource ? t(trade.exitSource === 'manual' ? 'Manual' : 'Harga pasar') : '–'],
      [trade.quoteCurrency ? 'PnL per saham' : 'PnL acuan', formatPnl(trade.pnl, currency)],
    ] : [
      ['Kuotasi terbaru', Number.isFinite(quoteTime?.getTime()) ? <time dateTime={quoteTime.toISOString()}>{quoteTimeFormat.format(quoteTime)}</time>
        : quote ? formatDate(quote.date) : t(value?.message ?? 'Memuat harga…')],
      ...(!Number.isFinite(value?.pnlUsd) && quote ? [['PnL per unit', formatPnl(value.pnl, currency, quotePrecision(value.pnl, currency))]] : []),
    ]),
    ['Stop Loss', formatJournalPrice(trade.stopLoss, currency, levelPrecision)],
    ['Take Profit (TP)', formatJournalPrice(trade.takeProfit, currency, levelPrecision)],
    ['Risk reward ratio', trade.rewardMultiple == null ? '–' : '1:' + trade.rewardMultiple],
    ['Nilai posisi (USD)', formatJournalPrice(trade.positionUsd == null ? null : trade.positionUsd * (trade.leverage ?? 1), 'USD')],
    ...(trade.leverage > 1 ? [
      ['Margin awal (USD)', formatPrice(trade.positionUsd, 'USD')], ['Leverage (×)', trade.leverage.toLocaleString(getLocale()) + '×'],
    ] : []),
    ['Setup', trade.setup || '–'],
    ...(trade.riskPct != null ? [['Risiko', trade.riskPct + '%']] : []),
  ];
  return (
    <div id={id} className="journal-detail-reveal" data-expanded={expanded} inert={!expanded} aria-hidden={!expanded}>
      <div className="journal-detail-clip">
        <div className="journal-position-details">
          <h3>{t('Rincian posisi {0}', trade.pair)}</h3>
          <dl>{fields.map(([label, field]) => <div key={label}><dt>{t(label)}</dt><dd>{field}</dd></div>)}</dl>
          {trade.setupPlan && <p className="journal-help">
            {t(journalSetupMarkets[trade.setupPlan.market])} · {trade.setupPlan.timeframe} · {formatDate(trade.setupPlan.date)} · {t('Limit')} {formatJournalPrice(trade.setupPlan.limitPrice, currency, levelPrecision)}
          </p>}
          {trade.notes && <p className="journal-position-notes">{trade.notes}</p>}
          {trade.chartScreenshot && <button className="journal-secondary-button" type="button" aria-haspopup="dialog"
            onClick={() => onViewScreenshot(trade)}>{t('Lihat screenshot')}</button>}
        </div>
      </div>
    </div>
  );
}

export default function JournalPositions({
  trades, closed = false, preview = false, manualCurrency, runningValues, ready, readError, disabled,
  onClose, onRemove, onViewScreenshot, onFillPositionValue, filtered,
}) {
  const { t } = useTranslation();
  const cardLayout = useMobileLayout();
  const listId = useId();
  const [expanded, setExpanded] = useState(null);
  const [visited, setVisited] = useState(() => new Set());
  const columnCount = 7;
  const heading = closed ? 'Tabel posisi ditutup' : 'Tabel posisi terbuka';

  if (trades.length === 0) {
    const message = readError ? 'Daftar posisi gagal dimuat.' : !ready ? 'Memuat posisi akun…'
      : filtered ? 'Tidak ada posisi yang cocok dengan filter.' : closed ? 'Belum ada posisi yang ditutup.' : 'Belum ada posisi terbuka.';
    return (
      <div className="journal-empty journal-list-status" role="status" aria-busy={!ready && !readError}>
        {!ready && !readError ? <span className="journal-loading-bar" aria-hidden="true" /> : <WorkspaceIcon name="journal" size={19} />}
        <p>{t(message)}</p>
      </div>
    );
  }

  const records = trades.map((trade) => {
    const value = runningValues?.get(trade.id);
    const currency = trade.quoteCurrency ?? manualCurrency;
    const realized = closed ? realizedTradePnl(trade, manualCurrency) : null;
    const change = closed ? trade.pnlPct : value?.pnlPct;
    const amount = closed ? realized?.amount : value?.pnlUsd;
    const amountCurrency = closed ? realized?.currency : 'USD';
    const pnl = Number.isFinite(amount) ? formatPnl(amount, amountCurrency) : '–';
    const days = holdingPeriodDays(trade);
    const holding = days == null ? t('Belum tersedia') : days === 1 ? t('1 hari') : t('{0} hari', days.toLocaleString(getLocale()));
    const side = t(journalSides[trade.side].label);
    const type = t(journalTypes[trade.type]);
    const entry = formatJournalPrice(trade.entryPrice, currency, trade.stopLoss != null ? levelPrecision : undefined);
    const recent = closed
      ? formatJournalPrice(trade.exitPrice, currency, trade.exitSource === 'manual' ? levelPrecision : undefined)
      : formatJournalPrice(value?.quote?.price, currency, quotePrecision(value?.quote?.price, currency));
    const detailsId = listId + '-trade-' + trade.id;
    const showDetails = expanded === trade.id;
    const hasVisited = visited.has(trade.id);
    const details = (
      <TradeDetails trade={trade} value={value} currency={currency} closed={closed} id={detailsId}
        expanded={showDetails} visited={hasVisited} onViewScreenshot={onViewScreenshot} />
    );
    const result = closed && trade.status && (
      <span className={'journal-result journal-result--' + trade.status}>{t(journalStatuses[trade.status].label)}</span>
    );
    const readout = (
      <div className={'journal-position-readout ' + pnlTone(amount ?? value?.pnl)}>
        {closed ? <strong>{pnl}</strong> : <UpdatedValue as="strong" value={amount} format={(next) => formatPnl(next, 'USD')} />}
        <small>{Number.isFinite(change) ? formatPct(change) : '–'}{closed && realized ? ' · ' + realized.currency : ''}</small>
        {result}
      </div>
    );
    const actions = (
      <div className="journal-row-actions">
        <button type="button" className="journal-position-disclosure" aria-expanded={showDetails}
          aria-controls={detailsId} aria-label={t('Rincian posisi {0}', trade.pair)} onClick={() => {
            setExpanded(showDetails ? null : trade.id);
            if (!hasVisited) setVisited((current) => new Set(current).add(trade.id));
          }}><WorkspaceIcon name="chevron" size={15} />{t('Rincian')}</button>
        {!preview && !closed && <button type="button" className="journal-secondary-button" disabled={disabled}
          aria-haspopup="dialog" aria-label={t('Tutup posisi {0} {1}', side, trade.pair)} onClick={() => onClose(trade)}>
          {t('Tutup posisi')}
        </button>}
        {!preview && <TradeMenu trade={trade} disabled={disabled} onRemove={onRemove} />}
      </div>
    );
    const fillValue = !closed && !preview && trade.positionUsd == null && (
      <button type="button" className="text-button journal-position-value-button" disabled={disabled}
        aria-label={t('Isi nilai awal {0} {1}', side, trade.pair)} aria-haspopup="dialog"
        onClick={() => onFillPositionValue(trade)}>{t('Isi nilai awal')}</button>
    );
    const priceLabel = closed ? 'Harga keluar' : 'Harga terbaru';

    if (cardLayout) return (
      <li className="journal-position-card" key={trade.id} data-trade={trade.id}>
        <header>
          <div>
            <strong className="journal-card-ticker">{trade.pair}</strong>
            <p className="journal-card-meta">{side} · {type} · {holding}</p>
          </div>
          {readout}
        </header>
        <dl className="journal-card-prices">
          <div><dt>{t('Harga masuk')}</dt><dd>{entry}</dd></div>
          <div><dt>{t(priceLabel)}</dt><dd>{recent}</dd></div>
        </dl>
        {!closed && !value?.quote && value?.message && <p className="journal-help">{t(value.message)}</p>}
        {trade.setup && <p className="journal-card-meta">{trade.setup}</p>}
        {fillValue}
        {actions}
        {details}
      </li>
    );

    return (
      <Fragment key={trade.id}>
        <tr className="journal-trade-row" data-trade={trade.id}>
          <th scope="row" className="journal-ticker">{trade.pair}</th>
          <td><strong>{side}</strong><small className="journal-trade-note">{type}</small></td>
          <td className="num">{holding}</td>
          <td className="num">{entry}</td>
          <td className="num">{recent}{!closed && !value?.quote && <small className="journal-trade-note">{t(value?.message)}</small>}</td>
          <td className="num">{readout}{fillValue}</td>
          <td className="num">{actions}</td>
        </tr>
        <tr className="journal-detail-row" hidden={!hasVisited}><td colSpan={columnCount}>{details}</td></tr>
      </Fragment>
    );
  });

  return cardLayout ? <ul className="journal-position-cards" aria-label={t(heading)} role="list">{records}</ul> : (
    <TableScroll className="journal-table-wrap journal-trades-scroll" label={t(heading)}>
      <table className="fund-table journal-table journal-position-table">
        <thead><tr>
          <th scope="col" className="journal-ticker">{t('Ticker')}</th>
          <th scope="col">{t('Posisi')}</th>
          <th scope="col" className="num">{t('Holding period')}</th>
          <th scope="col" className="num">{t('Harga masuk')}</th>
          <th scope="col" className="num">{t(closed ? 'Harga keluar' : 'Harga terbaru')}</th>
          <th scope="col" className="num">{t(closed ? 'PnL terealisasi' : 'PnL berjalan (USD)')}</th>
          <th scope="col" className="num">{t('Aksi')}</th>
        </tr></thead>
        <tbody>{records}</tbody>
      </table>
    </TableScroll>
  );
}
