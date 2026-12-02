import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { getLocale } from '../i18n.js';
import useTranslation from '../useTranslation.js';
import { watchlistCategories } from '../watchlist.js';
import WorkspaceIcon from './WorkspaceIcon.jsx';

const filterLabels = {
  stars: '5 bintang',
  stage: 'Stage 2 ≥ 7/8',
  volume: 'Lolos ambang volume',
  ...watchlistCategories,
};
const sortLabels = {
  rating: 'Bintang tertinggi',
  stage: 'Skor Stage 2 tertinggi',
  symbol: 'Ticker A–Z',
  volume: 'Volume tertinggi',
  status: 'Status harga pantauan',
};
const filterGroups = [
  ['Bintang', ['stars']],
  ['Stage 2', ['stage']],
  ['Volume', ['volume']],
  ['Pola teknikal', ['consolidation', 'falling-wedge', 'golden-cross', 'death-cross', 'hh-hl']],
  ['Kuantitatif', ['quantitative']],
];

function toggleFlag(flags, flag) {
  return flags.includes(flag) ? flags.filter((value) => value !== flag) : [...flags, flag];
}

function StatusSelect({ status, statusLabels, onChange }) {
  const { t } = useTranslation();
  return (
    <label>{t('Status')}
      <select value={status} onChange={(event) => onChange(event.target.value)}>
        <option value="all">{t('Semua status')}</option>
        {Object.entries(statusLabels).map(([key, label]) => <option value={key} key={key}>{t(label)}</option>)}
      </select>
    </label>
  );
}

function FilterSheet({ flags, status, statusLabels, onApply, onClose }) {
  const { t } = useTranslation();
  const titleId = useId();
  const dialog = useRef(null);
  const [draftFlags, setDraftFlags] = useState(flags);
  const [draftStatus, setDraftStatus] = useState(status);

  useLayoutEffect(() => {
    const sheet = dialog.current;
    sheet.showModal();
    return () => {
      if (sheet.open) sheet.close();
    };
  }, []);

  return (
    <dialog ref={dialog} className="watchlist-filter-sheet" aria-labelledby={titleId} onClose={(event) => {
      if (!event.currentTarget.open) onClose();
    }}
      onClick={(event) => {
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}>
      <form onSubmit={(event) => {
        event.preventDefault();
        onApply(draftFlags, draftStatus);
        dialog.current.close();
      }}>
        <header className="watchlist-sheet-header">
          <h2 id={titleId}>{t('Filter saham')}</h2>
          <button type="button" className="watchlist-sheet-close" aria-label={t('Tutup')}
            onClick={() => dialog.current.close()}><WorkspaceIcon name="close" size={20} /></button>
        </header>
        <div className="watchlist-sheet-options">
          {filterGroups.map(([label, group]) => (
            <fieldset key={label}>
              <legend>{t(label)}</legend>
              <div className="watchlist-filter-options">
                {group.map((flag) => (
                  <button key={flag} type="button" aria-pressed={draftFlags.includes(flag)}
                    onClick={() => setDraftFlags((current) => toggleFlag(current, flag))}>{t(filterLabels[flag])}</button>
                ))}
              </div>
            </fieldset>
          ))}
          <div className="watchlist-selects">
            <StatusSelect status={draftStatus} statusLabels={statusLabels} onChange={setDraftStatus} />
          </div>
        </div>
        <footer className="watchlist-sheet-actions">
          <button type="button" className="research-watch" onClick={() => {
            setDraftFlags([]);
            setDraftStatus('all');
          }}>{t('Reset filter')}</button>
          <button type="submit" className="scan-button">{t('Terapkan filter')}</button>
        </footer>
      </form>
    </dialog>
  );
}

export default function WatchlistFilters({ mobile, flags, status, statusLabels, sortBy, onFilter, onSort, shown, total, pending }) {
  const { t } = useTranslation();
  const [sheetOpen, setSheetOpen] = useState(false);
  const allButton = useRef(null);
  const filterCount = flags.length + Number(status !== 'all');
  const clearFilters = () => onFilter([], 'all');

  useEffect(() => {
    if (!mobile) setSheetOpen(false);
  }, [mobile]);

  const chips = (
    <div className="watchlist-filter-options" role="group" aria-label={t('Filter pantauan')}>
      <button ref={allButton} type="button" aria-pressed={filterCount === 0} onClick={clearFilters}>{t('Semua saham')}</button>
      {Object.entries(filterLabels).map(([flag, label]) => (
        <button key={flag} type="button" aria-pressed={flags.includes(flag)}
          onClick={() => onFilter(toggleFlag(flags, flag), status)}>{t(label)}</button>
      ))}
    </div>
  );
  const sortSelect = (
    <select value={sortBy} aria-label={t('Urutkan')} onChange={(event) => onSort(event.target.value)}>
      {Object.entries(sortLabels).map(([key, label]) => <option value={key} key={key}>{t(label)}</option>)}
    </select>
  );
  const counter = (
    <p role="status">{t('{0} dari {1} saham ditampilkan', shown.toLocaleString(getLocale()), total.toLocaleString(getLocale()))}
      {pending && ' · ' + t('Filter masih menunggu data.')}</p>
  );

  if (mobile) {
    return (
      <div className="watchlist-mobile-filters">
        <div className="watchlist-quick-filters">{chips}</div>
        <div className="watchlist-mobile-controls">
          <button type="button" className="research-watch" aria-haspopup="dialog" onClick={() => setSheetOpen(true)}>
            <WorkspaceIcon name="filter" size={17} /> {t('Filter')}
            {filterCount > 0 && <span className="watchlist-filter-count">{filterCount}</span>}
          </button>
          <label className="research-watch watchlist-mobile-sort">
            <WorkspaceIcon name="sort" size={17} /> {t('Urutkan')} <WorkspaceIcon name="chevron" size={14} />
            {sortSelect}
          </label>
        </div>
        <div className="watchlist-filter-summary">{counter}</div>
        {sheetOpen && <FilterSheet flags={flags} status={status} statusLabels={statusLabels} onApply={onFilter}
          onClose={() => setSheetOpen(false)} />}
      </div>
    );
  }

  return (
    <div className="watchlist-filters">
      {chips}
      <div className="watchlist-selects">
        <StatusSelect status={status} statusLabels={statusLabels} onChange={(value) => onFilter(flags, value)} />
        <label>{t('Urutkan')}{sortSelect}</label>
      </div>
      <div className="watchlist-filter-summary">
        {counter}
        {filterCount > 0 && <button type="button" className="text-button" onClick={() => {
          clearFilters();
          allButton.current?.focus({ preventScroll: true });
        }}>{t('Reset filter')}</button>}
      </div>
    </div>
  );
}
