import { useSyncExternalStore } from 'react';

const mobileQuery = '(max-width: 58rem)';

function subscribe(onChange) {
  const media = window.matchMedia(mobileQuery);
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
}

function isMobile() {
  return window.matchMedia(mobileQuery).matches;
}

export default function useMobileLayout() {
  return useSyncExternalStore(subscribe, isMobile, () => false);
}
