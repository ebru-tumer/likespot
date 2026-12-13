import * as auth from './auth.js';
import {
  loadCachedLibrary, fetchLikedSongs, clearLibrary, hasLibrary, mergeLibraries,
  fetchSpotifyPlaylists, fetchSpotifyPlaylistTracks,
} from './library.js';
import * as yt from './youtube.js';
import { parseLink, fetchLink, tracksFromCsv, saveCsvLibrary } from './links.js';
import { PreviewPlayer, SpotifyPlayer, normalize } from './players.js';
import {
  DIFFICULTIES, Picker, isCorrect, points, makeChoices, buildIndex, suggest, rankItems, loadStats, saveStats,
} from './game.js';
import { DEMO_TRACKS } from './demo.js';
import { tagLanguages, fetchArtistGenres } from './language.js';
import { searchCatalog } from './catalog.js';
import { tagPopularity, fetchPopularity } from './popularity.js';
import * as sources from './sources.js';
import * as ost from './ost.js';
import * as similar from './similar.js';
import * as charts from './charts.js';
import * as board from './board.js';

const $ = id => document.getElementById(id);
const KEY_SETTINGS = 'ls.settings';
const KEY_PROVIDER = 'ls.provider';

const preview = new PreviewPlayer();
const spotify = new SpotifyPlayer();
const picker = new Picker();

const settings = {
  difficulty: 'expert', question: 'title', era: 'all', lang: 'all', source: 'preview', volume: 90, volumeCurve: 3, similar: false,
};
try {
  const saved = JSON.parse(localStorage.getItem(KEY_SETTINGS));
  // Önceki sürüm oyun müziklerine ilk girişte soruyu kalıcı olarak "Oyun"a (artist) çeviriyordu; geri al.
  if (saved && localStorage.getItem('ls.ost.started')) {
    if (saved.question === 'artist') saved.question = 'title';
    localStorage.removeItem('ls.ost.started');
  }
  // Eski sürümde ses düzeyi doğrusal uygulanıyordu; aynı yükseklikte kalsın diye yeni (küp) ölçeğe çevrilir.
  if (saved && !saved.volumeCurve && typeof saved.volume === 'number') {
    saved.volume = Math.round(Math.cbrt(saved.volume / 100) * 100);
  }
  Object.assign(settings, saved, { volumeCurve: 3 });
  if (saved) localStorage.setItem(KEY_SETTINGS, JSON.stringify(settings));
} catch { /* varsayılanlar */ }

const state = {
  tracks: [],
  provider: 'demo', // 'spotify' | 'youtube' | 'demo'
  round: null,
  queued: null,
  playing: false,
  playToken: 0,
  clipBase: 0,
  index: { title: null, artist: null },
  suggestions: [],
  active: -1,
  stats: loadStats(),
};

function show(screen) {
  for (const s of ['setup', 'loading', 'game']) $(`screen-${s}`).hidden = s !== screen;
  $('side-left').hidden = $('side-right').hidden = screen !== 'game';
}

function showError(el, err) {
  console.error(err);
  $(el).textContent = err?.message || String(err);
  $(el).hidden = false;
}

function saveSettings() {
  localStorage.setItem(KEY_SETTINGS, JSON.stringify(settings));
}

// Önerilen (benzer) şarkıların Spotify kaydı yok; onlar her zaman 30 sn'lik önizlemeyle çalınır.
function player(track) {
  if (track?.suggested) return preview;
  return settings.source === 'spotify' && state.provider === 'spotify' ? spotify : preview;
}

// ---------- Kurulum ----------

function initSetup() {
  $('redirect-uri').textContent = auth.redirectUri();
  $('client-id').value = auth.getClientId();
  $('google-client-id').value = yt.getGoogleClientId();
  $('client-id').onchange = () => auth.setClientId($('client-id').value);
  $('google-client-id').onchange = () => yt.setGoogleClientId($('google-client-id').value);
  $('copy-redirect').onclick = async () => {
    await navigator.clipboard.writeText(auth.redirectUri());
    $('copy-redirect').textContent = 'Kopyalandı';
  };
  $('btn-login').onclick = async () => {
    $('setup-error').hidden = true;
    try {
      auth.setClientId($('client-id').value);
      localStorage.setItem(KEY_PROVIDER, 'spotify');
      await auth.login();
    } catch (err) {
      showError('setup-error', err);
    }
  };
  $('btn-youtube').onclick = async () => {
    $('setup-error').hidden = true;
    try {
      yt.setGoogleClientId($('google-client-id').value);
      await yt.login();
      localStorage.setItem(KEY_PROVIDER, 'youtube');
      const lib = await loadYoutubeLibrary();
      startGame(lib.tracks, 'youtube');
    } catch (err) {
      show('setup');
      showError('setup-error', err);
    }
  };
  $('playlist-form').onsubmit = async e => {
    e.preventDefault();
    $('setup-error').hidden = true;
    try {
      await playLink($('playlist-url').value);
    } catch (err) {
      show('setup');
      showError('setup-error', err);
    }
  };
  // Oyun ekranındaki "Liste linki" kutusu aynı işi yapar.
  $('link-form').onsubmit = async e => {
    e.preventDefault();
    $('game-error').hidden = true;
    const before = state.provider;
    stopAudio();
    try {
      await playLink($('link-url').value);
      $('link-url').value = '';
    } catch (err) {
      show('game');
      renderProviders();
      showError('game-error', err);
      if (before) state.provider = before;
    }
  };
  $('btn-demo').onclick = () => startGame(DEMO_TRACKS, 'demo');
  $('btn-charts').onclick = () => startCharts().catch(err => {
    show('setup');
    showError('setup-error', err);
  });
  $('btn-ost').onclick = () => startOst().catch(err => {
    show('setup');
    showError('setup-error', err);
  });
  $('btn-gamequiz').onclick = () => startGameQuiz().catch(err => {
    show('setup');
    showError('setup-error', err);
  });
  // Google giriş kütüphanesi ilk çizimle yarışmasın diye boş bir anda yüklenir (en geç 2 sn sonra).
  (window.requestIdleCallback || (f => setTimeout(f, 300)))(() => yt.loadGoogle().catch(() => {}), { timeout: 2000 });
}

// Spotify ya da YouTube Music liste linkini çözüp o listeyle oyunu başlatır.
async function playLink(text) {
  const link = parseLink(text);
  if (!link) {
    throw new Error('Bu bir çalma listesi linkine benzemiyor. Bir Spotify çalma listesi linki (open.spotify.com/playlist/…) yapıştır.');
  }
  if (link.type === 'youtube') throw new Error('Şimdilik sadece Spotify çalma listesi linkleri destekleniyor. YouTube Music linkleri henüz çalışmıyor.');
  const lib = await loadPlaylist(link);
  localStorage.setItem(KEY_PROVIDER, 'playlist');
  localStorage.setItem('ls.playlistLink', text.trim());
  localStorage.removeItem('ls.playlistCsv');
  startGame(lib.tracks, 'playlist');
}

// Exportify gibi bir araçtan indirilen CSV dosyasıyla oynar (özel listeler ve beğenilenler de olur).
// Dosya sadece tarayıcıda okunur, hiçbir yere gönderilmez.
async function playCsv(file) {
  const tracks = tracksFromCsv(await file.text());
  saveCsvLibrary(tracks);
  localStorage.setItem(KEY_PROVIDER, 'playlist');
  localStorage.removeItem('ls.playlistLink');
  localStorage.removeItem('ls.playlistId');
  localStorage.setItem('ls.playlistCsv', file.name);
  stopAudio();
  startGame(tracks, 'playlist');
}

function bindCsv() {
  const input = $('csv-file');
  for (const b of document.querySelectorAll('[data-csv]')) b.onclick = () => input.click();
  input.onchange = async () => {
    const file = input.files[0];
    input.value = ''; // aynı dosya tekrar seçilebilsin
    if (!file) return;
    const inGame = !$('screen-game').hidden;
    $(inGame ? 'game-error' : 'setup-error').hidden = true;
    try {
      await playCsv(file);
    } catch (err) {
      showError(inGame ? 'game-error' : 'setup-error', err);
    }
  };
}

async function loadPlaylist(link) {
  show('loading');
  $('loading-text').textContent = 'Çalma listesi yükleniyor…';
  $('loading-bar').style.width = '0%';
  const lib = await fetchLink(link, (scanned, total, songs) => {
    $('loading-text').textContent = `Çalma listesi yükleniyor… ${scanned} / ${total} (${songs} şarkı)`;
    $('loading-bar').style.width = `${total ? Math.min(100, (scanned / total) * 100) : 100}%`;
  });
  if (!lib.tracks.length) throw new Error('Bu çalma listesinde şarkı bulunamadı.');
  return lib;
}

