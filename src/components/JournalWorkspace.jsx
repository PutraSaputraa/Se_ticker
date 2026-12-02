import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { getLocale } from '../i18n.js';
import useTranslation from '../useTranslation.js';
import { journalSides, journalStatuses } from '../journal.js';
import { formatPnl } from '../format.js';
import { pnlTone } from '../journalPresentation.js';
import JournalDialog from './JournalDialog.jsx';
import JournalPositions from './JournalPositions.jsx';
import WorkspaceIcon from './WorkspaceIcon.jsx';

export const journalViews = [
  ['overview', 'Ringkasan'],
  ['positions', 'Posisi aktif'],
  ['setups', 'Trade Setups'],
  ['history', 'Riwayat'],
  ['wallet', 'Wallet'],
];

export function JournalTabs({ active, count, onSelect }) {
  const { t } = useTranslation();
  const rail = useRef(null);
  useLayoutEffect(() => {
    const list = rail.current;
    const selected = list.querySelector('[aria-selected="true"]');
    const item = selected.getBoundingClientRect();
    const viewport = list.getBoundingClientRect();
    if (item.left < viewport.left) list.scrollLeft += item.left - viewport.left;
    else if (item.right > viewport.right) list.scrollLeft += item.right - viewport.right;
  }, [active]);

  function handleKey(event, index) {
    const nextIndex = {
      ArrowLeft: (index - 1 + journalViews.length) % journalViews.length,
      ArrowRight: (index + 1) % journalViews.length,
      Home: 0,
      End: journalViews.length - 1,
    }[event.key];
    if (nextIndex === undefined) return;
    event.preventDefault();
    const [next] = journalViews[nextIndex];
    onSelect(next);
    rail.current.children[nextIndex].focus({ preventScroll: true });
  }

  return (
    <div className="journal-tab-shell">
      <div className="journal-tabs" role="tablist" ref={rail} aria-label={t('Bagian jurnal')}>
        {journalViews.map(([id, label], index) => (
          <button key={id} id={'journal-tab-' + id} role="tab" type="button" aria-selected={id === active}
            tabIndex={id === active ? 0 : -1} aria-controls={'journal-panel-' + id}
            onClick={() => onSelect(id)} onKeyDown={(event) => handleKey(event, index)}>
            {t(label)}
            {id === 'positions' && count > 0 && <span>{count.toLocaleString(getLocale())}</span>}
          </button>
        ))}
      </div>
    </div>
  );
}

export function JournalPerformanceMetrics({ realized, closedCount, winRate, profitFactor }) {
  const { t } = useTranslation();
  return (
    <>
      <dl className="journal-primary-stats">
        <div><dt>{t('Net profit')}{realized && ' (' + realized.currency + ')'}</dt>
          <dd className={pnlTone(realized?.netProfit)}>{realized ? formatPnl(realized.netProfit, realized.currency) : '–'}</dd></div>
        <div><dt>{t('Win rate')}</dt><dd>{winRate == null ? '–' : winRate.toLocaleString(getLocale(), { maximumFractionDigits: 2 }) + '%'}</dd></div>
        <div><dt>{t('Profit Factor')}</dt><dd>{profitFactor}</dd></div>
        <div><dt>{t('Posisi ditutup')}</dt><dd>{closedCount.toLocaleString(getLocale())}</dd></div>
      </dl>
      {realized && realized.count < closedCount && <p className="journal-help">{t('{0} dari {1} posisi memiliki PnL {2}.',
        realized.count.toLocaleString(getLocale()), closedCount.toLocaleString(getLocale()), realized.currency)}</p>}
    </>
  );
}

export function JournalTradeDistribution({ wins, losses, be }) {
  const { t } = useTranslation();
  const count = wins + losses + be;
  const outcomes = [['win', 'Win', wins], ['loss', 'Loss', losses], ['be', 'Break-even', be]];
  return (
    <section className="journal-distribution">
      <h3>{t('Distribusi hasil')}</h3>
      {count > 0 && <div className="journal-distribution-track" aria-hidden="true">
        {outcomes.map(([status, , value]) => value > 0 && <span key={status} data-outcome={status} style={{ flex: value }} />)}
      </div>}
      <dl>{outcomes.map(([status, label, value]) => (
        <div key={status} data-outcome={status}><dt>{t(label)}</dt><dd>{value.toLocaleString(getLocale())}</dd></div>
      ))}</dl>
    </section>
  );
}

const emptyFilters = { ticker: '', from: '', to: '', outcome: '', direction: '', setup: '' };

