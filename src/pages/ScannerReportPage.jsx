import { Fragment, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import TableScroll from '../components/TableScroll.jsx';
import WorkspaceIcon from '../components/WorkspaceIcon.jsx';
import { formatDate, formatDateCompact, formatPct, formatPrice } from '../format.js';
import { getLocale, localizedDateFormat, localizedNumberFormat } from '../i18n.js';
import { dailyScannerRegion } from '../scannerDaily.js';
import { findReportStocks, getScanSignal, summarizeScannerReport } from '../scannerReportView.js';
import useTranslation from '../useTranslation.js';

const integer = localizedNumberFormat({ maximumFractionDigits: 0 });
const decimal = localizedNumberFormat({ maximumFractionDigits: 2 });
const percent = localizedNumberFormat({ style: 'percent', maximumFractionDigits: 1 });
const reportTime = localizedDateFormat({ timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const missing = '–';
const pageSize = 20;

const metrics = {
  close: { label: 'Harga penutupan', price: true },
  changePct: { label: 'Perubahan', format: formatPct },
  volumeRatio: { label: 'Rasio volume', format: (value) => `${decimal.format(value)}×` },
  support: { label: 'Support', price: true },
  resistance: { label: 'Resistance', price: true },
  insideRatio: { label: 'Rasio dalam rentang', format: (value) => percent.format(value) },
  duration: { label: 'Durasi (sesi)' },
  retracementLevel: { label: 'Level retracement', price: true },
  retracementRatio: { label: 'Rasio retracement', format: (value) => percent.format(value) },
  patternBottom: { label: 'Batas bawah pola', price: true },
  patternTop: { label: 'Batas atas pola', price: true },
};
const modeMetrics = {
  scan: ['changePct', 'volumeRatio', 'resistance'],
  'consolidation-daily': ['insideRatio', 'support', 'resistance'],
  'falling-wedge': ['volumeRatio', 'patternTop', 'patternBottom'],
  'hh-hl-daily': ['retracementLevel', 'retracementRatio'],
};
const scanStatuses = {
  done: { label: 'Selesai', tone: 'positive' },
  partial: { label: 'Data sebagian', tone: 'warning' },
  failed: { label: 'Scan gagal', tone: 'error' },
};
const initialView = { mode: '', query: '', market: '', signal: '', sort: 'original', page: 1, expanded: null };

function valueFor(row, key) {
  const value = row[key];
  const metric = metrics[key];
  if (!Number.isFinite(value)) return missing;
  if (metric.price) return row.currency ? formatPrice(value, row.currency) : decimal.format(value);
  return metric.format ? metric.format(value) : decimal.format(value);
}

function ScanStatus({ status, t }) {
  const indicator = scanStatuses[status];
  if (!indicator) return null;
  return <span className="scanner-status" data-tone={indicator.tone}>{t(indicator.label)}</span>;
}

function ReportMetrics({ report, summary, t }) {
  const date = Number.isFinite(report.createdAt) ? new Date(report.createdAt) : null;
  const time = date && Number.isFinite(date.getTime()) ? date : null;
  return (
    <dl className="scanner-report-metrics" aria-label={t('Statistik laporan')}>
      {summary.scanned != null && (
        <div>
          <dt>{t(summary.sharedScope ? 'Saham dipindai per mode' : 'Pemeriksaan lintas mode')}</dt>
          <dd>{integer.format(summary.scanned)}</dd>
        </div>
      )}
      {summary.matches != null && (
        <div>
          <dt>{t(summary.uniqueMatches ? 'Saham terjaring' : 'Temuan lintas mode')}</dt>
          <dd>{integer.format(summary.matches)}</dd>
        </div>
      )}
      {summary.modes > 0 && <div><dt>{t('Mode selesai')}</dt><dd>{summary.completed}<span> / {summary.modes}</span></dd></div>}
      {time && <div><dt>{t('Waktu laporan')}</dt><dd><time dateTime={time.toISOString()}>{reportTime.format(time)} <span>WIB</span></time></dd></div>}
    </dl>
  );
}

function savedReportView(key) {
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) || 'null');
    if (saved && typeof saved.query === 'string') return { ...initialView, ...saved };
  } catch {
    // Browsers may restrict session storage.
  }
  return initialView;
}

