import { randomUUID } from 'node:crypto';
import { scannerDay } from '../../../src/scannerDaily.js';
import {
  digestId, documentIdPattern, linkedSender, links, ScannerWhatsAppError,
} from './scannerWhatsAppLinks.js';
import { formatDailyWhatsApp, getScannerReport } from './scannerWhatsAppReports.js';
import { answerStockQuestion } from './scannerStockAssistant.js';
import {
  assistantConversationRef, assistantMemory, assistantResetReply, isAssistantReset, resetAssistantMemory, saveAssistantMemory,
} from './assistantConversation.js';
import { openStockStops, scannerDeliveries } from './scannerStopLoss.js';

const deliveryLeaseMs = 4 * 60_000;
const pageSize = 20;
const stopAlertLifetimeMs = 12 * 60 * 60_000;

async function claimDelivery(db, linkRef, date) {
  const ref = scannerDeliveries(db).doc(digestId(`${date}:${linkRef.id}`));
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

export async function scannerStopDeliveryBatch(db, cursor) {
  if (cursor != null && (typeof cursor !== 'string' || !documentIdPattern.test(cursor))) {
    throw new ScannerWhatsAppError(400, 'Halaman antrean tidak valid.');
  }
  let query = scannerDeliveries(db).where('pending', '==', true).orderBy('__name__').limit(pageSize);
  if (cursor) query = query.startAfter(cursor);
  const page = await query.get();
  const deliveries = await Promise.all(page.docs.map(({ ref }) => db.runTransaction(async (transaction) => {
    const alert = (await transaction.get(ref)).data();
    const now = Date.now();
    if (!alert?.pending || alert.kind !== 'stop-loss' || alert.leaseUntil > now) return null;
    const link = (await transaction.get(links(db).doc(alert.linkId))).data();
    let position;
    if (link?.uid && !link.uid.includes('/') && link.stopLoss && link.generation === alert.generation) {
      const data = await transaction.get(db.doc(`users/${link.uid}`));
      position = openStockStops(data.data()?.journal).find(({ id, stopLoss }) => id === alert.tradeId && stopLoss === alert.stopLoss);
    }
    if (!position || now - alert.createdAt > stopAlertLifetimeMs) {
      transaction.update(ref, { pending: false });
      return null;
    }
    const lease = randomUUID();
    transaction.update(ref, { lease, leaseUntil: now + deliveryLeaseMs });
    return { id: ref.id, senderId: link.senderId, text: alert.text, lease };
  })));
  return { deliveries: deliveries.filter(Boolean), nextCursor: page.size === pageSize ? page.docs.at(-1).id : null };
}

export async function checkScannerDelivery(db, { id, lease }, acknowledge = false) {
  if (typeof id !== 'string' || !documentIdPattern.test(id) || typeof lease !== 'string' || lease.length !== 36) {
    throw new ScannerWhatsAppError(400, 'Identitas pengiriman tidak valid.');
  }
  const ref = scannerDeliveries(db).doc(id);
  return db.runTransaction(async (transaction) => {
    const delivery = (await transaction.get(ref)).data();
    if (!delivery || delivery.lease !== lease) return { accepted: false };
    if (delivery.sentAt) return { accepted: acknowledge };
    if (acknowledge) {
      transaction.update(ref, { sentAt: Date.now(), leaseUntil: 0, pending: false });
      return { accepted: true };
    }
    const stopLoss = delivery.kind === 'stop-loss';
    if ((!stopLoss && delivery.date !== scannerDay()) || delivery.leaseUntil <= Date.now()) return { accepted: false };
    const link = (await transaction.get(links(db).doc(delivery.linkId))).data();
    return { accepted: Boolean(link?.[stopLoss ? 'stopLoss' : 'daily'] && link.generation === delivery.generation) };
  });
}

export async function scannerChatReply(db, { id, senderId, phone, text }) {
  if (typeof id !== 'string' || id.length < 1 || id.length > 300 || typeof text !== 'string') {
    throw new ScannerWhatsAppError(400, 'Pesan WhatsApp tidak valid.');
  }
  const question = text.trim().slice(0, 1200);
  if (!question) return { reply: null };
  const now = Date.now();
  const reset = isAssistantReset(question);
  const stop = /^(stop|berhenti)\s+(?:sl|stop[ -]?loss)$/i.test(question) ? 'stopLoss'
    : /^(stop|berhenti)$/i.test(question) ? 'daily' : null;
  const message = db.collection('scannerWhatsAppChats').doc(digestId(`chat:${id}`));
  const lease = randomUUID();

  const state = await db.runTransaction(async (transaction) => {
    const linked = await linkedSender(transaction, db, senderId, phone);
    if (!linked) return null;
    const previous = (await transaction.get(message)).data();
    if (previous?.generation === linked.link.generation) {
      if (previous.reply) return { reply: previous.reply };
      if (previous.cancelled || previous.leaseUntil > now) return null;
    }
    if (stop) {
      const kind = stop === 'stopLoss' ? 'Pemberitahuan stop-loss' : 'Ringkasan harian';
      const reply = `${kind} dihentikan. Kamu bisa mengaktifkannya kembali dari Pengaturan SETicker.`;
      transaction.update(linked.ref, { [stop]: false });
      transaction.set(message, { generation: linked.link.generation, reply, createdAt: now });
      return { reply };
    }
    if (!reset && linked.link.nextQuestionAt > now) return null;
    const conversation = assistantConversationRef(db, linked.link.uid ?? linked.ref.id, 'whatsapp', linked.link.generation);
    const session = await transaction.get(conversation);
    const conversationMemory = assistantMemory(session, now);
    if (reset) {
      const reply = assistantResetReply(conversationMemory?.language);
      resetAssistantMemory(transaction, conversation);
      transaction.set(message, { generation: linked.link.generation, reply, createdAt: now });
      return { reply };
    }
    transaction.update(linked.ref, { nextQuestionAt: now + 5_000 });
    transaction.set(message, { generation: linked.link.generation, lease, leaseUntil: now + 60_000, createdAt: now });
    return {
      generation: linked.link.generation, account: linked.ref, uid: linked.link.uid, conversation, previous: conversationMemory,
      startedAt: now, resetId: session.data()?.resetId ?? null,
      focus: !session.exists && linked.link.focusAt > now - 30 * 60_000 && scannerDay(linked.link.focusAt) === scannerDay(now)
        ? linked.link.focus : [],
    };
  });
  if (!state || state.reply) return { reply: state?.reply ?? null, id: message.id };

  const origin = process.env.URL || 'https://seticker.netlify.app';
  const response = await answerStockQuestion(db, { uid: state.uid, question, previous: state.previous, focus: state.focus, origin });
  const reply = await db.runTransaction(async (transaction) => {
    const [account, previous, session] = await transaction.getAll(state.account, message, state.conversation);
    if (account.data()?.generation !== state.generation || previous.data()?.lease !== lease) return null;
    const saved = saveAssistantMemory(transaction, state.conversation, session, response.memory, state);
    if (!saved) {
      transaction.update(message, { cancelled: true, leaseUntil: 0 });
      return null;
    }
    transaction.update(message, { reply: response.answer, leaseUntil: 0 });
    return response.answer;
  });
  return { reply, id: message.id };
}
