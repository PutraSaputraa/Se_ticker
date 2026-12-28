import { getStore } from '@netlify/blobs';
import { imageContentTypes, imageIdPattern, maxImageBytes } from '../../../src/imageFile.js';
import { firebaseConfig, verifyUser } from './firebaseUser.js';

const methods = ['GET', 'PUT', 'DELETE'];
const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
const pngSignature = Buffer.from('89504e470d0a1a0a', 'hex');
const jpegSignature = Buffer.from('ffd8ff', 'hex');

function errorResponse(status, error, extraHeaders) {
  return Response.json({ error }, { status, headers: { ...headers, ...extraHeaders } });
}

function matchesImageFormat(bytes, type) {
  if (type === 'image/png') return bytes.subarray(0, 8).equals(pngSignature);
  if (type === 'image/jpeg') return bytes.subarray(0, 3).equals(jpegSignature);
  return bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP';
}

async function saveImage(request, store, key, duplicateMessage) {
  const contentType = request.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if (!imageContentTypes.includes(contentType)) {
    return errorResponse(415, 'Pilih gambar dalam format PNG, JPG, atau WebP.');
  }
  const sizeMessage = `Ukuran gambar maksimal ${maxImageBytes / 1_000_000} MB.`;
  if (Number(request.headers.get('content-length')) > maxImageBytes) return errorResponse(413, sizeMessage);
  const body = await request.arrayBuffer();
  if (body.byteLength > maxImageBytes) return errorResponse(413, sizeMessage);
  if (!matchesImageFormat(Buffer.from(body), contentType)) {
    return errorResponse(415, 'Isi file tidak cocok dengan format gambar yang dipilih.');
  }

  const saved = await store.set(key, body, { metadata: { contentType }, onlyIfNew: true });
  if (!saved.modified) return errorResponse(409, duplicateMessage);
  return new Response(null, { status: 201, headers });
}

export function createAccountImageHandler({ idParam, storeName, keyFor, label, service, invalidId, duplicateMessage }) {
  return async (request) => {
    if (!methods.includes(request.method)) {
      return errorResponse(405, 'Metode tidak didukung.', { Allow: methods.join(', ') });
    }
    const idToken = request.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1];
    if (!idToken) return errorResponse(401, `Silakan masuk untuk mengakses ${service}.`);

    const id = new URL(request.url).searchParams.get(idParam);
    if (!imageIdPattern.test(id ?? '')) return errorResponse(400, invalidId);
    const config = firebaseConfig();
    if (!config.apiKey || !config.projectId) return errorResponse(503, `Layanan ${service} belum dikonfigurasi.`);

    try {
      const uid = await verifyUser(idToken, config);
      if (!uid) return errorResponse(401, 'Sesi login tidak valid. Silakan masuk kembali.');
      const store = getStore({ name: storeName, consistency: 'strong' });
      const key = keyFor(encodeURIComponent(uid), id);

      if (request.method === 'PUT') return await saveImage(request, store, key, duplicateMessage);
      if (request.method === 'DELETE') {
        await store.delete(key);
        return new Response(null, { status: 204, headers });
      }

      const image = await store.getWithMetadata(key, { type: 'arrayBuffer' });
      if (!image) return errorResponse(404, `${label} tidak ditemukan.`);
      const { contentType } = image.metadata;
      if (!imageContentTypes.includes(contentType)) {
        return errorResponse(415, `Format ${service} yang tersimpan tidak didukung.`);
      }
      return new Response(image.data, {
        headers: { ...headers, 'Content-Type': contentType },
      });
    } catch {
      return errorResponse(503, `Layanan ${service} sedang tidak tersedia. Coba lagi.`);
    }
  };
}