function ReportTabs({ scans, active, id, t, onChange }) {
  const tabList = useRef(null);
  useLayoutEffect(() => {
    const list = tabList.current;
    const tab = list.querySelector('[aria-selected="true"]');
    if (!tab) return;
    const selected = tab.getBoundingClientRect();
    const visible = list.getBoundingClientRect();
    if (selected.left < visible.left) list.scrollLeft += selected.left - visible.left;
    else if (selected.right > visible.right) list.scrollLeft += selected.right - visible.right;
  }, [active]);

  function handleKeys(event, index) {
    let next = index;
    if (event.key === 'ArrowRight') next = (index + 1) % scans.length;
    else if (event.key === 'ArrowLeft') next = (index + scans.length - 1) % scans.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = scans.length - 1;
    else return;

    event.preventDefault();
    onChange(scans[next].mode);
    event.currentTarget.parentElement.children[next].focus();
  }

  return (
    <div ref={tabList} className="scanner-report-tabs" role="tablist" aria-label={t('Mode Scanner')}>
      {scans.map(({ mode, label, total }, index) => (
        <button key={mode} id={`${id}-${mode}`} type="button" role="tab" aria-controls={`${id}-results`}
          aria-selected={mode === active} tabIndex={mode === active ? 0 : -1}
          onClick={() => onChange(mode)} onKeyDown={(event) => handleKeys(event, index)}>
          {t(label)}
          {Number.isSafeInteger(total) && <span className="scanner-tab-count" aria-label={t('{0} temuan', integer.format(total))}>{integer.format(total)}</span>}
        </button>
      ))}
    </div>
  );
}

function ResultDetails({ row, columns, t }) {
  const values = Object.keys(metrics).filter((key) => !columns.includes(key) && Number.isFinite(row[key]));
  const details = [
    ...(row.universe ? [{ label: 'Bursa', value: t(row.universe) }] : []),
    ...(!getScanSignal(row) && row.method ? [{ label: 'Metode', value: row.method }] : []),
    ...(row.breakoutDate ? [{ label: 'Tanggal breakout', value: formatDate(row.breakoutDate) }] : []),
    ...(row.confirmationDate ? [{ label: 'Tanggal konfirmasi', value: formatDate(row.confirmationDate) }] : []),
    ...values.map((key) => ({ label: metrics[key].label, value: valueFor(row, key) })),
  ];
  return (
    <div className="scanner-result-detail">
      {details.length > 0 && <dl>{details.map(({ label, value }) => (
        <div key={label}><dt>{t(label)}</dt><dd>{value}</dd></div>
      ))}</dl>}
      <Link className="journal-secondary-button" to={`/stock/${encodeURIComponent(row.symbol)}`}>
        {t('Buka detail saham')}<WorkspaceIcon name="arrow" size={15} />
      </Link>
    </div>
  );
}

