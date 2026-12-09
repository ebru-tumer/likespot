// LikeSpot yardımcı sunucusu (Cloudflare Worker). Tarayıcının doğrudan okuyamadığı iki şeyi yapar:
//  - /spotify/<playlist|album>/<id>: Spotify'ın herkese açık gömme sayfasından şarkı listesini okur.
//  - /yt/playlistItems?...: YouTube Data API'sine sadece çalma listesi öğeleri için istek atar;
//    API anahtarı burada (YT_KEY gizli değişkeni) durur, siteye ve repoya girmez.
// Sadece LikeSpot sitesinden gelen isteklere cevap verir.

const ALLOWED_ORIGINS = ['https://ebru-tumer.github.io', 'http://127.0.0.1:5173', 'http://localhost:5173'];

function cors(origin) {
  return {
    'Access-Control-Allow-Origin': ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
    'Vary': 'Origin',
  };
}

function json(body, status, origin) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=300', ...cors(origin) },
  });
}

const clean = s => (s || '').replace(/\u00a0/g, ' ').trim();

async function spotifyList(kind, id, origin) {
  const res = await fetch(`https://open.spotify.com/embed/${kind}/${id}`, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; LikeSpot)', 'Accept-Language': 'en' },
  });
  if (!res.ok) return json({ error: 'Liste bulunamadı. Listenin herkese açık olduğundan emin ol.' }, 404, origin);
  const html = await res.text();
  const m = html.match(/<script id="__NEXT_DATA__" type="application\/json">(.*?)<\/script>/s);
  if (!m) return json({ error: 'Spotify sayfası okunamadı.' }, 502, origin);
  let entity;
  try {
    entity = JSON.parse(m[1]).props.pageProps.state.data.entity;
  } catch {
    return json({ error: 'Spotify sayfası beklenmedik bir biçimde geldi.' }, 502, origin);
  }
  const tracks = (entity.trackList || [])
    .filter(t => t.title && t.uri?.startsWith('spotify:track:'))
    .map(t => ({
      id: t.uri.split(':')[2],
      name: clean(t.title),
      artists: clean(t.subtitle).split(/\s*,\s*/).filter(Boolean),
      duration: t.duration || 0,
    }));
  return json({ name: clean(entity.title || entity.name), tracks }, 200, origin);
}

async function youtubeItems(url, env, origin) {
  const playlistId = url.searchParams.get('playlistId');
  if (!playlistId || !/^[\w-]{10,64}$/.test(playlistId)) return json({ error: 'Geçersiz liste.' }, 400, origin);
  const params = new URLSearchParams({ part: 'snippet', playlistId, maxResults: '50', key: env.YT_KEY });
  const pageToken = url.searchParams.get('pageToken');
  if (pageToken && /^[\w-]{1,200}$/.test(pageToken)) params.set('pageToken', pageToken);
  const res = await fetch(`https://www.googleapis.com/youtube/v3/playlistItems?${params}`);
  // Anahtar cevabın içinde geri dönmesin.
  const text = (await res.text()).replaceAll(env.YT_KEY, '');
  return new Response(text, {
    status: res.status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=300', ...cors(origin) },
  });
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    if (request.method === 'OPTIONS') return new Response(null, { headers: { ...cors(origin), 'Access-Control-Allow-Methods': 'GET' } });
    // Tarayıcıdan gelen istekler sadece izinli adreslerden olabilir.
    if (origin && !ALLOWED_ORIGINS.includes(origin)) return json({ error: 'İzin yok.' }, 403, origin);
    const url = new URL(request.url);
    const parts = url.pathname.split('/').filter(Boolean);
    try {
      if (parts[0] === 'spotify' && ['playlist', 'album'].includes(parts[1]) && /^[A-Za-z0-9]{10,40}$/.test(parts[2] || '')) {
        return await spotifyList(parts[1], parts[2], origin);
      }
      if (parts[0] === 'yt' && parts[1] === 'playlistItems') return await youtubeItems(url, env, origin);
    } catch {
      return json({ error: 'Sunucu hatası.' }, 502, origin);
    }
    return json({ error: 'Bulunamadı.' }, 404, origin);
  },
};