async function loadYoutubeLibrary() {
  show('loading');
  $('loading-text').textContent = 'YouTube Music beğenileri yükleniyor…';
  $('loading-bar').style.width = '0%';
  const lib = await yt.fetchYoutubeLikes((scanned, total, songs) => {
    $('loading-text').textContent = `YouTube Music beğenileri yükleniyor… ${scanned} / ${total} video, ${songs} şarkı`;
    $('loading-bar').style.width = `${total ? Math.min(100, (scanned / total) * 100) : 100}%`;
  });
  if (!lib.tracks.length) {
    throw new Error('Beğenilen videolar arasında şarkı bulunamadı. YouTube Music\'te birkaç şarkıyı beğenip tekrar dene.');
  }
  return lib;
}

async function loadLibrary(force = false) {
  const cached = !force && loadCachedLibrary('spotify');
  // Eski önbellekte sanatçı kimlikleri yok; dil tespiti için yeniden çekilir.
  if (cached?.tracks?.length && cached.tracks[0].artistIds) return cached;
  show('loading');
  $('loading-text').textContent = 'Beğenilen şarkılar yükleniyor…';
  $('loading-bar').style.width = '0%';
  return fetchLikedSongs((done, total) => {
    $('loading-text').textContent = `Beğenilen şarkılar yükleniyor… ${done} / ${total}`;
    $('loading-bar').style.width = `${total ? (done / total) * 100 : 100}%`;
  });
}

// ---------- Hesaplar arası geçiş ----------

const PROVIDERS = { spotify: 'Spotify', youtube: 'YouTube Music', playlist: 'Çalma listesi' };
const OST_LABEL = 'Oyun müzikleri';
const QUIZ_LABEL = 'Oyun adını bul';
const isOstLike = p => p === 'ost' || p === 'gamequiz';

function renderProviders() {
  const sel = $('opt-provider');
  sel.innerHTML = '';
  for (const [key, label] of Object.entries(PROVIDERS)) {
    const connected = hasLibrary(key);
    // Çalma listesi ancak daha önce bir liste yüklendiyse seçilebilir.
    if (key === 'playlist' && !connected && state.provider !== 'playlist') continue;
    const opt = new Option(connected || key === state.provider ? label : `${label} (bağlan)`, key);
    sel.add(opt);
  }
  // İki hesap da bağlıysa ikisinden ortak soru sorulabilir.
  if (hasLibrary('spotify') && hasLibrary('youtube')) sel.add(new Option('İkisi birden', 'both'));
  // Oyun müzikleri her zaman seçilebilir; hesap gerekmez.
  sel.add(new Option(CHARTS_LABEL, 'charts'));
  sel.add(new Option(OST_LABEL, 'ost'));
  sel.add(new Option(QUIZ_LABEL, 'gamequiz'));
  if (state.provider === 'demo') sel.add(new Option('Demo', 'demo'));
  sel.value = state.provider;
}

// Seçilen hesaba geçer: listesi kayıtlıysa hemen, değilse önce bağlanır.
function bothTracks() {
  return mergeLibraries(loadCachedLibrary('spotify')?.tracks || [], loadCachedLibrary('youtube')?.tracks || []);
}

async function switchProvider(p) {
  if (p === state.provider) return;
  stopAudio();
  resetEmptySelections();
  $('game-error').hidden = true;
  try {
    if (p === 'both') return startGame(bothTracks(), 'both');
    if (p === 'ost') return await startOst();
    if (p === 'gamequiz') return await startGameQuiz();
    if (p === 'charts') return await startCharts();
    if (p === 'spotify') {
      if (!auth.isLoggedIn()) {
        localStorage.setItem(KEY_PROVIDER, 'spotify');
        await auth.login(); // Spotify'a yönlendirir, dönünce liste yüklenir.
        return;
      }
      const lib = await loadLibrary();
      return startGame(lib.tracks, 'spotify');
    }
    if (p === 'youtube') {
      const cached = loadCachedLibrary('youtube');
      if (cached?.tracks?.length) return startGame(cached.tracks, 'youtube');
      await yt.login();
      const lib = await loadYoutubeLibrary();
      return startGame(lib.tracks, 'youtube');
    }
    const cached = loadCachedLibrary(p);
    if (cached?.tracks?.length) return startGame(cached.tracks, p);
  } catch (err) {
    show('game');
    renderProviders();
    showError('game-error', err);
  }
}

// ---------- Çalma listesi seçimi ----------

const listTried = new Set();

function sourceProviders() {
  if (state.provider === 'both') return ['spotify', 'youtube'];
  return state.provider === 'spotify' || state.provider === 'youtube' ? [state.provider] : [];
}

function renderSources() {
  const box = $('sources');
  box.innerHTML = '';
  if (state.provider === 'ost') {
    $('sources-label').textContent = 'Oyunlar';
    $('sources-group').hidden = false;
    renderOstGames(box);
    return;
  }
  if (state.provider === 'gamequiz') {
    $('sources-group').hidden = true;
    return;
  }
  if (state.provider === 'charts') {
    $('sources-label').textContent = 'Şarkılar';
    $('sources-group').hidden = false;
    renderChartsPicker(box);
    return;
  }
  $('sources-label').textContent = 'Şarkılar';
  const providers = sourceProviders();
  $('sources-group').hidden = !providers.length;
  for (const p of providers) {
    if (providers.length > 1) {
      const h = document.createElement('p');
      h.className = 'sources-head';
      h.textContent = PROVIDERS[p];
      box.appendChild(h);
    }
    const sel = sources.getSelection(p);
    const liked = loadCachedLibrary(p)?.tracks?.length ?? 0;
    box.appendChild(sourceRow(p, sources.LIKED, 'Beğenilen şarkılar', liked, sel.includes(sources.LIKED)));
    const lists = sources.getPlaylists(p);
    if (lists) {
      for (const l of lists) {
        const count = sources.getPlaylistTracks(p, l.id)?.length ?? l.count;
        box.appendChild(sourceRow(p, l.id, l.name, count, sel.includes(l.id)));
      }
      if (!lists.length) box.appendChild(sourceNote('Çalma listen yok.'));
    } else {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'side-link';
      b.textContent = 'Çalma listelerini göster';
      b.onclick = () => loadPlaylistList(p, true);
      box.appendChild(b);
      // Giriş geçerliyse listeleri sormadan getir.
      if (!listTried.has(p)) {
        listTried.add(p);
        loadPlaylistList(p, false);
      }
    }
  }
}

function sourceNote(text) {
  const n = document.createElement('p');
  n.className = 'sources-note';
  n.textContent = text;
  return n;
}

function sourceRow(provider, id, name, count, checked) {
  const label = document.createElement('label');
  label.className = 'source';
  label.innerHTML = '<input type="checkbox"><span></span><small></small>';
  const box = label.firstChild;
  box.checked = checked;
  label.children[1].textContent = name;
  label.children[2].textContent = count ?? '';
  label.title = name;
  box.onchange = () => toggleSource(provider, id, box.checked, label);
  return label;
}

// interactive: bir tıklamadan geldiyse gerekirse giriş penceresi açılabilir.
async function loadPlaylistList(p, interactive) {
  try {
    if (p === 'spotify') {
      if (!auth.hasPlaylistScope()) {
        if (!interactive) return;
        // Eski girişte çalma listesi izni yok: Spotify'a yeniden bağlan, dönünce listeler gelir.
        await auth.login();
        return;
      }
      sources.savePlaylists(p, await fetchSpotifyPlaylists());
    } else {
      if (!yt.hasValidToken()) {
        if (!interactive) return;
        await yt.login();
      }
      sources.savePlaylists(p, await yt.fetchMyPlaylists());
    }
    renderSources();
    return true;
  } catch (err) {
    if (interactive) showError('game-error', err);
    return false;
  }
}

// Cevaplanmamış bir soru varsa true; liste seçimi değişince o soru yarıda kesilmez.
function roundInProgress() {
  return !!state.round && !state.round.done;
}