function ReportRows({ rows, columns, hasSignal, hasDate, expanded, onExpand, id, t }) {
  const span = 2 + columns.length + Number(hasSignal) + Number(hasDate);
  return (
    <TableScroll className="research-table-scroll scanner-table-scroll" label="Tabel hasil Scanner" focusable>
      <table className="research-table scanner-report-table">
        <thead><tr>
          <th scope="col">{t('Saham')}</th>
          {columns.map((key) => <th scope="col" className="num" key={key}>{t(metrics[key].label)}</th>)}
          {hasSignal && <th scope="col">{t('Sinyal')}</th>}
          {hasDate && <th scope="col">{t('Tanggal sesi')}</th>}
          <th scope="col" className="scanner-table-actions">{t('Detail')}</th>
        </tr></thead>
        <tbody>{rows.map(({ row, index }) => {
          const open = expanded === index;
          const detailId = `${id}-stock-${index}`;
          const signal = getScanSignal(row);
          const direction = signal.toLowerCase();
          const tone = ['golden cross', 'bullish', 'up'].includes(direction) ? 'positive'
            : ['death cross', 'bearish', 'down'].includes(direction) ? 'error' : 'neutral';
          return (
            <Fragment key={index}>
              <tr className="scanner-stock-row" data-open={open}>
                <th scope="row" className="research-instrument">
                  <Link className="research-ticker" to={`/stock/${encodeURIComponent(row.symbol)}`}>{row.symbol}</Link>
                  <span className="scanner-company">{row.name && row.name !== row.symbol ? row.name : t('Nama emiten belum tersedia')}</span>
                </th>
                {columns.map((key) => <td key={key} className={key === 'changePct' && row[key] ? `num trend--${row[key] > 0 ? 'up' : 'down'}` : 'num'}>
                  {valueFor(row, key)}
                </td>)}
                {hasSignal && <td>{signal ? <>
                  <span className="scanner-row-signal" data-tone={tone}>{t(signal)}</span>
                  {row.method && <span className="scanner-signal-method">{row.method}</span>}
                </> : missing}</td>}
                {hasDate && <td className="scanner-session-cell">{row.date ? <time dateTime={row.date}>{formatDateCompact(row.date)}</time> : missing}</td>}
                <td className="scanner-table-actions">
                  <button type="button" className="whatsapp-icon-button scanner-row-details" aria-expanded={open} aria-controls={open ? detailId : undefined}
                    aria-label={t(open ? 'Tutup detail {0}' : 'Lihat detail {0}', row.symbol)} onClick={() => onExpand(open ? null : index)}>
                    <WorkspaceIcon name="chevron" size={17} />
                  </button>
                </td>
              </tr>
              {open && <tr id={detailId} className="scanner-stock-detail-row"><td colSpan={span}>
                <ResultDetails row={row} columns={columns} t={t} />
              </td></tr>}
            </Fragment>
          );
        })}</tbody>
      </table>
    </TableScroll>
  );
}