function HistoryFilterDialog({ initial, setups, onApply, onClose }) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState(initial);
  const field = (key) => ({ value: draft[key], onChange: (event) => setDraft({ ...draft, [key]: event.target.value }) });
  return (
    <JournalDialog title={t('Filter riwayat')} onClose={onClose} onSubmit={(event) => {
      event.preventDefault();
      onApply(draft);
    }} action={<button type="submit" className="scan-button">{t('Terapkan filter')}</button>}>
      <div className="journal-form-grid journal-history-fields">
        <label>{t('Ticker')}<input {...field('ticker')} type="search" /></label>
        <label>{t('Hasil')}<select {...field('outcome')}><option value="">{t('Semua hasil')}</option>
          {['win', 'loss', 'be'].map((status) => <option key={status} value={status}>{t(journalStatuses[status].label)}</option>)}
        </select></label>
        <label>{t('Tanggal keluar dari')}<input {...field('from')} type="date" max={draft.to || undefined} /></label>
        <label>{t('Tanggal keluar sampai')}<input {...field('to')} type="date" min={draft.from || undefined} /></label>
        <label>{t('Arah posisi')}<select {...field('direction')}><option value="">{t('Semua arah')}</option>
          {Object.entries(journalSides).map(([side, meta]) => <option key={side} value={side}>{t(meta.label)}</option>)}
        </select></label>
        <label>{t('Setup')}<select {...field('setup')}><option value="">{t('Semua setup')}</option>
          {setups.map((setup) => <option key={setup}>{setup}</option>)}
        </select></label>
      </div>
      <button type="button" className="text-button journal-reset-filters" onClick={() => setDraft(emptyFilters)}>{t('Reset filter')}</button>
    </JournalDialog>
  );
}

export function JournalHistoryPositions({ trades, children, ...positionProps }) {
  const { t } = useTranslation();
  const [filters, setFilters] = useState(emptyFilters);
  const [showFilters, setShowFilters] = useState(false);
  const [sort, setSort] = useState('recent');
  const count = Object.values(filters).filter(Boolean).length;
  const setups = useMemo(() => [...new Set(trades.map(({ setup }) => setup).filter(Boolean))], [trades]);
  const visible = useMemo(() => {
    const query = filters.ticker.trim().toUpperCase();
    const results = trades.filter((trade) => {
      const date = trade.exitDate ?? trade.date;
      return trade.pair.toUpperCase().includes(query)
        && (!filters.from || date >= filters.from) && (!filters.to || date <= filters.to)
        && (!filters.outcome || trade.status === filters.outcome)
        && (!filters.direction || trade.side === filters.direction) && (!filters.setup || trade.setup === filters.setup);
    });
    if (sort === 'oldest') results.reverse();
    if (sort === 'ticker') results.sort((a, b) => a.pair.localeCompare(b.pair));
    return results;
  }, [trades, filters, sort]);

  return (
    <section className="journal-section" id="journal-closed" aria-labelledby="journal-closed-title">
      <header className="journal-section-header">
        <h2 id="journal-closed-title" tabIndex={-1}>{t('Posisi ditutup')}</h2>
        {trades.length > 0 && <div className="journal-history-controls">
          <button type="button" className="journal-secondary-button" aria-haspopup="dialog" onClick={() => setShowFilters(true)}>
            <WorkspaceIcon name="filter" size={16} /> {t('Filter')}{count > 0 ? ' (' + count + ')' : ''}
          </button>
          <label className="journal-secondary-button journal-history-sort">
            <WorkspaceIcon name="sort" size={16} /> {t('Urutkan')}
            <select value={sort} onChange={(event) => setSort(event.target.value)} aria-label={t('Urutkan')}>
              <option value="recent">{t('Terbaru')}</option>
              <option value="oldest">{t('Terlama')}</option>
              <option value="ticker">{t('Ticker A–Z')}</option>
            </select>
          </label>
        </div>}
      </header>
      {count > 0 && <p className="journal-help" role="status">
        {t('{0} dari {1} posisi ditampilkan', visible.length, trades.length)}{' · '}{t('Statistik memakai semua posisi.')}
      </p>}
      {children}
      <JournalPositions {...positionProps} trades={visible} closed filtered={count > 0} />
      {showFilters && <HistoryFilterDialog initial={filters} setups={setups} onClose={() => setShowFilters(false)}
        onApply={(next) => { setFilters(next); setShowFilters(false); }} />}
    </section>
  );
}
