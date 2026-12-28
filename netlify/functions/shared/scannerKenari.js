const defaultModel = 'agnes-2-5-flash:free';
const defaultFallback = 'kenari-free';

function canRetry(status, code) {
  return status == null || [402, 404, 408, 429].includes(status) || status >= 500
    || (status === 400 && code === 'model_not_found') || (status === 403 && code === 'subscribers_only');
}

export async function scannerCompletion(messages, maxTokens = 650, fetchImpl = fetch) {
  const key = process.env.KENARI_API_KEY?.trim();
  if (!key) return null;
  const models = [...new Set([
    process.env.KENARI_MODEL?.trim() || defaultModel,
    process.env.KENARI_FALLBACK_MODEL?.trim() || defaultFallback,
  ])];
  const deadline = Date.now() + 22_000;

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
        console.warn('Kenari Scanner HTTP', { model, status: response.status });
        if (canRetry(response.status, data?.error?.code || data?.error?.type)) continue;
        return null;
      }
      const choice = data?.choices?.[0];
      if (choice?.finish_reason === 'content_filter') return null;
      const text = choice?.message?.content;
      if (choice?.finish_reason !== 'length' && typeof text === 'string' && text.trim()) return { text: text.trim(), model };
    } catch (error) {
      console.warn('Koneksi Kenari Scanner gagal.', { model, name: error.name });
    }
  }
  return null;
}
