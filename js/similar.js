// "Benzer şarkı önerileri": oyuncunun kütüphanesinde en çok geçen sanatçılara Deezer'ın
// "benzer sanatçılar" bilgisiyle yenilerini bulur ve onların en çok dinlenen şarkılarını ekler.
// Kütüphanede zaten olan sanatçılar atlanır, yani öneriler oyuncu için yeni şarkılardır.
// Spotify'ın kendi öneri hizmeti yeni uygulamalara kapalı olduğu için Deezer kullanılır (anahtar gerekmez).
import { jsonp } from './catalog.js';
import { cleanTitle, normalize } from './players.js';

const KEY = 'ls.similar.related';
const KEEP_DAYS = 30;
const MAX_SEEDS = 14; // en çok geçen kaç sanatçıdan yola çıkılır
const RELATED_PER_SEED = 3; // her birinden kaç benzer sanatçı
const TOP_PER_ARTIST = 5; // her benzer sanatçıdan kaç şarkı
const GAP = 140; // Deezer hız sınırına takılmamak için istekler arası ms

const wait = ms => new Promise(r => setTimeout(r, ms));

async function dz(path) {
  await wait(GAP);
  const data = await jsonp(`https://api.deezer.com/${path}`);
  if (data?.error) throw new Error(data.error.message || 'Deezer hatası');
  return data?.data || [];
}

// Kütüphanedeki ana sanatçılar, en çok şarkısı olandan başlayarak.
function topArtists(tracks) {
  const count = new Map();
  for (const t of tracks) {
    const name = t.artists?.[0];
    if (name) count.set(name, (count.get(name) || 0) + 1);
  }
  return [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, MAX_SEEDS).map(([name]) => name);
}

function loadRelated() {
  try {
    const c = JSON.parse(localStorage.getItem(KEY));
    if (c && Date.now() - c.at < KEEP_DAYS * 86400000) return c;
  } catch { /* önbellek yok */ }
  return null;
}

// Tohum sanatçı listesinin imzası: kütüphane değişince benzer sanatçılar yeniden bulunur.
const signature = seeds => seeds.map(normalize).sort().join('|');

async function findRelated(seeds, known, onStep) {
  const cached = loadRelated();
  if (cached && cached.sig === signature(seeds)) return cached.artists;
  const artists = [];
  const taken = new Set(known);
  let done = 0;
  for (const name of seeds) {
    try {
      const found = (await dz(`search/artist?q=${encodeURIComponent(name)}&limit=1`))[0];
      if (found && normalize(found.name) === normalize(name)) {
        const related = await dz(`artist/${found.id}/related?limit=12`);
        let added = 0;
        for (const r of related) {
          const n = normalize(r.name);
          if (taken.has(n)) continue; // zaten kütüphanede ya da öneriler arasında
          taken.add(n);
          artists.push({ id: r.id, name: r.name });
          if (++added >= RELATED_PER_SEED) break;
        }
      }
    } catch { /* bu sanatçıyı atla */ }
    onStep?.(++done, seeds.length);
  }
  try {
    localStorage.setItem(KEY, JSON.stringify({ at: Date.now(), sig: signature(seeds), artists }));
  } catch { /* depolama dolu: bu oturumda geçerli */ }
  return artists;
}

function toTrack(t) {
  return {
    id: `dz-${t.id}`,
    uri: '',
    name: cleanTitle(t.title_short || t.title),
    artists: [t.artist?.name || ''],
    artistIds: [],
    album: t.album?.title || '',
    year: null,
    image: t.album?.cover_medium || '',
    duration: (t.duration || 0) * 1000,
    url: t.link || '',
    preview: t.preview,
    pop: t.rank || 0,
    suggested: true,
  };
}

let run = 0;

// Önerileri bulur. onMore(şarkılar) her birkaç sanatçıda ve sonunda çağrılır.
// Önizleme adresleri süreli olduğu için şarkılar önbelleğe alınmaz, her oturumda yeniden alınır.
export async function loadSimilar(libraryTracks, onMore, isActive = () => true) {
  const my = ++run;
  const alive = () => my === run && isActive();
  const known = new Set(libraryTracks.map(t => normalize(t.artists?.[0] || '')).filter(Boolean));
  const seeds = topArtists(libraryTracks);
  if (!seeds.length) return [];
  const artists = await findRelated(seeds, known, null);
  const out = [];
  const seen = new Set(libraryTracks.map(t => `${normalize(t.name)}|${normalize(t.artists?.[0] || '')}`));
  let done = 0;
  for (const a of artists) {
    if (!alive()) return out;
    try {
      for (const t of await dz(`artist/${a.id}/top?limit=${TOP_PER_ARTIST + 3}`)) {
        if (t.readable === false || !t.preview) continue;
        const track = toTrack(t);
        const k = `${normalize(track.name)}|${normalize(track.artists[0])}`;
        if (seen.has(k)) continue;
        seen.add(k);
        out.push(track);
        if (out.filter(x => x.artists[0] === track.artists[0]).length >= TOP_PER_ARTIST) break;
      }
    } catch { /* bu sanatçıyı atla */ }
    if (++done % 6 === 0 && alive()) onMore?.([...out]);
  }
  if (alive()) onMore?.([...out]);
  return out;
}

// Şu anki bulunan öneriler (oyun bir sonraki useTracks çağrısında bunları karıştırır).
export function cancelSimilar() {
  run++;
}
