import useTranslation from '../useTranslation.js';
import { hasWatchlistCategory, watchlistCategories } from '../watchlist.js';

export default function ScannerWatchAction({ symbol, entry, category, watch }) {
  const { t } = useTranslation();
  const added = hasWatchlistCategory(entry, category);
  const categoryLabel = t(watchlistCategories[category]);
  const saving = watch.pending?.symbol === symbol && watch.pending.category === category;
  return (
    <button
      type="button"
      className={`research-watch scanner-watch${added ? ' research-watch--added' : ''}`}
      aria-disabled={watch.disabled || undefined}
      aria-pressed={added}
      aria-busy={saving || undefined}
      aria-label={t('Pantau {0} di kategori {1}', symbol, categoryLabel)}
      title={added ? t('Batalkan pantauan {0} di kategori {1}', symbol, categoryLabel) : undefined}
      onClick={() => {
        if (!watch.disabled) watch.change(symbol, category, !added);
      }}
    >
      {t(saving ? 'Menyimpan…' : added ? 'Dipantau' : 'Pantau')}
    </button>
  );
}
