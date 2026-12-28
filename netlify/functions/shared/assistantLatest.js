import { scannerDay, scannerReportDate } from '../../../src/scannerDaily.js';

export const assistantLatestRef = (db, kind) => db.doc(`scannerWhatsAppBot/latest-${kind}`);

export async function latestAssistantDay(db, kind, collection) {
  const pointer = (await assistantLatestRef(db, kind).get()).data()?.date;
  if (scannerReportDate.test(pointer ?? '')) {
    const snapshot = await collection.doc(pointer).get();
    if (snapshot.exists) return snapshot;
  }
  // Reports saved before the latest-day pointer was introduced can still be opened.
  const now = Date.now();
  const days = Array.from({ length: 7 }, (_, offset) => collection.doc(scannerDay(now - offset * 86_400_000)));
  const snapshots = await db.getAll(...days);
  return snapshots.find((snapshot) => snapshot.exists) || null;
}
