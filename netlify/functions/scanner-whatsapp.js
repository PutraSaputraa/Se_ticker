import { firebaseConfig, verifyUser } from './shared/firebaseUser.js';
import { serverFirestore } from './shared/serverFirestore.js';
import {
  disconnectScannerLink, issueScannerCode, readLink, scannerWhatsAppFailure, scannerWhatsAppResponse, updateScannerDelivery,
} from './shared/scannerWhatsAppLinks.js';
import { getScannerReport } from './shared/scannerWhatsAppReports.js';

export default async function scannerWhatsApp(request) {
  if (!['GET', 'POST', 'PATCH', 'DELETE'].includes(request.method)) {
    return scannerWhatsAppResponse({ error: 'Metode tidak didukung.' }, 405);
  }
  const token = request.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) return scannerWhatsAppResponse({ error: 'Silakan masuk kembali.' }, 401);

  try {
    const config = firebaseConfig();
    if (!config.apiKey || !config.projectId) return scannerWhatsAppResponse({ error: 'Layanan masuk belum tersedia.' }, 503);
    const uid = await verifyUser(token, config);
    if (!uid) return scannerWhatsAppResponse({ error: 'Silakan masuk kembali.' }, 401);
    const db = serverFirestore();

    if (request.method === 'POST') return scannerWhatsAppResponse(await issueScannerCode(db, uid), 201);
    if (request.method === 'DELETE') return scannerWhatsAppResponse(await disconnectScannerLink(db, uid));
    if (request.method === 'PATCH') {
      const body = await request.json().catch(() => null);
      return scannerWhatsAppResponse(await updateScannerDelivery(db, uid, body?.daily));
    }
    const report = new URL(request.url).searchParams.get('report');
    if (report) {
      const data = await getScannerReport(db, report === 'latest' ? null : report);
      return scannerWhatsAppResponse({ report: data });
    }
    return scannerWhatsAppResponse(await readLink(db, uid));
  } catch (error) {
    return scannerWhatsAppFailure(error);
  }
}
