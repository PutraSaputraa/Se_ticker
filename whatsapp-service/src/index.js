import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import qrcode from 'qrcode-terminal';
import whatsapp from 'whatsapp-web.js';
import { scannerPairingCode } from '../../src/scannerDaily.js';
import { scannerApi, stateDirectory } from './api.js';
import { messageId, resolveSenderPhone } from './identity.js';

const { Client, LocalAuth } = whatsapp;
const pairOnly = process.argv.includes('--pair');
const api = pairOnly ? null : scannerApi();
const senderPattern = /^\d{6,20}@(lid|c\.us)$/;
const ledgerPath = path.join(stateDirectory, 'sent.log');
const inFlight = new Set();
let ledger;
let sent;
let pollTimer;
let polling = false;
let lastHeartbeat = 0;
let botPhone = null;
let stopping = false;

fs.mkdirSync(stateDirectory, { recursive: true, mode: 0o700 });
const client = new Client({
  authStrategy: new LocalAuth({ clientId: 'myoui-chat', dataPath: path.join(stateDirectory, 'auth') }),
  puppeteer: {
    headless: true, executablePath: process.env.SCANNER_CHROME_BIN || '/usr/bin/google-chrome-stable',
    args: ['--disable-dev-shm-usage'],
  },
  webVersionCache: { type: 'local', path: path.join(stateDirectory, 'web-cache') },
});

async function shutdown(exitCode) {
  if (stopping) return;
  stopping = true;
  clearInterval(pollTimer);
  try { await client.destroy(); } catch { /* Chromium may already be stopped. */ }
  if (ledger !== undefined) fs.closeSync(ledger);
  process.exit(exitCode);
}

async function sendOnce(id, sender, text) {
  if (sent.has(id)) return true;
  if (inFlight.has(id)) return false;
  inFlight.add(id);
  try {
    await client.sendMessage(sender, text);
    fs.appendFileSync(ledger, `${id}\n`);
    fs.fsyncSync(ledger);
    sent.add(id);
    return true;
  } finally {
    inFlight.delete(id);
  }
}

async function sendBatch(action) {
  let cursor = null;
  do {
    const batch = await api.worker(action, { cursor });
    for (const { id, lease, senderId, text } of batch.deliveries) {
      try {
        const receipt = { id, lease };
        if (!sent.has(id)) {
          const { accepted } = await api.worker('delivery-check', receipt);
          if (!accepted || !await sendOnce(id, senderId, text || batch.text)) continue;
        }
        await api.worker('delivery-ack', receipt);
      } catch (error) {
        console.warn('Pengiriman Myoui akan dicoba ulang.', { status: error.status, name: error.name });
      }
    }
    cursor = batch.nextCursor;
  } while (cursor && !stopping);
}

async function pollDeliveries() {
  if (polling || stopping) return;
  polling = true;
  try {
    if (Date.now() - lastHeartbeat >= 4 * 60_000) {
      await api.worker('heartbeat', { phone: botPhone });
      lastHeartbeat = Date.now();
    }
    await sendBatch('poll-stop-loss');
    await sendBatch('poll');
  } catch (error) {
    console.warn('Antrean Scanner belum dapat dimuat.', { status: error.status, name: error.name });
  } finally {
    polling = false;
  }
}

client.on('qr', (code) => {
  if (!pairOnly || !process.stdout.isTTY) {
    console.error('Sesi WhatsApp perlu ditautkan melalui mode pairing interaktif.');
    void shutdown(78);
    return;
  }
  console.log('Pindai QR dengan WhatsApp Business Myoui dari menu Perangkat tertaut.');
  qrcode.generate(code, { small: true });
});

client.on('ready', async () => {
  if (stopping) return;
  if (pairOnly) {
    console.info('WhatsApp Myoui terhubung. Menyimpan sesi.');
    await delay(4_000);
    await shutdown(0);
    return;
  }
  try {
    const identity = client.info?.wid?._serialized;
    botPhone = await resolveSenderPhone(client, identity).catch(() => null);
    ledger = fs.openSync(ledgerPath, 'a+', 0o600);
    sent = new Set(fs.readFileSync(ledgerPath, 'utf8').split('\n').filter(Boolean));
    console.info('Konektor WhatsApp Myoui siap.');
    pollTimer = setInterval(() => { void pollDeliveries(); }, 30_000);
    void pollDeliveries();
  } catch (error) {
    console.error('Konektor Myoui gagal memuat status lokal.', { name: error.name, code: error.code });
    await shutdown(1);
  }
});

client.on('message', async (message) => {
  if (!sent || stopping || message.fromMe || message.type !== 'chat' || !senderPattern.test(message.from ?? '')) return;
  const id = messageId(message);
  const text = typeof message.body === 'string' ? message.body.trim() : '';
  if (!id || !text) return;
  const code = text.toUpperCase();
  try {
    const phone = await resolveSenderPhone(client, message.from).catch(() => null);
    if (scannerPairingCode.test(code)) {
      await api.worker('claim', { code, phone, senderId: message.from });
      await sendOnce(`pair:${id}`, message.from,
        'WhatsApp terhubung ke SETicker. Kamu bisa bertanya tentang saham, pantauan, dan posisi Jurnal. Buka Pengaturan SETicker untuk mengaktifkan ringkasan harian atau peringatan stop-loss.');
      return;
    }
    const response = await api.worker('chat', { id, text: text.slice(0, 1200), phone, senderId: message.from }, 58_000);
    if (response.reply) await sendOnce(response.id, message.from, response.reply);
  } catch (error) {
    console.warn('Pesan Scanner belum diproses.', { status: error.status, name: error.name });
  }
});

client.on('auth_failure', () => { void shutdown(78); });
client.on('disconnected', (reason) => { void shutdown(reason === 'LOGOUT' ? 78 : 1); });
process.once('SIGINT', () => { void shutdown(0); });
process.once('SIGTERM', () => { void shutdown(0); });

client.initialize().catch((error) => {
  console.error('Chromium untuk Myoui gagal dimulai.', error.message);
  void shutdown(1);
});
