// Oyun müzikleri modu: hesap bağlamadan, seçilen oyunların resmi soundtrack albümlerinden soru gelir.
// Albümler iTunes'tan çekilir (her parçanın 30 sn önizlemesi var); "sanatçı" yerine oyunun adı tutulur,
// böylece "Oyun" sorusu "bu hangi oyunun müziği?" olur.
import { cleanTitle } from './players.js';

// albums: iTunes albüm (collection) kimlikleri.
// tracks: albümü olmayan oyunlar için tek tek parça kimlikleri (bestecilerin resmi yayınları);
// quiz: true -> sadece "Oyun adını bul" modunda kullanılır (oyun seçme listesinde görünmez).
// names: parçanın oyundaki adı farklıysa (ör. MDK'nın "Fingerbang"i oyunda "Fingerdash").
export const GAMES = [
  { id: 'hollow-knight', name: 'Hollow Knight', albums: [1263341718, 1425627253], aliases: ['hk'] },
  { id: 'silksong', name: 'Hollow Knight: Silksong', albums: [1838949732], aliases: ['hks', 'silk song'] },
  { id: 'balatro', name: 'Balatro', albums: [1793481100] },
  { id: 'pvz', name: 'Plants vs. Zombies', albums: [1489505171], aliases: ['pvz', 'plants vs zombies', 'bitkiler zombilere karsi'] },
  { id: 'jetpack', name: 'Jetpack Joyride', albums: [1717586125, 1174070639, 1722260968], aliases: ['jj'] },
  { id: 'celeste', name: 'Celeste', albums: [1544899658] },
  { id: 'undertale', name: 'Undertale', albums: [6813342945] },
  { id: 'deltarune', name: 'Deltarune', albums: [6813279267, 6813268822, 6813242328] },
  { id: 'stardew', name: 'Stardew Valley', albums: [1158129204] },
  { id: 'minecraft', name: 'Minecraft', albums: [1867885113, 1867890087] },
  { id: 'terraria', name: 'Terraria', albums: [478172081] },
  { id: 'hades', name: 'Hades', albums: [1531339044] },
  { id: 'hades2', name: 'Hades II', albums: [1852248640] },
  { id: 'cuphead', name: 'Cuphead', albums: [1305353572] },
  { id: 'ori', name: 'Ori and the Blind Forest', albums: [971519718], aliases: ['ori'] },
  { id: 'dead-cells', name: 'Dead Cells', albums: [1413811527] },
  { id: 'katana-zero', name: 'Katana Zero', albums: [1462456864] },
  { id: 'portal2', name: 'Portal 2', albums: [1891392601] },
  { id: 'fruit-ninja', name: 'Fruit Ninja', albums: [1596233785] },
  { id: 'angry-birds', name: 'Angry Birds', albums: [1530256320] },
  {
    id: 'geometry-dash', name: 'Geometry Dash', aliases: ['gd'],
    tracks: [
      1276451230, // Stereo Madness — ForeverBound
      695745058, // Back on Track — DJVI
      715004621, // Dry Out — DJVI
      808865837, // Base After Base — DJVI
      795158067, // Can't Let Go — DJVI
      966976377, // Jumper — Waterflame
      525846513, // Time Machine — Waterflame
      794598147, // Cycles — DJVI
      1829740808, // xStep — DJVI
      699354354, // Clutterfunk — Waterflame
      6805992230, // Theory of Everything — dj-Nate
      966976361, // Electroman Adventures — Waterflame
      6805992252, // Clubstep — dj-Nate
      6805992248, // Electrodynamix — dj-Nate
      966977461, // Hexagon Force — Waterflame
      966976364, // Blast Processing — Waterflame
      6805992232, // Theory of Everything 2 — dj-Nate
      1035817358, // Geometrical Dominator — Waterflame
      1718898130, // Deadlocked — F-777
      931500978, // Fingerbang (oyunda Fingerdash) — MDK
    ],
    names: { 931500978: 'Fingerdash', 699354354: 'Clutterfunk' },
  },
  // ---- Sadece "Oyun adını bul" modunda kullanılan oyunlar (resmi soundtrack'ler) ----
  { id: 'witcher3', name: 'The Witcher 3: Wild Hunt', aliases: ['witcher', 'witcher 3', 'geralt'], albums: [1333501415, 1047333250, 1117538060], quiz: true },
  { id: 'skyrim', name: 'The Elder Scrolls V: Skyrim', aliases: ['skyrim', 'elder scrolls'], albums: [1849547039], quiz: true },
  { id: 'halo', name: 'Halo', aliases: ['master chief'], albums: [1682519536, 1682505763, 1682511658, 1682502835], quiz: true },
  { id: 'dark-souls', name: 'Dark Souls', aliases: ['ds', 'ds3'], albums: [1777191189, 1777194407], quiz: true },
  { id: 'elden-ring', name: 'Elden Ring', albums: [1778356905], quiz: true },
  { id: 'persona5', name: 'Persona 5', aliases: ['p5'], albums: [1226945984, 1608896121], quiz: true },
  { id: 'ff7', name: 'Final Fantasy VII', aliases: ['ff7', 'ffvii'], albums: [61018952, 1513522478, 1738190059], quiz: true },
  { id: 'ffx', name: 'Final Fantasy X', aliases: ['ffx'], albums: [62445727], quiz: true },
  { id: 'kingdom-hearts', name: 'Kingdom Hearts', aliases: ['kh'], albums: [1670071081, 1669111674], quiz: true },
  { id: 'sonic', name: 'Sonic the Hedgehog', aliases: ['sonic', 'sonic mania'], albums: [1571062431, 1333859431], quiz: true },
  { id: 'doom', name: 'DOOM', aliases: ['doom eternal'], albums: [1885803215], quiz: true },
  { id: 'rdr2', name: 'Red Dead Redemption 2', aliases: ['rdr2'], albums: [1472300669], quiz: true },
  { id: 'rdr1', name: 'Red Dead Redemption', aliases: ['rdr'], albums: [1655229837], quiz: true },
  { id: 'journey', name: 'Journey', albums: [1553230092], quiz: true },
  { id: 'bastion', name: 'Bastion', albums: [459457260], quiz: true },
  { id: 'transistor', name: 'Transistor', albums: [879693684], quiz: true },
  { id: 'super-meat-boy', name: 'Super Meat Boy', aliases: ['smb'], albums: [6794507345], quiz: true },
  { id: 'shovel-knight', name: 'Shovel Knight', albums: [1170506978, 1299768789, 1578243282, 1444780078], quiz: true },
  { id: 'cyberpunk', name: 'Cyberpunk 2077', aliases: ['cp2077'], albums: [1544457960, 1704850539], quiz: true },
  { id: 'mass-effect', name: 'Mass Effect', aliases: ['me'], albums: [1477893157, 1519358177, 1463125518], quiz: true },
  { id: 'assassins-creed', name: "Assassin's Creed", aliases: ['ac', 'assassins creed'], albums: [1640108379, 1640065664, 1640147477, 1640108719, 1536212285], quiz: true },
  { id: 'god-of-war', name: 'God of War', aliases: ['gow', 'kratos'], albums: [1370190783], quiz: true },
  { id: 'tlou', name: 'The Last of Us', aliases: ['tlou', 'last of us'], albums: [655118434, 1517883607], quiz: true },
  { id: 'uncharted', name: 'Uncharted', aliases: ['nathan drake'], albums: [1553235641, 1553232669, 1553230145, 1553227934], quiz: true },
  { id: 'bioshock', name: 'BioShock', albums: [353081660], quiz: true },
  { id: 'fallout4', name: 'Fallout 4', aliases: ['fallout'], albums: [1849224960], quiz: true },
  { id: 'fallout-nv', name: 'Fallout: New Vegas', aliases: ['new vegas', 'fnv'], albums: [1849227579], quiz: true },
  { id: 'diablo3', name: 'Diablo III', aliases: ['diablo', 'diablo 3'], albums: [1825881623, 1810242725], quiz: true },
  { id: 'wow', name: 'World of Warcraft', aliases: ['wow', 'warcraft'], albums: [1810417130, 1810427327, 1810420292], quiz: true },
  { id: 'overwatch', name: 'Overwatch', aliases: ['ow'], albums: [1810408050, 1810457754], quiz: true },
  { id: 'hotline-miami', name: 'Hotline Miami', albums: [1564579775], quiz: true },
  { id: 'outer-wilds', name: 'Outer Wilds', albums: [1467259296], quiz: true },
  { id: 'subnautica', name: 'Subnautica', albums: [1346245974], quiz: true },
  { id: 'subnautica-bz', name: 'Subnautica: Below Zero', aliases: ['below zero'], albums: [1564894888], quiz: true },
  { id: 'tf2', name: 'Team Fortress 2', aliases: ['tf2'], albums: [1891388870], quiz: true },
  { id: 'half-life', name: 'Half-Life', aliases: ['hl'], albums: [1891385535], quiz: true },
  { id: 'genshin', name: 'Genshin Impact', aliases: ['genshin'], albums: [1649505206, 1538564935, 1709633314, 1585632431], quiz: true },
  { id: 'hsr', name: 'Honkai: Star Rail', aliases: ['star rail', 'hsr'], albums: [1713543741, 1685168801, 1740077521], quiz: true },
  { id: 'spyro', name: 'Spyro', aliases: ['spyro the dragon'], albums: [1702933759], quiz: true },
  { id: 'nier', name: 'NieR: Automata', aliases: ['nier', 'nier automata'], albums: [1212176108], quiz: true },
  { id: 'bayonetta', name: 'Bayonetta', albums: [929923296], quiz: true },
  { id: 'bloodborne', name: 'Bloodborne', albums: [983475731], quiz: true },
  { id: 'limbo', name: 'Limbo', albums: [1109391252], quiz: true },
  { id: 'little-nightmares', name: 'Little Nightmares', aliases: ['ln'], albums: [1630760308, 1630760852], quiz: true },
  { id: 'hyper-light-drifter', name: 'Hyper Light Drifter', aliases: ['hld'], albums: [1764611033], quiz: true },
  { id: 'fall-guys', name: 'Fall Guys', albums: [1525773077], quiz: true },
  { id: 'disco-elysium', name: 'Disco Elysium', albums: [1659525966], quiz: true },
  { id: 'crash', name: 'Crash Bandicoot', aliases: ['crash', 'n sane trilogy'], albums: [1542800051], quiz: true },
  { id: 'horizon', name: 'Horizon Zero Dawn', aliases: ['horizon', 'aloy'], albums: [1678659404, 1678586933], quiz: true },
  { id: 'death-stranding', name: 'Death Stranding', aliases: ['ds'], albums: [1485424444, 1586678251], quiz: true },
  { id: 'starcraft', name: 'StarCraft', aliases: ['sc2'], albums: [1815478155, 1825879812], quiz: true },
  { id: 'borderlands', name: 'Borderlands', albums: [1749097873, 1747678181, 1745115013], quiz: true },
  { id: 'destiny', name: 'Destiny', aliases: ['destiny 2'], albums: [1791143740, 1791141385], quiz: true },
  { id: 'chrono-trigger', name: 'Chrono Trigger', albums: [324080907], quiz: true },
  { id: 'monster-hunter', name: 'Monster Hunter: World', aliases: ['mhw', 'monster hunter'], albums: [1336356191], quiz: true },
  { id: 'dmc5', name: 'Devil May Cry 5', aliases: ['dmc', 'devil may cry'], albums: [1455566901], quiz: true },
  { id: 'silent-hill', name: 'Silent Hill', aliases: ['sh2'], albums: [164069102, 163511973, 6795853099], quiz: true },
  { id: 'fez', name: 'Fez', albums: [1765770688], quiz: true },
  { id: 'braid', name: 'Braid', albums: [1745311431], quiz: true },
  { id: 'gris', name: 'Gris', albums: [1445760963], quiz: true },
  { id: 're4', name: 'Resident Evil 4', aliases: ['resident evil', 're4'], albums: [1707997369], quiz: true },
  { id: 'obra-dinn', name: 'Return of the Obra Dinn', aliases: ['obra dinn'], albums: [1553604026], quiz: true },
  { id: 'sea-of-stars', name: 'Sea of Stars', albums: [1719042127, 1719045726, 1719033469], quiz: true },
  { id: 'tetris-effect', name: 'Tetris Effect', aliases: ['tetris'], albums: [1515096256], quiz: true },
  { id: 'mirrors-edge', name: "Mirror's Edge", aliases: ['mirrors edge'], albums: [1462986267, 1491085567], quiz: true },
  { id: 'far-cry-3', name: 'Far Cry 3', aliases: ['far cry'], albums: [578990441], quiz: true },
  { id: 'dishonored', name: 'Dishonored', albums: [598310747, 1532317157, 1526283908], quiz: true },
  { id: 'ddlc', name: 'Doki Doki Literature Club!', aliases: ['ddlc', 'doki doki'], albums: [1299921969], quiz: true },
  { id: 'ffxiv', name: 'Final Fantasy XIV', aliases: ['ff14', 'ffxiv'], albums: [948786026, 1402572084, 1609210970, 1774664181], quiz: true },
  { id: 'ffxv', name: 'Final Fantasy XV', aliases: ['ff15', 'ffxv'], albums: [1184243617, 1454631300], quiz: true },
  { id: 'hogwarts-legacy', name: 'Hogwarts Legacy', aliases: ['hogwarts'], albums: [1667193213], quiz: true },
  { id: 'clair-obscur', name: 'Clair Obscur: Expedition 33', aliases: ['expedition 33', 'clair obscur'], albums: [1808472460], quiz: true },
  { id: 'katamari', name: 'Katamari Damacy', aliases: ['katamari'], albums: [1734345872, 1769142384, 1849842059], quiz: true },
  { id: 'goose-game', name: 'Untitled Goose Game', aliases: ['goose game'], albums: [1858300347], quiz: true },
  { id: 'valorant', name: 'Valorant', albums: [1833131982], quiz: true },
];

