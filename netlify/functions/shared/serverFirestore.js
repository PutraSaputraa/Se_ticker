import { Firestore } from '@google-cloud/firestore';

let firestore;

export function serverFirestore() {
  if (firestore) return firestore;
  if (process.env.NETLIFY_DEV === 'true' && process.env.FIRESTORE_EMULATOR_HOST) {
    firestore = new Firestore({ projectId: 'demo-seticker' });
    return firestore;
  }

  const projectId = process.env.VITE_FIREBASE_PROJECT_ID?.trim();
  let key;
  try {
    key = JSON.parse(process.env.JOURNAL_FIRESTORE_CREDENTIALS ?? 'null');
  } catch {
    throw new Error('JOURNAL_FIRESTORE_CREDENTIALS harus berupa JSON service account.');
  }
  if (!projectId || key?.project_id !== projectId || !key.client_email || !key.private_key) {
    throw new Error('Service account Firestore belum dikonfigurasi.');
  }

  firestore = new Firestore({
    projectId,
    credentials: { client_email: key.client_email, private_key: key.private_key },
  });
  return firestore;
}
