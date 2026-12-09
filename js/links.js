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