const DEFAULT_GAMES = ['hollow-knight', 'silksong', 'balatro', 'pvz', 'jetpack', 'geometry-dash'];

const KEY_SELECTION = 'ls.ost.selection';
const keyTracks = id => `ls.ost.${id}`;

function read(key) {
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}

// Varsayılanlara sonradan eklenen oyunlar, kendi seçimini kaydetmiş olanlara da bir kez eklenir.
const ADDED_DEFAULTS = ['geometry-dash'];

export function getSelectedGames() {
  const sel = read(KEY_SELECTION);
  // Hiç seçilmemiş (ilk giriş) -> varsayılanlar; kullanıcı hepsini kaldırdıysa boş liste kalır.
  if (!Array.isArray(sel)) return DEFAULT_GAMES;
  if (!sel.length) return sel;
  const added = read('ls.ost.addedDefaults') || [];
  const missing = ADDED_DEFAULTS.filter(id => !added.includes(id));
  if (missing.length) {
    const next = [...new Set([...sel, ...missing])];
    localStorage.setItem(KEY_SELECTION, JSON.stringify(next));
    localStorage.setItem('ls.ost.addedDefaults', JSON.stringify([...added, ...missing]));
    return next;
  }
  return sel;
}

export function setSelectedGames(ids) {
  localStorage.setItem(KEY_SELECTION, JSON.stringify(ids));
}

