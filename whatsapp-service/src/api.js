import os from 'node:os';
import path from 'node:path';

export const stateDirectory = process.env.SCANNER_WA_STATE_DIR || process.env.STATE_DIRECTORY
  || path.join(os.homedir(), '.local', 'share', 'myoui-scanner');

export function scannerApi() {
  const site = new URL(process.env.SCANNER_SITE_URL ?? 'https://seticker.netlify.app');
  const key = process.env.SCANNER_WA_CONNECTOR_KEY?.trim();
  if (site.protocol !== 'https:' || site.username || site.password || !key) {
    throw new Error('URL SETicker atau kunci konektor belum tersedia.');
  }

  async function request(name, { method = 'GET', params, body, worker = false, timeoutMs = 15_000 } = {}) {
    const url = new URL(`/.netlify/functions/${name}`, site);
    if (params) url.search = new URLSearchParams(params);
    const response = await fetch(url, {
      method, redirect: 'error', signal: AbortSignal.timeout(timeoutMs),
      headers: worker ? { 'content-type': 'application/json', 'x-scanner-connector-key': key } : undefined,
      body: body == null ? undefined : JSON.stringify(body),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data) {
      throw Object.assign(new Error(data?.error || `${name} HTTP ${response.status}`), { status: response.status });
    }
    return data;
  }

  return {
    worker: (action, body, timeoutMs) => request('scanner-whatsapp-worker', {
      method: 'POST', body: { ...body, action }, worker: true, timeoutMs,
    }),
    start: (mode, region, collectStage2) => request('breakout-start', {
      method: 'POST', params: { mode, region, lang: 'id', ...(collectStage2 && { assistant: 'stage2' }) }, worker: collectStage2,
    }),
    status: (jobId) => request('breakout-status', { params: { jobId } }),
  };
}
