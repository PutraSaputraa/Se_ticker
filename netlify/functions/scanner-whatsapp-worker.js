import { scannerDay } from '../../src/scannerDaily.js';
import { serverFirestore } from './shared/serverFirestore.js';
import {
  botSetup, claimScannerCode, phonePattern, scannerWhatsAppFailure, scannerWhatsAppResponse, validConnectorSecret,
} from './shared/scannerWhatsAppLinks.js';
import { getScannerReport, publishScannerReport, scannerReportVersion } from './shared/scannerWhatsAppReports.js';
import { noteDailyScannerStarted } from './shared/assistantScanner.js';
import { checkScannerDelivery, scannerChatReply, scannerDeliveryBatch, scannerStopDeliveryBatch } from './shared/scannerWhatsAppDelivery.js';

export default async function scannerWhatsAppWorker(request) {
  if (request.method !== 'POST') return scannerWhatsAppResponse({ error: 'Gunakan POST.' }, 405);
  if (!validConnectorSecret(request.headers.get('x-scanner-connector-key'))) {
    return scannerWhatsAppResponse({ error: 'Konektor tidak dikenal.' }, 401);
  }
  const body = await request.json().catch(() => null);
  if (typeof body?.action !== 'string') return scannerWhatsAppResponse({ error: 'Permintaan tidak valid.' }, 400);

  try {
    const db = serverFirestore();
    switch (body.action) {
      case 'heartbeat': {
        const phone = typeof body.phone === 'string' && phonePattern.test(body.phone) ? body.phone : null;
        await botSetup(db).set({ phone, seenAt: Date.now() });
        return scannerWhatsAppResponse({ ready: true });
      }
      case 'claim': return scannerWhatsAppResponse(await claimScannerCode(db, body));
      case 'chat': return scannerWhatsAppResponse(await scannerChatReply(db, body));
      case 'report-state': {
        const date = scannerDay();
        const report = await getScannerReport(db, date);
        if (!report) await noteDailyScannerStarted(db, date).catch(() => {});
        return scannerWhatsAppResponse({
          date, published: Boolean(report), model: report?.aiModel || null,
          upgraded: report?.version === scannerReportVersion && report?.stage2Count > 0,
        });
      }
      case 'publish': return scannerWhatsAppResponse(await publishScannerReport(db, body.date, body.jobs));
      case 'poll': {
        const origin = process.env.URL || new URL(request.url).origin;
        return scannerWhatsAppResponse(await scannerDeliveryBatch(db, body.cursor, origin));
      }
      case 'poll-stop-loss': return scannerWhatsAppResponse(await scannerStopDeliveryBatch(db, body.cursor));
      case 'delivery-check': return scannerWhatsAppResponse(await checkScannerDelivery(db, body));
      case 'delivery-ack': return scannerWhatsAppResponse(await checkScannerDelivery(db, body, true));
      default: return scannerWhatsAppResponse({ error: 'Operasi konektor tidak dikenal.' }, 400);
    }
  } catch (error) {
    return scannerWhatsAppFailure(error);
  }
}