async function toggleSource(provider, id, checked, row) {
  const sel = sources.getSelection(provider).filter(x => x !== id);
  if (checked) sel.push(id);
  $('game-error').hidden = true;
  try {
    if (checked && id !== sources.LIKED && !sources.getPlaylistTracks(provider, id)) {
      row.classList.add('loading');
      let tracks;
      if (provider === 'spotify') {
        tracks = await fetchSpotifyPlaylistTracks(id);
      } else {
        if (!yt.hasValidToken()) await yt.login();
        tracks = await yt.fetchMyPlaylistTracks(id);
      }
      if (!tracks.length) throw new Error('Bu çalma listesinden şarkı okunamadı.');
      sources.savePlaylistTracks(provider, id, tracks);
    }
    sources.setSelection(provider, sel);
    if (selectionEmpty()) return stopForEmptySelection();
    if (roundInProgress()) {
      // Çalmakta olan soru bozulmasın; yeni seçim sonraki sorulardan itibaren geçerli olur.
      useTracks(selectedTracks(state.provider, state.tracks));
      refreshSimilar();
    } else {
      startGame(state.tracks, state.provider);
    }
  } catch (err) {
    renderSources();
    showError('game-error', err);
  }
}

// ---------- Hit şarkılar modu (hesapsız, tür + dönem) ----------

const CHARTS_LABEL = 'Hit şarkılar';

async function startCharts() {
  stopAudio();
  show('loading');
  $('loading-text').textContent = 'Şarkılar yükleniyor…';
  $('loading-bar').style.width = '60%';
  const tracks = await charts.loadSelectedTracks();
  if (!tracks.length) throw new Error('Şarkılar yüklenemedi. İnternet bağlantını kontrol edip tekrar dene.');
  startGame(tracks, 'charts');
}

function renderChartsPicker(box) {
  const sel = charts.getSelection();
  const heading = text => {
    const h = document.createElement('p');
    h.className = 'sources-head';
    h.textContent = text;
    box.appendChild(h);
  };
  heading('Tür');
  for (const g of charts.GENRES) {
    const row = sourceRow('charts', g.id, g.name, null, sel.genres.includes(g.id));
    row.querySelector('input').onchange = e => toggleCharts('genres', g.id, e.target.checked, row);
    box.appendChild(row);
  }
  heading('Dönem');
  for (const era of charts.ERAS) {
    const row = sourceRow('charts', era.id, era.name, null, sel.eras.includes(era.id));
    row.querySelector('input').onchange = e => toggleCharts('eras', era.id, e.target.checked, row);
    box.appendChild(row);
  }
}

async function toggleCharts(kind, id, checked, row) {
  const sel = { ...charts.getSelection() };
  sel[kind] = sel[kind].filter(x => x !== id);
  if (checked) sel[kind].push(id);
  $('game-error').hidden = true;
  if (!sel.genres.length || !sel.eras.length) {
    // Seçim boş kalabilir; sadece oyun başlatırken en az bir tür ve bir dönem gerekir.
    charts.setSelection(sel);
    return stopForEmptySelection();
  }
  row.classList.add('loading');
  try {
    const tracks = await charts.loadSelectedTracks(sel);
    if (!tracks.length) throw new Error('Bu tür ve dönem seçiminde şarkı bulunamadı.');
    charts.setSelection(sel);
    useTracks(tracks);
    if (!roundInProgress()) newRound();
  } catch (err) {
    renderSources();
    showError('game-error', err);
  }
}

// ---------- Oyun müzikleri modu ----------

// Sol paneldeki düğme: hesaplı moddan oyun müziklerine, oradan da son hesaba geçer.
// Sol paneldeki mod düğmeleri: hesaplı moddan oyun müziklerine ya da hit şarkılara geçer,
// o moddayken de son kullanılan hesaba döner.
const MODE_BUTTONS = {
  ost: ['btn-ost-toggle', 'Oyun müzikleri'],
  gamequiz: ['btn-gamequiz-toggle', 'Oyun adını bul'],
  charts: ['btn-charts-toggle', 'Hit şarkılar'],
};

function renderOstToggle() {
  const back = localStorage.getItem('ls.lastProvider');
  for (const [mode, [id, label]] of Object.entries(MODE_BUTTONS)) {
    const active = state.provider === mode;
    $(id).hidden = active && !back;
    $(id).querySelector('span').textContent = active ? '← Kendi şarkılarım' : label;
    $(id).onclick = () => switchProvider(active && back ? back : mode);
  }
  // Hesapsız modlardayken, bağlı olmayan hesaplar için giriş düğmeleri.
  const guest = ['ost', 'gamequiz', 'charts', 'demo'].includes(state.provider);
  for (const [p, id] of [['spotify', 'btn-login-spotify'], ['youtube', 'btn-login-youtube']]) {
    $(id).hidden = !guest || hasLibrary(p);
    $(id).onclick = () => switchProvider(p);
  }
  $('login-group').hidden = $('btn-login-spotify').hidden && $('btn-login-youtube').hidden;
}

// Hesap gerekmez: seçili oyunların soundtrack'lerinden soru gelir. İlk girişte soru "Oyun" olur.
async function startOst({ resume = false } = {}) {
  if (!ost.getSelectedGames().length) {
    // Açılışta otomatik devam ederken takılı kalmasın diye varsayılanlara döner; elle başlatmada uyarır.
    if (resume) ost.resetSelectedGames();
    else throw new Error('En az bir oyun seçmelisiniz.');
  }
  stopAudio();
  show('loading');
  $('loading-text').textContent = 'Oyun müzikleri yükleniyor…';
  $('loading-bar').style.width = '60%';
  const tracks = await ost.loadSelectedTracks();
  if (!tracks.length) throw new Error('Oyun müzikleri yüklenemedi. İnternet bağlantını kontrol edip tekrar dene.');
  startGame(tracks, 'ost');
  retryFailedGames();
}

// Oyun adını bul: oyun seçmeden tüm oyunların parçalarından sorulur, cevap oyunun adıdır.
async function startGameQuiz() {
  stopAudio();
  show('loading');
  $('loading-text').textContent = 'Oyun müzikleri yükleniyor…';
  $('loading-bar').style.width = '60%';
  const first = await ost.loadQuizTracks(6, all => {
    if (state.provider === 'gamequiz') useTracks(all);
  }, () => state.provider === 'gamequiz' || $('screen-loading').hidden === false);
  if (!first.length) throw new Error('Oyun müzikleri yüklenemedi. İnternet bağlantını kontrol edip tekrar dene.');
  startGame(first, 'gamequiz');
}

// Bazı oyunlar yüklenemediyse uyarır ve arka planda tekrar dener; gelince tur bozulmadan eklenir.
let ostRetryTimer;
function retryFailedGames(attempt = 1) {
  clearTimeout(ostRetryTimer);
  if (!ost.failedGames.length || state.provider !== 'ost') return;
  showError('game-error', new Error(`${ost.failedGames.join(', ')} müzikleri şu an yüklenemedi, birazdan tekrar denenecek. `
    + 'O zamana kadar bu oyunların parçaları sorulmaz ve önerilerde çıkmaz.'));
  if (attempt > 4) return;
  ostRetryTimer = setTimeout(async () => {
    if (state.provider !== 'ost') return;
    const tracks = await ost.loadSelectedTracks();
    if (state.provider !== 'ost') return;
    if (tracks.length > state.tracks.length) useTracks(tracks);
    else renderLibInfo();
    if (ost.failedGames.length) retryFailedGames(attempt + 1);
    else $('game-error').hidden = true;
  }, 15000 * attempt);
}

function renderOstGames(box) {
  const selected = ost.getSelectedGames();
  for (const g of ost.GAMES.filter(g => !g.quiz)) {
    const count = ost.cachedGameTracks(g.id)?.length;
    const row = sourceRow('ost', g.id, g.name, count, selected.includes(g.id));
    row.querySelector('input').onchange = e => toggleGame(g, e.target.checked, row);
    box.appendChild(row);
  }
}

async function toggleGame(game, checked, row) {
  const selected = ost.getSelectedGames().filter(id => id !== game.id);
  if (checked) selected.push(game.id);
  $('game-error').hidden = true;
  try {
    if (checked) {
      row.classList.add('loading');
      const tracks = await ost.fetchGameTracks(game);
      if (!tracks.length) throw new Error(`${game.name} müzikleri bulunamadı.`);
    }
    ost.setSelectedGames(selected);
    if (!selected.length) {
      // Seçim boş kalabilir; sadece yeni oyun başlatırken en az bir oyun gerekir.
      stopAudio();
      renderSources();
      renderLibInfo();
      return showError('game-error', new Error('Oyun seçili değil. Oyunu başlatmak için en az bir oyun seçmelisiniz.'));
    }
    useTracks(await ost.loadSelectedTracks());
    if (!roundInProgress()) newRound();
    retryFailedGames();
  } catch (err) {
    renderSources();
    showError('game-error', err);
  }
}

