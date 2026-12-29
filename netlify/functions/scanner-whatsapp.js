import { firebaseConfig, verifyUser } from './shared/firebaseUser.js';
import { serverFirestore } from './shared/serverFirestore.js';
import {
  digestId, disconnectScannerLink, issueScannerCode, readLink, ScannerWhatsAppError,
  scannerWhatsAppFailure, scannerWhatsAppResponse, updateScannerDelivery,
} from './shared/scannerWhatsAppLinks.js';
import { getScannerReport } from './shared/scannerWhatsAppReports.js';
import { answerStockQuestion } from './shared/scannerStockAssistant.js';
import { assistantConversationRef, assistantMemory, saveAssistantMemory } from './shared/assistantConversation.js';

async function assistantReply(db, uid, request) {
  const body = await request.json().catch(() => null);
  const question = typeof body?.question === 'string' ? body.question.trim() : '';
  if (!question || question.length > 1200) throw new ScannerWhatsAppError(400, 'Masukkan pertanyaan hingga 1.200 karakter.');
  const ref = db.collection('scannerStockChatRate').doc(digestId(uid));
  const conversation = assistantConversationRef(db, uid, 'web', body.session);
  const { previous, startedAt } = await db.runTransaction(async (transaction) => {
    const [rate, session] = await transaction.getAll(ref, conversation);
    const startedAt = Date.now();
    if (rate.data()?.nextAt > startedAt) throw new ScannerWhatsAppError(429, 'Tunggu beberapa detik sebelum bertanya lagi.');
    transaction.set(ref, { nextAt: startedAt + 5_000 });
    return { previous: assistantMemory(session, startedAt), startedAt };
  });
  const language = ['id', 'en'].includes(body.language) ? body.language : undefined;
  const { memory, ...response } = await answerStockQuestion(db, {
    uid, question, previous, focus: body.focus, language, origin: new URL(request.url).origin,
  });
  await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(conversation);
    saveAssistantMemory(transaction, conversation, snapshot, memory, startedAt);
  });
  return response;
}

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

    const url = new URL(request.url);
    if (request.method === 'POST' && url.searchParams.has('assistant')) return scannerWhatsAppResponse(await assistantReply(db, uid, request));
    if (request.method === 'POST') return scannerWhatsAppResponse(await issueScannerCode(db, uid), 201);
    if (request.method === 'DELETE') return scannerWhatsAppResponse(await disconnectScannerLink(db, uid));
    if (request.method === 'PATCH') {
      const body = await request.json().catch(() => null);
      return scannerWhatsAppResponse(await updateScannerDelivery(db, uid, body));
    }
    const report = url.searchParams.get('report');
    if (report) {
      const data = await getScannerReport(db, report === 'latest' ? null : report);
      return scannerWhatsAppResponse({ report: data });
    }
    return scannerWhatsAppResponse(await readLink(db, uid));
  } catch (error) {
    return scannerWhatsAppFailure(error);
  }
}
