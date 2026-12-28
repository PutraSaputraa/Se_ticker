import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import useTranslation from '../useTranslation.js';
import StockAssistantPanel from '../components/StockAssistantPanel.jsx';
import { namedStock } from '../scannerDaily.js';
import '../styles/scanner-whatsapp.css';

export default function ScannerWhatsAppPage({ user }) {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const reportDate = params.get('report');
  const [connection, setConnection] = useState(null);
  const [pairing, setPairing] = useState(null);
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  const request = useCallback(async (method = 'GET', { body, date, assistant } = {}) => {
    const headers = { authorization: `Bearer ${await user.getIdToken()}` };
    if (body) headers['content-type'] = 'application/json';
    const query = date ? `?${new URLSearchParams({ report: date })}` : assistant ? '?assistant=1' : '';
    const response = await fetch(`/.netlify/functions/scanner-whatsapp${query}`, {
      method, headers, body: body ? JSON.stringify(body) : undefined, cache: 'no-store',
    });
    const result = await response.json().catch(() => null);
    if (!response.ok || !result) throw new Error(result?.error || 'WhatsApp Scanner belum dapat dimuat.');
    return result;
  }, [user]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    request('GET', { date: reportDate })
      .then((data) => {
        if (!active) return;
        if (reportDate) setReport(data.report);
        else setConnection(data);
      })
      .catch((reason) => { if (active) setError(reason.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [reportDate, request]);

  useEffect(() => {
    if (!pairing || reportDate) return undefined;
    let active = true;
    let checking = false;
    const timer = window.setInterval(async () => {
      if (checking) return;
      checking = true;
      try {
        const data = await request();
        if (!active) return;
        setConnection(data);
        if (data.connected) {
          setPairing(null);
          setError('');
        } else if (Date.now() >= pairing.expiresAt) {
          setPairing(null);
          setError('Kode kedaluwarsa. Buat kode baru untuk melanjutkan.');
        }
      } catch {
        if (active && Date.now() >= pairing.expiresAt) {
          setPairing(null);
          setError('Kode kedaluwarsa. Buat kode baru untuk melanjutkan.');
        }
      } finally {
        checking = false;
      }
    }, 4_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [pairing, reportDate, request]);

  async function change(operation) {
    setBusy(true);
    setError('');
    try { await operation(); } catch (reason) { setError(reason.message); }
    finally { setBusy(false); }
  }

  const connected = connection?.connected;
  const destination = connection?.botPhone;
  const chatLink = destination ? `https://wa.me/${destination}${pairing ? `?text=${encodeURIComponent(pairing.code)}` : ''}` : null;

  return (
    <div className="research-workspace whatsapp-workspace">
      <section className="research-panel whatsapp-panel" aria-labelledby="whatsapp-title">
        <header className="whatsapp-panel-heading">
          <div>
            <h1 id="whatsapp-title">{t(reportDate ? 'Laporan Scanner' : 'Pengaturan')}</h1>
            <p>{t(reportDate ? 'Semua bursa saham, timeframe harian.' : 'Hubungkan nomor ke Myoui untuk menerima hasil scan dan bertanya lewat WhatsApp.')}</p>
          </div>
          <Link className="text-button" to={reportDate ? '/whatsapp' : '/rekomendasi'}>
            {t(reportDate ? 'Kembali ke pengaturan' : 'Kembali ke Scanner')}
          </Link>
        </header>
        {error && <p className="account-message account-message--error" role="alert">{t(error)}</p>}
        {loading ? <p role="status" className="whatsapp-note">{t('Memuat…')}</p> : reportDate ? (
          <ScannerReport report={report} t={t} />
        ) : connection && (
          <>
            <div className="whatsapp-section">
              <div>
                <h2>{t(connected ? 'WhatsApp terhubung' : 'Hubungkan WhatsApp')}</h2>
                <p className="whatsapp-note">{connected ? (connection.phone ? `+${connection.phone}` : t('Chat terverifikasi'))
                  : t('Buat kode dan kirim dari nomor WhatsApp yang ingin ditautkan. Kode berlaku 10 menit.')}</p>
              </div>
              {connected ? <button type="button" className="text-button" disabled={busy} onClick={() => {
                if (window.confirm(t('Putuskan WhatsApp dari akun SETicker ini?'))) {
                  void change(async () => { await request('DELETE'); setConnection(await request()); });
                }
              }}>{t('Putuskan WhatsApp')}</button> : pairing ? (
                <div className="whatsapp-pairing" role="status">
                  <strong className="whatsapp-code">{pairing.code}</strong>
                  <div className="whatsapp-actions">
                    {chatLink && <a className="check-button whatsapp-open" href={chatLink} target="_blank" rel="noopener noreferrer">{t('Buka chat Myoui')}</a>}
                    <button type="button" className="text-button" onClick={() => void change(async () => {
                      await navigator.clipboard.writeText(pairing.code);
                      setCopied(true);
                    })}>{t(copied ? 'Kode disalin' : 'Salin kode')}</button>
                  </div>
                  <p className="whatsapp-note">{t('Kirim kode sebagai satu pesan. Status terhubung akan muncul di sini.')}</p>
                </div>
              ) : <button type="button" className="check-button" disabled={busy || !connection.botOnline} onClick={() => void change(async () => {
                setCopied(false);
                setPairing(await request('POST'));
              })}>{t(busy ? 'Membuat kode…' : 'Buat kode pasangan')}</button>}
            </div>
            {!connection.botOnline && <p className="whatsapp-note" role="status">{t('Myoui sedang offline. Coba lagi nanti.')}</p>}
            {connected && <div className="whatsapp-section whatsapp-preferences">
              <div>
                <h2>{t('Ringkasan harian')}</h2>
                <p className="whatsapp-note">{t('Terima satu pesan setelah kelima mode Scanner selesai. Pemindaian mulai pukul 07.30 WIB.')}</p>
              </div>
              <label className="whatsapp-toggle">
                <input type="checkbox" checked={connection.daily} disabled={busy} onChange={(event) => {
                  const daily = event.target.checked;
                  void change(async () => {
                    const data = await request('PATCH', { body: { daily } });
                    setConnection((current) => ({ ...current, ...data }));
                  });
                }} />
                {t('Kirim ringkasan harian')}
              </label>
            </div>}
            {connected && <div className="whatsapp-section whatsapp-preferences">
              <div>
                <h2>{t('Pemberitahuan stop-loss')}</h2>
                <p className="whatsapp-note">{t('Myoui memantau level SL posisi saham yang terbuka di Jurnal dan mengirim pesan saat kuotasi mencapai levelnya.')}</p>
              </div>
              <label className="whatsapp-toggle">
                <input type="checkbox" checked={connection.stopLoss === true} disabled={busy} onChange={(event) => {
                  const stopLoss = event.target.checked;
                  void change(async () => {
                    const data = await request('PATCH', { body: { stopLoss } });
                    setConnection((current) => ({ ...current, ...data }));
                  });
                }} />
                {t('Kirim peringatan stop-loss')}
              </label>
            </div>}
            <div className="whatsapp-actions whatsapp-report-actions">
              <Link className="text-button" to="/whatsapp?report=latest">{t('Lihat laporan terbaru')}</Link>
              {connected && chatLink && <a className="text-button" href={chatLink} target="_blank" rel="noopener noreferrer">{t('Tanya Myoui')}</a>}
            </div>
          </>
        )}
      </section>
      {!reportDate && <StockAssistantPanel ask={(body) => request('POST', { assistant: true, body })} />}
    </div>
  );
}

function ScannerReport({ report, t }) {
  if (!report) return <p className="whatsapp-note">{t('Laporan Scanner belum tersedia.')}</p>;
  return (
    <div className="whatsapp-report">
      <time dateTime={report.date}>{report.date}</time>
      {report.summary && <div className="whatsapp-summary"><h2>{t('Ringkasan Myoui')}</h2><p>{report.summary}</p></div>}
      {report.scans.map(({ mode, label, status, total, checked, failed, sessions, rows }) => (
        <details key={mode} className="whatsapp-scan-mode">
          <summary><strong>{t(label)}</strong><span>{t(status === 'failed' ? 'Scan gagal' : '{0} temuan', total)}</span></summary>
          {status === 'failed' ? <p>{t('Data harga untuk mode ini belum tersedia.')}</p> : <>
            <p>{t('{0} diperiksa, {1} gagal dimuat', checked, failed)}{sessions.length ? ` · ${sessions.join(', ')}` : ''}</p>
            {rows.length > 0 && <ul className="whatsapp-tickers">
              {rows.map((row, index) => <li key={`${row.symbol}-${row.date}-${index}`}>
                <Link to={`/stock/${encodeURIComponent(row.symbol)}`}>{namedStock(row)}</Link>
                <span>{[row.date, row.signal || row.direction, row.method].filter(Boolean).join(' · ')}</span>
              </li>)}
            </ul>}
          </>}
        </details>
      ))}
    </div>
  );
}
