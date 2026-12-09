// LikeSpot liderlik tablosu (Cloudflare Worker + D1).
//   GET  /board?mode=ost&pid=<rastgele kimlik>  -> ilk 20 + oyuncunun kendi sırası
//   POST /score {mode, pid, name, score, best}  -> oyuncunun o moddaki toplamını günceller
// Saklanan: takma ad, rastgele kimliğin SHA-256 özeti, puan, en iyi seri, zaman. Başka hiçbir şey (IP bile) saklanmaz.
// Not: istemci tarafı olduğu için tam hile koruması yoktur; kaba sınırlar vardır.

const ALLOWED_ORIGINS = ['https://ebru-tumer.github.io', 'http://127.0.0.1:5173', 'http://localhost:5173'];
const MODES = ['spotify', 'youtube', 'playlist', 'both', 'ost', 'charts', 'gamequiz']; // demo bilerek yok
const TOP = 20;
const MAX_SCORE = 1_000_000;
const MAX_STREAK = 5000;
const MIN_GAP_MS = 3000;       // aynı oyuncudan en sık 3 sn'de bir
const BASE_ALLOWANCE = 150;    // bir gönderide izin verilen artış: 150 + geçen saniye × 5
const PER_SECOND = 5;

const BAD = ['amk', 'aq', 'orospu', 'oruspu', 'sik', 'sikik', 'yarrak', 'yarak', 'piç', 'pic', 'got', 'göt', 'ibne', 'pezevenk',
  'kahpe', 'siktir', 'amcik', 'mal', 'gerizekali', 'salak', 'fuck', 'shit', 'bitch', 'cunt', 'dick', 'nigger', 'nigga',
  'faggot', 'whore', 'slut', 'rape', 'hitler', 'nazi', 'dick'];
const BAD_STRICT = BAD.filter(w => w.length >= 5); // kısa/yaygın kelimeler sadece tam eşleşmede

function fold(s) {
  return s.toLowerCase()
    .replace(/ı/g, 'i').replace(/ş/g, 's').replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ö/g, 'o').replace(/ç/g, 'c')
    .replace(/[@4]/g, 'a').replace(/[3]/g, 'e').replace(/[1!|]/g, 'i').replace(/0/g, 'o').replace(/[$5]/g, 's').replace(/7/g, 't');
}
export function badName(name) {
  const f = fold(name);
  const squashed = f.replace(/[^a-z]/g, '');
  const words = f.split(/[^a-z]+/).filter(Boolean);
  const foldedBad = BAD.map(fold);
  if (words.some(w => foldedBad.includes(w))) return true;
  return BAD_STRICT.map(fold).some(w => squashed.includes(w));
}

function cleanName(raw) {
  if (typeof raw !== 'string') return null;
  const name = raw.normalize('NFC').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g, '').replace(/\s+/g, ' ').trim();
  if (name.length < 2 || name.length > 16) return null;
  if (!/^[\p{L}\p{N} _.\-]+$/u.test(name)) return null;
  if (/https?|www|\.com|\.net|\.org/i.test(name)) return null;
  if (badName(name)) return null;
  return name;
}

const cors = origin => ({
  'Access-Control-Allow-Origin': ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Vary': 'Origin',
});

const json = (body, status, origin) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...cors(origin) },
});

async function hashId(pid) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('likespot:' + pid));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
}

const validPid = pid => typeof pid === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(pid);

// Bu sunucu örneğinin belleğinde tutulan kaba hız sınırı (IP'ler saklanmaz, sadece geçici sayaç).
const hits = new Map();
function limited(ip, limit, windowMs) {
  const now = Date.now();
  if (hits.size > 5000) for (const [k, v] of hits) if (now - v.t > windowMs) hits.delete(k);
  const h = hits.get(ip);
  if (!h || now - h.t > windowMs) { hits.set(ip, { t: now, n: 1 }); return false; }
  h.n++;
  return h.n > limit;
}

