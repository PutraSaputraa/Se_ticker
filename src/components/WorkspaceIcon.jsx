const paths = {
  dashboard: 'M4 4h7v7H4zM14 4h6v7h-6zM4 14h7v6H4zM14 14h6v6h-6z',
  filter: 'M3 5h18l-7 8v6l-4 2v-8L3 5Z',
  sort: 'M8 20V4m-4 4 4-4 4 4m4-4v16m-4-4 4 4 4-4',
  plus: 'M5 12h14m-7-7v14',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  refresh: 'M20 10a8 8 0 0 0-13.7-4.6L4 8m0-5v5h5m-5 6a8 8 0 0 0 13.7 4.6L20 16m0 5v-5h-5',
  expand: 'M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5',
  edit: 'm15 4 5 5M4 20l4-1 12-12a2 2 0 0 0-4-4L4 15l-1 6 5-2',
  close: 'm6 6 12 12M18 6 6 18',
  search: 'M15.5 15.5 21 21M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0Z',
  watch: 'M3 12s3-6 9-6 9 6 9 6-3 6-9 6-9-6-9-6ZM14.5 12a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Z',
  scan: 'M8 4H4v4m12-4h4v4M4 16v4h4m12-4v4h-4M7 12h10m-5-5v10',
  journal: 'M6 4h13v16H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm2 0v16m3-11h5m-5 4h5',
  account: 'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 20a8 8 0 0 1 16 0',
  arrow: 'M5 12h14m-6-6 6 6-6 6',
  'arrow-left': 'M19 12H5m6 6-6-6 6-6',
  chevron: 'm6 9 6 6 6-6',
  history: 'M3 12a9 9 0 1 1 2.4 6.1M3 7v5h5m4-5v5l3 2',
  check: 'm5 12 4 4L19 6',
  image: 'M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Zm-1 13 5-5 4 4 3-3 4 4M9 8h.01',
  whatsapp: 'M20.5 11.7A8.6 8.6 0 0 1 8 19.4l-4.5 1.1 1.2-4.3a8.6 8.6 0 1 1 15.8-4.5ZM9.2 8.1c-.3-.5-.6-.5-1-.3-.4.2-.7.7-.7 1.4 0 2.6 3.8 6.3 6.4 6.4.8 0 1.5-.4 1.7-.9.2-.4.2-.6-.2-.8l-1.6-.8c-.3-.2-.5-.1-.7.2l-.6.7c-1.3-.5-2.6-1.7-3.1-3l.5-.6c.2-.2.3-.4.2-.7l-.9-1.6Z',
  'eye-off': 'm3 3 18 18M10 6a8.5 8.5 0 0 1 2-.2c6 0 9 6.2 9 6.2a13.5 13.5 0 0 1-2.5 3.2M6.2 7.8A15.2 15.2 0 0 0 3 12s3 6.2 9 6.2a9 9 0 0 0 3.5-.7M10 10a2.8 2.8 0 0 0 4 4',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v5l3 2',
  report: 'M6 3h8l4 4v14H6V3Zm8 0v5h4M9 12h6m-6 4h6',
  message: 'M4 5h16v12H9l-5 4V5Zm4 5h8m-8 3h5',
  copy: 'M8 8h12v12H8zM5 16H4V4h12v1',
};

export default function WorkspaceIcon({ name, size = 19 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={paths[name]} />
    </svg>
  );
}
