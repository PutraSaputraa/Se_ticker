export function firebaseConfig() {
  if (process.env.NETLIFY_DEV === 'true' && process.env.VITE_FIREBASE_USE_EMULATORS === 'true') {
    return {
      projectId: 'demo-seticker',
      apiKey: 'demo-api-key',
      origin: 'http://127.0.0.1:9099/identitytoolkit.googleapis.com',
    };
  }
  return {
    projectId: process.env.VITE_FIREBASE_PROJECT_ID?.trim(),
    apiKey: process.env.VITE_FIREBASE_API_KEY?.trim(),
    origin: 'https://identitytoolkit.googleapis.com',
  };
}

export async function verifyUser(idToken, { projectId, apiKey, origin }) {
  let claims;
  try {
    claims = JSON.parse(Buffer.from(idToken.split('.')[1], 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (claims?.aud !== projectId || claims.iss !== `https://securetoken.google.com/${projectId}` ||
    typeof claims.sub !== 'string' || !claims.sub || claims.sub.length > 128) return null;

  // Use the account returned by Firebase after it validates the token.
  const url = new URL(`${origin}/v1/accounts:lookup`);
  url.searchParams.set('key', apiKey);
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idToken }),
    signal: AbortSignal.timeout(8000),
  });
  if (response.status === 400 || response.status === 401) return null;
  if (!response.ok) throw new Error('Verifikasi Firebase gagal.');
  const { users } = await response.json();
  const user = users?.[0];
  return user?.localId === claims.sub && !user.disabled ? user.localId : null;
}