// ---------- Oyun ----------

// Oyuncu listelerin / türlerin hepsinin işaretini kaldırdıysa true.
function selectionEmpty(provider = state.provider) {
  if (provider === 'charts') {
    const s = charts.getSelection();
    return !s.genres.length || !s.eras.length;
  }
  if (provider === 'spotify' || provider === 'youtube') return !sources.getSelection(provider).length;
  if (provider === 'both') return !sources.getSelection('spotify').length && !sources.getSelection('youtube').length;
  return false;
}

function emptySelectionError(provider = state.provider) {
  if (provider === 'charts') {
    return new Error('Tür ya da dönem seçili değil. Oyunu başlatmak için en az bir tür ve bir dönem seçmelisiniz.');
  }
  return new Error('Liste seçili değil. Oyunu başlatmak için en az bir liste seçmelisiniz.');
}

// Seçim boşalınca çalan ses durur, soru gelmez; bir şey seçilince oyun kaldığı yerden başlar.
function stopForEmptySelection() {
  roundId++; // hazırlanmakta olan soru varsa iptal olur
  stopAudio();
  state.round = null;
  renderRound();
  setBusy(false);
  $('clip-note').textContent = '';
  useTracks(state.provider === 'charts' ? [] : selectedTracks(state.provider, []));
  renderSources();
  renderLibInfo();
  showError('game-error', emptySelectionError());
}

// Sayfa açılırken ya da hesap/moda dönerken boş seçimde takılı kalınmasın.
function resetEmptySelections() {
  sources.resetIfEmpty('spotify');
  sources.resetIfEmpty('youtube');
  charts.resetIfEmpty();
}

// Hesabın seçili kaynakları (beğenilenler + çalma listeleri); seçimden şarkı çıkmazsa verilen liste.
function selectedTracks(provider, fallback) {
  if (selectionEmpty(provider) && provider !== 'charts') return [];
  let tracks = [];
  if (provider === 'spotify' || provider === 'youtube') tracks = sources.tracksFor(provider);
  if (provider === 'both') tracks = mergeLibraries(sources.tracksFor('spotify'), sources.tracksFor('youtube'));
  return withSimilar(provider, tracks.length ? tracks : fallback);
}

// "Benzer şarkı önerileri" açıksa oyuncunun listesine benzer sanatçıların şarkıları da katılır.
const SIMILAR_MODES = ['spotify', 'youtube', 'both', 'playlist'];
let similarTracks = [];

function withSimilar(provider, tracks) {
  const own = tracks.filter(t => !t.suggested);
  if (!settings.similar || !SIMILAR_MODES.includes(provider) || !similarTracks.length) return own;
  return [...own, ...similarTracks];
}

function refreshSimilar() {
  similar.cancelSimilar();
  similarTracks = [];
  notes.sim = '';
  const provider = state.provider;
  if (!settings.similar || !SIMILAR_MODES.includes(provider)) return;
  const own = state.tracks.filter(t => !t.suggested);
  if (!own.length) return;
  notes.sim = 'benzer şarkılar aranıyor…';
  renderLibInfo();
  similar.loadSimilar(own, more => {
    if (state.provider !== provider || !settings.similar) return;
    similarTracks = more;
    notes.sim = more.length ? `+${more.length} benzer şarkı` : 'benzer şarkı bulunamadı';
    useTracks(withSimilar(provider, state.tracks));
  }, () => state.provider === provider && settings.similar).then(found => {
    if (state.provider !== provider || !settings.similar) return;
    if (!found.length) { notes.sim = 'benzer şarkı bulunamadı'; renderLibInfo(); }
  }).catch(() => {
    notes.sim = '';
    renderLibInfo();
  });
}

// Arka plan taramaları üst üste binmesin diye sıraya alınır.
let genresRun = Promise.resolve();
let popularityRun = Promise.resolve();

// Şarkı listesini oyuna yükler (yeni tur başlatmadan): öneri dizini, dil ve popülerlik.
function useTracks(tracks) {
  state.tracks = tracks;
  state.queued = null;
  state.index = { title: buildIndex('title', tracks), artist: buildIndex('artist', tracks) };
  if (state.provider === 'gamequiz') {
    state.index.artist = ost.gameSuggestionIndex(normalize, true);
    renderSources();
    renderLibInfo();
    return;
  }
  if (state.provider === 'ost') {
    state.index.artist = ost.gameSuggestionIndex(normalize);
    // Parça adında oyunun kısaltmasıyla da aranabilsin ("pvz gras" → Grasswalk).
    for (const item of state.index.title) {
      const game = ost.GAMES.find(g => g.name === item.sub);
      if (game?.aliases) item.search += ` ${normalize(game.aliases.join(' '))}`;
    }
  }
  renderSources();
  renderLibInfo();
  // Oyun müziklerinde dil taraması yok ama popülerlik var (zorluk dilimleri için).
  if (state.provider === 'charts') return;
  if (state.provider !== 'ost') tagLanguages(tracks);
  tagPopularity(tracks);
  renderLibInfo();
  if (state.provider === 'spotify' || state.provider === 'both') {
    genresRun = genresRun.then(() => fetchArtistGenres(tracks, (done, total, genres) => {
      tagLanguages(tracks, genres);
      notes.lang = done < total ? `dil taranıyor ${done}/${total}` : '';
      renderLibInfo();
    }));
  }
  popularityRun = popularityRun.then(() => fetchPopularity(tracks, (done, total) => {
    if (state.tracks !== tracks) return;
    notes.pop = done < total ? `popülerlik taranıyor ${done}/${total}` : '';
    renderLibInfo();
  }));
}

function startGame(tracks, provider) {
  const demo = provider === 'demo';
  state.provider = provider;
  if (!demo) localStorage.setItem(KEY_PROVIDER, provider);
  // Oyun müziklerinden çıkınca dönülecek hesap.
  if (!demo && !['ost', 'gamequiz', 'charts'].includes(provider)) localStorage.setItem('ls.lastProvider', provider);
  renderProviders();
  renderOstToggle();
  useTracks(selectedTracks(provider, tracks));
  show('game');

  const guestMode = ['ost', 'gamequiz', 'charts'].includes(provider);
  $('btn-refresh').hidden = demo || guestMode;
  $('btn-lists-refresh').hidden = !sourceProviders().length;
  $('lang-group').hidden = guestMode;
  $('era-group').hidden = guestMode;
  $('similar-group').hidden = guestMode || demo;
  $('btn-logout').textContent = {
    demo: 'Demodan çık', spotify: "Spotify'dan çık", youtube: "YouTube'dan çık", playlist: 'Listeyi kapat',
    ost: 'Moddan çık',
    gamequiz: 'Moddan çık',
    charts: 'Moddan çık',
    both: 'Tek hesaba dön',
  }[provider];

  renderStats();
  renderOptions();
  newRound();
  autoSync();
  refreshSimilar();
}

// ---------- Güncelleme ----------

// Beğenilenler, çalma listesi adları ve seçili listelerin şarkıları bu süreden eskiyse
// site açılınca arka planda yenilenir.
const SYNC_MS = 60 * 60 * 1000;
const syncing = new Set();

const lastSync = p => Number(localStorage.getItem(`ls.synced.${p}`)) || loadCachedLibrary(p)?.fetchedAt || 0;

// interactive: tıklamayla başladıysa gerekirse giriş penceresi açılabilir.
async function syncProvider(p, interactive) {
  if (syncing.has(p)) return false;
  syncing.add(p);
  try {
    if (p === 'spotify') {
      if (!auth.isLoggedIn()) return false;
      await fetchLikedSongs();
      if (auth.hasPlaylistScope()) await syncPlaylists(p, fetchSpotifyPlaylists, fetchSpotifyPlaylistTracks);
    } else {
      if (!yt.hasValidToken()) {
        if (!interactive) return false;
        await yt.login();
      }
      await yt.fetchYoutubeLikes();
      await syncPlaylists(p, yt.fetchMyPlaylists, yt.fetchMyPlaylistTracks);
    }
    localStorage.setItem(`ls.synced.${p}`, String(Date.now()));
    return true;
  } finally {
    syncing.delete(p);
  }
}

