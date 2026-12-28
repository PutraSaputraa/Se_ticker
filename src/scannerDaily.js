const jakartaDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit',
});

export const dailyScannerRegion = 'auto';
export const dailyScannerModes = [
  { mode: 'scan', label: 'Scan matematis' },
  { mode: 'consolidation-daily', label: 'Konsolidasi' },
  { mode: 'falling-wedge', label: 'Falling Wedge Pattern' },
  { mode: 'golden-cross-daily', label: 'Golden Cross' },
  { mode: 'hh-hl-daily', label: 'HH-HL' },
];

export const scannerDay = (date = Date.now()) => jakartaDate.format(date);
export const scannerReportDate = /^\d{4}-\d{2}-\d{2}$/;
export const scannerPairingCode = /^ST-[A-HJ-NP-Z2-9]{8}$/;

export function namedStock({ symbol, name }) {
  return `${symbol} (${name && name !== symbol ? name : 'nama emiten belum tersedia'})`;
}
