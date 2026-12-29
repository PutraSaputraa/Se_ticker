import { Fragment, useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import useTranslation from '../useTranslation.js';
import { localizedDateFormat, localizedNumberFormat } from '../i18n.js';
import { myouiMoney } from '../myouiFormat.js';
import { scannerDay } from '../scannerDaily.js';
import WorkspaceIcon from './WorkspaceIcon.jsx';

const suggestions = [
  'Apa yang menarik di watchlist-ku?', 'Ringkas portofolioku', 'Bandingkan BBCA dan BMRI', 'Kasih aku briefing hari ini',
];
const ruleLabels = { pass: 'Lolos', fail: 'Gagal', missing: 'Belum tersedia' };
const statusLabels = { breakout: 'Breakout', near: 'Mendekati', none: 'Menunggu', unavailable: 'Belum tersedia' };
const decimal = localizedNumberFormat({ maximumFractionDigits: 2 });
const quoteDate = localizedDateFormat({ dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' });
const sessionPattern = /^[A-Za-z0-9_-]{8,80}$/;

function newSession(uid) {
  const id = crypto.randomUUID();
  try { sessionStorage.setItem('seticker:myoui:' + uid, id); } catch { /* The current panel can still chat. */ }
  return id;
}

function sessionFor(uid) {
  try {
    const id = sessionStorage.getItem('seticker:myoui:' + uid);
    if (sessionPattern.test(id ?? '')) return id;
  } catch { /* Use an in-memory session. */ }
  return newSession(uid);
}

function CompanyLink({ stock }) {
  return <Link to={'/stock/' + encodeURIComponent(stock.symbol)}>
    {stock.symbol}{stock.name && stock.name !== stock.symbol ? ' · ' + stock.name : ''}
  </Link>;
}

function Rules({ current, t, localeLanguage }) {
  if (!current) return <span className="whatsapp-note">{t('Stage 2 belum tersedia')}</span>;
  const labels = localeLanguage === 'en' ? [
    'Price above MA150 & MA200', 'MA150 above MA200', 'MA200 rising over 20 sessions',
    'MA50 above MA150 & MA200', 'Price above MA50', 'At least 30% above the 52-week low',
    'Within 25% of the 52-week high', 'RS Rating ≥70',
  ] : null;
  return (
    <details className="assistant-rules">
      <summary>{current.passed}/8 {t('lolos')} · {current.failed} {t('gagal')} · {current.missing} {t('belum tersedia')}</summary>
      <ul>{current.rules.map(({ label, status }, index) => <li key={label}><span>{labels?.[index] ?? t(label)}</span>
        <span className={'assistant-rule assistant-rule--' + status}>{t(ruleLabels[status])}</span></li>)}</ul>
    </details>
  );
}

function StockCards({ context, t, localeLanguage, messageLanguage }) {
  const { stocks, view } = context;
  if (!stocks?.length) return null;
  const price = (stock) => myouiMoney(stock.quote?.price ?? stock.reference?.close, stock.quote?.currency ?? stock.currency, messageLanguage);
  if (view === 'comparison') return (
    <div className="assistant-table-wrap" role="region" aria-label={t('Perbandingan saham')} tabIndex={0}>
      <table className="assistant-table">
        <thead><tr><th scope="col">{t('Saham')}</th><th scope="col">Stage 2</th><th scope="col">RS Rating</th><th scope="col">{t('Harga terbaru')}</th><th scope="col">{t('Tanggal sesi')}</th></tr></thead>
        <tbody>{stocks.map((stock) => <tr key={stock.symbol}>
          <th scope="row"><CompanyLink stock={stock} /></th>
          <td><Rules current={stock.current} t={t} localeLanguage={localeLanguage} /></td>
          <td>{stock.current?.rsRating ?? t('Belum tersedia')}</td>
          <td>{price(stock)}</td>
          <td>{stock.current?.date ?? '–'}</td>
        </tr>)}</tbody>
      </table>
    </div>
  );
  return <div className="assistant-stock-grid">{stocks.map((stock) => (
    <section className="assistant-stock-card" key={stock.symbol}>
      <h4><CompanyLink stock={stock} /></h4>
      <div className="assistant-stock-meta"><strong>{price(stock)}</strong>
        {stock.watch && <span className={'assistant-status assistant-status--' + stock.watch.status}>{t(statusLabels[stock.watch.status])}</span>}</div>
      {(stock.quote?.date || stock.reference?.date) && <p className="whatsapp-note">{stock.quote?.date ?? stock.reference.date}</p>}
      <Rules current={stock.current} t={t} localeLanguage={localeLanguage} />
    </section>
  ))}</div>;
}

function PortfolioView({ portfolio, t, messageLanguage }) {
  const priced = portfolio?.rows?.filter(({ pnlUsd }) => Number.isFinite(pnlUsd)) ?? [];
  if (!priced.length) return null;
  const peak = Math.max(1, ...priced.map(({ pnlUsd }) => Math.abs(pnlUsd)));
  return <section className="assistant-portfolio" aria-label={t('Ringkasan portofolio')}>
    {portfolio.asOf && <p className="whatsapp-note">{t('Kuotasi terakhir')} {quoteDate.format(portfolio.asOf * 1000)} WIB</p>}
    <figure className="assistant-performance">
      <figcaption>{t('PnL berjalan per posisi')}</figcaption>
      {priced.map((row, index) => <div key={row.id ?? row.symbol + '-' + index} className="assistant-performance-item">
        <CompanyLink stock={row} />
        <span className="assistant-chart-bar" aria-hidden="true"><i className={row.pnlUsd < 0 ? 'assistant-chart-loss' : ''}
          style={{ width: String(100 * Math.abs(row.pnlUsd) / peak) + '%' }} /></span>
        <span>{myouiMoney(row.pnlUsd, 'USD', messageLanguage)}{row.pnlPct != null && ' (' + decimal.format(row.pnlPct) + '%)'}</span>
      </div>)}
    </figure>
  </section>;
}

function MessageMarkdown({ markdown }) {
  // Myoui emits headings, bullets and italic callouts. React renders the text without HTML.
  return <div className="assistant-answer">{markdown.split(/\n{2,}/).map((block, index) => {
    const lines = block.split('\n');
    const header = /^(#{2,3}) (.+)$/.exec(lines[0]);
    const bullets = lines.slice(header ? 1 : 0);
    return <Fragment key={index}>
      {header && (header[1].length === 2 ? <h3>{header[2]}</h3> : <h4>{header[2]}</h4>)}
      {bullets.length > 0 && (bullets.every((line) => line.startsWith('- '))
        ? <ul>{bullets.map((line, i) => <li key={i}>{line.slice(2)}</li>)}</ul>
        : <p>{/^_.+_$/.test(block) ? <em>{block.slice(1, -1)}</em> : bullets.join('\n')}</p>)}
    </Fragment>;
  })}</div>;
}

function MessageLinks({ context }) {
  const links = [...(context.links ?? []), ...(context.sources ?? [])];
  if (!links.length) return null;
  return <ul className="assistant-sources">{links.slice(0, 7).map(({ url, label, title }) => (
    <li key={url}>{url.startsWith(location.origin + '/')
      ? <Link to={url.slice(location.origin.length)}>{label || title || url}</Link>
      : <a href={url} rel="noopener noreferrer" target="_blank">{label || title || url}</a>}</li>
  ))}</ul>;
}

export default function StockAssistantPanel({ ask, uid }) {
  const { t, language } = useTranslation();
  const heading = useId();
  const input = useRef(null);
  const log = useRef(null);
  const active = useRef(null);
  const conversationDay = useRef(scannerDay());
  const [session] = useState(() => sessionFor(uid));
  const [question, setQuestion] = useState('');
  const [turns, setTurns] = useState([]);
  const [pending, setPending] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let timer;
    function syncDay() {
      const now = Date.now();
      const day = scannerDay(now);
      if (day !== conversationDay.current) {
        conversationDay.current = day;
        setTurns([]);
        setNotice('');
        setError('');
      }
      const nextMidnight = Date.parse(day + 'T00:00:00+07:00') + 86_400_000;
      window.clearTimeout(timer);
      timer = window.setTimeout(syncDay, nextMidnight - now);
    }
    syncDay();
    document.addEventListener('visibilitychange', syncDay);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', syncDay);
    };
  }, []);

  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [turns, pending]);

  async function send(value) {
    const text = value.trim();
    const reset = text.toLowerCase() === '/reset';
    if (!text || (active.current && (!reset || active.current.reset))) return;
    const turn = { reset };
    active.current = turn;
    setPending(text);
    setError('');
    setNotice('');
    setQuestion('');
    try {
      const response = await ask({ question: text, session, language });
      if (active.current !== turn) return;
      const today = scannerDay();
      if (response.day && response.day !== today) {
        setError('Konteks percakapan sudah berganti. Kirim ulang pertanyaanmu.');
        setQuestion(text);
        return;
      }
      const sameDay = conversationDay.current === today;
      conversationDay.current = today;
      if (response.reset) {
        setTurns([]);
        setNotice(response.answer);
      } else {
        setTurns((current) => [...(sameDay ? current.slice(-19) : []), { question: text, response }]);
      }
    } catch (reason) {
      if (active.current === turn) {
        setError(reason.message);
        setQuestion(text);
      }
    } finally {
      if (active.current === turn) {
        active.current = null;
        setPending('');
      }
    }
  }

  function resetConversation() {
    void send('/reset');
    input.current?.focus();
  }

  const resetting = pending.toLowerCase() === '/reset';
  const canSend = question.trim() && (!pending || (!resetting && question.trim().toLowerCase() === '/reset'));
  const followUps = turns.at(-1)?.response.followUps ?? [];
  const choices = turns.length ? followUps : suggestions.map((suggestion) => t(suggestion));
  return <section className="research-panel whatsapp-panel assistant-panel" aria-labelledby={heading}>
    <header className="assistant-header">
      <div className="assistant-identity">
        <span className="assistant-avatar" aria-hidden="true"><WorkspaceIcon name="message" size={19} /></span>
        <div><h2 id={heading}>{t('Myoui Asisten Trading')}</h2>
          <p>{t('Analisis saham, Pantauan, dan aktivitas Jurnalmu.')}</p></div>
      </div>
      <button className="journal-secondary-button assistant-reset" type="button" disabled={resetting} onClick={resetConversation}>
        <WorkspaceIcon name="plus" size={16} />{t('Percakapan baru')}
      </button>
    </header>
    <div ref={log} className="assistant-log" role="log" aria-label={t('Percakapan Myoui')} aria-live="polite">
      {!turns.length && !pending && <p className="assistant-intro">{notice || t('Apa yang ingin kamu periksa hari ini?')}</p>}
      {turns.map(({ question: text, response }, index) => (
        <article className="assistant-turn" key={index}>
          <p className="assistant-question">{text}</p>
          <div className="assistant-reply" lang={response.language ?? language}>
            <MessageMarkdown markdown={response.markdown || response.answer} />
            {Boolean(response.context?.stocks?.length || response.context?.portfolio?.valuedPositions) &&
              <details className="assistant-detail">
                <summary>{t('Buka rincian data')}</summary>
                <PortfolioView portfolio={response.context.portfolio} t={t} messageLanguage={response.language ?? language} />
                <StockCards context={response.context} t={t} localeLanguage={language} messageLanguage={response.language ?? language} />
              </details>}
            <MessageLinks context={response.context ?? {}} />
          </div>
        </article>
      ))}
      {pending && <div className="assistant-turn">
        <p className="assistant-question">{pending}</p>
        <p className="assistant-reply assistant-pending">{t(resetting ? 'Myoui sedang mereset percakapan…' : 'Myoui sedang menyiapkan jawaban…')}</p>
      </div>}
    </div>
    <form className="assistant-compose" onSubmit={(event) => { event.preventDefault(); void send(question); }}>
      {choices.length > 0 && <div className="assistant-suggestions" aria-label={t('Saran pertanyaan')}>
        {choices.slice(0, 4).map((text) => <button key={text} type="button" className="assistant-suggestion"
          disabled={Boolean(pending)} onClick={() => void send(text)}>{text}</button>)}
      </div>}
      {error && <p className="account-message account-message--error" role="alert">{t(error)}</p>}
      <div className="assistant-field">
        <label className="visually-hidden" htmlFor={heading + '-question'}>{t('Pertanyaan untuk Myoui')}</label>
        <textarea id={heading + '-question'} ref={input} value={question} rows={2} maxLength={1200}
          placeholder={t('Tanya Myoui atau lanjutkan percakapan')}
          onChange={(event) => setQuestion(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              void send(question);
            }
          }} />
        <button className="check-button assistant-send" type="submit" disabled={!canSend}>{t('Kirim')}</button>
      </div>
    </form>
  </section>;
}