// Liste adlarını yeniler, silinen listeleri seçimden çıkarır, seçili listelerin şarkılarını yeniden çeker.
// Seçili olmayan listelerin eski şarkıları silinir; tekrar seçilince güncel hâli indirilir.
async function syncPlaylists(p, fetchLists, fetchTracks) {
  const lists = await fetchLists();
  const ids = new Set(lists.map(l => l.id));
  for (const old of sources.getPlaylists(p) || []) {
    if (!ids.has(old.id)) sources.forgetPlaylistTracks(p, old.id);
  }
  sources.savePlaylists(p, lists);
  const before = sources.getSelection(p);
  let selected = before.filter(id => id === sources.LIKED || ids.has(id));
  // Seçili listeler silindiği için seçim boşaldıysa beğenilenlere dön; oyuncu bilerek boşalttıysa boş kalır.
  if (!selected.length && before.length) selected = [sources.LIKED];
  sources.setSelection(p, selected);
  for (const l of lists) {
    if (!selected.includes(l.id)) {
      sources.forgetPlaylistTracks(p, l.id);
      continue;
    }
    const tracks = await fetchTracks(l.id);
    if (tracks.length) sources.savePlaylistTracks(p, l.id, tracks);
  }
}

function autoSync() {
  const provider = state.provider;
  const due = sourceProviders().filter(p => Date.now() - lastSync(p) > SYNC_MS);
  if (!due.length) return;
  notes.sync = 'listeler güncelleniyor…';
  renderLibInfo();
  Promise.allSettled(due.map(p => syncProvider(p, false))).then(results => {
    notes.sync = '';
    if (state.provider !== provider) return;
    if (results.some(r => r.value === true)) useTracks(selectedTracks(provider, state.tracks));
    else renderLibInfo();
  });
}

const notes = { lang: '', pop: '', sync: '', sim: '' };

function renderLibInfo() {
  const t = state.tracks;
  const tr = t.filter(x => x.lang === 'tr').length;
  if (state.provider === 'charts') {
    $('lib-info').textContent = `${CHARTS_LABEL} · ${t.length.toLocaleString('tr')} şarkı · ${charts.describe()}`;
    return;
  }
  if (state.provider === 'ost') {
    const failed = ost.failedGames.length ? `yüklenemedi: ${ost.failedGames.join(', ')}` : '';
    $('lib-info').textContent = [`${OST_LABEL} · ${t.length.toLocaleString('tr')} parça · ${ost.getSelectedGames().length} oyun`,
      failed, notes.pop].filter(Boolean).join(' · ');
    return;
  }
  if (state.provider === 'gamequiz') {
    $('lib-info').textContent = `${QUIZ_LABEL} · ${t.length.toLocaleString('tr')} parça · ${new Set(t.map(x => x.artists[0])).size} oyun`;
    return;
  }
  const base = state.provider === 'demo'
    ? `Demo · ${t.length} popüler şarkı`
    : state.provider === 'playlist'
      ? `Çalma listesi · ${t.length.toLocaleString('tr')} şarkı`
      : `${t.length.toLocaleString('tr')} şarkı · ${
        { spotify: 'Spotify', youtube: 'YouTube Music', both: 'Spotify + YouTube Music' }[state.provider]}`;
  $('lib-info').textContent = [base, `${tr.toLocaleString('tr')} Türkçe`, notes.sync, notes.lang, notes.pop, notes.sim]
    .filter(Boolean).join(' · ');
}

// Bilinen şarkıdan sonra bir üst zorluğa geçilir; İmkânsız'dan sonra Kolay'a dönülür.
// Bilinemediyse aynı zorlukta kalınır.
function nextSong() {
  if (!state.round?.won) return newRound();
  const keys = Object.keys(DIFFICULTIES);
  const next = keys[(keys.indexOf(settings.difficulty) + 1) % keys.length];
  setDifficulty(next);
}

function setDifficulty(key) {
  if (key === settings.difficulty) return;
  settings.difficulty = key;
  saveSettings();
  state.queued = null;
  renderOptions();
  newRound();
}

function renderOptions() {
  const pills = $('difficulty');
  const list = $('difficulty-list');
  pills.innerHTML = '';
  list.innerHTML = '';
  for (const [key, d] of Object.entries(DIFFICULTIES)) {
    const active = key === settings.difficulty;
    for (const box of [pills, list]) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = d.label;
      b.className = active ? 'active' : '';
      b.title = d.hint;
      b.style.setProperty('--c', d.color);
      b.style.setProperty('--on', d.on);
      if (box === pills) {
        b.role = 'tab';
        b.setAttribute('aria-selected', active);
      }
      b.onclick = () => setDifficulty(key);
      box.appendChild(b);
    }
  }

  document.documentElement.style.setProperty('--accent', DIFFICULTIES[settings.difficulty].color);

  $('opt-question').value = settings.question;
  $('opt-era').value = settings.era;
  $('opt-lang').value = settings.lang;
  $('opt-similar').value = settings.similar ? 'on' : 'off';
  for (const b of $('qtabs').children) b.classList.toggle('active', b.dataset.q === settings.question);
  // Oyun müziklerinde amaç parçanın adını bulmak; soru seçenekleri bu modda gizlenir.
  const isOst = isOstLike(state.provider);
  $('qtabs').style.visibility = isOst ? 'hidden' : '';
  $('question-group').hidden = isOst;

  const canSpotify = state.provider === 'spotify';
  const source = canSpotify ? settings.source : 'preview';
  for (const b of $('source-buttons').children) {
    b.classList.toggle('active', b.dataset.source === source);
    // Spotify'dan çalma sadece Spotify ile bağlanınca anlamlı; diğerlerinde seçenek hiç görünmez.
    b.hidden = !canSpotify && b.dataset.source === 'spotify';
  }

  $('opt-volume').value = settings.volume;
  applyVolume();
}

// Kulak sesi doğrusal duymadığı için kaydırıcı küpüyle uygulanır: yarıda ses gerçekten yarı
// yüksek gelir (~-18 dB), en düşük kademelerde de kısılmaya devam eder.
function applyVolume() {
  const v = (settings.volume / 100) ** 3;
  preview.setVolume(v);
  spotify.volume = v;
  if (state.playing && player() === spotify) spotify.player?.setVolume(v);
  $('opt-volume').style.setProperty('--fill', `${settings.volume}%`);
}

function renderStats() {
  $('stat-score').textContent = state.stats.score.toLocaleString('tr');
  $('stat-streak').textContent = state.stats.streak;
  $('stat-best').textContent = state.stats.best;
}

function setBusy(busy) {
  $('btn-play').classList.toggle('busy', busy);
  $('btn-play').disabled = busy;
}

// Oyun müziklerinde dil filtresi anlamsız.
function langFilter() {
  return isOstLike(state.provider) || state.provider === 'charts' ? 'all' : settings.lang;
}

// Hit şarkılarda dönem soldaki Şarkılar bölümünden seçilir; oyun müziklerinde dönem önemsiz.
function eraFilter() {
  return state.provider === 'charts' || isOstLike(state.provider) ? 'all' : settings.era;
}

// Zorluğun sırası (0 = Kolay) aynı zamanda şarkının popülerlik dilimidir.
function tier() {
  // Oyun adını bulmada zorluk sadece klip uzunluğundan gelir (parçanın popülerliği anlamsız).
  if (state.provider === 'gamequiz') return null;
  return Object.keys(DIFFICULTIES).indexOf(settings.difficulty);
}

// Ön izlemesi olmayan şarkıları atlayarak oynanabilir bir şarkı bulur.
async function pickPlayable() {
  for (let i = 0; i < 12; i++) {
    let track = state.queued;
    state.queued = null;
    if (!track) track = picker.next(state.tracks, eraFilter(), langFilter(), tier(), state.provider === 'ost');
    if (!track) return null;
    if (player(track) !== preview) return track;
    const loaded = await preview.load(track);
    if (loaded) {
      enrich(track, loaded.match);
      return track;
    }
    picker.markBad(track);
  }
  return null;
}

// Demo şarkılarında eksik bilgileri iTunes sonucundan tamamlar.
function enrich(track, match) {
  if (!track.image && match.artworkUrl100) track.image = match.artworkUrl100.replace('100x100', '300x300');
  if (!track.album) track.album = match.collectionName || '';
  if (!track.year && match.releaseDate) track.year = parseInt(match.releaseDate, 10);
  if (!track.url) track.url = match.trackViewUrl || '';
}