async function getBoard(url, env, origin) {
  const mode = url.searchParams.get('mode');
  if (!MODES.includes(mode)) return json({ error: 'Geçersiz mod.' }, 400, origin);
  const { results } = await env.DB.prepare(
    'SELECT name, score, best FROM scores WHERE mode = ? AND score > 0 ORDER BY score DESC, updated ASC LIMIT ?'
  ).bind(mode, TOP).all();
  let me = null;
  const pid = url.searchParams.get('pid');
  if (validPid(pid)) {
    const h = await hashId(pid);
    const row = await env.DB.prepare('SELECT name, score, best FROM scores WHERE mode = ? AND pid = ?').bind(mode, h).first();
    if (row && row.score > 0) {
      const ahead = await env.DB.prepare(
        'SELECT COUNT(*) AS c FROM scores WHERE mode = ? AND (score > ? OR (score = ? AND updated < (SELECT updated FROM scores WHERE mode = ? AND pid = ?)))'
      ).bind(mode, row.score, row.score, mode, h).first();
      const total = await env.DB.prepare('SELECT COUNT(*) AS c FROM scores WHERE mode = ? AND score > 0').bind(mode).first();
      me = { rank: ahead.c + 1, total: total.c, name: row.name, score: row.score, best: row.best };
    }
  }
  const top = results.map((r, i) => ({ rank: i + 1, name: r.name, score: r.score, best: r.best }));
  return json({ mode, top, me }, 200, origin);
}

async function postScore(request, env, origin) {
  let body;
  try { body = await request.json(); } catch { return json({ error: 'Geçersiz istek.' }, 400, origin); }
  const { mode, pid } = body || {};
  const score = body?.score, best = body?.best;
  if (!MODES.includes(mode)) return json({ error: 'Geçersiz mod.' }, 400, origin);
  if (!validPid(pid)) return json({ error: 'Geçersiz kimlik.' }, 400, origin);
  const name = cleanName(body.name);
  if (!name) return json({ error: 'Bu takma ad kullanılamaz. 2-16 harf/rakam olsun, uygunsuz kelime içermesin.' }, 422, origin);
  if (!Number.isInteger(score) || score < 0 || score > MAX_SCORE) return json({ error: 'Geçersiz puan.' }, 400, origin);
  if (!Number.isInteger(best) || best < 0 || best > MAX_STREAK) return json({ error: 'Geçersiz seri.' }, 400, origin);

  const h = await hashId(pid);
  const now = Date.now();
  const row = await env.DB.prepare('SELECT score, best, updated FROM scores WHERE mode = ? AND pid = ?').bind(mode, h).first();
  if (row && now - row.updated < MIN_GAP_MS) return json({ error: 'Çok sık gönderildi.' }, 429, origin);

  let newScore = score, newBest = best;
  if (row) {
    // Puan yalnızca artar; artış, geçen süreye göre kaba bir üst sınırı aşamaz.
    const allowed = BASE_ALLOWANCE + Math.floor((now - row.updated) / 1000) * PER_SECOND;
    newScore = Math.min(Math.max(score, row.score), row.score + allowed);
    newBest = Math.min(Math.max(best, row.best), row.best + Math.max(50, Math.floor(allowed / 6)));
  } else {
    newScore = Math.min(score, BASE_ALLOWANCE * 4);
    newBest = Math.min(best, 100);
  }
  await env.DB.prepare(
    `INSERT INTO scores (mode, pid, name, score, best, updated) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (mode, pid) DO UPDATE SET name = excluded.name, score = excluded.score, best = excluded.best, updated = excluded.updated`
  ).bind(mode, h, name, newScore, newBest, now).run();
  return json({ ok: true, score: newScore, best: newBest }, 200, origin);
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(origin) });
    // Tarayıcı dışı ya da başka siteden gelen istekleri reddet (CORS tek başına yazmayı engellemez).
    if (!ALLOWED_ORIGINS.includes(origin)) return json({ error: 'İzin yok.' }, 403, origin);
    const ip = request.headers.get('CF-Connecting-IP') || 'x';
    try {
      if (url.pathname === '/board' && request.method === 'GET') {
        if (limited('g' + ip, 60, 60_000)) return json({ error: 'Çok fazla istek.' }, 429, origin);
        return await getBoard(url, env, origin);
      }
      if (url.pathname === '/score' && request.method === 'POST') {
        if (limited('p' + ip, 30, 60_000)) return json({ error: 'Çok fazla istek.' }, 429, origin);
        return await postScore(request, env, origin);
      }
    } catch (e) {
      return json({ error: 'Sunucu hatası.' }, 500, origin);
    }
    return json({ error: 'Bulunamadı.' }, 404, origin);
  },
};
