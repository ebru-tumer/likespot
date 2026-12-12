// Oyun kuralları: zorluklar, şarkı seçimi, cevap kontrolü ve istatistikler.
import { normalize, cleanTitle, searchText } from './players.js';

// Her zorlukta klipler aynı ve cevap hep yazılarak verilir.
// Zorluk; şarkının popülerliği (bkz. Picker.tierSlice) ve klibin yeriyle artar.
// Klip, adımlar boyunca aynı noktadan başlar; sadece uzar.
const CLIPS = [0.1, 0.5, 2, 4, 8, 15];

export const DIFFICULTIES = {
  easy:       { label: 'Kolay',    clips: CLIPS, mode: 'type', offset: 'start',  mult: 1,
                color: '#22c55e', on: '#06210f', hint: 'En bilinen şarkıların · tanıdık yerden' },
  medium:     { label: 'Orta',     clips: CLIPS, mode: 'type', offset: 'random', mult: 2,
                color: '#facc15', on: '#2a2104', hint: 'Bilinen şarkıların · rastgele yerden' },
  hard:       { label: 'Zor',      clips: CLIPS, mode: 'type', offset: 'start',  mult: 3,
                color: '#fb923c', on: '#2b1406', hint: 'Orta popülerlikte şarkılar · tanıdık yerden' },
  expert:     { label: 'Uzman',    clips: CLIPS, mode: 'type', offset: 'random', mult: 4,
                color: '#f87171', on: '#2b0b0b', hint: 'Az bilinen şarkılar · rastgele yerden' },
  impossible: { label: 'İmkânsız', clips: CLIPS, mode: 'type', offset: 'random', mult: 5,
                color: '#a855f7', on: '#ffffff', hint: 'En az bilinen şarkıların · rastgele yerden' },
};

export const ERAS = {
  all: () => true,
  classic: y => y && y < 2000,
  '2000s': y => y >= 2000 && y < 2010,
  '2010s': y => y >= 2010 && y < 2020,
  '2020s': y => y >= 2020,
};

export function sameTitle(a, b) {
  const x = normalize(cleanTitle(a));
  const y = normalize(cleanTitle(b));
  return x === y || x.replace(/ /g, '') === y.replace(/ /g, '');
}

export function isCorrect(question, track, guess) {
  if (question === 'artist') {
    const g = normalize(guess);
    return track.artists.some(a => normalize(a) === g);
  }
  return sameTitle(track.name, guess);
}

export function points(difficulty, step) {
  const d = DIFFICULTIES[difficulty];
  return (d.clips.length - step) * d.mult;
}