function queueNext() {
  if (player() !== preview) return;
  const next = picker.next(state.tracks, eraFilter(), langFilter(), tier(), state.provider === 'ost');
  if (!next) return;
  state.queued = next;
  preview.load(next);
}

let roundId = 0;

async function newRound() {
  const id = ++roundId;
  stopAudio();
  if (state.provider === 'ost' && !ost.getSelectedGames().length) {
    return showError('game-error', new Error('Oyun seçili değil. Oyunu başlatmak için en az bir oyun seçmelisiniz.'));
  }
  if (selectionEmpty()) return showError('game-error', emptySelectionError());
  $('game-error').hidden = true;
  const d = DIFFICULTIES[settings.difficulty];
  const qtype = state.provider === 'gamequiz' ? 'artist'
    : state.provider === 'ost' ? 'title'
    : settings.question === 'mixed' ? (Math.random() < 0.5 ? 'title' : 'artist') : settings.question;

  state.round = null;
  renderRound();
  setBusy(true);
  $('clip-note').textContent = 'Şarkı hazırlanıyor…';

  let track;
  try {
    track = await pickPlayable();
  } catch (err) {
    if (id === roundId) showError('game-error', err);
  }
  if (id !== roundId) return;
  setBusy(false);
  if (!track) {
    $('clip-note').textContent = 'Çalınabilir şarkı bulunamadı.';
    showError('game-error', new Error('Bu filtrelerle çalınabilir şarkı bulunamadı. Dil veya dönem filtresini değiştirmeyi dene.'));
    return;
  }

  const maxClip = d.clips[d.clips.length - 1];
  const offset = await player(track).pickOffset(track, d.offset, maxClip);
  if (id !== roundId) return;

  state.round = {
    track, qtype, offset,
    step: 0,
    guesses: [],
    wrongChoices: new Set(),
    choices: d.mode === 'choice' ? makeChoices(qtype, track, choicePool()) : null,
    done: false,
    won: false,
  };
  renderRound();
  queueNext();
}

// Şıklar da aynı dilden olsun ki tahmin kolaylaşmasın.
function choicePool() {
  const pool = picker.pool(state.tracks, 'all', settings.lang);
  return pool.length >= 8 ? pool : state.tracks;
}

function currentClip() {
  const r = state.round;
  const clips = DIFFICULTIES[settings.difficulty].clips;
  return r ? clips[Math.min(r.step, clips.length - 1)] : clips[0];
}

function fmt(sec) {
  return `${sec}s`;
}

// Kısa kliplerin de görünmesi için zaman çizelgesi karekök ölçeğinde.
function timelinePos(sec) {
  const clips = DIFFICULTIES[settings.difficulty].clips;
  return Math.sqrt(sec / clips[clips.length - 1]) * 100;
}

function renderTimeline() {
  const r = state.round;
  const clipsLeft = r && !r.done && r.step < DIFFICULTIES[settings.difficulty].clips.length - 1;
  $('timeline').classList.toggle('locked', !clipsLeft);
  $('timeline').title = clipsLeft ? 'Bir sonraki süreyi aç' : '';
  const clips = DIFFICULTIES[settings.difficulty].clips;
  const sec = r?.done ? clips[clips.length - 1] : currentClip();
  const pos = timelinePos(sec);
  $('tl-unlocked').style.width = `${pos}%`;
  $('tl-marker').style.left = `${pos}%`;
  $('tl-label').textContent = fmt(sec);

  const ticks = $('tl-ticks');
  ticks.innerHTML = '';
  for (const c of clips.slice(0, -1)) {
    const tick = document.createElement('div');
    tick.className = 'tl-tick';
    tick.style.left = `${timelinePos(c)}%`;
    ticks.appendChild(tick);
  }
}

function renderRound() {
  const r = state.round;
  const d = DIFFICULTIES[settings.difficulty];
  const qtype = r?.qtype || (state.provider === 'gamequiz' || (settings.question === 'artist' && state.provider !== 'ost')
    ? 'artist' : 'title');

  const isOst = isOstLike(state.provider);
  $('question').textContent = qtype === 'artist'
    ? (isOst ? 'Bu hangi oyunun müziği?' : 'Bu şarkıyı kim söylüyor?')
    : (isOst ? 'Bu parçanın adı ne?' : 'Bu şarkının adı ne?');
  $('guess-input').placeholder = qtype === 'artist'
    ? (isOst ? 'Oyunu bil' : 'Sanatçıyı bil')
    : (isOst ? 'Parçayı bil' : 'Şarkıyı bil');

  // Sağ paneldeki klip çipleri
  const ladder = $('ladder');
  ladder.innerHTML = '';
  d.clips.forEach((c, i) => {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'chip';
    // Daha uzun bir süreye tıklamak aradaki süreleri atlayıp o süreyi açar (Atla ile aynı).
    const ahead = r && !r.done && i > r.step;
    el.disabled = !ahead;
    if (ahead) {
      el.title = `${fmt(c)}'ye geç`;
      el.onclick = () => skipTo(i);
    }
    if (r) {
      if (r.done && r.won && i === r.step) el.classList.add('won');
      else if (i < r.step || (r.done && !r.won)) el.classList.add('used');
      else if (i === r.step && !r.done) el.classList.add('current');
    } else if (i === 0) el.classList.add('current');
    el.textContent = fmt(c);
    ladder.appendChild(el);
  });

  renderTimeline();
  $('clip-length').textContent = fmt(r?.done ? 15 : currentClip());
  if (r) $('clip-note').textContent = r.done ? 'Şarkıdan biraz daha dinle' : `${d.hint} · boşluk tuşu çalar`;

  // Tahmin listesi
  const list = $('guesses');
  list.innerHTML = '';
  for (const [i, g] of (r?.guesses || []).entries()) {
    const li = document.createElement('li');
    li.className = g.ok ? 'ok' : g.skipped ? 'skipped' : 'wrong';
    li.textContent = g.skipped ? `Atlandı (${fmt(d.clips[i])})` : g.text;
    list.appendChild(li);
  }

  const playing = !!r && !r.done;
  $('answer-type').hidden = !playing || d.mode !== 'type';
  $('answer-choice').hidden = !playing || d.mode !== 'choice';
  $('reveal').hidden = !r?.done;
  $('btn-play').disabled = !r;

  if (playing && d.mode === 'choice') renderChoices();
  if (!playing) {
    $('guess-input').value = '';
    hideSuggestions();
  }
  if (r?.done) renderReveal();
}

function renderChoices() {
  const r = state.round;
  const box = $('choices');
  box.innerHTML = '';
  for (const label of r.choices) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'choice';
    b.textContent = label;
    if (r.wrongChoices.has(label)) {
      b.classList.add('wrong');
      b.disabled = true;
    }
    b.onclick = () => {
      if (!isCorrect(r.qtype, r.track, label)) r.wrongChoices.add(label);
      submitGuess(label);
    };
    box.appendChild(b);
  }
}

function renderReveal() {
  const r = state.round;
  const t = r.track;
  $('verdict').textContent = r.won
    ? `Bildin! +${points(settings.difficulty, r.step)} puan`
    : 'Bu sefer olmadı';
  $('verdict').className = `verdict ${r.won ? 'ok' : 'bad'}`;
  $('reveal-img').src = t.image || '';
  $('reveal-img').hidden = !t.image;
  // Oyun adını bulmada cevap oyunun adıdır; büyük başlık o olur, parça adı altında yazar.
  const quiz = state.provider === 'gamequiz';
  $('reveal-title').textContent = quiz ? t.artists[0] : t.name;
  $('reveal-artist').textContent = quiz ? `Parça: ${t.name}` : t.artists.join(', ');
  $('reveal-album').textContent = [t.album, t.year, t.suggested ? 'önerilen şarkı' : ''].filter(Boolean).join(' · ');
  const lists = roundLists(t);
  $('reveal-lists').textContent = lists.length ? `Listen: ${lists.join(', ')}` : '';
  $('reveal-lists').hidden = !lists.length;
  if (isOstLike(state.provider)) {
    // Oyun müziklerinde parçanın YouTube'daki aramasına gidilir (tam video için API kotası harcanmaz).
    const q = `${t.artists[0]} ${t.name} OST`;
    $('btn-open').href = `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`;
    $('btn-open').hidden = false;
    $('btn-open').textContent = "YouTube'da dinle";
  } else {
    $('btn-open').href = t.url || '#';
    $('btn-open').hidden = !t.url;
    $('btn-open').textContent = t.url.includes('spotify') ? "Spotify'da aç"
      : t.url.includes('youtube') ? "YouTube Music'te aç"
      : t.url.includes('deezer') ? "Deezer'da aç" : "Apple Music'te aç";
  }
  const keys = Object.keys(DIFFICULTIES);
  const nextKey = keys[(keys.indexOf(settings.difficulty) + 1) % keys.length];
  $('btn-next').textContent = !r.won ? 'Sonraki ⏎'
    : nextKey === keys[0] ? `Baştan: ${DIFFICULTIES[nextKey].label} ⏎`
    : `Sonraki: ${DIFFICULTIES[nextKey].label} ⏎`;
  // Bildiyse iki seçenek: sonraki zorluğa geç (Enter) ya da aynı zorlukta yeni şarkı.
  $('btn-same').hidden = !r.won;
  $('btn-same').textContent = `Aynı zorlukta: ${DIFFICULTIES[settings.difficulty].label}`;
  $('btn-next').focus();
}