function ReportResults({ scans, reportDate, t }) {
  const id = useId();
  const panel = useRef(null);
  const viewKey = `cek-saham:scanner-report:${reportDate}`;
  const [view, setView] = useState(() => savedReportView(viewKey));
  useEffect(() => {
    try { sessionStorage.setItem(viewKey, JSON.stringify(view)); } catch {}
  }, [viewKey, view]);

  const scan = scans.find(({ mode }) => mode === view.mode) ?? scans[0];
  const rows = scan.rows ?? [];
  const possibleColumns = ['close', ...(modeMetrics[scan.mode] ?? []), 'volumeRatio'];
  const columns = [...new Set(possibleColumns)].filter((key) => rows.some((row) => Number.isFinite(row[key]))).slice(0, 4);
  const hasSignal = rows.some((row) => getScanSignal(row));
  const hasDate = rows.some(({ date }) => date);
  const markets = [...new Set(rows.map(({ universe }) => universe).filter(Boolean))].sort();
  const signals = [...new Set(rows.map(getScanSignal).filter(Boolean))].sort();
  const market = markets.includes(view.market) ? view.market : '';
  const signal = signals.includes(view.signal) ? view.signal : '';
  const priceScope = market ? rows.filter(({ universe }) => universe === market) : rows;
  const currency = priceScope[0]?.currency;
  const comparablePrices = typeof currency === 'string' && priceScope.every((row) => row.currency === currency);
  const sortOptions = [
    { key: 'original', label: 'Urutan laporan' },
    { key: 'ticker', label: 'Ticker A-Z' },
    ...(hasDate ? [{ key: 'date', label: 'Sesi terbaru' }] : []),
    ...columns.filter((key) => !metrics[key].price || comparablePrices)
      .map((key) => ({ key, label: metrics[key].label, highest: true })),
  ];
  const sort = sortOptions.some(({ key }) => key === view.sort) ? view.sort : 'original';
  const results = findReportStocks(rows, { query: view.query, market, signal, sort }, getLocale());
  const pages = Math.max(1, Math.ceil(results.length / pageSize));
  const page = Number.isSafeInteger(view.page) ? Math.max(1, Math.min(view.page, pages)) : 1;
  useLayoutEffect(() => {
    const tableViewport = panel.current.querySelector('.scanner-table-scroll');
    if (tableViewport) tableViewport.scrollTop = 0;
  }, [scan.mode, view.query, market, signal, sort, page]);
  const first = (page - 1) * pageSize;
  const visibleRows = results.slice(first, first + pageSize);
  const filtersActive = view.query.trim() || market || signal;
  const setFilters = (values) => setView((current) => ({ ...current, ...values, page: 1, expanded: null }));
  const resetFilters = () => setFilters({ query: '', market: '', signal: '', sort: 'original' });
  const setPage = (next) => setView((current) => ({ ...current, page: next, expanded: null }));

  return (
    <section className="journal-section scanner-results" aria-label={t('Hasil Scanner')}>
      <ReportTabs scans={scans} active={scan.mode} id={id} t={t}
        onChange={(mode) => { if (mode !== scan.mode) setFilters({ mode, market: '', signal: '', sort: 'original' }); }} />
      <div ref={panel} className="scanner-results-panel" id={`${id}-results`} role="tabpanel" aria-labelledby={`${id}-${scan.mode}`}>
        <div className="scanner-mode-meta">
          <ScanStatus status={scan.status} t={t} />
          {Number.isSafeInteger(scan.checked) && Number.isSafeInteger(scan.failed) && (
            <span>{t('{0} diperiksa, {1} gagal dimuat', integer.format(scan.checked), integer.format(scan.failed))}</span>
          )}
          {scan.sessions?.length > 0 && (
            <span title={scan.sessions.map(formatDate).join(', ')}>
              {t('Sesi {0}', scan.sessions.length === 1 ? formatDateCompact(scan.sessions[0])
                : `${formatDateCompact(scan.sessions[0])} – ${formatDateCompact(scan.sessions.at(-1))}`)}
            </span>
          )}
        </div>
        {rows.length > 0 ? (
          <>
            <div className="scanner-report-filters">
              <label className="scanner-search">
                <span>{t('Cari saham')}</span>
                <span className="scanner-search-control">
                  <WorkspaceIcon name="search" size={17} />
                  <input type="search" maxLength={120} value={view.query} placeholder={t('Ticker atau nama emiten')}
                    onChange={(event) => setFilters({ query: event.target.value })} />
                </span>
              </label>
              {markets.length > 1 && <label><span>{t('Bursa')}</span>
                <select value={market} onChange={(event) => setFilters({ market: event.target.value })}>
                  <option value="">{t('Semua bursa')}</option>
                  {markets.map((value) => <option value={value} key={value}>{t(value)}</option>)}
                </select>
              </label>}
              {signals.length > 1 && <label><span>{t('Sinyal')}</span>
                <select value={signal} onChange={(event) => setFilters({ signal: event.target.value })}>
                  <option value="">{t('Semua sinyal')}</option>
                  {signals.map((value) => <option value={value} key={value}>{t(value)}</option>)}
                </select>
              </label>}
              <label><span>{t('Urutkan menurut')}</span>
                <select value={sort} onChange={(event) => setFilters({ sort: event.target.value })}>
                  {sortOptions.map(({ key, label, highest }) => <option value={key} key={key}>
                    {highest ? t('{0} tertinggi', t(label)) : t(label)}
                  </option>)}
                </select>
              </label>
            </div>
            {scan.total > rows.length && <p className="whatsapp-note">
              {t('{0} dari {1} temuan tersedia di laporan ini.', integer.format(rows.length), integer.format(scan.total))}
            </p>}
            {results.length ? (
              <>
                <ReportRows rows={visibleRows} columns={columns} hasSignal={hasSignal} hasDate={hasDate} id={id} t={t}
                  expanded={view.expanded} onExpand={(expanded) => setView((current) => ({ ...current, expanded }))} />
                <div className="scanner-pagination">
                  <p className="whatsapp-note" aria-live="polite">
                    {t('{0}–{1} dari {2} baris', integer.format(first + 1), integer.format(first + visibleRows.length), integer.format(results.length))}
                  </p>
                  <div className="whatsapp-actions">
                    {filtersActive && <button type="button" className="text-button" onClick={resetFilters}>{t('Hapus filter')}</button>}
                    {pages > 1 && <>
                      <button type="button" className="whatsapp-icon-button" aria-label={t('Halaman sebelumnya')} onClick={() => setPage(page - 1)} disabled={page === 1}>
                        <WorkspaceIcon name="arrow-left" size={17} />
                      </button>
                      <span className="scanner-page-number">{integer.format(page)} / {integer.format(pages)}</span>
                      <button type="button" className="whatsapp-icon-button" aria-label={t('Halaman berikutnya')} onClick={() => setPage(page + 1)} disabled={page === pages}>
                        <WorkspaceIcon name="arrow" size={17} />
                      </button>
                    </>}
                  </div>
                </div>
              </>
            ) : <div className="scanner-empty">
              <p>{t('Tidak ada saham yang sesuai dengan pencarian.')}</p>
              <button type="button" className="journal-secondary-button" onClick={resetFilters}>{t('Hapus filter')}</button>
            </div>}
          </>
        ) : <div className="scanner-empty">
          <p>{t(scan.status === 'failed' ? 'Data harga untuk mode ini belum tersedia.'
            : scan.total > 0 ? 'Rincian saham untuk mode ini belum tersedia.' : 'Mode ini selesai tanpa temuan.')}</p>
        </div>}
      </div>
    </section>
  );
}

