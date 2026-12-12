// Tahmin yazarken sadece kendi listendeki değil, tüm şarkılar arasından öneri çıkması için
// Deezer'ın herkese açık arama API'si kullanılır. Deezer CORS izin vermediği için JSONP ile çağrılır.
import { normalize, cleanTitle, searchText } from './players.js';

// Deezer popülerlik puanı (0-1.000.000). Altındakiler öneride gösterilmez; çok az bilinen
// aynı isimli şarkılar listeyi doldurmasın. Bilinen Türkçe klasikler ~300-450 bin civarında.
const MIN_TRACK_RANK = 300_000;
const MIN_ARTIST_FANS = 10_000;

const cache = new Map();
let counter = 0;

// Kullanıcı öneri ararken arka plandaki taramalar (popülerlik vb.) bu zamana kadar beklesin;
// yoksa Deezer'ın istek sınırı dolar ve öneriler boş gelir.
let holdUntil = 0;
export const waitForUserSearch = async () => {
  while (Date.now() < holdUntil) await new Promise(r => setTimeout(r, 300));
};

// Deezer kota hatası ({error}) verirse kısa bekleyip yeniden dener.
async function jsonpRetry(url, tries = 3) {
  for (let i = 0; ; i++) {
    const data = await jsonp(url);
    if (!data?.error || i >= tries - 1) return data;
    await new Promise(r => setTimeout(r, 1200 * (i + 1)));
  }
}

export function jsonp(url) {
  return new Promise((resolve, reject) => {
    const cb = `__deezer${++counter}`;
    const script = document.createElement('script');
    const cleanup = () => {
      clearTimeout(timer);
      delete window[cb];
      script.remove();
    };
    const timer = setTimeout(() => { cleanup(); reject(new Error('Deezer zaman aşımı')); }, 5000);
    window[cb] = data => { cleanup(); resolve(data); };
    script.onerror = () => { cleanup(); reject(new Error('Deezer araması yapılamadı')); };
    script.src = `${url}&output=jsonp&callback=${cb}`;
    document.head.appendChild(script);
  });
}

function songItem(t) {
  const title = cleanTitle(t.title_short || t.title);
  const artist = t.artist?.name || '';
  return { label: title, sub: artist, value: title, search: searchText(`${title} ${artist}`), pop: t.rank || 0 };
}

// Yazılan metin bir sanatçı/grup adıysa (ör. "duman"), onun en çok dinlenen şarkılarının tamamı gelir.
async function artistTopTracks(q) {
  const query = normalize(q);
  if (query.length < 2) return [];
  const found = await jsonpRetry(`https://api.deezer.com/search/artist?q=${encodeURIComponent(q)}&limit=5`);
  const artist = (found.data || []).find(a => (a.nb_fan || 0) >= MIN_ARTIST_FANS && normalize(a.name).startsWith(query));
  if (!artist) return [];
  // "En çok dinlenen 100" tek başına yetmez; sanatçının adıyla yapılan aramanın ilk 300 sonucundan
  // o sanatçıya ait olanlar da eklenir, böylece daha az bilinen şarkıları da bulunur.
  const pages = [0, 100, 200].map(i => jsonpRetry(
    `https://api.deezer.com/search?q=${encodeURIComponent(artist.name)}&limit=100&index=${i}`).catch(() => ({})));
  const [top, ...rest] = await Promise.all([
    jsonpRetry(`https://api.deezer.com/artist/${artist.id}/top?limit=100`).catch(() => ({})),
    ...pages,
  ]);
  const seen = new Set();
  const all = [...(top.data || []), ...rest.flatMap(p => (p.data || []).filter(t => t.artist?.id === artist.id))];
  return all.filter(t => !seen.has(t.id) && seen.add(t.id)).map(t => ({ ...t, artist: t.artist || artist }));
}

// question: 'title' -> şarkılar, 'artist' -> sanatçılar.
export async function searchCatalog(question, text) {
  const q = text.trim();
  const key = `${question}|${normalize(q)}`;
  if (cache.has(key)) return cache.get(key);
  const enc = encodeURIComponent(q);
  holdUntil = Date.now() + 3000;
  let items;
  if (question === 'artist') {
    const data = await jsonpRetry(`https://api.deezer.com/search/artist?q=${enc}&limit=15`);
    items = (data.data || [])
      .filter(a => (a.nb_fan || 0) >= MIN_ARTIST_FANS)
      .map(a => ({ label: a.name, sub: '', value: a.name, search: searchText(a.name) }));
  } else {
    // Genel arama sanatçı adını da kapsar: "50 cent" yazınca 50 Cent'in şarkıları gelir.
    const [general, byArtist] = await Promise.all([
      jsonpRetry(`https://api.deezer.com/search?q=${enc}&limit=25`),
      artistTopTracks(q).catch(() => []),
    ]);
    // Çok az dinlenen şarkılar elenir; ama yazılan metin tam olarak bir sanatçının adıysa
    // (ör. "rıza taner") Deezer'da puanı düşük olsa bile o sanatçının şarkıları gösterilir.
    const wanted = normalize(q);
    items = [...(general.data || []).filter(t => (t.rank || 0) >= MIN_TRACK_RANK || normalize(t.artist?.name) === wanted), ...byArtist].map(songItem);
  }
  if (items.length) cache.set(key, items); // boş (kota hatası olabilir) sonuç saklanmasın
  return items;
}