export function resetSelectedGames() {
  localStorage.removeItem(KEY_SELECTION);
}

export function cachedGameTracks(id) {
  return read(keyTracks(id));
}

export async function fetchGameTracks(game) {
  const cached = cachedGameTracks(game.id);
  // Eski önbellekte besteci yok; popülerlik araması için yeniden indirilir.
  if (cached?.length && cached[0].composer !== undefined) return cached;
  const params = game.tracks
    ? new URLSearchParams({ id: game.tracks.join(','), country: 'US' })
    : new URLSearchParams({ id: game.albums.join(','), entity: 'song', limit: '200', country: 'US' });
  // iTunes arka arkaya gelen isteklerde ara sıra cevap vermiyor; birkaç kez beklenip yeniden denenir.
  let res;
  for (const delay of [0, 1500, 4000]) {
    if (delay) await new Promise(r => setTimeout(r, delay));
    try {
      // iTunes'un başarısız (kota) cevabı bir süre aynı adres için tekrar tekrar dönebiliyor;
      // yeniden denemelerde adres değiştirilerek bu takılmış cevap atlanır.
      const bust = delay ? `&_=${Date.now()}` : '';
      res = await fetch(`https://itunes.apple.com/lookup?${params}${bust}`, { cache: 'no-store' });
      if (res.ok) break;
    } catch {
      res = null;
    }
  }
  if (!res?.ok) throw new Error(`${game.name} müzikleri alınamadı.`);
  const seen = new Set();
  const tracks = [];
  for (const r of (await res.json()).results || []) {
    if (r.wrapperType !== 'track' || !r.previewUrl) continue;
    const name = game.names?.[r.trackId] || cleanTitle(r.trackName);
    // Aynı parçanın farklı albümlerdeki tekrarı bir kez alınır.
    if (seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    tracks.push({
      id: `ost-${r.trackId}`,
      uri: '',
      name,
      artists: [game.name],
      artistIds: [],
      album: r.collectionName || '',
      year: parseInt(r.releaseDate, 10) || null,
      image: (r.artworkUrl100 || '').replace('100x100', '300x300'),
      duration: r.trackTimeMillis || 0,
      url: r.trackViewUrl || '',
      preview: r.previewUrl,
      // Deezer'da parçalar oyunun değil bestecinin adıyla kayıtlı; popülerlik bununla aranır.
      composer: r.artistName || '',
      lang: 'ost',
    });
  }
  // Sadece "oyun adını bul" modundaki oyunlarda tarayıcı hafızası şişmesin diye parça sayısı sınırlanır.
  const kept = game.quiz ? shuffle(tracks).slice(0, QUIZ_MAX_STORED) : tracks;
  try {
    localStorage.setItem(keyTracks(game.id), JSON.stringify(kept));
  } catch { /* depolama dolu; bir dahaki sefere yeniden indirilir */ }
  return kept;
}

const QUIZ_MAX_STORED = 40;
// Bir oyundan aynı anda havuza en fazla bu kadar parça girer; büyük albümler havuza baskın olmasın.
const QUIZ_PER_GAME = 24;

function shuffle(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

let quizRun = 0;

// "Oyun adını bul" modu: tüm oyunlardan karışık havuz. İlk birkaç oyun yüklenince oyun başlar,
// gerisi arka planda eklenir (iTunes dakikada ~20 isteğe izin verdiği için yeni oyunlar aralıklı
// indirilir; indirilenler tarayıcıda saklanır, sonraki açılışlarda anında gelir).
export async function loadQuizTracks(firstCount, onMore, isActive = () => true) {
  const run = ++quizRun;
  const games = shuffle(GAMES);
  const pool = [];
  let fresh = 0;
  const add = async (g, spaced) => {
    const cached = !!cachedGameTracks(g.id)?.length && cachedGameTracks(g.id)[0].composer !== undefined;
    if (!cached && spaced) await new Promise(r => setTimeout(r, 3500));
    if (run !== quizRun || !isActive()) return false;
    try {
      pool.push(...shuffle(await fetchGameTracks(g)).slice(0, QUIZ_PER_GAME));
      if (!cached) fresh++;
    } catch { /* bu oyun atlanır */ }
    return true;
  };
  for (const g of games.slice(0, firstCount)) await add(g, false);
  const rest = games.slice(firstCount);
  (async () => {
    let n = 0;
    for (const g of rest) {
      const cached = !!cachedGameTracks(g.id)?.length;
      // Bu açılışta en fazla 24 yeni oyun indirilir; kalanı sonraki açılışlarda gelir.
      if (!cached && fresh >= 24) continue;
      if (!(await add(g, true))) return;
      if (++n % 5 === 0) onMore?.([...pool]);
    }
    if (run === quizRun) onMore?.([...pool]);
  })();
  return [...pool];
}

// "Hangi oyun" sorusunun önerileri: seçili olsun olmasın tüm oyunlar (kısaltmalarıyla aranabilir),
// böylece öneri listesi cevabı ele vermez.
export function gameSuggestionIndex(normalize, all = false) {
  return GAMES.filter(g => all || !g.quiz).map(g => ({
    label: g.name,
    sub: '',
    value: g.name,
    search: normalize([g.name, ...(g.aliases || [])].join(' ')),
  }));
}

// Seçili oyunların parçaları (indirilmemişse indirir).
// Yüklenemeyen seçili oyunların adları (son yüklemede).
export let failedGames = [];

// Seçili oyunların parçaları (indirilmemişse indirir). İstekler sırayla atılır ki iTunes reddetmesin;
// yüklenemeyen oyunlar failedGames'e yazılır, sessizce atlanmaz.
export async function loadSelectedTracks() {
  const selected = GAMES.filter(g => getSelectedGames().includes(g.id));
  const tracks = [];
  const failed = [];
  for (const g of selected) {
    try {
      tracks.push(...await fetchGameTracks(g));
    } catch {
      failed.push(g.name);
    }
  }
  failedGames = failed;
  return tracks;
}
