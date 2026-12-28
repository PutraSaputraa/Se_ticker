import BreakoutScanner from '../BreakoutScanner.jsx';
import { formatDate, formatPrice } from '../format.js';
import '../styles/research.css';

export default function RecommendPage({ account }) {
  const { watchlist } = account;
  const watchlistDisabled = !account.ready || account.pending;

  return (
    <div className="research-workspace recommend-page">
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
