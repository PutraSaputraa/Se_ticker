import { randomUUID } from 'node:crypto';
import { scannerDay } from '../../../src/scannerDaily.js';
import {
  digestId, documentIdPattern, linkedSender, links, ScannerWhatsAppError,
} from './scannerWhatsAppLinks.js';
import { answerScannerQuestion, formatDailyWhatsApp, getScannerReport } from './scannerWhatsAppReports.js';

const deliveryLeaseMs = 4 * 60_000;
const pageSize = 20;
const dailyDeliveries = (db) => db.collection('scannerWhatsAppDeliveries');

async function claimDelivery(db, linkRef, date) {
  const ref = dailyDeliveries(db).doc(digestId(`${date}:${linkRef.id}`));
  return db.runTransaction(async (transaction) => {
    const [account, previous] = await transaction.getAll(linkRef, ref);
    const link = account.data();
    const delivery = previous.data();
    const now = Date.now();
    if (!link?.daily || !link.senderId || delivery?.sentAt || delivery?.leaseUntil > now) return null;
    const lease = randomUUID();
    transaction.set(ref, { date, linkId: linkRef.id, generation: link.generation, lease, leaseUntil: now + deliveryLeaseMs });
    return { id: ref.id, senderId: link.senderId, lease };
  });
}

export async function scannerDeliveryBatch(db, cursor, origin) {
  if (cursor != null && (typeof cursor !== 'string' || !documentIdPattern.test(cursor))) {
    throw new ScannerWhatsAppError(400, 'Halaman antrean tidak valid.');
  }
  const date = scannerDay();
  const report = await getScannerReport(db, date);
  if (!report) return { deliveries: [], nextCursor: null };
  let query = links(db).where('daily', '==', true).orderBy('__name__').limit(pageSize);
  if (cursor) query = query.startAfter(cursor);
  const recipients = await query.get();
  const deliveries = await Promise.all(recipients.docs.map(({ ref }) => claimDelivery(db, ref, date)));
  return {
    deliveries: deliveries.filter(Boolean),
    text: formatDailyWhatsApp(report, origin),
    nextCursor: recipients.size === pageSize ? recipients.docs.at(-1).id : null,
  };
}

export async function checkScannerDelivery(db, { id, lease }, acknowledge = false) {
  if (typeof id !== 'string' || !documentIdPattern.test(id) || typeof lease !== 'string' || lease.length !== 36) {
    throw new ScannerWhatsAppError(400, 'Identitas pengiriman tidak valid.');
  }
  const ref = dailyDeliveries(db).doc(id);
  return db.runTransaction(async (transaction) => {
    const delivery = (await transaction.get(ref)).data();
    if (!delivery || delivery.lease !== lease) return { accepted: false };
    if (delivery.sentAt) return { accepted: acknowledge };
    if (acknowledge) {
      transaction.update(ref, { sentAt: Date.now(), leaseUntil: 0 });
      return { accepted: true };
    }
    if (delivery.date !== scannerDay() || delivery.leaseUntil <= Date.now()) return { accepted: false };
    const link = (await transaction.get(links(db).doc(delivery.linkId))).data();
    return { accepted: Boolean(link?.daily && link.generation === delivery.generation) };
  });
}

export async function scannerChatReply(db, { id, senderId, phone, text }) {
  if (typeof id !== 'string' || id.length < 1 || id.length > 300 || typeof text !== 'string') {
    throw new ScannerWhatsAppError(400, 'Pesan WhatsApp tidak valid.');
  }
  const question = text.trim().slice(0, 1200);
  if (!question) return { reply: null };
  const now = Date.now();
  const stop = /^(stop|berhenti)$/i.test(question);
  const message = db.collection('scannerWhatsAppChats').doc(digestId(`chat:${id}`));
  const lease = randomUUID();

  const state = await db.runTransaction(async (transaction) => {
    const linked = await linkedSender(transaction, db, senderId, phone);
    if (!linked) return null;
    const previous = (await transaction.get(message)).data();
    if (previous?.generation === linked.link.generation) {
      if (previous.reply) return { reply: previous.reply };
      if (previous.leaseUntil > now) return null;
    }
    if (stop) {
      const reply = 'Ringkasan harian dihentikan. Aktifkan kembali dari menu WhatsApp Scanner di SETicker.';
      transaction.update(linked.ref, { daily: false });
      transaction.set(message, { generation: linked.link.generation, reply, createdAt: now });
      return { reply };
    }
    if (linked.link.nextQuestionAt > now) return null;
    transaction.update(linked.ref, { nextQuestionAt: now + 5_000 });
    transaction.set(message, { generation: linked.link.generation, lease, leaseUntil: now + 60_000, createdAt: now });
    return { generation: linked.link.generation, account: linked.ref };
  });
  if (!state || state.reply) return { reply: state?.reply ?? null, id: message.id };

  const report = await getScannerReport(db);
  const answer = await answerScannerQuestion(report, question);
  const reply = await db.runTransaction(async (transaction) => {
    const [account, previous] = await transaction.getAll(state.account, message);
    if (account.data()?.generation !== state.generation || previous.data()?.lease !== lease) return null;
    transaction.update(message, { reply: answer, leaseUntil: 0 });
    return answer;
  });
  return { reply, id: message.id };
}
