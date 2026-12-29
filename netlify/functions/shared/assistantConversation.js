import { randomUUID } from 'node:crypto';
import { scannerDay } from '../../../src/scannerDaily.js';
import { digestId } from './scannerWhatsAppLinks.js';

const sessionPattern = /^[A-Za-z0-9_-]{8,80}$/;

export function assistantConversationRef(db, uid, channel, session) {
  const id = typeof session === 'string' && sessionPattern.test(session) ? session : 'default';
  return db.collection('scannerAssistantConversations').doc(digestId(JSON.stringify([uid, channel, id])));
}

export function assistantMemory(snapshot, now = Date.now()) {
  const data = snapshot?.data();
  const startedAt = data?.startedAt ?? data?.updatedAt;
  return data?.memory && Number.isFinite(startedAt) && scannerDay(startedAt) === scannerDay(now) ? data.memory : null;
}

export function isAssistantReset(question) {
  return /^\/reset$/i.test(question.trim());
}

export function assistantResetReply(language) {
  return language === 'en' ? 'Conversation reset. You can start a new topic.' : 'Konteks percakapan sudah direset. Kamu bisa mulai topik baru.';
}

export function resetAssistantMemory(transaction, ref) {
  transaction.set(ref, { resetId: randomUUID(), updatedAt: Date.now() });
}

export function saveAssistantMemory(transaction, ref, snapshot, memory, { startedAt, resetId, now = Date.now() }) {
  const current = snapshot.data();
  if ((current?.resetId ?? null) !== resetId || scannerDay(startedAt) !== scannerDay(now)) return false;
  if (!(current?.startedAt > startedAt)) {
    transaction.set(ref, { startedAt, updatedAt: now, memory, ...(resetId && { resetId }) });
  }
  return true;
}
