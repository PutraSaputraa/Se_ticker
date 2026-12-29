import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import JournalDialog from '../components/JournalDialog.jsx';
import StockAssistantPanel from '../components/StockAssistantPanel.jsx';
import WorkspaceIcon from '../components/WorkspaceIcon.jsx';
import useTranslation from '../useTranslation.js';
import ScannerReportPage from './ScannerReportPage.jsx';
import '../styles/scanner-whatsapp.css';

function NotificationSetting({ id, title, description, schedule, enabled, disabled, onChange }) {
  const { t } = useTranslation();

  return (
    <div className="whatsapp-setting-row">
      <div>
        <h3 id={id}>{t(title)}</h3>
        <p id={`${id}-description`} className="whatsapp-note">{t(description)}</p>
        {schedule && <p className="whatsapp-schedule"><WorkspaceIcon name="clock" size={15} /><time dateTime="07:30">07:30 WIB</time></p>}
      </div>
      <button type="button" className="whatsapp-switch" role="switch" aria-checked={enabled}
        aria-labelledby={id} aria-describedby={`${id}-description`} disabled={disabled} onClick={() => onChange(!enabled)}>
        <span className="whatsapp-switch-text" aria-hidden="true">{t(enabled ? 'Aktif' : 'Nonaktif')}</span>
        <span className="whatsapp-switch-track" aria-hidden="true" />
      </button>
    </div>
  );
}

