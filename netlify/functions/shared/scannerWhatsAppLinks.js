import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { scannerPairingCode } from '../../../src/scannerDaily.js';

const pairingLifetime = 10 * 60_000;
const pairingCooldown = 30_000;
const codeAlphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export const senderPattern = /^\d{6,20}@(lid|c\.us)$/;
export const phonePattern = /^[1-9]\d{5,14}$/;
export const documentIdPattern = /^[a-f0-9]{64}$/;

export class ScannerWhatsAppError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function scannerWhatsAppResponse(body, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
}

export function scannerWhatsAppFailure(error) {
  if (error instanceof ScannerWhatsAppError) {
    return scannerWhatsAppResponse({ error: error.message }, error.status);
  }
  console.error('Layanan WhatsApp Scanner gagal.', { name: error?.name, code: error?.code });
  return scannerWhatsAppResponse({ error: 'Layanan WhatsApp Scanner belum tersedia. Coba lagi nanti.' }, 503);
}

export const digestId = (data) => createHash('sha256').update(data).digest('hex');

export function validConnectorSecret(provided, expectedDigest = process.env.SCANNER_WA_CONNECTOR_DIGEST) {
  if (!documentIdPattern.test(provided ?? '') || !documentIdPattern.test(expectedDigest ?? '')) return false;
  return timingSafeEqual(Buffer.from(digestId(provided), 'hex'), Buffer.from(expectedDigest, 'hex'));
}

export const links = (db) => db.collection('scannerWhatsAppLinks');
export const botSetup = (db) => db.doc('scannerWhatsAppBot/main');
const codes = (db) => db.collection('scannerWhatsAppCodes');
const identities = (db) => db.collection('scannerWhatsAppIdentities');

function senderRefs(db, senderId, phone) {
  const refs = [identities(db).doc(digestId(senderId))];
  if (phone) refs.push(identities(db).doc(digestId(`phone:${phone}`)));
  return refs;
}

export function linkState(data) {
  if (!data?.senderId) return { connected: false, daily: false, stopLoss: false };
  return { connected: true, daily: data.daily === true, stopLoss: data.stopLoss === true, phone: data.phone, linkedAt: data.linkedAt };
}

export async function readLink(db, uid) {
  const ref = links(db).doc(digestId(uid));
  const [link, bot] = await Promise.all([ref.get(), botSetup(db).get()]);
  const data = link.data();
  if (data?.senderId && !data.uid) {
    await db.runTransaction(async (transaction) => {
      const current = (await transaction.get(ref)).data();
      if (current?.generation === data.generation && !current.uid) transaction.update(ref, { uid });
    });
  }
  const account = bot.data();
  return {
    ...linkState(data),
    botPhone: account?.phone || null,
    botOnline: Boolean(account?.seenAt && account.seenAt > Date.now() - 10 * 60_000),
  };
}

export async function issueScannerCode(db, uid) {
  const now = Date.now();
  const code = `ST-${Array.from(randomBytes(8), (value) => codeAlphabet[value % codeAlphabet.length]).join('')}`;
  const codeRef = codes(db).doc(digestId(code));
  const linkRef = links(db).doc(digestId(uid));
  const expiresAt = now + pairingLifetime;

  await db.runTransaction(async (transaction) => {
    const data = (await transaction.get(linkRef)).data();
    if (data?.senderId) throw new ScannerWhatsAppError(409, 'WhatsApp sudah terhubung. Putuskan untuk mengganti nomor.');
    if (data?.issuedAt > now - pairingCooldown) {
      throw new ScannerWhatsAppError(429, 'Tunggu 30 detik sebelum membuat kode baru.');
    }
    if (data?.codeId) transaction.delete(codes(db).doc(data.codeId));
    transaction.create(codeRef, { linkId: linkRef.id, expiresAt });
    transaction.set(linkRef, { uid, codeId: codeRef.id, issuedAt: now });
  });
  return { code, expiresAt };
}

export async function claimScannerCode(db, { code, senderId, phone = null }) {
  if (typeof code !== 'string' || !scannerPairingCode.test(code) || !senderPattern.test(senderId ?? '')
    || (phone !== null && (typeof phone !== 'string' || !phonePattern.test(phone)))) {
    throw new ScannerWhatsAppError(400, 'Data kode pasangan tidak valid.');
  }
  const codeRef = codes(db).doc(digestId(code));
  const refs = senderRefs(db, senderId, phone);
  return db.runTransaction(async (transaction) => {
    const issued = (await transaction.get(codeRef)).data();
    const now = Date.now();
    if (!issued || issued.expiresAt <= now) throw new ScannerWhatsAppError(410, 'Kode sudah kedaluwarsa atau diganti.');
    const linkRef = links(db).doc(issued.linkId);
    const [link, ...senders] = await transaction.getAll(linkRef, ...refs);
    const current = link.data();
    if (issued.generation && current?.generation === issued.generation && current.senderId === senderId) return { connected: true };
    if (current?.codeId !== codeRef.id || current.senderId || issued.generation) {
      throw new ScannerWhatsAppError(410, 'Kode sudah digunakan atau diganti.');
    }
    if (senders.some((sender) => sender.exists && sender.data().linkId !== linkRef.id)) {
      throw new ScannerWhatsAppError(409, 'Nomor atau chat ini sudah terhubung ke akun SETicker lain.');
    }
    const generation = randomUUID();
    transaction.set(linkRef, {
      uid: current.uid || null, senderId, phone, generation, linkedAt: now, daily: false, stopLoss: false, claimId: codeRef.id,
    });
    refs.forEach((ref) => transaction.set(ref, { linkId: linkRef.id, generation }));
    transaction.update(codeRef, { generation });
    return { connected: true };
  });
}

export async function disconnectScannerLink(db, uid) {
  const linkRef = links(db).doc(digestId(uid));
  await db.runTransaction(async (transaction) => {
    const data = (await transaction.get(linkRef)).data();
    if (!data) return;
    if (data.senderId) {
      const senders = await transaction.getAll(...senderRefs(db, data.senderId, data.phone));
      for (const sender of senders) {
        if (sender.data()?.generation === data.generation) transaction.delete(sender.ref);
      }
    }
    if (data.codeId || data.claimId) transaction.delete(codes(db).doc(data.codeId || data.claimId));
    transaction.delete(linkRef);
  });
  return linkState();
}

export async function updateScannerDelivery(db, uid, preferences) {
  const fields = ['daily', 'stopLoss'];
  const updates = Object.fromEntries(fields.filter((field) => typeof preferences?.[field] === 'boolean')
    .map((field) => [field, preferences[field]]));
  if (!Object.keys(updates).length) throw new ScannerWhatsAppError(400, 'Pilih status pemberitahuan yang valid.');
  const ref = links(db).doc(digestId(uid));
  return db.runTransaction(async (transaction) => {
    const current = (await transaction.get(ref)).data();
    if (!current?.senderId) throw new ScannerWhatsAppError(409, 'Hubungkan WhatsApp terlebih dahulu.');
    transaction.update(ref, { ...updates, uid });
    return linkState({ ...current, ...updates });
  });
}

export async function linkedSender(transaction, db, senderId, phone) {
  if (!senderPattern.test(senderId ?? '')) return null;
  const refs = senderRefs(db, senderId, phonePattern.test(phone ?? '') ? phone : null);
  const [identity, number] = await transaction.getAll(...refs);
  const match = identity.data() || number?.data();
  if (!match) return null;
  const ref = links(db).doc(match.linkId);
  const link = (await transaction.get(ref)).data();
  return link?.generation === match.generation ? { ref, link } : null;
}
