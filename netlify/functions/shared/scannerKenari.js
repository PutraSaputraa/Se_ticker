const defaultModel = 'kenari-free';
const defaultFallback = 'kenari-free';

function canRetry(status, code) {
  return status == null || [402, 404, 408, 429].includes(status) || status >= 500
    || (status === 400 && code === 'model_not_found') || (status === 403 && code === 'subscribers_only');
}

export async function scannerCompletion(messages, maxTokens = 650, fetchImpl = fetch, timeoutMs = 34_000) {
  const key = process.env.KENARI_API_KEY?.trim();
  if (!key) {
    console.warn('KENARI_API_KEY belum tersedia pada fungsi Myoui.');
    return null;
  }
  const models = [...new Set([
    process.env.KENARI_MODEL?.trim() || defaultModel,
    process.env.KENARI_FALLBACK_MODEL?.trim() || defaultFallback,
  ])];
  const deadline = Date.now() + timeoutMs;

  for (const [index, model] of models.entries()) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    try {
      const response = await fetchImpl('https://kenari.id/v1/chat/completions', {
        method: 'POST',
        headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          model, messages, stream: false, temperature: 0, max_tokens: maxTokens, reasoning: { enabled: false },
        }),
        signal: AbortSignal.timeout(Math.max(1, Math.floor(remaining / (models.length - index)))),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        console.warn('Kenari Scanner HTTP', { model, status: response.status, code: data?.error?.code });
        if (canRetry(response.status, data?.error?.code || data?.error?.type)) continue;
        return null;
      }
      const choice = data?.choices?.[0];
      if (choice?.finish_reason === 'content_filter') return null;
      const text = choice?.message?.content;
      if (choice?.finish_reason !== 'length' && typeof text === 'string' && text.trim()) return { text: text.trim(), model };
      console.warn('Kenari Scanner belum memberi jawaban lengkap.', { model, finish: choice?.finish_reason });
    } catch (error) {
      console.warn('Koneksi Kenari Scanner gagal.', { model, name: error.name });
    }
  }
  return null;
}

export async function searchStockSources(query) {
  const key = process.env.KENARI_API_KEY?.trim();
  if (!key || !query) return [];
  try {
    const response = await fetch('https://kenari.id/v1/web/search', {
      method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ query, max_results: 4 }), signal: AbortSignal.timeout(6_000),
    });
    if (!response.ok) return [];
    const { results } = await response.json();
    return (Array.isArray(results) ? results : []).filter(({ url }) => typeof url === 'string' && /^https?:\/\//i.test(url))
      .slice(0, 4).map(({ title, url, content }) => ({ title: String(title || '').slice(0, 130), url, content: String(content || '').slice(0, 550) }));
  } catch {
    return [];
  }
}
