// POST   /api/messages        -> kirim pesan (publik)
// GET    /api/messages        -> baca pesan (pemilik)
// DELETE /api/messages?key=.. -> hapus pesan (pemilik)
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
const isOwner = (request, env) =>
  !!env.ADMIN_PIN && same(request.headers.get('X-Owner-Pin') || '', String(env.ADMIN_PIN));

export async function onRequestPost({ request, env, waitUntil }) {
  if (!env.DZYX_KV) return J({ error: 'kv-missing' }, 503);
  if (Number(request.headers.get('content-length') || 0) > 5000) return J({ error: 'too-large' }, 413);
  let b;
  try { b = await request.json(); } catch (e) { return J({ error: 'bad-json' }, 400); }
  const text = String((b && b.text) || '').trim().slice(0, 500);
  if (text.length < 5) return J({ error: 'too-short' }, 400);

  // batas sederhana: 1 pesan per IP per menit
  const ip = request.headers.get('CF-Connecting-IP') || 'x';
  const rl = 'rl:' + ip;
  if (await env.DZYX_KV.get(rl)) return J({ error: 'slow-down' }, 429);
  await env.DZYX_KV.put(rl, '1', { expirationTtl: 60 });

  const type = ['Request APK', 'Saran', 'Pesan'].includes(b.type) ? b.type : 'Pesan';
  const id = /^r[a-z0-9]{6,20}$/.test(String(b.id || '')) ? b.id : 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const key = 'msg:' + String(9999999999999 - Date.now()).padStart(13, '0') + ':' + id;
  const item = {
    id, key, type,
    name: String(b.name || '').slice(0, 40),
    contact: String(b.contact || '').slice(0, 60),
    text,
    ts: new Date().toISOString().slice(0, 16).replace('T', ' ')
  };
  await env.DZYX_KV.put(key, JSON.stringify(item), { expirationTtl: 60 * 60 * 24 * 180 });

  // Opsional: notifikasi ke Telegram jika TELEGRAM_BOT_TOKEN & TELEGRAM_CHAT_ID diisi
  if (env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID) {
    const msg = '📩 ' + type + ' baru di DZYX\n' + (item.name || 'Anonim') + (item.contact ? ' • ' + item.contact : '') + '\n\n' + text;
    const p = fetch('https://api.telegram.org/bot' + env.TELEGRAM_BOT_TOKEN + '/sendMessage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT_ID, text: msg })
    }).catch(() => {});
    if (waitUntil) waitUntil(p);
  }
  return J({ ok: true });
}

export async function onRequestGet({ request, env }) {
  if (!env.DZYX_KV) return J({ error: 'kv-missing' }, 503);
  if (!isOwner(request, env)) return J({ error: 'unauthorized' }, 401);
  const list = await env.DZYX_KV.list({ prefix: 'msg:', limit: 40 });
  const items = (await Promise.all(list.keys.map(async (k) => {
    const v = await env.DZYX_KV.get(k.name);
    try { return v ? JSON.parse(v) : null; } catch (e) { return null; }
  }))).filter(Boolean);
  return J({ items });
}

export async function onRequestDelete({ request, env }) {
  if (!env.DZYX_KV) return J({ error: 'kv-missing' }, 503);
  if (!isOwner(request, env)) return J({ error: 'unauthorized' }, 401);
  const key = new URL(request.url).searchParams.get('key') || '';
  if (!key.startsWith('msg:')) return J({ error: 'bad-key' }, 400);
  await env.DZYX_KV.delete(key);
  return J({ ok: true });
}
