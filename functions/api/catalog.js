// GET  /api/catalog  -> katalog untuk semua pengunjung
// PUT  /api/catalog  -> simpan katalog (khusus pemilik, header X-Owner-Pin)
const J = (d, s = 200) =>
  new Response(JSON.stringify(d), {
    status: s,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  });

function same(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

export async function onRequestGet({ env }) {
  if (!env.DZYX_KV) return J({ error: 'kv-missing' }, 503);
  const raw = await env.DZYX_KV.get('catalog');
  return new Response(raw || '{"apps":null}', {
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  });
}

export async function onRequestPut({ request, env }) {
  if (!env.DZYX_KV) return J({ error: 'kv-missing' }, 503);
  if (!env.ADMIN_PIN || !same(request.headers.get('X-Owner-Pin') || '', String(env.ADMIN_PIN))) {
    return J({ error: 'unauthorized' }, 401);
  }
  const text = await request.text();
  if (text.length > 20 * 1024 * 1024) return J({ error: 'too-large' }, 413);
  let body;
  try { body = JSON.parse(text); } catch (e) { return J({ error: 'bad-json' }, 400); }
  if (!body || !Array.isArray(body.apps)) return J({ error: 'bad-body' }, 400);
  await env.DZYX_KV.put('catalog', JSON.stringify({ apps: body.apps, updated: Date.now() }));
  return J({ ok: true });
}
