import { useState } from 'react';
import { Link } from 'react-router-dom';
import useTranslation from '../useTranslation.js';
import { namedStock } from '../scannerDaily.js';

const suggestions = [
  'Apa yang menarik di watchlist-ku?', 'Ringkas portofolioku', 'Bandingkan BBCA dan BMRI', 'Apa arti Stage 2 Trend?',
];
const ruleLabels = { pass: 'Lolos', fail: 'Gagal', missing: 'Belum tersedia' };
const amount = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 });
const decimal = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 3 });

function CompanyLink({ stock }) {
  return <Link to={`/stock/${encodeURIComponent(stock.symbol)}`}>{namedStock(stock)}</Link>;
}

function Rules({ current, t }) {
  if (!current) return <span className="whatsapp-note">{t('Stage 2 belum tersedia')}</span>;
  return (
    <details className="assistant-rules">
      <summary>{current.passed}/8 {t('lolos')} · {current.failed} {t('gagal')} · {current.missing} {t('belum tersedia')}</summary>
      <ul>{current.rules.map(({ label, status }) => <li key={label}><span>{t(label)}</span>
        <span className={`assistant-rule assistant-rule--${status}`}>{t(ruleLabels[status])}</span></li>)}</ul>
    </details>
  );
}

function StockCards({ context, t }) {
  const { stocks, view } = context;
  if (!stocks.length) return null;
  if (view === 'comparison') return (
    <div className="assistant-table-wrap"><table className="assistant-table">
      <thead><tr><th>{t('Saham')}</th><th>Stage 2</th><th>RS Rating</th><th>{t('Harga terbaru')}</th><th>{t('Tanggal sesi')}</th></tr></thead>
      <tbody>{stocks.map((stock) => <tr key={stock.symbol}>
        <th scope="row"><CompanyLink stock={stock} /></th>
        <td><Rules current={stock.current} t={t} /></td>
        <td>{stock.current?.rsRating ?? t('Belum tersedia')}</td>
        <td>{stock.quote ? `${stock.quote.currency} ${decimal.format(stock.quote.price)}` : '–'}</td>
        <td>{stock.current?.date ?? '–'}</td>
      </tr>)}</tbody>
    </table></div>
  );
  return <div className="assistant-stock-grid">{stocks.map((stock) => (
    <article className="assistant-stock-card" key={stock.symbol}>
      <h3><CompanyLink stock={stock} /></h3>
      {stock.current && <p className="whatsapp-note">{stock.current.date}{Number.isFinite(stock.current.rsRating) && ` · RS ${stock.current.rsRating}`}</p>}
      {stock.quote && <p className="whatsapp-note">{stock.quote.currency} {decimal.format(stock.quote.price)} · {stock.quote.date}</p>}
      <Rules current={stock.current} t={t} />
    </article>
  ))}</div>;
}

function PortfolioView({ portfolio, t }) {
  if (!portfolio) return null;
  const money = (value) => Number.isFinite(value) ? amount.format(value) : '–';
  const priced = portfolio.rows.filter(({ pnlUsd }) => Number.isFinite(pnlUsd));
  const peak = Math.max(1, ...priced.map(({ pnlUsd }) => Math.abs(pnlUsd)));
  const breakdown = priced.slice(0, 12);
  return <section className="assistant-portfolio" aria-label={t('Ringkasan portofolio')}>
    <h3>{t('Ringkasan portofolio')}</h3>
    <p className="whatsapp-note">{t('{0} dari {1} posisi dinilai', portfolio.valuedPositions, portfolio.openPositions)}
      {portfolio.asOf ? ` · ${new Date(portfolio.asOf * 1000).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' })} WIB` : ''}</p>
    <dl className="assistant-kpis">
      <div><dt>{t('Modal posisi dinilai')}</dt><dd>{money(portfolio.costUsd)}</dd></div>
      <div><dt>{t('Estimasi nilai kini')}</dt><dd>{money(portfolio.valueUsd)}</dd></div>
      <div><dt>{t('PnL berjalan')}</dt><dd>{money(portfolio.pnlUsd)} {Number.isFinite(portfolio.returnPct) && `(${decimal.format(portfolio.returnPct)}%)`}</dd></div>
    </dl>
    {breakdown.length > 0 && <figure className="assistant-performance">
      <figcaption>{t('PnL berjalan per posisi')}</figcaption>
      {breakdown.map((row, index) => <div key={`${row.symbol}-${index}`} className="assistant-performance-item">
        <CompanyLink stock={row} />
        <span className="assistant-chart-bar" aria-hidden="true"><i className={row.pnlUsd < 0 ? 'assistant-chart-loss' : ''}
          style={{ width: `${100 * Math.abs(row.pnlUsd) / peak}%` }} /></span>
        <span>{money(row.pnlUsd)}</span>
      </div>)}
    </figure>}
  </section>;
}

export default function StockAssistantPanel({ ask }) {
  const { t } = useTranslation();
  const [question, setQuestion] = useState('');
  const [turns, setTurns] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event) {
    event.preventDefault();
    const text = question.trim();
    if (!text || busy) return;
    setBusy(true);
    setError('');
    try {
      const previous = turns.at(-1)?.response.context.stocks || [];
      const response = await ask({ question: text, focus: previous.slice(0, 6).map(({ symbol }) => symbol) });
      setTurns((current) => [...current.slice(-5), { question: text, response }]);
      setQuestion('');
    } catch (reason) {
      setError(reason.message);
    } finally {
      setBusy(false);
    }
  }

  return <section className="research-panel whatsapp-panel assistant-panel" aria-labelledby="myoui-assistant-title">
    <header className="whatsapp-panel-heading"><div>
      <h2 id="myoui-assistant-title">{t('Myoui Asisten Saham')}</h2>
      <p>{t('Tanya tentang saham, pantauan, portofolio Jurnal, atau hasil Scanner.')}</p>
    </div></header>
    {turns.map(({ question: text, response }, index) => <article className="assistant-turn" key={`${text}-${index}`}>
      <h3>{text}</h3>
      <p className="assistant-answer">{response.answer}</p>
      <PortfolioView portfolio={response.context.portfolio} t={t} />
      <StockCards context={response.context} t={t} />
      {response.context.watchlist?.length > 0 && <details className="assistant-watchlist">
        <summary>{t('Watchlist')} ({response.context.watchlist.length})</summary>
        <ul>{response.context.watchlist.map((stock) => <li key={stock.symbol}><CompanyLink stock={stock} /></li>)}</ul>
      </details>}
      {response.context.sources.length > 0 && <ul className="assistant-sources">{response.context.sources.map(({ url, title }) => (
        <li key={url}><a href={url} rel="noopener noreferrer" target="_blank">{title || url}</a></li>
      ))}</ul>}
    </article>)}
    <form className="assistant-compose" onSubmit={submit}>
      <label htmlFor="myoui-question">{t('Pertanyaan saham')}</label>
      <textarea id="myoui-question" value={question} rows={3} maxLength={1200} onChange={(event) => setQuestion(event.target.value)} />
      {error && <p className="account-message account-message--error" role="alert">{t(error)}</p>}
      <div className="whatsapp-actions">
        <button className="check-button" type="submit" disabled={busy || !question.trim()}>{t(busy ? 'Myoui sedang menyiapkan jawaban…' : 'Tanya Myoui')}</button>
        {!turns.length && <div className="assistant-suggestions">{suggestions.map((text) => (
          <button key={text} type="button" className="text-button" disabled={busy} onClick={() => setQuestion(t(text))}>{t(text)}</button>
        ))}</div>}
      </div>
    </form>
  </section>;
}