export default function ScannerReportPage({ date, request }) {
  const { t } = useTranslation();
  const [state, setState] = useState({ date, loading: true, report: null, error: '' });
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setState({ date, loading: true, report: null, error: '' });
    request('GET', { date, signal: controller.signal })
      .then(({ report }) => { if (!controller.signal.aborted) setState({ date, loading: false, report, error: '' }); })
      .catch((reason) => { if (!controller.signal.aborted) setState({ date, loading: false, report: null, error: reason.message }); });
    return () => controller.abort();
  }, [date, request, reload]);

  const loading = state.loading || state.date !== date;
  const report = loading ? null : state.report;
  const summary = report && summarizeScannerReport(report);

  return (
    <div className="research-workspace scanner-report-workspace">
      <header className="page-heading journal-page-header scanner-page-heading">
        <div>
          <h1>{t(date === 'latest' ? 'Laporan Scanner terbaru' : 'Laporan Scanner')}</h1>
          {report && <div className="scanner-report-meta">
            <time dateTime={report.date}>{formatDate(report.date)}</time>
            {report.region === dailyScannerRegion && <span>{t('Semua bursa saham · Laporan harian')}</span>}
            {summary.modes > 0 && <ScanStatus status={summary.status} t={t} />}
          </div>}
        </div>
        <div className="whatsapp-actions scanner-report-links">
          <Link className="journal-secondary-button scanner-back" to="/rekomendasi">
            <WorkspaceIcon name="arrow-left" size={17} />{t('Kembali ke Scanner')}
          </Link>
          <Link className="text-button" to="/whatsapp">{t('Kembali ke pengaturan')}</Link>
        </div>
      </header>
      {loading ? (
        <div className="journal-section scanner-placeholder scanner-report-placeholder" role="status">
          <span className="scanner-visually-hidden">{t('Memuat laporan Scanner…')}</span>
          <div className="scanner-skeleton-metrics" aria-hidden="true">
            <span className="scanner-skeleton" /><span className="scanner-skeleton" /><span className="scanner-skeleton" /><span className="scanner-skeleton" />
          </div>
          <span className="scanner-skeleton scanner-skeleton--title" aria-hidden="true" />
          <div className="scanner-skeleton-rows" aria-hidden="true">
            <span className="scanner-skeleton" /><span className="scanner-skeleton" /><span className="scanner-skeleton" /><span className="scanner-skeleton" />
          </div>
        </div>
      ) : !report ? (
        <div className="journal-section scanner-empty">
          <p role={state.error ? 'alert' : 'status'}>{t(state.error || 'Laporan Scanner belum tersedia.')}</p>
          <button type="button" className="journal-secondary-button" onClick={() => setReload((attempt) => attempt + 1)}>
            <WorkspaceIcon name="refresh" size={16} />{t('Coba lagi')}
          </button>
        </div>
      ) : (
        <>
          <ReportMetrics report={report} summary={summary} t={t} />
          {report.summary && <details className="journal-section scanner-report-summary">
            <summary><WorkspaceIcon name="message" size={17} />{t('Ringkasan Myoui')}<WorkspaceIcon name="chevron" size={16} /></summary>
            <p>{report.summary}</p>
          </details>}
          {report.scans?.length > 0 && <ReportResults key={report.date} scans={report.scans} reportDate={report.date} t={t} />}
        </>
      )}
    </div>
  );
}
