// Çalma listesi linkiyle oynama: Spotify ve YouTube Music linkleri.
// Tarayıcı bu listeleri doğrudan okuyamadığı için küçük bir yardımcı sunucu (worker/) kullanılır.
import { PROXY_URL } from './config.js';
import { saveLibrary } from './library.js';
import * as yt from './youtube.js';

// "https://open.spotify.com/playlist/ID?si=..", "spotify:playlist:ID", ".../intl-tr/album/ID" vb.
function spotifyFrom(text) {
  const t = (text || '').trim();
  let m = t.match(/open\.spotify\.com\/(?:intl-[a-z-]+\/)?(playlist|album)\/([A-Za-z0-9]{10,40})/);
  if (!m) m = t.match(/^spotify:(playlist|album):([A-Za-z0-9]{10,40})$/);
  return m ? { kind: m[1], id: m[2] } : null;
}

// Link hangi servise ait: { type: 'spotify', kind, id } | { type: 'youtube', id } | null
export function parseLink(text) {
  const sp = spotifyFrom(text);
  if (sp) return { type: 'spotify', ...sp };
  const id = yt.playlistIdFrom(text);
  return id ? { type: 'youtube', id } : null;
}

async function fetchSpotifyLink({ kind, id }) {
  if (!PROXY_URL) throw new Error('Spotify liste linki özelliği henüz ayarlanmadı.');
  let res;
  try {
    res = await fetch(`${PROXY_URL}/spotify/${kind}/${id}`);
  } catch {
    throw new Error('Spotify listesine ulaşılamadı. İnternet bağlantını kontrol edip tekrar dene.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Spotify listesi okunamadı (${res.status}).`);
  const tracks = (data.tracks || []).map((t, i) => ({
    id: `link-${id}-${i}-${t.id}`,
    uri: '',
    name: t.name,
    artists: t.artists?.length ? t.artists : ['Bilinmeyen'],
    artistIds: [],
    album: '',
    year: null,
    image: '',
    duration: t.duration || 0,
    url: `https://open.spotify.com/track/${t.id}`,
  }));
  return { name: data.name || '', tracks };
}

// Linkteki listeyi yükler ve 'playlist' kütüphanesi olarak saklar.
export async function fetchLink(link, onProgress) {
  if (link.type === 'youtube') throw new Error('Şimdilik sadece Spotify çalma listesi linkleri destekleniyor. YouTube Music linkleri henüz çalışmıyor.');
  const { tracks } = await fetchSpotifyLink(link);
  onProgress?.(tracks.length, tracks.length, tracks.length);
  const lib = saveLibrary('playlist', tracks);
  lib.playlistId = link.id;
  return lib;
}

// ---------- CSV ile liste yükleme (Exportify gibi araçların indirdiği dosya) ----------

// Tırnaklı alanları, çift tırnağı ve alan içi satır sonlarını anlayan küçük CSV okuyucu.
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some(x => x !== '')) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some(x => x !== '')) rows.push(row);
  return rows;
}

const norm = s => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const COLS = {
  name: ['trackname', 'name', 'title', 'tracktitle', 'songname', 'song'],
  artists: ['artistnames', 'artistname', 'artists', 'artist', 'artistsname'],
  album: ['albumname', 'album'],
  date: ['releasedate', 'albumreleasedate', 'year'],
  duration: ['durationms', 'duration', 'tracklengthms'],
  uri: ['trackuri', 'spotifyuri', 'uri', 'trackurl', 'spotifyurl'],
};
const MAX_CSV_TRACKS = 20000;

// CSV metninden oyunun şarkı biçimine çevirir. Tanınmayan dosyada anlaşılır bir hata verir.
export function tracksFromCsv(text) {
  const rows = parseCsv(text);
  if (rows.length < 2) throw new Error('Bu dosyada şarkı bulunamadı.');
  const header = rows[0].map(norm);
  const col = {};
  for (const [key, names] of Object.entries(COLS)) col[key] = header.findIndex(h => names.includes(h));
  if (col.name < 0 || col.artists < 0) {
    throw new Error('Bu dosyada şarkı adı ve sanatçı sütunları bulunamadı. Exportify ile indirdiğin CSV dosyasını yükle.');
  }
  const tracks = [];
  const seen = new Set();
  for (const r of rows.slice(1)) {
    const name = (r[col.name] || '').trim();
    const artists = (r[col.artists] || '').split(';').map(a => a.trim()).filter(Boolean);
    if (!name || !artists.length) continue;
    const key = `${name.toLowerCase()}|${artists[0].toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const id = (r[col.uri] || '').match(/track[:/]([A-Za-z0-9]{10,40})/)?.[1] || '';
    const year = Number((r[col.date] || '').match(/\d{4}/)?.[0]) || null;
    const raw = Number(r[col.duration]) || 0;
    tracks.push({
      id: `csv-${tracks.length}-${id || 'x'}`,
      uri: '',
      name,
      artists,
      artistIds: [],
      album: col.album >= 0 ? (r[col.album] || '').trim() : '',
      year,
      image: '',
      duration: raw > 0 && raw < 3600 ? raw * 1000 : raw, // saniye ya da milisaniye
      url: id ? `https://open.spotify.com/track/${id}` : '',
    });
    if (tracks.length >= MAX_CSV_TRACKS) break;
  }
  if (!tracks.length) throw new Error('Bu dosyada çalınabilir şarkı bulunamadı.');
  return tracks;
}

export function saveCsvLibrary(tracks) {
  return saveLibrary('playlist', tracks);
}
