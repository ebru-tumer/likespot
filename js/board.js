// Liderlik tablosu: mod başına ayrı sıralama. Giriş yok; oyuncu bir takma ad seçer.
// Sunucuya giden: takma ad + rastgele anonim kimlik + o moddaki toplam puan ve en iyi seri. Başka hiçbir şey gitmez.
// Ayrıca her tur bitince anonim bir kayıt gider (şarkı, mod, bilindi mi, kaçıncı ipucu); oyuncu kimliği eklenmez.
// Ağ hatası oyunu bozmaz: sessizce geçilir, sonraki turda tekrar denenir.
import { LEADERBOARD_URL } from './config.js';

export const MODES = {
  spotify: 'Spotify', youtube: 'YouTube Music', playlist: 'Liste linki', both: 'Spotify + YT Music',
  ost: 'Oyun müzikleri', charts: 'Hit şarkılar', gamequiz: 'Oyun adını bul',
};
const K_PID = 'ls.board.pid', K_NAME = 'ls.board.name', K_TALLY = 'ls.board.tally', K_ASKED = 'ls.board.asked';
const GAP = 6000; // aynı modun skoru en sık 6 sn'de bir gönderilir

const $ = id => document.getElementById(id);
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* kaydedilemezse bu oturumda geçerli */ } };

function pid() {
  let id = read(K_PID, null);
  if (!id) {
    const b = crypto.getRandomValues(new Uint8Array(18));
    id = btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    write(K_PID, id);
  }
  return id;
}

const tally = read(K_TALLY, {});
const getName = () => read(K_NAME, '');
const dirty = new Set();
const lastSent = {};
let timer = null;
let tab = 'ost';

async function api(path, opts) {
  if (!LEADERBOARD_URL) throw new Error('kapalı');
  const res = await fetch(LEADERBOARD_URL + path, opts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'Hata'), { status: res.status });
  return data;
}

function post(mode, keepalive = false) {
  const t = tally[mode];
  return api('/score', {
    method: 'POST', keepalive,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode, pid: pid(), name: getName(), score: t.score, best: t.best }),
  });
}

async function flush(keepalive = false) {
  clearTimeout(timer);
  timer = null;
  if (!getName() || !LEADERBOARD_URL) return;
  for (const mode of [...dirty]) {
    if (Date.now() - (lastSent[mode] || 0) < GAP && !keepalive) { schedule(); continue; }
    lastSent[mode] = Date.now();
    dirty.delete(mode);
    try { await post(mode, keepalive); } catch (e) {
      // Takma ad reddedildiyse tekrar denemenin anlamı yok; ağ hatasında sonra tekrar denenir.
      if (e.status && e.status < 500 && e.status !== 429) continue;
      dirty.add(mode);
    }
  }
  if (dirty.size) schedule();
}

function schedule() {
  if (timer) return;
  timer = setTimeout(() => flush(), GAP);
}

// Anonim tur geçmişi (site sahibi içindir). Kimlik/takma ad gönderilmez; hata olursa sessizce geçilir.
export function logRound(mode, track, won, step, qtype, diff, lists = []) {
  if (!MODES[mode] || !LEADERBOARD_URL || !track) return;
  api('/round', {
    method: 'POST', keepalive: true,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode, title: track.name, artist: (track.artists || [])[0] || '', won: !!won, step, qtype, diff, lists }),
  }).catch(() => {});
}

// Tur bitince çağrılır. Demo tabloya girmez.
export function record(mode, won, points) {
  if (!MODES[mode]) return;
  const t = tally[mode] ||= { score: 0, best: 0, streak: 0 };
  if (won) {
    t.score += points;
    t.streak++;
    t.best = Math.max(t.best, t.streak);
  } else {
    t.streak = 0;
  }
  write(K_TALLY, tally);
  if (!won) return;
  if (!getName()) {
    if (!read(K_ASKED, false)) { write(K_ASKED, true); open(mode, true); }
    return;
  }
  dirty.add(mode);
  flush();
}

// ---------- Arayüz ----------

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function renderTabs() {
  const box = $('board-tabs');
  box.innerHTML = '';
  for (const [m, label] of Object.entries(MODES)) {
    const b = el('button', m === tab ? 'on' : '', label);
    b.type = 'button';
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-selected', m === tab);
    b.onclick = () => { tab = m; renderTabs(); load(); };
    box.appendChild(b);
  }
}