const shuffle = arr => {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

export function makeChoices(question, track, tracks, count = 4) {
  const correct = question === 'artist' ? track.artists[0] : cleanTitle(track.name);
  const seen = new Set([normalize(correct)]);
  const options = [correct];
  for (const t of shuffle(tracks)) {
    if (options.length >= count) break;
    const label = question === 'artist' ? t.artists[0] : cleanTitle(t.name);
    const key = normalize(label);
    if (!key || seen.has(key)) continue;
    if (question === 'artist' && track.artists.some(a => normalize(a) === key)) continue;
    seen.add(key);
    options.push(label);
  }
  return shuffle(options);
}

// Yazarak cevaplarken gösterilecek öneriler.
// localeCompare her karşılaştırmada dil verisini yeniden kurar; tek bir Collator çok daha hızlıdır.
const TR_COLLATOR = new Intl.Collator('tr');

export function buildIndex(question, tracks) {
  const map = new Map();
  for (const t of tracks) {
    if (question === 'artist') {
      for (const a of t.artists) {
        const key = normalize(a);
        if (key && !map.has(key)) map.set(key, { label: a, sub: '', value: a, search: searchText(a) });
      }
    } else {
      const title = cleanTitle(t.name);
      const key = normalize(title) + '|' + normalize(t.artists[0]);
      if (!map.has(key)) {
        map.set(key, { label: title, sub: t.artists.join(', '), value: title,
                       search: searchText(`${title} ${t.artists.join(' ')}`) });
      }
    }
  }
  return [...map.values()].sort((a, b) => TR_COLLATOR.compare(a.label, b.label));
}

// Tüm eşleşmeleri bulur, en iyi eşleşenler üstte olacak şekilde sıralar:
// adı yazılanla başlayanlar, sonra bir kelimesi yazılanla başlayanlar, sonra adında geçenler,
// en son sadece sanatçı adı eşleşenler. Aynı basamakta Deezer popülerliği yüksek olan şarkı üstte çıkar.
export function suggest(index, text, limit = 8) {
  return rankItems(index, text, limit);
}

// Aynı şarkı (ad + ilk sanatçı) birden fazla kaynaktan gelirse bir kez gösterilir.
export function rankItems(items, text, limit = 8) {
  const query = normalize(text);
  const words = query.split(' ').filter(Boolean);
  if (!words.length) return [];
  const rank = item => {
    const label = normalize(item.label);
    if (label.startsWith(query)) return 0;
    if (item.sub && normalize(item.sub.split(',')[0]) === query) return 0; // sanatçı adı aynen yazıldı
    if (item.sub && normalize(item.sub).startsWith(query)) return 1;
    if (label.split(' ').some(w => w.startsWith(words[0]))) return 2;
    if (label.includes(words[0])) return 3;
    return 4;
  };
  const seen = new Set();
  return items
    .filter(item => words.every(w => item.search.includes(w)))
    .filter(item => {
      const key = `${normalize(item.label)}|${normalize((item.sub || '').split(',')[0])}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map((item, i) => ({ item, r: rank(item), i }))
    .sort((a, b) => a.r - b.r || (b.item.pop ?? -1) - (a.item.pop ?? -1) || a.i - b.i)
    .slice(0, limit)
    .map(x => x.item);
}

// Çalınanların geçmişi tarayıcıda saklanır; sayfa yenilense de aynı şarkılar baştan dönmez.
const KEY_HISTORY = 'ls.history';
const HISTORY_MAX = 3000;
// Bir zorluk diliminde en az bu kadar şarkı olsun; küçük listelerde dilimler birbirine taşar.
const MIN_TIER = 40;

function loadHistory() {
  try {
    const list = JSON.parse(localStorage.getItem(KEY_HISTORY));
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

// Havuzdaki her şarkı bir kez çalmadan tekrar etmeden rastgele şarkı seçer.
export class Picker {
  constructor() {
    this.recent = loadHistory(); // eskiden yeniye
    this.bad = new Set();
  }

  // Dil filtresi kesindir; dönem filtresi eşleşme yoksa (ör. yılı bilinmeyen demo şarkıları) gevşer.
  pool(tracks, era, lang = 'all') {
    const test = ERAS[era] || ERAS.all;
    const usable = tracks.filter(t => !this.bad.has(t.id) && (lang === 'all' || t.lang === lang));
    const filtered = usable.filter(t => test(t.year));
    return filtered.length ? filtered : usable;
  }

  // tier: 0 (en popüler beşte bir) ... 4 (en az bilinen beşte bir). Popülerlik henüz taranmadıysa
  // ya da liste çok küçükse tüm havuz kullanılır.
  static tierSlice(pool, tier) {
    if (tier == null || pool.length < 15) return pool;
    const known = pool.filter(t => t.pop != null).length;
    if (known < pool.length * 0.5) return pool;
    const sorted = [...pool].sort((a, b) => (b.pop ?? 0) - (a.pop ?? 0));
    // Dilim, sıralamadaki beşte birlik yerinin etrafında; en az MIN_TIER şarkı içerir.
    const size = Math.min(sorted.length, Math.max(Math.ceil(sorted.length / 5), MIN_TIER));
    const start = Math.round((sorted.length - size) * tier / 4);
    return sorted.slice(start, start + size);
  }

  // byGroup: popülerlik her grubun (ör. her oyunun) kendi içinde sıralanır; böylece Kolay'da
  // her oyunun en bilinen parçaları gelir, az dinlenen bir oyun tamamen İmkânsız'a düşmez.
  static groupedTierSlice(pool, tier) {
    const groups = new Map();
    for (const t of pool) {
      const key = t.artists[0];
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(t);
    }
    return [...groups.values()].flatMap(g => {
      if (g.length < 5 || g.filter(t => t.pop != null).length < g.length * 0.5) return g;
      const sorted = [...g].sort((a, b) => (b.pop ?? 0) - (a.pop ?? 0));
      const size = sorted.length / 5;
      return sorted.slice(Math.floor(tier * size), Math.floor((tier + 1) * size));
    });
  }

  next(tracks, era, lang, tier, byGroup = false) {
    const all = this.pool(tracks, era, lang);
    const pool = byGroup && tier != null ? Picker.groupedTierSlice(all, tier) : Picker.tierSlice(all, tier);
    if (!pool.length) return null;
    const seen = new Map(this.recent.map((id, i) => [id, i]));
    let list = pool.filter(t => !seen.has(t.id));
    // Hepsi çaldıysa en uzun süredir çalmayan yarıdan seçilir.
    if (!list.length) {
      list = [...pool].sort((a, b) => seen.get(a.id) - seen.get(b.id)).slice(0, Math.ceil(pool.length / 2));
    }
    const track = list[Math.floor(Math.random() * list.length)];
    this.recent = [...this.recent.filter(id => id !== track.id), track.id].slice(-HISTORY_MAX);
    try { localStorage.setItem(KEY_HISTORY, JSON.stringify(this.recent)); } catch { /* yer yoksa sadece bu oturumda */ }
    return track;
  }

  markBad(track) {
    this.bad.add(track.id);
  }
}

const KEY_STATS = 'ls.stats';

export function loadStats() {
  try {
    return { score: 0, streak: 0, best: 0, played: 0, won: 0, ...JSON.parse(localStorage.getItem(KEY_STATS)) };
  } catch {
    return { score: 0, streak: 0, best: 0, played: 0, won: 0 };
  }
}

export function saveStats(stats) {
  localStorage.setItem(KEY_STATS, JSON.stringify(stats));
}
