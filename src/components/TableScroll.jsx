import useTranslation from '../useTranslation.js';
import { useEffect, useId, useRef, useState } from 'react';

export default function TableScroll({ label, className, children, scrollable = true, focusable = false }) {
  const { t } = useTranslation();
  const scrollRef = useRef(null);
  const hintId = useId();
  const [overflow, setOverflow] = useState(false);

  useEffect(() => {
    if (!scrollable) return;
    const region = scrollRef.current;
    const measure = () => setOverflow(region.scrollWidth > region.clientWidth);
    const observer = new ResizeObserver(measure);
    observer.observe(region);
    if (region.firstElementChild) observer.observe(region.firstElementChild);
    measure();
    return () => observer.disconnect();
  }, [scrollable]);

  const showHint = scrollable && overflow;

  return (
    <>
      {showHint && <p className="table-scroll-hint" id={hintId}>{t("Geser tabel untuk melihat kolom lain.")}</p>}
      <div
        ref={scrollRef}
        className={className ? `table-scroll ${className}` : 'table-scroll'}
        tabIndex={showHint || (scrollable && focusable) ? 0 : undefined}
        role={scrollable ? 'region' : undefined}
        aria-label={scrollable ? t(label) : undefined}
        aria-describedby={showHint ? hintId : undefined}
      >
        {children}
      </div>
    </>
  );
}