function row(rank, name, score, best, me) {
  const li = el('li', me ? 'me' : '');
  li.append(el('span', 'rk', rank), el('span', 'nm', name), el('span', 'sc', score.toLocaleString('tr')), el('span', 'bs', best));
  return li;
}

let loadId = 0;
async function load() {
  const id = ++loadId;
  const list = $('board-list'), msg = $('board-msg');
  list.innerHTML = '';
  msg.hidden = false;
  msg.textContent = 'Yükleniyor…';
  try {
    if (dirty.has(tab)) await flush();
    const data = await api(`/board?mode=${tab}&pid=${encodeURIComponent(pid())}`);
    if (id !== loadId) return;
    const myName = getName();
    msg.hidden = !!data.top.length;
    msg.textContent = 'Bu modda henüz kimse yok. İlk sen ol!';
    const inTop = data.me && data.me.rank <= data.top.length;
    for (const r of data.top) list.appendChild(row(r.rank, r.name, r.score, r.best, inTop && r.rank === data.me.rank));
    if (data.me && !inTop) {
      const gap = el('li', 'gap', '⋯');
      list.append(gap, row(data.me.rank, data.me.name || myName, data.me.score, data.me.best, true));
    }
    const t = tally[tab];
    $('board-you').textContent = data.me
      ? `Sıran: ${data.me.rank} / ${data.me.total}`
      : t && t.score ? 'Skorun henüz gönderilmedi.' : 'Bu modda henüz puanın yok.';
  } catch {
    if (id !== loadId) return;
    msg.hidden = false;
    msg.textContent = 'Sıralama şu an alınamadı. Biraz sonra tekrar dene.';
    $('board-you').textContent = '';
  }
}

function renderName(forceEdit) {
  const name = getName();
  $('board-name-form').hidden = !!name && !forceEdit;
  $('board-name-view').hidden = !name || !!forceEdit;
  $('board-name-text').textContent = name;
  $('board-name-err').hidden = true;
  if (!name || forceEdit) $('board-name').value = name;
}

async function saveName(e) {
  e.preventDefault();
  const name = $('board-name').value.replace(/\s+/g, ' ').trim();
  const err = $('board-name-err');
  err.hidden = true;
  if (name.length < 2 || name.length > 16) { err.textContent = 'Takma ad 2-16 karakter olmalı.'; err.hidden = false; return; }
  const btn = $('board-name-save');
  btn.disabled = true;
  try {
    // Sunucu adı denetler; kabul ederse kaydedilir. Sıfır puanla da sıralamada görünmez.
    const mode = Object.keys(tally).find(m => MODES[m]) || tab;
    tally[mode] ||= { score: 0, best: 0, streak: 0 };
    const old = getName();
    write(K_NAME, name);
    try { await post(mode); } catch (ex) {
      write(K_NAME, old);
      if (ex.status === 422 || ex.status === 400) throw ex;
      // Ağ hatasında ad yine de kaydedilir; skorlar sonra gönderilir.
      write(K_NAME, name);
    }
    $('board-intro').hidden = true;
    for (const m of Object.keys(tally)) if (tally[m].score > 0) dirty.add(m);
    renderName();
    flush();
    setTimeout(load, 800);
  } catch (ex) {
    err.textContent = ex.message || 'Takma ad kaydedilemedi.';
    err.hidden = false;
  } finally {
    btn.disabled = false;
  }
}

export function open(mode, firstTime = false) {
  tab = MODES[mode] ? mode : (MODES[tab] ? tab : 'ost');
  $('board-intro').hidden = !firstTime;
  renderTabs();
  renderName(false);
  const d = $('board-dialog');
  if (!d.open) d.showModal();
  load();
}

export function init(currentMode) {
  const d = $('board-dialog');
  $('board-close').onclick = () => d.close();
  d.addEventListener('click', e => { if (e.target === d) d.close(); });
  $('board-name-form').onsubmit = saveName;
  $('board-name-edit').onclick = () => renderName(true);
  for (const b of document.querySelectorAll('[data-board]')) b.onclick = () => open(currentMode());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && dirty.size) flush(true);
  });
}
