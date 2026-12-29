import { digestId } from './scannerWhatsAppLinks.js';

const sessionPattern = /^[A-Za-z0-9_-]{8,80}$/;
const contextLifetime = 24 * 60 * 60_000;

export function assistantConversationRef(db, uid, channel, session) {
  const id = typeof session === 'string' && sessionPattern.test(session) ? session : 'default';
  return db.collection('scannerAssistantConversations').doc(digestId(JSON.stringify([uid, channel, id])));
}

export function assistantMemory(snapshot, now = Date.now()) {
  const data = snapshot?.data();
  return data?.memory && Number.isFinite(data?.updatedAt) && now - data.updatedAt <= contextLifetime ? data.memory : null;
}

export function saveAssistantMemory(transaction, ref, snapshot, memory, startedAt) {
  if (snapshot.data()?.startedAt > startedAt) return;
  transaction.set(ref, { startedAt, updatedAt: Date.now(), memory });
}