// ---------- Ses ----------

function animateBar(seconds, from = 0) {
  const bar = $('clip-bar');
  bar.style.transition = 'none';
  bar.style.width = `${from ? timelinePos(from) : 0}%`;
  void bar.offsetWidth;
  bar.style.transition = `width ${seconds - from}s linear`;
  bar.style.width = `${timelinePos(Math.min(seconds, maxClip()))}%`;
}

function maxClip() {
  const clips = DIFFICULTIES[settings.difficulty].clips;
  return clips[clips.length - 1];
}

function stopAudio() {
  preview.stop();
  spotify.stop();
  state.playing = false;
  $('btn-play').classList.remove('playing');
  const bar = $('clip-bar');
  bar.style.transition = 'none';
  bar.style.width = '0%';
}

// from: klibin kaçıncı saniyesinden başlanacağı (süre çubuğunda sarılınca).
async function playClip(seconds, from = 0) {
  const r = state.round;
  if (!r) return;
  if (state.playing) {
    stopAudio();
    return;
  }
  const token = ++state.playToken;
  state.clipBase = from;
  const p = player(r.track);
  state.playing = true;
  $('btn-play').classList.add('playing');
  try {
    if (p === spotify) {
      spotify.activate();
      if (spotify.prepared?.id !== r.track.id || spotify.prepared.position !== r.offset) {
        setBusy(true);
        await spotify.prepare(r.track, r.offset);
        setBusy(false);
      }
    }
    const base = r.done && p === preview ? 0 : r.offset;
    const offset = base + (p === spotify ? from * 1000 : from);
    animateBar(seconds, from);
    state.clipStart = performance.now();
    await p.play(r.track, offset, seconds - from);
  } catch (err) {
    setBusy(false);
    showError('game-error', p === spotify
      ? new Error(`Spotify ile çalınamadı: ${err.message}. Sağdaki "Ses" ayarından önizlemeye geçmeyi dene.`)
      : err);
  } finally {
    if (state.round === r && state.playToken === token) {
      state.playing = false;
      $('btn-play').classList.remove('playing');
    }
  }
}

// ---------- Tahmin ----------

function advance(entry) {
  const r = state.round;
  const d = DIFFICULTIES[settings.difficulty];
  r.guesses.push(entry);
  if (entry.ok) return finish(true);
  r.step++;
  if (r.step >= d.clips.length) return finish(false);
  // Atla'ya basıldığında klip çalıyorsa durmaz; yeni sürenin sonuna kadar devam eder.
  if (!(entry.skipped && extendPlaying())) stopAudio();
  renderRound();
}

function extendPlaying() {
  const r = state.round;
  if (!state.playing || !r) return false;
  const p = player(r.track);
  const seconds = currentClip();
  const base = state.clipBase || 0;
  if (!p.extend?.(seconds - base)) return false;
  const bar = $('clip-bar');
  const left = Math.max(0.05, seconds - base - (performance.now() - state.clipStart) / 1000);
  bar.style.transition = `width ${left}s linear`;
  bar.style.width = `${timelinePos(Math.min(seconds, maxClip()))}%`;
  return true;
}

function submitGuess(text) {
  const r = state.round;
  if (!r || r.done || !text.trim()) return;
  advance({ text, ok: isCorrect(r.qtype, r.track, text) });
  $('guess-input').value = '';
  hideSuggestions();
  if (!r.done && DIFFICULTIES[settings.difficulty].mode === 'type') $('guess-input').focus();
}

function skip() {
  const r = state.round;
  if (!r || r.done) return;
  advance({ skipped: true });
}

// Verilen klip adımına kadar her süreyi atlayarak ilerler.
function skipTo(step) {
  const r = state.round;
  if (!r || r.done) return;
  while (!r.done && r.step < step) advance({ skipped: true });
}

// Spotify / YouTube Music modlarında şarkının hangi listeden geldiği.
function roundLists(track) {
  const p = state.provider;
  const ps = p === 'both' ? ['spotify', 'youtube'] : (p === 'spotify' || p === 'youtube') ? [p] : [];
  if (!ps.length || track.suggested) return [];
  try { return sources.listsOf(ps, track); } catch { return []; }
}

function finish(won) {
  const r = state.round;
  r.done = true;
  r.won = won;
  if (won) r.step = r.guesses.length - 1;
  const s = state.stats;
  s.played++;
  const earned = won ? points(settings.difficulty, r.step) : 0;
  if (state.provider !== 'demo') {
    board.record(state.provider, won, earned);
    board.logRound(state.provider, r.track, won, r.step, r.qtype, settings.difficulty, roundLists(r.track));
  }
  if (won) {
    s.won++;
    s.streak++;
    s.score += earned;
    s.best = Math.max(s.best, s.streak);
  } else {
    s.streak = 0;
  }
  saveStats(s);
  renderStats();
  stopAudio();
  renderRound();
}

// ---------- Öneri kutusu ----------

function hideSuggestions() {
  clearTimeout(suggestTimer);
  suggestId++;
  $('suggestions').hidden = true;
  state.suggestions = [];
  state.active = -1;
}

function renderSuggestions() {
  const ul = $('suggestions');
  ul.innerHTML = '';
  state.suggestions.forEach((s, i) => {
    const li = document.createElement('li');
    li.role = 'option';
    li.className = i === state.active ? 'active' : '';
    li.innerHTML = '<span></span><small></small>';
    li.firstChild.textContent = s.label;
    li.lastChild.textContent = s.sub;
    li.onmousedown = e => {
      e.preventDefault();
      submitGuess(s.value);
    };
    ul.appendChild(li);
    if (i === state.active) li.scrollIntoView({ block: 'nearest' });
  });
  ul.hidden = !state.suggestions.length;
}

let suggestTimer;
let suggestId = 0;

// Öneriler tüm şarkılardan (Deezer kataloğu) gelir; kendi listendeki eşleşmeler de araya karışır,
// böylece listede olmak doğru cevabı ele vermez. Katalog yanıt vermezse sadece kendi listen gösterilir.
function onInput() {
  clearTimeout(suggestTimer);
  const text = $('guess-input').value;
  if (!text.trim()) return hideSuggestions();
  const qtype = state.round?.qtype || 'title';
  const id = ++suggestId;
  suggestTimer = setTimeout(async () => {
    const ostMode = isOstLike(state.provider);
    // Oyun müziklerinde öneriler sadece seçili oyunların parçalarından/adlarından gelir.
    const local = suggest(state.index[qtype], text, ostMode ? 8 : 4);
    let catalog = [];
    if (!ostMode) {
      try {
        catalog = await searchCatalog(qtype, text);
      } catch {
        // Katalog yoksa yerel öneriler yeter.
      }
    }
    if (id !== suggestId) return;
    state.suggestions = rankItems([...catalog, ...local], text, 300);
    state.active = state.suggestions.length ? 0 : -1;
    renderSuggestions();
  }, 250);
}

function onInputKey(e) {
  if (!state.suggestions.length) return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    const n = state.suggestions.length;
    state.active = (state.active + (e.key === 'ArrowDown' ? 1 : -1) + n) % n;
    renderSuggestions();
  } else if (e.key === 'Escape') {
    hideSuggestions();
  }
}

// ---------- Olaylar ----------

function changeSetting(key, value) {
  if (settings[key] === value) return;
  settings[key] = value;
  saveSettings();
  state.queued = null;
  renderOptions();
  newRound();
}

