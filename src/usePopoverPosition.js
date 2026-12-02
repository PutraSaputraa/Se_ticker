import { useLayoutEffect } from 'react';

export default function usePopoverPosition(trigger, popup, open, gap = 8) {
  useLayoutEffect(() => {
    if (!open) return;
    const panel = popup.current;
    function place() {
      if (!panel.matches(':popover-open')) return;
      const bounds = trigger.current.getBoundingClientRect();
      const { clientWidth: width, clientHeight: height } = document.documentElement;
      const margin = 8;
      const above = bounds.top - gap - margin;
      const below = height - bounds.bottom - gap - margin;
      panel.style.setProperty('--popover-available-height', `${Math.max(0, above, below)}px`);
      const panelHeight = panel.offsetHeight;
      const top = panelHeight <= below ? bounds.bottom + gap : bounds.top - panelHeight - gap;
      const left = Math.max(margin, Math.min(bounds.left, width - panel.offsetWidth - margin));
      panel.style.left = `${left}px`;
      panel.style.top = `${Math.max(margin, Math.min(top, height - panelHeight - margin))}px`;
    }
    place();
    window.addEventListener('resize', place);
    document.addEventListener('scroll', place, { capture: true, passive: true });
    return () => {
      window.removeEventListener('resize', place);
      document.removeEventListener('scroll', place, true);
    };
  }, [trigger, popup, open, gap]);
}
