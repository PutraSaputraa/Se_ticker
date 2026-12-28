import BreakoutScanner from '../BreakoutScanner.jsx';
import { Link } from 'react-router-dom';
import { formatDate, formatPrice } from '../format.js';
import useTranslation from '../useTranslation.js';
import '../styles/research.css';

export default function RecommendPage({ account }) {
  const { t } = useTranslation();
  const { watchlist } = account;
  const watchlistDisabled = !account.ready || account.pending;

  return (
    <div className="research-workspace recommend-page">
      <Link className="text-button scanner-whatsapp-entry" to="/whatsapp">{t('WhatsApp Scanner')}</Link>
      <BreakoutScanner
        watchlist={watchlist}
        disabled={watchlistDisabled}
        formatPrice={formatPrice}
        formatDate={formatDate}
        onWatchChange={account.setScannerWatchlistSymbol}
      />
    </div>
  );
}