function bindGame() {
  $('opt-question').onchange = () => changeSetting('question', $('opt-question').value);
  $('opt-era').onchange = () => changeSetting('era', $('opt-era').value);
  $('opt-lang').onchange = () => changeSetting('lang', $('opt-lang').value);
  $('opt-similar').onchange = () => {
    settings.similar = $('opt-similar').value === 'on';
    saveSettings();
    if (settings.similar) return refreshSimilar();
    const wasSuggested = state.round?.track?.suggested;
    refreshSimilar();
    useTracks(withSimilar(state.provider, state.tracks));
    if (wasSuggested) newRound();
  };
  for (const b of $('qtabs').children) b.onclick = () => changeSetting('question', b.dataset.q);
  for (const b of $('source-buttons').children) b.onclick = () => changeSetting('source', b.dataset.source);
  $('btn-any-era').onclick = () => changeSetting('era', 'all');
  $('btn-reroll').onclick = newRound;
  $('btn-shuffle').onclick = newRound;

  $('opt-volume').oninput = () => {
    settings.volume = Number($('opt-volume').value);
    saveSettings();
    applyVolume();
  };

  $('btn-play').onclick = () => {
    const r = state.round;
    playClip(r?.done ? 15 : currentClip());
  };
  $('btn-skip').onclick = skip;
  // Süre çubuğuna tıklamak da bir sonraki süreyi açar (Atla ile aynı).
  // Son süredeyken tıklamak turu bitirmez.
  // Klip çalarken açık (mor) bölümde tıklayıp sürükleyerek ileri geri sarılır.
  const tl = $('timeline');
  let scrub = null;
  const secAt = e => {
    const rect = tl.getBoundingClientRect();
    const f = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const r = state.round;
    const limit = r?.done ? maxClip() : currentClip();
    return { f, limit, sec: Math.min(limit - 0.1, f * f * maxClip()) };
  };
  tl.onpointerdown = e => {
    if (!state.playing || !state.round) return;
    const { f, limit } = secAt(e);
    if (f * 100 > timelinePos(limit) + 1.5) return; // açık bölümün dışı: sonraki süreyi aç
    scrub = { moved: false };
    tl.setPointerCapture(e.pointerId);
    e.preventDefault();
  };
  tl.onpointermove = e => {
    if (!scrub) return;
    scrub.moved = true;
    const { limit, sec } = secAt(e);
    const bar = $('clip-bar');
    bar.style.transition = 'none';
    bar.style.width = `${timelinePos(Math.max(0, sec))}%`;
    scrub.sec = sec;
    scrub.limit = limit;
  };
  tl.onpointerup = e => {
    if (!scrub) return;
    const { limit, sec } = secAt(e);
    scrub = null;
    stopAudio();
    playClip(limit, Math.max(0, sec));
    tl.dataset.scrubbed = '1';
    setTimeout(() => delete tl.dataset.scrubbed, 80);
  };
  tl.onpointercancel = () => { scrub = null; };
  tl.onclick = () => {
    if (tl.dataset.scrubbed) { delete tl.dataset.scrubbed; return; }
    if (!tl.classList.contains('locked')) skip();
  };
  $('btn-skip-choice').onclick = skip;
  $('btn-next').onclick = nextSong;
  $('btn-same').onclick = () => newRound();
  $('btn-listen').onclick = () => playClip(15);

  $('answer-type').onsubmit = e => {
    e.preventDefault();
    const pick = state.suggestions[state.active];
    submitGuess(pick ? pick.value : $('guess-input').value);
  };
  $('guess-input').oninput = onInput;
  $('guess-input').onkeydown = onInputKey;
  $('guess-input').onblur = () => setTimeout(hideSuggestions, 100);

  document.addEventListener('keydown', e => {
    if ($('screen-game').hidden) return;
    const typing = e.target.matches('input:not([type=range]):not([type=checkbox]), select, textarea');
    if (e.code === 'Space' && !typing) {
      e.preventDefault();
      $('btn-play').click();
    } else if (e.key === 'Enter' && state.round?.done && !typing && e.target.tagName !== 'BUTTON') {
      nextSong();
    }
  });

  // Hesaba sonradan eklenen çalma listelerini hemen getirir (sadece liste adları; şarkılar seçilince iner).
  $('btn-lists-refresh').onclick = async () => {
    const btn = $('btn-lists-refresh');
    btn.disabled = true;
    btn.textContent = 'Güncelleniyor…';
    $('game-error').hidden = true;
    try {
      let ok = true;
      for (const p of sourceProviders()) ok = (await loadPlaylistList(p, true)) !== false && ok;
      btn.textContent = ok ? '✓ Listeler güncellendi' : '↻ Yeni listeleri güncelle';
    } catch (err) {
      showError('game-error', err);
      btn.textContent = '↻ Yeni listeleri güncelle';
    }
    btn.disabled = false;
    setTimeout(() => { btn.textContent = '↻ Yeni listeleri güncelle'; }, 2500);
  };

  $('btn-refresh').onclick = async () => {
    try {
      if (state.provider === 'playlist' && localStorage.getItem('ls.playlistCsv')) {
        // CSV dosyası tarayıcıda yenilenemez; güncel dosyayı tekrar seçtir.
        $('csv-file').click();
        return;
      }
      if (state.provider === 'playlist') {
        const lib = await loadPlaylist(parseLink(localStorage.getItem('ls.playlistLink') || localStorage.getItem('ls.playlistId')));
        startGame(lib.tracks, 'playlist');
        return;
      }
      // Beğenilenler + çalma listeleri; oynanan tur bozulmadan yeni şarkılar eklenir.
      const providers = sourceProviders();
      // Google giriş penceresi tıklamadan hemen sonra açılmalı, o yüzden önce o.
      if (providers.includes('youtube') && !yt.hasValidToken()) await yt.login();
      notes.sync = 'listeler güncelleniyor…';
      renderLibInfo();
      try {
        for (const p of providers) await syncProvider(p, true);
      } finally {
        notes.sync = '';
      }
      useTracks(selectedTracks(state.provider, state.tracks));
    } catch (err) {
      show('game');
      showError('game-error', err);
    }
  };
  $('opt-provider').onchange = () => switchProvider($('opt-provider').value);

  // Sadece şu anki hesaptan çıkar; bağlı başka bir hesap varsa ona geçer.
  $('btn-logout').onclick = () => {
    stopAudio();
    const p = state.provider;
    // "İkisi birden" modunda çıkış yerine tek hesaba (Spotify) dönülür.
    if (p === 'both') return switchProvider('spotify');
    if (p === 'ost' || p === 'gamequiz' || p === 'charts') {
      const other = Object.keys(PROVIDERS).find(k => hasLibrary(k));
      if (other) return switchProvider(other);
      localStorage.removeItem(KEY_PROVIDER);
      return show('setup');
    }
    if (p === 'spotify') auth.logout();
    if (p === 'youtube') yt.logout();
    if (p === 'playlist') {
      localStorage.removeItem('ls.playlistId');
      localStorage.removeItem('ls.playlistLink');
      localStorage.removeItem('ls.playlistCsv');
    }
    if (p !== 'demo') {
      clearLibrary(p);
      sources.clearSources(p);
    }
    const other = Object.keys(PROVIDERS).find(k => hasLibrary(k));
    if (other) return startGame(loadCachedLibrary(other).tracks, other);
    localStorage.removeItem(KEY_PROVIDER);
    show('setup');
  };
}

async function main() {
  resetEmptySelections();
  board.init(() => state.provider);
  initSetup();
  bindGame();
  bindCsv();
  try {
    if (await auth.handleRedirect()) localStorage.setItem(KEY_PROVIDER, 'spotify');
    const provider = localStorage.getItem(KEY_PROVIDER) || (auth.isLoggedIn() ? 'spotify' : '');
    if (provider === 'ost') return await startOst({ resume: true });
    if (provider === 'gamequiz') return await startGameQuiz();
    if (provider === 'charts') return await startCharts();
    if (provider === 'both' && hasLibrary('spotify') && hasLibrary('youtube')) {
      return startGame(bothTracks(), 'both');
    }
    if (provider === 'youtube' || provider === 'playlist') {
      const cached = loadCachedLibrary(provider);
      if (cached?.tracks?.length) return startGame(cached.tracks, provider);
      return show('setup');
    }
    if (!auth.isLoggedIn()) return show('setup');
    const lib = await loadLibrary();
    if (!lib.tracks.length) throw new Error('Spotify\'da beğenilen şarkın yok gibi görünüyor.');
    startGame(lib.tracks, 'spotify');
  } catch (err) {
    show('setup');
    showError('setup-error', err);
  }
}

main();
