import { useId, useLayoutEffect, useRef } from 'react';
import useTranslation from '../useTranslation.js';
import WorkspaceIcon from './WorkspaceIcon.jsx';

export default function JournalDialog({ title, variant = 'sheet', busy, onClose, onSubmit, action, children }) {
  const { t } = useTranslation();
  const titleId = useId();
  const dialog = useRef(null);
  const Frame = onSubmit ? 'form' : 'div';

  useLayoutEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => {
      if (element.open) element.close();
    };
  }, []);

  function close() {
    if (!busy) dialog.current.close();
  }

  return (
    <dialog ref={dialog} className={`journal-dialog journal-dialog--${variant}`} aria-labelledby={titleId}
      onClose={(event) => { if (!event.currentTarget.open) onClose(); }}
      onCancel={(event) => { if (busy) event.preventDefault(); }}
      onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
      <Frame className={`journal-dialog-frame${onSubmit ? ' journal-form' : ''}`} onSubmit={onSubmit} aria-busy={busy || undefined}>
        <header className="journal-dialog-header">
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="journal-icon-button" aria-label={t('Tutup')} onClick={close} disabled={busy}>
            <WorkspaceIcon name="close" size={20} />
          </button>
        </header>
        <div className="journal-dialog-body">{children}</div>
        {onSubmit && <footer className="journal-dialog-footer">
          <button type="button" className="journal-secondary-button" onClick={close} disabled={busy}>{t('Batal')}</button>
          {action}
        </footer>}
      </Frame>
    </dialog>
  );
}