export default function ScannerWhatsAppPage({ user }) {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const reportDate = params.get('report');
  const [connection, setConnection] = useState(null);
  const [pairing, setPairing] = useState(null);
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState('');
  const [copied, setCopied] = useState(false);
  const [showPhone, setShowPhone] = useState(false);
  const [disconnectOpen, setDisconnectOpen] = useState(false);
  const changing = useRef(false);

  const request = useCallback(async (method = 'GET', { body, date, assistant, signal } = {}) => {
    const headers = { authorization: `Bearer ${await user.getIdToken()}` };
    if (body) headers['content-type'] = 'application/json';
    const query = date ? `?${new URLSearchParams({ report: date })}` : assistant ? '?assistant=1' : '';
    const fallback = 'WhatsApp Scanner belum dapat dimuat.';
    const response = await fetch(`/.netlify/functions/scanner-whatsapp${query}`, {
      method, headers, body: body ? JSON.stringify(body) : undefined, cache: 'no-store', signal,
    }).catch((reason) => {
      if (signal?.aborted) throw reason;
      throw new Error(fallback);
    });
    const result = await response.json().catch(() => null);
    if (!response.ok || !result) throw new Error(result?.error || fallback);
    return result;
  }, [user]);

  useEffect(() => {
    if (reportDate) return undefined;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    request('GET', { signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setConnection(data); })
      .catch((reason) => { if (!controller.signal.aborted) setError({ message: reason.message, retry: true }); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [reportDate, reload, request]);

  useEffect(() => {
    if (!pairing || reportDate) return undefined;
    const controller = new AbortController();
    let checking = false;
    const timer = window.setInterval(async () => {
      if (checking) return;
      checking = true;
      try {
        const data = await request('GET', { signal: controller.signal });
        if (controller.signal.aborted) return;
        setConnection(data);
        if (data.connected) {
          setPairing(null);
          setError(null);
          setNotice('WhatsApp berhasil dihubungkan.');
          return;
        }
      } catch {
        // Check again while the code is valid.
      } finally {
        checking = false;
      }
      if (!controller.signal.aborted && Date.now() >= pairing.expiresAt) {
        setPairing(null);
        setError({ message: 'Kode kedaluwarsa. Buat kode baru untuk melanjutkan.' });
      }
    }, 4_000);
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [pairing, reportDate, request]);

  async function change(action, operation, confirmation) {
    if (changing.current) return;
    changing.current = true;
    setBusy(action);
    setError(null);
    setNotice('');
    try {
      await operation();
      if (confirmation) setNotice(confirmation);
    } catch (reason) {
      setError({ message: reason.message });
    } finally {
      changing.current = false;
      setBusy('');
    }
  }

  function updatePreference(key, enabled) {
    return change(key, async () => {
      const updated = await request('PATCH', { body: { [key]: enabled } });
      setConnection((current) => ({ ...current, ...updated }));
    }, 'Pengaturan WhatsApp tersimpan.');
  }

  if (reportDate) return <ScannerReportPage date={reportDate} request={request} />;

  const connected = connection?.connected === true;
  const phone = connection?.phone;
  const botPhone = connection?.botPhone;
  const chatLink = botPhone ? `https://wa.me/${botPhone}` : '';
  const pairLink = chatLink && pairing ? `${chatLink}?text=${encodeURIComponent(pairing.code)}` : '';
  const retry = () => setReload((attempt) => attempt + 1);

  return (
    <div className="research-workspace whatsapp-workspace">
      <header className="page-heading journal-page-header scanner-page-heading">
        <div>
          <h1>{t('Scanner di WhatsApp')}</h1>
          <p className="journal-help">{t('Atur pengiriman laporan dan peringatan Myoui lewat WhatsApp.')}</p>
        </div>
        <Link className="journal-secondary-button scanner-back" to="/rekomendasi">
          <WorkspaceIcon name="arrow-left" size={17} />{t('Kembali ke Scanner')}
        </Link>
      </header>

      <section className="journal-section whatsapp-settings" aria-label={t('Pengaturan WhatsApp Scanner')} aria-busy={loading || Boolean(busy)}>
        {loading ? (
          <div className="scanner-placeholder whatsapp-placeholder" role="status">
            <span className="scanner-visually-hidden">{t('Memeriksa koneksi WhatsApp…')}</span>
            <span className="scanner-skeleton scanner-skeleton--title" aria-hidden="true" />
            <span className="scanner-skeleton" aria-hidden="true" />
          </div>
        ) : connection ? (
          <>
            <div className="whatsapp-connection-row">
              <div className="whatsapp-connection-info">
                <span className="whatsapp-brand-mark"><WorkspaceIcon name="whatsapp" size={23} /></span>
                <div>
                  <div className="whatsapp-connection-heading">
                    <h2>WhatsApp</h2>
                    <span className="scanner-status" data-tone={connected ? 'positive' : 'neutral'}>
                      {t(connected ? 'Terhubung' : 'Belum terhubung')}
                    </span>
                  </div>
                  {connected && phone ? (
                    <div className="whatsapp-phone-row">
                      <span className="whatsapp-phone" dir="ltr" id="whatsapp-linked-phone">
                        {showPhone ? `+${phone}` : `•••• ${phone.slice(-4)}`}
                      </span>
                      <button type="button" className="whatsapp-icon-button"
                        aria-controls="whatsapp-linked-phone"
                        aria-label={t(showPhone ? 'Sembunyikan nomor' : 'Tampilkan nomor')}
                        title={t(showPhone ? 'Sembunyikan nomor' : 'Tampilkan nomor')}
                        onClick={() => setShowPhone((visible) => !visible)}>
                        <WorkspaceIcon name={showPhone ? 'eye-off' : 'watch'} size={18} />
                      </button>
                    </div>
                  ) : <p className="whatsapp-note">{t(connected ? 'Chat terverifikasi' : 'Tautkan nomor WhatsApp untuk menerima notifikasi.')}</p>}
                </div>
              </div>
              {connected ? (
                <button type="button" className="journal-secondary-button journal-danger-button whatsapp-disconnect"
                  aria-haspopup="dialog" disabled={Boolean(busy)} onClick={() => { setError(null); setDisconnectOpen(true); }}>
                  {t('Putuskan WhatsApp')}
                </button>
              ) : !pairing && (
                <button type="button" className="scan-button" disabled={Boolean(busy) || !connection.botOnline} onClick={() => void change('pair', async () => {
                  setCopied(false);
                  setPairing(await request('POST'));
                })}>{t(busy === 'pair' ? 'Membuat kode…' : 'Buat kode pasangan')}</button>
              )}
            </div>
            {pairing && !connected && (
              <div className="whatsapp-pairing">
                <div role="status">
                  <strong className="whatsapp-code">{pairing.code}</strong>
                  <p className="whatsapp-note">{t('Kirim kode ini ke Myoui dalam 10 menit dari nomor yang ingin ditautkan.')}</p>
                </div>
                <div className="whatsapp-actions">
                  {pairLink && <a className="scan-button" href={pairLink} target="_blank" rel="noopener noreferrer">
                    <WorkspaceIcon name="message" size={17} />{t('Buka chat Myoui')}
                  </a>}
                  <button type="button" className="journal-secondary-button" disabled={Boolean(busy)} onClick={() => void change('copy', async () => {
                    await navigator.clipboard.writeText(pairing.code);
                    setCopied(true);
                  })}><WorkspaceIcon name={copied ? 'check' : 'copy'} size={16} />{t(copied ? 'Kode disalin' : 'Salin kode')}</button>
                </div>
              </div>
            )}
            {connection.botOnline === false && (
              <div className="whatsapp-service-note">
                <p className="whatsapp-note" role="status">{t('Myoui sedang offline. Coba lagi nanti.')}</p>
                {!error?.retry && <button type="button" className="journal-secondary-button" disabled={Boolean(busy)} onClick={retry}>
                  <WorkspaceIcon name="refresh" size={16} />{t('Cek lagi')}
                </button>}
              </div>
            )}
            {connected && (
              <div className="whatsapp-preferences">
                <NotificationSetting id="whatsapp-digest-title" title="Ringkasan harian"
                  description="Terima laporan setelah kelima mode Scanner selesai." schedule enabled={connection.daily === true}
                  disabled={Boolean(busy)} onChange={(enabled) => void updatePreference('daily', enabled)} />
                <NotificationSetting id="whatsapp-stop-title" title="Pemberitahuan stop-loss"
                  description="Kirim peringatan saat harga mencapai level stop-loss posisi terbuka di Jurnal." enabled={connection.stopLoss === true}
                  disabled={Boolean(busy)} onChange={(enabled) => void updatePreference('stopLoss', enabled)} />
              </div>
            )}
          </>
        ) : null}
        {!disconnectOpen && error && <div className="scanner-feedback" data-tone="error">
          <p role="alert">{t(error.message)}</p>
          {error.retry && <button type="button" className="journal-secondary-button" onClick={retry}>
            <WorkspaceIcon name="refresh" size={16} />{t('Coba lagi')}
          </button>}
        </div>}
        {notice && <p className="scanner-feedback" data-tone="success" role="status">
          <WorkspaceIcon name="check" size={16} />{t(notice)}
        </p>}

        <div className="whatsapp-actions whatsapp-report-actions">
          <Link className="scan-button" to="/whatsapp?report=latest">
            <WorkspaceIcon name="report" size={17} />{t('Lihat laporan terbaru')}
          </Link>
          <a className="journal-secondary-button" href="#myoui-assistant">
            <WorkspaceIcon name="message" size={17} />{t('Tanya Myoui di web')}
          </a>
          {connected && chatLink && <a className="journal-secondary-button" href={chatLink} target="_blank" rel="noopener noreferrer">
            <WorkspaceIcon name="whatsapp" size={17} />{t('Buka chat Myoui')}
          </a>}
        </div>
      </section>

      <div id="myoui-assistant" className="whatsapp-assistant-anchor" tabIndex={-1}>
        <StockAssistantPanel key={user.uid} uid={user.uid} ask={(body) => request('POST', { assistant: true, body })} />
      </div>

      {disconnectOpen && <JournalDialog title={t('Putuskan WhatsApp?')} variant="sheet" busy={busy === 'disconnect'}
        onClose={() => { setDisconnectOpen(false); setError(null); }}
        onSubmit={(event) => {
          event.preventDefault();
          void change('disconnect', async () => {
            const status = await request('DELETE');
            setConnection((current) => ({ ...current, phone: null, ...status }));
            setPairing(null);
            setShowPhone(false);
            setDisconnectOpen(false);
          }, 'WhatsApp berhasil diputuskan.');
        }} action={
          <button type="submit" className="journal-secondary-button journal-danger-button" disabled={Boolean(busy)}>
            {t(busy === 'disconnect' ? 'Memutuskan…' : 'Putuskan WhatsApp')}
          </button>
        }>
        <p className="journal-help">{t('Nomor ini akan terlepas dari akun SETicker. Pengiriman ringkasan dan peringatan WhatsApp akan berhenti.')}</p>
        {error && <p className="scanner-feedback" data-tone="error" role="alert">{t(error.message)}</p>}
      </JournalDialog>}
    </div>
  );
}
