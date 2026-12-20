/* GottaGo — travel planner. Core: storage and sync, places, map, discover, settings.
   Trip plans live in trip.js. Data: places, trips, meta (settings). */
'use strict';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeUrl = u => { try { const x = new URL(String(u)); return /^https?:$/.test(x.protocol) ? x.href : ''; } catch (e) { return ''; } };
const uid = (p = 'x') => p + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_L = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const STARTER = window.STARTER || [];
const SBYID = Object.fromEntries(STARTER.map(d => [d.id, d]));
const LINES = window.CRUISE_LINES || [];
const HOME_AP = window.HOME_AIRPORTS || [];
const money = n => n == null || isNaN(n) ? '—' : '$' + Math.round(n).toLocaleString('en-US');
const todayISO = () => new Date().toISOString().slice(0, 10);
const parseD = s => s ? new Date(s + 'T12:00:00') : null;
const fmtD = s => { const d = parseD(s); return d ? d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : ''; };
const fmtDs = s => { const d = parseD(s); return d ? d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : ''; };
const daysBetween = (a, b) => Math.round((parseD(b) - parseD(a)) / 864e5);
const addDays = (s, n) => { const d = parseD(s); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
function km(a, b) { if (!a || !b || a.lat == null || b.lat == null) return null; const R = 6371, t = Math.PI / 180; const dLa = (b.lat - a.lat) * t, dLo = (b.lon - a.lon) * t; const h = Math.sin(dLa / 2) ** 2 + Math.cos(a.lat * t) * Math.cos(b.lat * t) * Math.sin(dLo / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); }
const TAGS = ['beach', 'city', 'food', 'history', 'nature', 'adventure', 'kids', 'culture', 'art', 'romance', 'cruise', 'music', 'luxury', 'entertainment'];

/* ---------- local storage (wrapped: can be missing or full) ---------- */
const LS = {
  get(k, d) { try { const v = localStorage.getItem('gg:' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('gg:' + k, JSON.stringify(v)); return true; } catch (e) { return false; } },
  del(k) { try { localStorage.removeItem('gg:' + k); } catch (e) {} },
};

/* ---------- data + sync ---------- */
let db = LS.get('db', { places: {}, trips: {}, meta: {}, watch: {} });
for (const c of ['places', 'trips', 'meta', 'watch']) db[c] = db[c] || {};
let queue = LS.get('queue', []);
const store = { pass: LS.get('pass', ''), mode: 'starting' }; // mode: cloud | local | offline | locked
const DEFAULT_SETTINGS = { adults: 2, kids: [14, 10], home: HOME_AP.map(a => a.code), from: 'MCO', theme: 'dark', kidsAsOf: '2026-12' };
function settings() { return Object.assign({}, DEFAULT_SETTINGS, db.meta.settings || {}); }

function put(c, id, data) {
  if (data === null) delete db[c][id]; else db[c][id] = data;
  LS.set('db', db);
  queue = queue.filter(o => !(o.c === c && o.id === id));
  queue.push({ c, id, data });
  LS.set('queue', queue);
  scheduleFlush();
}
let flushT = null, flushing = false;
function scheduleFlush() { clearTimeout(flushT); flushT = setTimeout(flush, 400); }
async function flush() {
  if (store.mode !== 'cloud' || flushing || !queue.length) return;
  flushing = true;
  const batch = queue.slice(0, 200);
  try {
    const r = await fetch('/api/data', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pass: store.pass, ops: batch }) });
    if (r.ok) {
      queue = queue.filter(o => !batch.includes(o)); LS.set('queue', queue);
    } else if (r.status === 401) { lock(); }
    else if (r.status === 400) { // an op the server refuses (too big): drop it so the rest can save
      queue = queue.filter(o => !batch.includes(o)); LS.set('queue', queue); toast('One change was too large to save to the cloud.');
    }
  } catch (e) { setMode('offline'); }
  flushing = false;
  setBanner();
  if (queue.length && store.mode === 'cloud') scheduleFlush();
}
function setMode(m) { store.mode = m; setBanner(); }
function setBanner() {
  const b = $('#banner'); let t = '';
  if (store.mode === 'local') t = 'Saving on this device only. Cloud storage isn’t set up on Vercel yet (see the README), so nothing syncs between devices.';
  else if (store.mode === 'offline') t = 'You’re offline. Changes are kept here and will sync when you reconnect' + (queue.length ? ` (${queue.length} waiting).` : '.');
  b.hidden = !t; b.textContent = t;
}
function lock() { store.mode = 'locked'; LS.del('pass'); store.pass = ''; openSignIn(); }

async function boot() {
  applyTheme();
  buildTabs();
  route();
  try {
    const r = await fetch('/api/data', { headers: { 'x-pass': store.pass || '' }, cache: 'no-store' });
    if (r.status === 503 || r.status === 404) { setMode('local'); return; }
    if (r.status === 401) { store.mode = 'locked'; openSignIn(); return; }
    if (!r.ok) throw new Error('bad');
    const server = await r.json();
    const fresh = { places: server.places || {}, trips: server.trips || {}, meta: server.meta || {}, watch: server.watch || {} };
    for (const o of queue) { if (o.data === null) delete fresh[o.c][o.id]; else fresh[o.c][o.id] = o.data; }
    db = fresh; LS.set('db', db);
    setMode('cloud'); applyTheme(); route(); scheduleFlush();
  } catch (e) { setMode(store.pass ? 'offline' : 'local'); }
}
window.addEventListener('online', () => { if (store.mode === 'offline') boot(); });

function openSignIn() {
  openSheet(`<div class="sh"><h2>Sign in to GottaGo</h2></div><div class="sb stack">
    <p class="note" style="margin:0">Your trips are private. Enter the owner passcode you set on Vercel (ADMIN_PASSCODE).</p>
    <label class="field">Passcode<input type="password" id="pw" autocomplete="current-password"></label>
    <div class="row"><button class="btn acc" id="pwGo">Sign in</button><span class="note" id="pwMsg"></span></div></div>`, { small: true, locked: true });
  const go = async () => {
    const pw = $('#pw').value; if (!pw) return;
    $('#pwMsg').textContent = 'Checking…';
    try {
      const r = await fetch('/api/auth', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pass: pw }) });
      if (r.ok) { store.pass = pw; LS.set('pass', pw); closeSheet(true); boot(); }
      else $('#pwMsg').textContent = r.status === 401 ? 'That passcode didn’t match.' : 'Couldn’t check right now.';
    } catch (e) { $('#pwMsg').textContent = 'No connection.'; }
  };
  $('#pwGo').onclick = go; $('#pw').onkeydown = e => { if (e.key === 'Enter') go(); };
  setTimeout(() => $('#pw') && $('#pw').focus(), 100);
}

/* ---------- UI helpers ---------- */
let toastT;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 2600); }
let sheetLocked = false, sheetOnClose = null;
function openSheet(html, o = {}) {
  const s = $('#sheet'); s.innerHTML = html; s.className = 'sheet on' + (o.small ? ' small' : '');
  $('#scrim').classList.add('on'); sheetLocked = !!o.locked; sheetOnClose = o.onClose || null;
  document.body.style.overflow = 'hidden';
  const x = $('[data-close]', s); if (x) x.onclick = () => closeSheet();
}
function closeSheet(force) {
  if (sheetLocked && !force) return;
  $('#sheet').className = 'sheet'; $('#scrim').classList.remove('on'); document.body.style.overflow = ''; sheetLocked = false;
  const f = sheetOnClose; sheetOnClose = null; if (f) f();
  route();
}
$('#scrim').onclick = () => closeSheet();
document.addEventListener('keydown', e => { if (e.key === 'Escape') { if ($('#lightbox').classList.contains('on')) $('#lightbox').classList.remove('on'); else if ($('#menu').classList.contains('on')) hideMenu(); else closeSheet(); } });
const closeBtn = '<button class="iconbtn" data-close aria-label="Close"><svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button>';
function showMenu(anchor, items) {
  const m = $('#menu'); m.innerHTML = items.map((it, i) => `<button data-i="${i}">${it.icon || ''}${esc(it.label)}</button>`).join('');
  const r = anchor.getBoundingClientRect(); m.classList.add('on');
  const w = m.offsetWidth; m.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.right - w)) + 'px'; m.style.top = (r.bottom + 8) + 'px';
  m.onclick = e => { const b = e.target.closest('button'); if (!b) return; hideMenu(); items[+b.dataset.i].run(); };
  setTimeout(() => document.addEventListener('click', hideMenuOnce, { once: true }), 0);
}
function hideMenuOnce(e) { if (!$('#menu').contains(e.target)) hideMenu(); }
function hideMenu() { $('#menu').classList.remove('on'); }
function stars(n) { n = Math.round(n || 0); return n ? '★'.repeat(n) + '<span style="opacity:.25">' + '★'.repeat(5 - n) + '</span>' : ''; }
function hueOf(s) { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) % 360; return h; }
function gradient(s) { const h = hueOf(s); return `--c1:hsl(${h} 45% 34%);--c2:hsl(${(h + 40) % 360} 40% 18%)`; }

/* ---------- photos (private, fetched with the passcode) ---------- */
const photoCache = new Map();
async function photoURL(p) {
  if (!p) return '';
  if (p.local) return p.local;
  if (photoCache.has(p.id)) return photoCache.get(p.id);
  try {
    const r = await fetch('/api/photo?id=' + encodeURIComponent(p.id), { headers: { 'x-pass': store.pass } });
    if (!r.ok) return '';
    const u = URL.createObjectURL(await r.blob()); photoCache.set(p.id, u); return u;
  } catch (e) { return ''; }
}
function hydratePhotos(root = document) {
  $$('img[data-photo]', root).forEach(async img => {
    const [pid, id] = img.dataset.photo.split('|'); const pl = db.places[pid]; const p = pl && (pl.photos || []).find(x => x.id === id);
    const u = await photoURL(p); if (u) img.src = u; else img.remove();
  });
}
function resizeImage(file, max, q) {
  return new Promise((res, rej) => {
    const img = new Image(); const u = URL.createObjectURL(file);
    img.onload = () => {
      const s = Math.min(1, max / Math.max(img.width, img.height)); const c = document.createElement('canvas');
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(u);
      res(c.toDataURL('image/jpeg', q));
    };
    img.onerror = () => { URL.revokeObjectURL(u); rej(new Error('Not an image')); };
    img.src = u;
  });
}
async function addPhotos(placeId, files) {
  const pl = db.places[placeId]; if (!pl) return;
  pl.photos = pl.photos || [];
  let n = 0;
  for (const f of files) {
    try {
      if (store.mode === 'cloud') {
        const data = await resizeImage(f, 1600, .82); const id = uid('p');
        const r = await fetch('/api/photo', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pass: store.pass, id, data: data.split(',')[1] }) });
        if (!r.ok) throw new Error('upload');
        pl.photos.push({ id }); n++;
      } else {
        const data = await resizeImage(f, 900, .72); pl.photos.push({ id: uid('p'), local: data }); n++;
      }
    } catch (e) { toast('A photo couldn’t be added.'); }
  }
  if (n) { put('places', placeId, pl); toast(n + ' photo' + (n > 1 ? 's' : '') + ' added'); }
  return n;
}
$('#lightbox').onclick = () => $('#lightbox').classList.remove('on');

/* ---------- climate + best time (free: Open-Meteo archive, cached) ---------- */
const climMem = {};
function climKey(lat, lon) { return 'clim:' + (+lat).toFixed(1) + ',' + (+lon).toFixed(1); }
function climOf(o) { if (!o || o.lat == null) return null; const k = climKey(o.lat, o.lon); if (k in climMem) return climMem[k]; const v = LS.get(k, null); climMem[k] = v; return v; }
const climPending = new Set(); let climQ = Promise.resolve();
function loadClimate(o, after) {
  if (!o || o.lat == null || climOf(o)) return;
  const k = climKey(o.lat, o.lon); if (climPending.has(k)) return; climPending.add(k);
  climQ = climQ.then(async () => {
    try {
      const u = `https://archive-api.open-meteo.com/v1/archive?latitude=${(+o.lat).toFixed(2)}&longitude=${(+o.lon).toFixed(2)}&start_date=2022-01-01&end_date=2024-12-31&daily=temperature_2m_max,precipitation_sum&temperature_unit=fahrenheit&timezone=auto`;
      const r = await fetch(u); if (!r.ok) throw new Error();
      const j = await r.json(); const hi = Array(12).fill(0), n = Array(12).fill(0), wet = Array(12).fill(0);
      j.daily.time.forEach((t, i) => { const m = +t.slice(5, 7) - 1; const v = j.daily.temperature_2m_max[i], p = j.daily.precipitation_sum[i]; if (v != null) { hi[m] += v; n[m]++; } if (p != null && p >= 1) wet[m]++; });
      const out = { hi: hi.map((v, i) => n[i] ? Math.round(v / n[i]) : null), wet: wet.map(v => Math.round(v / 3)) };
      climMem[k] = out; LS.set(k, out);
      if (after) after();
    } catch (e) { climMem[k] = null; }
    climPending.delete(k);
  });
}
function monthScore(o, m) { // m 1..12; o = place or destination (with optional starter data)
  const d = o.starterId ? SBYID[o.starterId] : (o.best ? o : null);
  let s = 0, why = [];
  if (d) {
    if ((d.best || []).includes(m)) { s += 2; why.push('best season'); }
    if ((d.peak || []).includes(m)) { s -= 1; why.push('crowded'); }
    if ((d.storm || []).includes(m)) { s -= 1.5; why.push('storm season'); }
  }
  const c = climOf(o);
  if (c && c.hi[m - 1] != null) {
    const hi = c.hi[m - 1];
    if (hi >= 68 && hi <= 88) { s += 1; } else if (hi > 93) { s -= 1; why.push('very hot'); } else if (hi < 45) { s -= 1; why.push('cold'); }
    if (c.wet[m - 1] >= 14) { s -= 1; why.push('rainy'); }
  }
  return { s, why };
}
function scoreClass(s) { return s >= 2.5 ? 's3' : s >= 1 ? 's2' : s >= 0 ? 's1' : 's0'; }
function scoreLabel(s) { return s >= 2.5 ? 'Great time' : s >= 1 ? 'Good time' : s >= 0 ? 'OK' : 'Not ideal'; }
function bestMonths(o) { const arr = []; for (let m = 1; m <= 12; m++) arr.push({ m, ...monthScore(o, m) }); return arr; }
function monthStrip(o, big, mark) {
  const c = climOf(o); const cur = mark || (new Date().getMonth() + 1);
  return `<div class="months${big ? ' big' : ''}">${bestMonths(o).map(x => `<span class="${scoreClass(x.s)}${x.m === cur ? ' cur' : ''}" title="${MONTHS_L[x.m - 1]}: ${scoreLabel(x.s)}${x.why.length ? ' (' + x.why.join(', ') + ')' : ''}">${big ? MONTHS[x.m - 1] + (c && c.hi[x.m - 1] != null ? '<br>' + c.hi[x.m - 1] + '°' : '') + (c ? '<br>' + c.wet[x.m - 1] + '☂' : '') : MONTHS[x.m - 1][0]}</span>`).join('')}</div>`;
}
function bestScoreFor(o, month) { if (month) return monthScore(o, month).s; return Math.max(...bestMonths(o).map(x => x.s)); }
function nextGoodMonth(o) { const now = new Date().getMonth() + 1; for (let i = 0; i < 12; i++) { const m = (now - 1 + i) % 12 + 1; if (monthScore(o, m).s >= 2) return m; } return null; }

/* ---------- estimates (rough, labeled) ---------- */
function knownAirports() { return [...HOME_AP, ...((db.meta.settings && db.meta.settings.recentAirports) || [])]; }
function homePoint(code) { const s = settings(); const c = code || s.from; const ap = knownAirports().find(a => a.code === c); if (ap) return ap; if (c === 'WAS') return HOME_AP.find(a => a.code === 'DCA'); return { code: c, name: c, lat: null, lon: null }; }
function rememberAirport(a) {
  if (!a || !a.code || HOME_AP.some(h => h.code === a.code)) return;
  db.meta.settings = db.meta.settings || Object.assign({}, DEFAULT_SETTINGS);
  const list = (db.meta.settings.recentAirports || []).filter(x => x.code !== a.code);
  list.unshift({ code: a.code, name: a.name || a.code, lat: a.lat ?? null, lon: a.lon ?? null });
  db.meta.settings.recentAirports = list.slice(0, 6); put('meta', 'settings', db.meta.settings);
}
// Airport picker: home airports, recently used ones, and a search for any airport or city in the world.
function airportChips(cur) {
  const s = settings(); const rec = (s.recentAirports || []).map(a => a.code);
  const codes = [...s.home, ...rec.filter(c => !s.home.includes(c)), 'WAS'];
  if (cur && !codes.includes(cur)) codes.splice(s.home.length, 0, cur);
  return `<div class="chips">${codes.map(c => `<button class="chip${c === cur ? ' on' : ''}" data-ap="${esc(c)}">${c === 'WAS' ? 'All DC airports' : esc(c)}</button>`).join('')}<button class="chip" data-apother>＋ Other airport…</button></div>
    <div class="apsearch" hidden><input type="search" placeholder="Type a city, airport or 3-letter code" autocomplete="off"><div class="results"></div></div>`;
}
function wireAirportPicker(root, onPick) {
  root.querySelectorAll('[data-ap]').forEach(b => b.onclick = () => onPick(b.dataset.ap));
  const other = root.querySelector('[data-apother]'); const box = root.querySelector('.apsearch'); if (!other || !box) return;
  const inp = box.querySelector('input'), out = box.querySelector('.results'); let rows = [], t;
  other.onclick = () => { box.hidden = false; inp.focus(); };
  const draw = () => {
    const q = inp.value.trim().toUpperCase();
    const manual = /^[A-Z]{3}$/.test(q) && !rows.some(r => r.code === q) ? [{ code: q, name: 'Use code ' + q, city: '', country: '', manual: true }] : [];
    const all = [...rows, ...manual];
    out.innerHTML = all.map((r, i) => `<button class="result" data-i="${i}"><span class="grow"><b>${esc(r.code)}</b> · ${esc(r.name)}<br><small>${esc([r.type === 'city' ? 'All airports in ' + r.city : r.city, r.country].filter(Boolean).join(', '))}</small></span><span>›</span></button>`).join('');
    out.onclick = e => { const b = e.target.closest('[data-i]'); if (!b) return; const r = all[+b.dataset.i]; rememberAirport({ code: r.code, name: r.manual ? r.code : (r.type === 'city' ? r.city + ' (all airports)' : r.name), lat: r.lat, lon: r.lon }); onPick(r.code); };
  };
  inp.oninput = () => {
    clearTimeout(t); const q = inp.value.trim(); if (q.length < 2) { rows = []; draw(); return; }
    t = setTimeout(async () => { try { const j = await (await fetch('/api/airports?q=' + encodeURIComponent(q))).json(); if (inp.value.trim() === q) { rows = j.results || []; draw(); } } catch (e) { rows = []; draw(); } }, 250);
    draw();
  };
}
function nearestHome(dest) { let best = null; for (const ap of HOME_AP.filter(a => settings().home.includes(a.code))) { const k = km(ap, dest); if (k != null && (!best || k < best.k)) best = { ap, k }; } return best; }
function travelHours(dest, type, from) {
  const k = km(homePoint(from), dest); if (k == null) return null;
  if (type === 'drive' || (type !== 'fly' && type !== 'cruise' && type !== 'train' && k < 300)) return +(k * 1.25 / 95).toFixed(1);
  if (type === 'train') return +(k * 1.3 / 85).toFixed(1);
  if (type === 'cruise') { return k < 400 ? +(k * 1.25 / 95).toFixed(1) : +(k / 780 + .9).toFixed(1); }
  if (k < 250) return +(k * 1.25 / 95).toFixed(1);
  return +(k / 780 + 0.8 + (k > 4500 ? 1.5 : 0)).toFixed(1);
}
function partySize(t) { const s = settings(); const a = t && t.adults != null ? t.adults : s.adults; const kids = t && t.kids ? t.kids : s.kids; return { a, kids, n: a + kids.length }; }
function estimate(dest, o = {}) {
  // dest: place-like with lat/lon (+starterId). o: {days, type, from, adults, kids}
  const d = dest.starterId ? SBYID[dest.starterId] : null;
  const p = partySize(o); const days = o.days || 7; const nights = Math.max(1, days - 1);
  const k = km(homePoint(o.from), dest) || 0;
  const daily = (d && d.cost != null ? d.cost : 170) * (p.a + 0.6 * p.kids.length);
  let travel = 0;
  const type = o.type || (k < 300 ? 'drive' : 'fly');
  if (type === 'drive') travel = k * 2 * 0.22;
  else if (type === 'train') travel = p.n * (60 + k * 0.18);
  else if (type === 'cruise') travel = (k < 400 ? k * 2 * 0.22 : p.n * (90 + k * 0.11)) + p.n * nights * 125;
  else travel = p.n * Math.min(1800, 90 + k * 0.11);
  const cruise = type === 'cruise';
  const stay = cruise ? daily * 0.25 : daily * days; // on a cruise most meals and the room are in the fare
  return { total: Math.round(travel + stay), travel: Math.round(travel), stay: Math.round(stay), days, type };
}

/* ---------- routing ---------- */
const VIEWS = [
  { id: 'trips', label: 'Trips', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z"/></svg>' },
  { id: 'places', label: 'Places', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0z"/><circle cx="12" cy="10" r="3"/></svg>' },
  { id: 'map', label: 'Map', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2zM9 4v14M15 6v14"/></svg>' },
  { id: 'saved', label: 'Saved', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 14c1.5-1.5 3-3.2 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.8 0-3 .5-4.5 2-1.5-1.5-2.7-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4 3 5.5l7 7z"/></svg>' },
  { id: 'discover', label: 'Discover', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="m16.2 7.8-2.1 6.3-6.3 2.1 2.1-6.3z"/></svg>' },
];
function buildTabs() {
  const h = VIEWS.map(v => `<a href="#${v.id}" data-v="${v.id}">${v.icon}<span>${v.label}</span></a>`).join('');
  $('#topTabs').innerHTML = h; $('#botTabs').innerHTML = h;
}
function curView() { const h = location.hash.slice(1); return VIEWS.some(v => v.id === h) ? h : 'trips'; }
function route() {
  const v = curView();
  $$('.view').forEach(s => s.classList.toggle('on', s.id === 'v-' + v));
  document.body.classList.toggle('mapmode', v === 'map'); if (v === 'map') scrollTo(0, 0);
  $$('nav a[data-v]').forEach(a => a.classList.toggle('on', a.dataset.v === v));
  if (v === 'trips') renderTrips();
  if (v === 'places') renderPlaces();
  if (v === 'map') renderMap();
  if (v === 'discover') renderDiscover();
  if (v === 'saved') renderSaved();
  const n = drops().length; $$('nav a[data-v=saved]').forEach(a => a.classList.toggle('dot', n > 0));
}
window.addEventListener('hashchange', route);

/* ---------- add menu ---------- */
$('#addBtn').onclick = e => {
  e.stopPropagation();
  showMenu(e.currentTarget, [
    { label: 'New trip plan', icon: '✈️ ', run: () => openFind('trip') },
    { label: 'A place I’ve been', icon: '📍 ', run: () => openFind('visited') },
    { label: 'Add to wishlist', icon: '⭐ ', run: () => openFind('wish') },
  ]);
};
$('#setBtn').onclick = openSettings;

/* ---------- find a place (starter list + free geocoding) ---------- */
function starterMatches(q) {
  q = q.trim().toLowerCase(); if (!q) return [];
  return STARTER.filter(d => (d.n + ' ' + d.c + ' ' + (d.a || '')).toLowerCase().includes(q)).slice(0, 8);
}
let geoT;
function openFind(mode, preset) {
  const title = { trip: 'Plan a trip to…', visited: 'Where have you been?', wish: 'Where do you want to go?' }[mode];
  openSheet(`<div class="sh"><h2>${title}</h2>${closeBtn}</div><div class="sb">
    ${mode === 'trip' ? `<div class="chips" style="margin-bottom:10px"><button class="chip" id="cruiseQuick">🚢 A cruise from a home port</button>${Object.values(db.places).filter(p => p.status === 'wish').slice(0, 6).map(p => `<button class="chip" data-wish="${esc(p.id)}">⭐ ${esc(p.name)}</button>`).join('')}</div>` : ''}
    <input type="search" id="fq" placeholder="City, country, island or cruise port" autocomplete="off" value="${esc(preset || '')}">
    <div class="results" id="fr"></div>
    <p class="note" style="margin-top:12px">Places come from GottaGo’s built-in list and free Open-Meteo place search.</p></div>`);
  const fr = $('#fr');
  const pick = async (o) => {
    if (mode === 'trip') { const pl = ensurePlace(o, 'wish', true); closeSheet(true); newTrip(pl.id); return; }
    const pl = ensurePlace(o, mode); closeSheet(true); openPlace(pl.id);
  };
  const draw = (starter, geo) => {
    const rows = starter.map(d => ({ k: 's:' + d.id, name: d.n, sub: d.c + (d.port ? (d.port === 'home' ? ' · cruise home port' : ' · cruise port of call') : '') + (d.a ? ' · ' + d.a : ''), o: { starterId: d.id } }));
    for (const g of geo) {
      if (starter.some(d => km(d, { lat: g.latitude, lon: g.longitude }) < 25)) continue;
      rows.push({ k: 'g:' + g.id, name: g.name, sub: [g.admin1, g.country].filter(Boolean).join(', '), o: { name: g.name, country: [g.admin1, g.country].filter(Boolean).join(', '), lat: g.latitude, lon: g.longitude } });
    }
    fr.innerHTML = rows.length ? rows.map((r, i) => `<button class="result" data-i="${i}"><span class="grow"><b>${esc(r.name)}</b><br><small>${esc(r.sub)}</small></span><span>›</span></button>`).join('') : '';
    fr.onclick = e => { const b = e.target.closest('[data-i]'); if (b) pick(rows[+b.dataset.i].o); };
  };
  const run = () => {
    const q = $('#fq').value; const st = starterMatches(q); draw(st, []);
    clearTimeout(geoT);
    if (q.trim().length < 2) return;
    geoT = setTimeout(async () => {
      try { const r = await fetch('https://geocoding-api.open-meteo.com/v1/search?count=8&language=en&name=' + encodeURIComponent(q.trim())); const j = await r.json(); if ($('#fq') && $('#fq').value === q) draw(st, j.results || []); } catch (e) {}
    }, 300);
  };
  $('#fq').oninput = run; run();
  setTimeout(() => $('#fq') && $('#fq').focus(), 120);
  if (mode === 'trip') {
    $('#cruiseQuick').onclick = () => {
      fr.innerHTML = STARTER.filter(d => d.port === 'home').map(d => `<button class="result" data-s="${d.id}"><span class="grow"><b>🚢 ${esc(d.n)}</b><br><small>${esc(d.c)}</small></span><span>›</span></button>`).join('');
      fr.onclick = e => { const b = e.target.closest('[data-s]'); if (!b) return; const pl = ensurePlace({ starterId: b.dataset.s }, 'wish', true); closeSheet(true); newTrip(pl.id, 'cruise'); };
    };
    $$('[data-wish]').forEach(b => b.onclick = () => { closeSheet(true); newTrip(b.dataset.wish); });
  }
}
// Find or create the place record for a starter id or a geocoded spot.
function ensurePlace(o, status, silent) {
  const existing = Object.values(db.places).find(p => (o.starterId && p.starterId === o.starterId) || (!o.starterId && p.lat != null && km(p, o) < 5 && p.name === o.name));
  if (existing) {
    if (status === 'visited' && existing.status !== 'visited') { existing.status = 'visited'; put('places', existing.id, existing); }
    return existing;
  }
  const d = o.starterId ? SBYID[o.starterId] : null;
  const pl = { id: uid('pl'), name: d ? d.n : o.name, country: d ? d.c : o.country || '', lat: d ? d.lat : o.lat, lon: d ? d.lon : o.lon, starterId: d ? d.id : null,
    airport: d && d.a || '', status: status === 'visited' ? 'visited' : 'wish', tags: d ? d.t.filter(t => TAGS.includes(t)) : [], visits: [], rating: 0, notes: '', photos: [], created: Date.now() };
  put('places', pl.id, pl);
  if (!silent) toast(status === 'visited' ? 'Added to places you’ve been' : 'Added to your wishlist');
  return pl;
}

/* ---------- Places view ---------- */
let placesTab = LS.get('ptab', 'visited'), placesSort = LS.get('psort', {}), placesQ = '', bestMonth = LS.get('bmonth', 0);
function renderPlaces() {
  const el = $('#v-places'); const s = settings();
  const all = Object.values(db.places);
  const vis = all.filter(p => p.status === 'visited'), wish = all.filter(p => p.status === 'wish');
  const list = placesTab === 'visited' ? vis : wish;
  const sortKey = placesSort[placesTab] || (placesTab === 'visited' ? 'recent' : 'best');
  const sortOpts = placesTab === 'visited'
    ? [['recent', 'Most recent visit'], ['rating', 'Highest rated'], ['name', 'Name']]
    : [['best', 'Best time to go'], ['price', 'Price (est. trip)'], ['perday', 'Cost per day'], ['time', 'Travel time'], ['added', 'Recently added'], ['name', 'Name']];
  const q = placesQ.toLowerCase();
  let rows = list.filter(p => !q || (p.name + ' ' + p.country + ' ' + (p.notes || '') + ' ' + (p.tags || []).join(' ')).toLowerCase().includes(q));
  const lastVisit = p => (p.visits || []).map(v => v.from || '').sort().pop() || '';
  const est = p => estimate(p, { from: (nearestHome(p) || {}).ap ? nearestHome(p).ap.code : s.from });
  const cmp = {
    recent: (a, b) => lastVisit(b).localeCompare(lastVisit(a)),
    rating: (a, b) => (b.rating || 0) - (a.rating || 0),
    name: (a, b) => a.name.localeCompare(b.name),
    added: (a, b) => (b.created || 0) - (a.created || 0),
    best: (a, b) => bestScoreFor(b, bestMonth) - bestScoreFor(a, bestMonth),
    price: (a, b) => est(a).total - est(b).total,
    perday: (a, b) => est(a).total / est(a).days - est(b).total / est(b).days,
    time: (a, b) => (travelHours(a, null, (nearestHome(a) || {}).ap?.code) ?? 99) - (travelHours(b, null, (nearestHome(b) || {}).ap?.code) ?? 99),
  }[sortKey] || (() => 0);
  rows.sort(cmp);
  if (sortKey === 'best' || placesTab === 'wish') rows.slice(0, 40).forEach(p => loadClimate(p, debounceRender));
  el.innerHTML = `<div class="pagehead"><div><div class="eyebrow">${vis.length} been · ${wish.length} on the wishlist</div><h1>Places</h1></div>
    <button class="btn acc" id="pAdd">+ ${placesTab === 'visited' ? 'Place I’ve been' : 'Add to wishlist'}</button></div>
    <div class="toolbar"><div class="seg"><button data-pt="visited" class="${placesTab === 'visited' ? 'on' : ''}">Been there</button><button data-pt="wish" class="${placesTab === 'wish' ? 'on' : ''}">Wishlist</button></div>
      <input type="search" class="grow" id="pq" placeholder="Search places, notes, tags" value="${esc(placesQ)}">
      <select id="psort" aria-label="Sort">${sortOpts.map(([k, l]) => `<option value="${k}"${k === sortKey ? ' selected' : ''}>${l}</option>`).join('')}</select>
      ${sortKey === 'best' ? `<select id="bmonth" aria-label="Month">${['Any month', ...MONTHS_L].map((m, i) => `<option value="${i}"${i === +bestMonth ? ' selected' : ''}>${i ? 'Going in ' + m : 'Any month'}</option>`).join('')}</select>` : ''}
    </div>
    ${rows.length ? `<div class="list">${rows.map(p => placeCard(p, sortKey)).join('')}</div>` : `<div class="empty"><h3>${list.length ? 'Nothing matches' : placesTab === 'visited' ? 'Where have you been?' : 'Where do you want to go?'}</h3>${list.length ? '' : placesTab === 'visited' ? 'Add places you’ve been, with dates, a rating, photos and notes. Ratings shape your recommendations.' : 'Add places you dream about. Each one can turn into a full trip plan.'}</div>`}`;
  $('#pAdd').onclick = () => openFind(placesTab);
  $$('[data-pt]', el).forEach(b => b.onclick = () => { placesTab = b.dataset.pt; LS.set('ptab', placesTab); renderPlaces(); });
  $('#pq').oninput = e => { placesQ = e.target.value; const pos = e.target.selectionStart; renderPlaces(); const n = $('#pq'); n.focus(); n.setSelectionRange(pos, pos); };
  $('#psort').onchange = e => { placesSort[placesTab] = e.target.value; LS.set('psort', placesSort); renderPlaces(); };
  if ($('#bmonth')) $('#bmonth').onchange = e => { bestMonth = +e.target.value; LS.set('bmonth', bestMonth); renderPlaces(); };
  $$('[data-place]', el).forEach(b => b.onclick = e => { if (e.target.closest('[data-plan]')) return; openPlace(b.dataset.place); });
  $$('[data-plan]', el).forEach(b => b.onclick = e => { e.stopPropagation(); newTrip(b.dataset.plan); });
  hydratePhotos(el);
}
let drT; function debounceRender() { clearTimeout(drT); drT = setTimeout(() => { if (!$('#sheet').classList.contains('on')) route(); }, 500); }
function placeCard(p, sortKey) {
  const ph = (p.photos || [])[0];
  const visits = (p.visits || []).filter(v => v.from).sort((a, b) => b.from.localeCompare(a.from));
  const nh = nearestHome(p); const hrs = travelHours(p, null, nh && nh.ap.code); const e = estimate(p, { from: nh && nh.ap.code });
  const trip = Object.values(db.trips).find(t => t.placeId === p.id && t.status !== 'done');
  const d = p.starterId ? SBYID[p.starterId] : null;
  let extra = '';
  if (p.status === 'wish') {
    const m = bestMonth || 0; const sc = bestScoreFor(p, m || null); const ng = nextGoodMonth(p);
    extra = `${monthStrip(p, false, m || undefined)}
      <div class="meta"><span class="tag ${sc >= 2.5 ? 'good' : sc >= 1 ? 'teal' : sc < 0 ? 'bad' : ''}">${m ? MONTHS[m - 1] + ': ' + scoreLabel(sc) : ng ? 'Next good month: ' + MONTHS[ng - 1] : 'Add a visit month to compare'}</span>
      <span class="tag">${money(e.total)} est. · ${money(e.total / e.days)}/day</span>${hrs != null ? `<span class="tag">${hrs} h from ${nh ? nh.ap.code : ''}</span>` : ''}</div>
      <div class="row" style="margin-top:4px">${trip ? `<span class="tag gold">Trip planned${trip.start ? ': ' + fmtDs(trip.start) : ''}</span>` : `<button class="btn sm teal" data-plan="${esc(p.id)}">Plan this trip →</button>`}</div>`;
  } else {
    extra = `<div class="meta">${p.rating ? `<span class="stars">${stars(p.rating)}</span>` : '<span class="note">Not rated yet</span>'}${visits.length ? `<span class="note">· ${fmtD(visits[0].from)}${visits.length > 1 ? ` (+${visits.length - 1} more)` : ''}</span>` : ''}</div>
      ${p.notes ? `<div class="note" style="display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">${esc(p.notes)}</div>` : ''}`;
  }
  return `<button class="pcard" data-place="${esc(p.id)}"><div class="ph" style="${gradient(p.name)}">${ph ? `<img data-photo="${esc(p.id)}|${esc(ph.id)}" alt="">` : `<span class="big">${esc(p.name[0] || '?')}</span>`}
    <div class="badges">${d && d.port ? `<span class="tag">🚢 ${d.port === 'home' ? 'Home port' : 'Port of call'}</span>` : ''}${(p.photos || []).length ? `<span class="tag">📷 ${p.photos.length}</span>` : ''}</div></div>
    <div class="bd"><h3>${esc(p.name)}</h3><div class="sub">${esc(p.country)}</div>${extra}</div></button>`;
}

/* ---------- place sheet ---------- */
function openPlace(id) {
  const p = db.places[id]; if (!p) return;
  const d = p.starterId ? SBYID[p.starterId] : null;
  loadClimate(p, () => { const sp = $('#plStrip'); if (sp && db.places[id]) sp.innerHTML = monthStrip(db.places[id], true); });
  const trips = Object.values(db.trips).filter(t => t.placeId === id);
  openSheet(`<div class="sh"><h2>${esc(p.name)}</h2>${closeBtn}</div><div class="sb stack">
    <div id="wiki"></div>
    <div class="row" style="justify-content:space-between"><button class="btn sm ${p.fav ? 'acc' : 'ghost'}" id="plFav">${p.fav ? '♥ Favorite' : '♡ Add to favorites'}</button></div>
    <div class="row"><div class="seg"><button data-st="visited" class="${p.status === 'visited' ? 'on' : ''}">Been there</button><button data-st="wish" class="${p.status === 'wish' ? 'on' : ''}">Wishlist</button></div>
      <span class="note">${esc(p.country)}${d && d.port ? ' · 🚢 ' + (d.port === 'home' ? 'cruise home port' : 'cruise port of call') : ''}</span></div>
    <div class="box"><h3>Your rating</h3><div class="stars edit" id="rate">${[1, 2, 3, 4, 5].map(n => `<button data-r="${n}" class="${n <= (p.rating || 0) ? 'on' : ''}" aria-label="${n} stars">★</button>`).join('')}</div>
      <p class="note" style="margin:4px 0 0">Ratings shape your recommendations on Discover.</p></div>
    <div class="box"><h3>Visits</h3><div id="visits"></div>
      <div class="grid2" style="margin-top:8px"><label class="field">From<input type="date" id="vFrom"></label><label class="field">To<input type="date" id="vTo"></label></div>
      <button class="btn sm" id="vAdd" style="margin-top:8px">+ Add visit dates</button></div>
    <div class="box"><h3>Photos</h3><div class="photos" id="photos"></div></div>
    <div class="box"><h3>Notes</h3><textarea id="notes" placeholder="Favourite spots, what to skip, who you went with…">${esc(p.notes || '')}</textarea></div>
    <div class="box"><h3>What it’s like</h3><div class="chips" id="tags">${TAGS.map(t => `<button class="chip${(p.tags || []).includes(t) ? ' on' : ''}" data-t="${t}">${t}</button>`).join('')}</div></div>
    <div class="box"><h3>Best time to go</h3><div id="plStrip">${monthStrip(p, true)}</div>
      <p class="note" style="margin:8px 0 0">Green is better. Built from ${d ? 'GottaGo’s season and crowd notes plus ' : ''}three years of real weather (average high °F and rainy days) from Open-Meteo.</p></div>
    <div id="plTodo"></div>
    <div id="plGtk"></div>
    <div class="box"><h3>Airport</h3><div class="row"><input type="text" id="apc" maxlength="4" style="max-width:120px;text-transform:uppercase" value="${esc(p.airport || '')}" placeholder="e.g. LIS"><span class="note">Used for the flight links.</span></div></div>
    ${trips.length ? `<div class="box"><h3>Trips</h3>${trips.map(t => `<div class="item"><div class="grow"><div class="t">${esc(t.title)}</div><div class="d">${t.start ? fmtD(t.start) : 'No dates yet'}</div></div><button class="btn sm" data-trip="${esc(t.id)}">Open</button></div>`).join('')}</div>` : ''}
    <div class="row"><button class="btn teal" id="plPlan">Plan a trip here</button><a class="btn ghost" href="#map" id="plMap">Show on map</a><button class="btn ghost danger" id="plDel">Delete</button></div>
  </div>`);
  const save = () => put('places', id, p);
  $$('[data-st]').forEach(b => b.onclick = () => { p.status = b.dataset.st; save(); $$('[data-st]').forEach(x => x.classList.toggle('on', x === b)); });
  $$('#rate [data-r]').forEach(b => b.onclick = () => { const n = +b.dataset.r; p.rating = p.rating === n ? 0 : n; if (p.rating && p.status !== 'visited') { p.status = 'visited'; $$('[data-st]').forEach(x => x.classList.toggle('on', x.dataset.st === 'visited')); } save(); $$('#rate [data-r]').forEach(x => x.classList.toggle('on', +x.dataset.r <= p.rating)); });
  const drawVisits = () => {
    const v = (p.visits || []).slice().sort((a, b) => (b.from || '').localeCompare(a.from || ''));
    $('#visits').innerHTML = v.length ? v.map(x => `<div class="item"><div class="grow"><div class="t">${fmtD(x.from)}${x.to && x.to !== x.from ? ' – ' + fmtD(x.to) : ''}</div>${x.to ? `<div class="d">${daysBetween(x.from, x.to) + 1} days</div>` : ''}</div><button class="btn sm ghost danger" data-vdel="${esc(x.id)}">Remove</button></div>`).join('') : '<p class="note" style="margin:0">No dates yet.</p>';
    $$('[data-vdel]').forEach(b => b.onclick = () => { p.visits = p.visits.filter(x => x.id !== b.dataset.vdel); save(); drawVisits(); });
  };
  drawVisits();
  $('#vAdd').onclick = () => { const f = $('#vFrom').value, t = $('#vTo').value; if (!f) { toast('Pick a start date'); return; } p.visits = p.visits || []; p.visits.push({ id: uid('v'), from: f, to: t && t >= f ? t : f }); if (p.status !== 'visited') { p.status = 'visited'; $$('[data-st]').forEach(x => x.classList.toggle('on', x.dataset.st === 'visited')); } save(); drawVisits(); $('#vFrom').value = $('#vTo').value = ''; };
  const drawPhotos = () => {
    $('#photos').innerHTML = (p.photos || []).map(ph => `<div class="p"><img data-photo="${esc(id)}|${esc(ph.id)}" alt=""><button data-pdel="${esc(ph.id)}" aria-label="Remove photo">×</button></div>`).join('') + `<label class="addph" id="addph">＋<br>Add photos</label>`;
    hydratePhotos($('#photos'));
    $('#addph').onclick = () => { const fi = $('#fileIn'); fi.value = ''; fi.onchange = async () => { $('#addph').textContent = 'Adding…'; await addPhotos(id, [...fi.files]); drawPhotos(); }; fi.click(); };
    $$('[data-pdel]').forEach(b => b.onclick = () => {
      if (!confirm('Remove this photo?')) return;
      const pid = b.dataset.pdel; p.photos = p.photos.filter(x => x.id !== pid); save();
      if (store.mode === 'cloud') fetch('/api/photo?id=' + encodeURIComponent(pid), { method: 'DELETE', headers: { 'x-pass': store.pass } }).catch(() => {});
      drawPhotos();
    });
    $$('#photos img').forEach(img => img.onclick = () => { $('#lightbox img').src = img.src; $('#lightbox').classList.add('on'); });
  };
  drawPhotos();
  let nt; $('#notes').oninput = e => { p.notes = e.target.value; clearTimeout(nt); nt = setTimeout(save, 500); };
  $$('#tags [data-t]').forEach(b => b.onclick = () => { const t = b.dataset.t; p.tags = p.tags || []; p.tags = p.tags.includes(t) ? p.tags.filter(x => x !== t) : [...p.tags, t]; b.classList.toggle('on'); save(); });
  $('#apc').onchange = e => { p.airport = e.target.value.trim().toUpperCase().slice(0, 4); save(); };
  $('#plPlan').onclick = () => { closeSheet(true); newTrip(id); };
  $('#plMap').onclick = () => { mapFocus = { lat: p.lat, lon: p.lon, spot: { name: p.name, country: p.country, lat: p.lat, lon: p.lon, starterId: p.starterId, placeId: p.id } }; closeSheet(true); };
  $('#plDel').onclick = () => { if (!confirm(`Delete ${p.name}? Its photos and notes go too. Trips stay.`)) return; (p.photos || []).forEach(ph => { if (!ph.local && store.mode === 'cloud') fetch('/api/photo?id=' + encodeURIComponent(ph.id), { method: 'DELETE', headers: { 'x-pass': store.pass } }).catch(() => {}); }); put('places', id, null); closeSheet(true); };
  $$('[data-trip]').forEach(b => b.onclick = () => openTrip(b.dataset.trip));
  $('#plFav').onclick = () => { p.fav = !p.fav; save(); const b = $('#plFav'); b.className = 'btn sm ' + (p.fav ? 'acc' : 'ghost'); b.textContent = p.fav ? '♥ Favorite' : '♡ Add to favorites'; };
  if (p.lat != null) { const tr = trips.find(t => t.status !== 'done'); thingsToDo($('#plTodo'), p, tr); goodToKnow($('#plGtk'), p); }
  wikiBlurb(p.name, p.country).then(w => { const el = $('#wiki'); if (el && w) el.innerHTML = `<div class="hero">${w.img ? `<img src="${esc(w.img)}" alt="">` : ''}</div><p style="margin:0">${esc(w.text)} <a href="${esc(w.url)}" target="_blank" rel="noopener">Wikipedia</a></p>`; });
}
const wikiMem = {};
async function wikiBlurb(name, country) {
  const title = String(name).split(/[&(,]/)[0].trim();
  if (title in wikiMem) return wikiMem[title];
  try {
    const r = await fetch('https://en.wikipedia.org/api/rest_v1/page/summary/' + encodeURIComponent(title.replace(/ /g, '_')));
    if (!r.ok) throw new Error();
    const j = await r.json();
    if (j.type === 'disambiguation' || !j.extract) throw new Error();
    let text = j.extract; if (text.length > 360) text = text.slice(0, text.lastIndexOf('. ', 360) + 1 || 360) || text.slice(0, 360) + '…';
    return (wikiMem[title] = { text, img: j.thumbnail && j.thumbnail.source, url: j.content_urls && j.content_urls.desktop.page });
  } catch (e) { return (wikiMem[title] = null); }
}

/* ---------- Map: a free globe (MapLibre + OpenFreeMap, no key) ---------- */
const MAP_STYLE = 'https://tiles.openfreemap.org/styles/liberty';
const HOME_CITY = { MCO: 'Orlando', IAD: 'Washington Dulles Airport', DCA: 'Reagan National Airport', BWI: 'BWI Airport', WAS: 'Washington, DC' };
let map, mapReady = false, mapFocus = null, spotMarker = null, spinning = true, spot = null;
let mapShow = LS.get('mapshow', { visited: true, wish: true, trips: true, ports: false, home: true });
const spotState = { from: null, start: '', end: '' };

function mapFeatures() {
  const f = []; const add = (kind, id, name, lat, lon, color, r, op = .9) => { if (lat == null || lon == null) return; f.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [+lon, +lat] }, properties: { kind, id, name, color, r, op } }); };
  const places = Object.values(db.places);
  if (mapShow.ports) STARTER.filter(d => d.port).forEach(d => add('s', d.id, d.n, d.lat, d.lon, '#7c8cff', 5, .85));
  if (mapShow.home) HOME_AP.filter(a => settings().home.includes(a.code)).forEach(a => add('h', a.code, a.code + ' · ' + a.name, a.lat, a.lon, '#c9cfd8', 5, 1));
  if (mapShow.wish) places.filter(p => p.status === 'wish').forEach(p => add('p', p.id, p.name, p.lat, p.lon, '#e5643f', 7, .75));
  if (mapShow.visited) places.filter(p => p.status === 'visited').forEach(p => add('p', p.id, p.name, p.lat, p.lon, '#2fb29e', 7, .95));
  if (mapShow.trips) Object.values(db.trips).filter(t => t.status !== 'done').forEach(t => add('t', t.id, t.title, t.dest && t.dest.lat, t.dest && t.dest.lon, '#e9b44c', 9, .9));
  return { type: 'FeatureCollection', features: f };
}
function updateMapData() { if (map && mapReady && map.getSource('gg')) map.getSource('gg').setData(mapFeatures()); }
function stopSpin() { spinning = false; const h = $('#mapHint'); if (h) h.hidden = true; }
function spin() { if (!map || !spinning || map.getZoom() > 3) return; const c = map.getCenter(); c.lng -= 6; map.easeTo({ center: c, duration: 1600, easing: n => n }); }

function renderMap() {
  $('#mapChips').innerHTML = [['visited', 'Been'], ['wish', 'Wishlist'], ['trips', 'Trips'], ['ports', 'Cruise ports'], ['home', 'Home airports']].map(([k, l]) => `<button class="chip${mapShow[k] ? ' on' : ''}" data-m="${k}">${l}</button>`).join('');
  $$('#mapChips [data-m]').forEach(b => b.onclick = () => { mapShow[b.dataset.m] = !mapShow[b.dataset.m]; LS.set('mapshow', mapShow); b.classList.toggle('on'); updateMapData(); });
  wireMapSearch();
  if (!window.maplibregl) { $('#map').innerHTML = '<div class="empty" style="margin:120px 20px">The globe needs a connection to load.</div>'; return; }
  if (!map) {
    map = new maplibregl.Map({ container: 'map', style: MAP_STYLE, center: [-55, 28], zoom: innerWidth < 760 ? 0.9 : 1.6, attributionControl: { compact: true }, maxPitch: 60 });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');
    map.on('style.load', () => {
      try { map.setProjection({ type: 'globe' }); } catch (e) {}
      try { map.setSky({ 'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 1, 5, 1, 7, 0] }); } catch (e) {}
      map.addSource('gg', { type: 'geojson', data: mapFeatures() });
      map.addLayer({ id: 'gg-pts', type: 'circle', source: 'gg', paint: { 'circle-color': ['get', 'color'], 'circle-radius': ['get', 'r'], 'circle-opacity': ['get', 'op'], 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 1.5 } });
      mapReady = true;
      if (mapFocus) { const f = mapFocus; mapFocus = null; stopSpin(); map.jumpTo({ center: [f.lon, f.lat], zoom: 5 }); if (f.spot) showSpot(f.spot); }
      else spin();
    });
    map.on('moveend', spin);
    ['mousedown', 'touchstart', 'wheel', 'dragstart'].forEach(ev => map.on(ev, stopSpin));
    map.on('mouseenter', 'gg-pts', () => { map.getCanvas().style.cursor = 'pointer'; });
    map.on('mouseleave', 'gg-pts', () => { map.getCanvas().style.cursor = ''; });
    map.on('click', onMapClick);
  } else {
    setTimeout(() => map.resize(), 50);
    updateMapData();
    if (mapFocus && mapReady) { const f = mapFocus; mapFocus = null; stopSpin(); map.flyTo({ center: [f.lon, f.lat], zoom: 5 }); if (f.spot) showSpot(f.spot); }
  }
}

function onMapClick(e) {
  stopSpin();
  const box = [[e.point.x - 8, e.point.y - 8], [e.point.x + 8, e.point.y + 8]];
  const hit = map.getLayer('gg-pts') ? map.queryRenderedFeatures(box, { layers: ['gg-pts'] })[0] : null;
  if (hit) {
    const { kind, id } = hit.properties;
    if (kind === 't') return openTrip(id);
    if (kind === 'p' && db.places[id]) { const p = db.places[id]; return showSpot({ name: p.name, country: p.country, lat: p.lat, lon: p.lon, starterId: p.starterId, placeId: p.id }); }
    if (kind === 's') { const d = SBYID[id]; return showSpot({ name: d.n, country: d.c, lat: d.lat, lon: d.lon, starterId: d.id }); }
    if (kind === 'h') { const a = HOME_AP.find(x => x.code === id); return showSpot({ name: a.name + ' (' + a.code + ')', country: 'Home airport', lat: a.lat, lon: a.lon, home: true }); }
  }
  const { lng, lat } = e.lngLat;
  const near = STARTER.find(d => km(d, { lat, lon: lng }) < 30);
  if (near && map.getZoom() > 4) return showSpot({ name: near.n, country: near.c, lat: near.lat, lon: near.lon, starterId: near.id });
  const label = labelAt(e.point);
  showSpot({ name: label || 'Finding this spot…', country: '', lat, lon: lng, pending: true });
  reverseGeocode(lat, lng).then(r => {
    if (!spot || spot.lat !== lat) return;
    const name = r && (r.city || r.locality) || label || (r && r.countryName) || 'This spot';
    const country = r ? [r.principalSubdivision && r.principalSubdivision !== name ? r.principalSubdivision : '', r.countryName].filter(Boolean).join(', ') : '';
    showSpot({ name, country, lat, lon: lng, ocean: !r || !r.countryName });
  });
}
function labelAt(pt) {
  try {
    const fs = map.queryRenderedFeatures([[pt.x - 30, pt.y - 30], [pt.x + 30, pt.y + 30]]).filter(f => f.layer.type === 'symbol' && f.properties && (f.properties['name:en'] || f.properties.name_en || f.properties.name) && /place|city|town|village|country|label/.test(f.layer.id));
    const rank = f => ({ city: 0, town: 1, village: 2, state: 3, country: 4 }[f.properties.class] ?? 5);
    fs.sort((a, b) => rank(a) - rank(b));
    const p = fs[0] && fs[0].properties; return p ? (p['name:en'] || p.name_en || p.name) : '';
  } catch (e) { return ''; }
}
async function reverseGeocode(lat, lon) {
  try {
    const r = await fetch(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}&localityLanguage=en`);
    if (!r.ok) return null; return await r.json();
  } catch (e) { return null; }
}
function nearestAirport(o) {
  let best = null;
  for (const d of STARTER) if (d.a) { const k = km(d, o); if (k != null && k < 220 && (!best || k < best.k)) best = { code: d.a, k, name: d.n }; }
  for (const a of HOME_AP) { const k = km(a, o); if (k < 120 && (!best || k < best.k)) best = { code: a.code, k, name: a.name }; }
  return best;
}
function showSpot(o) {
  spot = o; const card = $('#mapCard'); stopSpin();
  if (map) {
    if (spotMarker) spotMarker.remove();
    const el = document.createElement('div'); el.className = 'pin';
    spotMarker = new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([o.lon, o.lat]).addTo(map);
  }
  const s = settings();
  const existing = o.placeId ? db.places[o.placeId] : Object.values(db.places).find(p => (o.starterId && p.starterId === o.starterId) || (p.lat != null && km(p, o) < 8));
  const ap = o.starterId && SBYID[o.starterId].a ? { code: SBYID[o.starterId].a, k: 0 } : nearestAirport(o);
  const homes = HOME_AP.filter(a => s.home.includes(a.code)).map(a => ({ a, k: km(a, o) })).sort((x, y) => x.k - y.k);
  const from = spotState.from || (homes[0] && homes[0].a.code) || s.from;
  const kRaw = km(homePoint(from), o); const k = kRaw || 0; const miles = Math.round(k * 0.621);
  const close = k < 900;
  const hrs = travelHours(o, close ? 'drive' : 'fly', from);
  const e = estimate({ ...o }, { from, type: close ? 'drive' : 'fly', days: spotState.start && spotState.end ? daysBetween(spotState.start, spotState.end) + 1 : 7 });
  const pseudo = { adults: s.adults, kids: s.kids, start: spotState.start, end: spotState.end, type: 'fly', dest: { name: o.name, country: o.country } };
  const port = STARTER.filter(d => d.port).map(d => ({ d, k: km(d, o) })).filter(x => x.k < 60).sort((a, b) => a.k - b.k)[0];
  const where = o.name + (o.country ? ', ' + o.country : '');
  const r2r = `https://www.rome2rio.com/map/${enc(HOME_CITY[from] || homePoint(from).name + ' airport')}/${enc(where)}`;
  const pending = o.pending;
  card.hidden = false;
  card.innerHTML = `<button class="iconbtn x" id="spotX" aria-label="Close">✕</button>
    <div class="eyebrow">${existing ? (existing.status === 'visited' ? '✓ You’ve been here' : '⭐ On your wishlist') : port ? '🚢 ' + (port.d.port === 'home' ? 'Cruise home port' : 'Cruise stop') : 'Explore'}</div>
    <h2>${esc(o.name)}</h2><div class="note">${esc(o.country || (pending ? '' : o.ocean ? 'Open water' : ''))}</div>
    ${o.home ? '<p>This is one of your home airports.</p>' : pending ? '<p class="note">Looking up this spot…</p>' : `<div class="stack" style="margin-top:12px">
    <div id="spotWiki"></div>
    <div class="kpis"><div class="kpi"><b>${hrs != null ? hrs + ' h' : '—'}</b><span>${close ? 'drive' : 'flight'} from ${esc(from)} (est.)</span></div><div class="kpi"><b>${kRaw == null ? '—' : miles.toLocaleString() + ' mi'}</b><span>as the crow flies</span></div><div class="kpi"><b>${money(e.total)}</b><span>rough trip for ${s.adults + s.kids.length}, ${e.days} days</span></div></div>
    <div class="box"><h3>How to get there</h3>
      <div class="field" style="margin-bottom:6px">Leaving from</div><div id="spFrom" style="margin-bottom:10px">${airportChips(from)}</div>
      <div class="grid2" style="margin-bottom:8px"><label class="field">Leave<input type="date" id="spS" value="${esc(spotState.start)}"></label><label class="field">Return<input type="date" id="spE" value="${esc(spotState.end)}"></label></div>
      <div class="linkgrid">${flightLinks(pseudo, from, ap && ap.code).map(linkBtn).join('')}${linkBtn({ n: 'Rome2Rio', u: r2r, s: 'Every way there + prices' })}${k < 1600 ? linkBtn({ n: 'Drive', u: `https://www.google.com/maps/dir/?api=1&origin=${enc(HOME_CITY[from] || homePoint(from).name)}&destination=${enc(where)}&travelmode=driving`, s: 'Google Maps' }) : ''}</div>
      <p class="note" style="margin:8px 0 0">${ap ? `Flying into ${esc(ap.code)}${ap.k > 20 ? ` (${Math.round(ap.k * .621)} mi away)` : ''}. ` : 'No big airport on file here, so Google Flights searches by name. '}Live fares show when each site opens${spotState.start ? '' : '; add dates for exact prices'}.</p></div>
    <div id="spotFares"></div>
    <div class="box"><h3>Places to stay</h3><div class="linkgrid">${stayLinks({ ...pseudo, type: 'fly' }, where).slice(0, 4).map(linkBtn).join('')}</div></div>
    ${port ? `<div class="box"><h3>Cruises</h3><p style="margin:0">${esc(port.d.n)} is a ${port.d.port === 'home' ? 'cruise home port' : 'cruise stop'}${port.d.lines ? ' for ' + port.d.lines.map(l => (LINES.find(x => x.k === l) || { n: l }).n).join(', ') : ''}.</p></div>` : ''}
    <div id="spotTodo"></div>
    <div class="box"><h3>Best time to go</h3><div id="spotStrip">${monthStrip(o, true)}</div></div>
    <div id="spotGtk"></div>
    <div class="row"><button class="btn ${existing && existing.fav ? 'acc' : 'ghost'}" id="spFav">${existing && existing.fav ? '♥' : '♡'} Favorite</button>${existing ? `<button class="btn ghost" id="spOpen">Open ${esc(existing.name)}</button>` : `<button class="btn" id="spWish">⭐ Wishlist</button><button class="btn" id="spBeen">✓ Been there</button>`}<button class="btn teal" id="spPlan">Plan a trip</button></div>
    </div>`}`;
  $('#spotX').onclick = closeSpot;
  if (o.home || pending) return;
  card.scrollTop = 0;
  loadClimate(o, () => { const el = $('#spotStrip'); if (el && spot === o) el.innerHTML = monthStrip(o, true); });
  wikiBlurb(o.name, o.country).then(w => { const el = $('#spotWiki'); if (el && w && spot === o) el.innerHTML = `${w.img ? `<div class="hero"><img src="${esc(w.img)}" alt=""></div>` : ''}<p style="margin:0;font-size:14px">${esc(w.text)} <a href="${esc(w.url)}" target="_blank" rel="noopener">Wikipedia</a></p>`; });
  wireAirportPicker($('#spFrom'), c => { spotState.from = c; showSpot(o); });
  $('#spS').onchange = ev => { spotState.start = ev.target.value; if (spotState.end && spotState.end < spotState.start) spotState.end = ''; showSpot(o); };
  $('#spE').onchange = ev => { spotState.end = ev.target.value; showSpot(o); };
  const make = st => o.starterId ? ensurePlace({ starterId: o.starterId }, st) : ensurePlace({ name: o.name, country: o.country, lat: o.lat, lon: o.lon }, st);
  if ($('#spWish')) $('#spWish').onclick = () => { make('wish'); updateMapData(); showSpot(o); };
  if ($('#spBeen')) $('#spBeen').onclick = () => { const p = make('visited'); updateMapData(); openPlace(p.id); };
  if ($('#spOpen')) $('#spOpen').onclick = () => openPlace(existing.id);
  $('#spFav').onclick = () => { const p = existing || make('wish'); p.fav = !p.fav; put('places', p.id, p); updateMapData(); toast(p.fav ? 'Saved to favorites' : 'Removed from favorites'); showSpot(o); };
  fareBox($('#spotFares'), { from, to: ap && ap.code, toName: o.name, start: spotState.start, end: spotState.end, adults: s.adults, kids: s.kids, url: flightLinks(pseudo, from, ap && ap.code)[0].u });
  const tripHere = existing && Object.values(db.trips).find(t => t.placeId === existing.id && t.status !== 'done');
  thingsToDo($('#spotTodo'), o, tripHere); goodToKnow($('#spotGtk'), o);
  $('#spPlan').onclick = () => {
    const p = existing || make('wish');
    if (!p.airport && ap) { p.airport = ap.code; put('places', p.id, p); }
    newTrip(p.id);
    const t = Object.values(db.trips).sort((a, b) => b.created - a.created)[0];
    if (t && t.placeId === p.id) { if (spotState.start) t.start = spotState.start; if (spotState.end) t.end = spotState.end; if (spotState.from) t.from = spotState.from; saveTrip(t); openTrip(t.id, 'overview'); }
  };
}
function closeSpot() { $('#mapCard').hidden = true; spot = null; if (spotMarker) { spotMarker.remove(); spotMarker = null; } }

let msT;
function wireMapSearch() {
  const q = $('#mapQ'), res = $('#mapRes'); if (q.dataset.wired) return; q.dataset.wired = '1';
  let rows = [];
  const draw = () => { res.hidden = !rows.length; res.innerHTML = rows.map((r, i) => `<button data-i="${i}"><b>${esc(r.name)}</b><br><small>${esc(r.sub)}</small></button>`).join(''); };
  const go = r => {
    res.hidden = true; q.value = r.name; q.blur(); stopSpin();
    if (map && mapReady) map.flyTo({ center: [r.o.lon, r.o.lat], zoom: r.o.starterId && SBYID[r.o.starterId].port === 'call' ? 8 : 6, duration: 2200 });
    else mapFocus = { lat: r.o.lat, lon: r.o.lon };
    showSpot(r.o);
  };
  res.onclick = e => { const b = e.target.closest('[data-i]'); if (b) go(rows[+b.dataset.i]); };
  q.onkeydown = e => { if (e.key === 'Enter' && rows[0]) { e.preventDefault(); go(rows[0]); } if (e.key === 'Escape') { res.hidden = true; } };
  q.oninput = () => {
    const t = q.value.trim(); const tl = t.toLowerCase();
    const mine = Object.values(db.places).filter(p => tl && p.name.toLowerCase().includes(tl)).slice(0, 4).map(p => ({ name: p.name, sub: (p.status === 'visited' ? '✓ Been there · ' : '⭐ Wishlist · ') + p.country, o: { name: p.name, country: p.country, lat: p.lat, lon: p.lon, starterId: p.starterId, placeId: p.id } }));
    const st = starterMatches(t).filter(d => !mine.some(m => m.o.starterId === d.id)).map(d => ({ name: d.n, sub: d.c + (d.port ? ' · 🚢 cruise port' : ''), o: { name: d.n, country: d.c, lat: d.lat, lon: d.lon, starterId: d.id } }));
    rows = [...mine, ...st].slice(0, 8); if (document.activeElement === q) draw();
    clearTimeout(msT); if (t.length < 2) return;
    msT = setTimeout(async () => {
      try {
        const r = await fetch('https://geocoding-api.open-meteo.com/v1/search?count=8&language=en&name=' + encodeURIComponent(t)); const j = await r.json();
        if (q.value.trim() !== t) return;
        for (const g of j.results || []) { const o = { name: g.name, country: [g.admin1, g.country].filter(Boolean).join(', '), lat: g.latitude, lon: g.longitude }; if (rows.some(x => km(x.o, o) < 25)) continue; rows.push({ name: g.name, sub: o.country, o }); }
        rows = rows.slice(0, 10); if (document.activeElement === q) draw();
      } catch (e) {}
    }, 300);
  };
  q.onfocus = () => { stopSpin(); if (rows.length) res.hidden = false; };
  document.addEventListener('click', e => { if (!e.target.closest('.mapsearch')) res.hidden = true; });
}

/* ---------- Discover: recommendations ---------- */
function tagPrefs() {
  const w = {}; const from = {};
  for (const p of Object.values(db.places)) {
    const tags = (p.tags && p.tags.length ? p.tags : (p.starterId ? SBYID[p.starterId].t : [])) || [];
    let v = 0;
    if (p.status === 'visited') v = p.rating ? (p.rating - 3) : 0.3;
    else if (p.status === 'wish') v = 1;
    if (!v) continue;
    for (const t of tags) { w[t] = (w[t] || 0) + v; if (v > 0) (from[t] = from[t] || []).push(p); }
  }
  return { w, from };
}
function recommendations(limit = 9) {
  const { w, from } = tagPrefs(); const have = new Set(Object.values(db.places).map(p => p.starterId).filter(Boolean));
  const any = Object.keys(w).length > 0; const now = new Date().getMonth() + 1; const soon = [now, now % 12 + 1, (now + 1) % 12 + 1];
  const recs = STARTER.filter(d => !have.has(d.id) && d.port !== 'home').map(d => {
    let s = 0; const hits = [];
    for (const t of d.t) if (w[t]) { s += w[t]; if (w[t] > 0) hits.push(t); }
    s = s / Math.sqrt(d.t.length);
    const season = Math.max(...soon.map(m => monthScore({ starterId: d.id, lat: d.lat, lon: d.lon }, m).s));
    s += season * (any ? 0.35 : 1);
    hits.sort((a, b) => w[b] - w[a]);
    const because = hits.slice(0, 2).map(t => (from[t] || []).sort((a, b) => (b.rating || 0) - (a.rating || 0))[0]).filter(Boolean);
    const names = [...new Set(because.map(p => p.name))];
    return { d, s, hits: hits.slice(0, 3), names, season };
  }).sort((a, b) => b.s - a.s);
  return { any, recs: recs.slice(0, limit) };
}
function renderDiscover() {
  const el = $('#v-discover'); const places = Object.values(db.places); const vis = places.filter(p => p.status === 'visited');
  const countries = new Set(vis.map(p => (p.country || '').split(',').pop().trim()).filter(Boolean));
  const { any, recs } = recommendations(9);
  const now = new Date().getMonth() + 1;
  const goodNow = places.filter(p => p.status === 'wish').map(p => ({ p, s: monthScore(p, now).s, s2: monthScore(p, now % 12 + 1).s })).filter(x => Math.max(x.s, x.s2) >= 2).sort((a, b) => Math.max(b.s, b.s2) - Math.max(a.s, a.s2)).slice(0, 6);
  const cruiseNow = STARTER.filter(d => d.port === 'call').map(d => ({ d, s: Math.max(monthScore({ starterId: d.id }, now).s, monthScore({ starterId: d.id }, now % 12 + 1).s) })).filter(x => x.s >= 2).slice(0, 10);
  el.innerHTML = `<div class="pagehead"><div><div class="eyebrow">Ideas</div><h1>Discover</h1></div></div>
    <div class="kpis"><div class="kpi"><b>${vis.length}</b><span>places been</span></div><div class="kpi"><b>${countries.size}</b><span>countries & states</span></div><div class="kpi"><b>${places.filter(p => p.status === 'wish').length}</b><span>on the wishlist</span></div><div class="kpi"><b>${Object.values(db.trips).filter(t => t.status !== 'done').length}</b><span>trips in the works</span></div></div>
    <div class="section"><h2>Picked for you</h2></div>
    <p class="note" style="margin-top:-4px">${any ? 'Based on your ratings, your wishlist, and what’s in season over the next few months.' : 'Rate places you’ve been and add a few wishes, and these picks will get personal. For now: what’s in season soon.'}</p>
    <div class="list">${recs.map(r => recCard(r)).join('')}</div>
    ${goodNow.length ? `<div class="section"><h2>Wishlist places in season now</h2></div><div class="list">${goodNow.map(x => placeCard(x.p)).join('')}</div>` : ''}
    <div class="section"><h2>Cruise stops in season</h2></div>
    <div class="chips">${cruiseNow.map(x => `<button class="chip" data-s="${x.d.id}">🚢 ${esc(x.d.n)}</button>`).join('') || '<span class="note">Nothing flagged for the next two months.</span>'}</div>
    <p class="note">Ports from GottaGo’s list of Caribbean, Bahamas, Bermuda, Alaska and Europe stops. Tap one to save it to your wishlist.</p>`;
  $$('[data-rec]', el).forEach(b => b.onclick = e => { const id = b.dataset.rec; if (e.target.closest('[data-recwish]')) { ensurePlace({ starterId: id }, 'wish'); renderDiscover(); return; } const pl = ensurePlace({ starterId: id }, 'wish', true); openPlace(pl.id); });
  $$('[data-s]', el).forEach(b => b.onclick = () => { const pl = ensurePlace({ starterId: b.dataset.s }, 'wish'); openPlace(pl.id); });
  $$('[data-place]', el).forEach(b => b.onclick = e => { if (e.target.closest('[data-plan]')) return; openPlace(b.dataset.place); });
  $$('[data-plan]', el).forEach(b => b.onclick = e => { e.stopPropagation(); newTrip(b.dataset.plan); });
  hydratePhotos(el);
}
function recCard(r) {
  const d = r.d; const ng = nextGoodMonth({ starterId: d.id }); const nh = nearestHome(d); const e = estimate({ starterId: d.id, lat: d.lat, lon: d.lon }, { from: nh && nh.ap.code });
  const why = r.names.length ? `Because you liked ${r.names.map(esc).join(' and ')}` : r.hits.length ? `You like ${r.hits.join(', ')}` : 'In season soon';
  return `<button class="pcard" data-rec="${d.id}"><div class="ph" style="${gradient(d.n)}"><span class="big">${esc(d.n[0])}</span><div class="badges">${d.t.slice(0, 3).map(t => `<span class="tag">${t}</span>`).join('')}</div></div>
    <div class="bd"><h3>${esc(d.n)}</h3><div class="sub">${esc(d.c)}</div><div class="note">${why}.</div>
    ${monthStrip({ starterId: d.id })}
    <div class="meta"><span class="tag ${ng ? 'good' : ''}">${ng ? 'Next good month: ' + MONTHS[ng - 1] : 'Check the season'}</span><span class="tag">${money(e.total)} est.</span></div>
    <div class="row" style="margin-top:4px"><span class="btn sm teal" data-recwish>⭐ Add to wishlist</span></div></div></button>`;
}

/* ---------- Settings ---------- */
function applyTheme() { document.body.classList.toggle('light', settings().theme === 'light'); const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = settings().theme === 'light' ? '#f4f1ec' : '#0f1115'; }
function openSettings() {
  const s = settings();
  openSheet(`<div class="sh"><h2>Settings</h2>${closeBtn}</div><div class="sb stack">
    <div class="box"><h3>Who usually travels</h3>
      <div class="grid2"><label class="field">Adults<input type="number" id="sA" min="1" max="9" value="${s.adults}"></label>
      <label class="field">Kids’ ages (comma separated)<input type="text" id="sK" value="${esc(s.kids.join(', '))}" placeholder="e.g. 14, 10"></label></div>
      <p class="note" style="margin:6px 0 0">Every new trip starts with this party; each trip can change it. Deal links send kids’ ages so prices are right.</p></div>
    <div class="box"><h3>Home airports</h3><div class="chips" id="sHome">${HOME_AP.map(a => `<button class="chip${s.home.includes(a.code) ? ' on' : ''}" data-h="${a.code}">${a.code} · ${esc(a.name)}</button>`).join('')}</div>
      <label class="field" style="margin-top:10px">Default departure<select id="sFrom">${[...knownAirports().map(a => [a.code, a.code + ' · ' + a.name]), ['WAS', 'WAS · all Washington-area airports']].map(([k, l]) => `<option value="${k}"${k === s.from ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label></div>
    <div class="box"><h3>Look</h3><div class="seg"><button data-th="dark" class="${s.theme !== 'light' ? 'on' : ''}">Dark</button><button data-th="light" class="${s.theme === 'light' ? 'on' : ''}">Light</button></div></div>
    <div class="box"><h3>Backup</h3><div class="row"><button class="btn sm" id="sExp">Download backup (.json)</button><label class="btn sm ghost">Restore from backup<input type="file" id="sImp" accept="application/json" hidden></label></div>
      <p class="note" style="margin:6px 0 0">Photos stored in the cloud aren’t inside the backup file.</p></div>
    <div class="box"><h3>Sync</h3><p class="note" style="margin:0 0 8px">${{ cloud: 'Signed in. Everything syncs through your Vercel storage.', local: 'Saving on this device only: cloud storage isn’t set up yet.', offline: 'Offline right now. Changes will sync later.', locked: 'Signed out.' }[store.mode] || ''}${queue.length ? ` ${queue.length} change(s) waiting.` : ''}</p>
      ${store.mode === 'cloud' ? '<button class="btn sm ghost" id="sOut">Sign out on this device</button>' : ''}</div>
    <div class="box"><h3>Automatic fare snapshots</h3><p class="note" style="margin:0" id="tpState">Checking…</p>
      <p class="note" style="margin:6px 0 0">Optional and free: sign up at travelpayouts.com, join the Aviasales program, copy your API token, and add it in Vercel as <b>TRAVELPAYOUTS_TOKEN</b>, then redeploy. GottaGo then shows the cheapest fares travelers found in the last few days and checks your watch list every morning.</p></div>
    <p class="note">GottaGo uses only free services: OpenStreetMap/CARTO maps, Open-Meteo weather and place search, Wikipedia and Wikivoyage. Prices come from the deal sites you open; estimates are rough guides.</p>
  </div>`);
  const save = () => { db.meta.settings = Object.assign(settings(), db.meta.settings || {}); put('meta', 'settings', db.meta.settings); };
  const ms = () => { db.meta.settings = db.meta.settings || Object.assign({}, DEFAULT_SETTINGS); return db.meta.settings; };
  $('#sA').onchange = e => { ms().adults = Math.max(1, Math.min(9, +e.target.value || 1)); save(); };
  $('#sK').onchange = e => { ms().kids = e.target.value.split(/[,\s]+/).map(x => parseInt(x, 10)).filter(x => x >= 0 && x < 18); e.target.value = ms().kids.join(', '); save(); };
  $$('#sHome [data-h]').forEach(b => b.onclick = () => { const st = ms(); st.home = st.home || DEFAULT_SETTINGS.home.slice(); const c = b.dataset.h; st.home = st.home.includes(c) ? st.home.filter(x => x !== c) : [...st.home, c]; if (!st.home.length) st.home = [c]; b.classList.toggle('on', st.home.includes(c)); save(); });
  $('#sFrom').onchange = e => { ms().from = e.target.value; save(); };
  $$('[data-th]').forEach(b => b.onclick = () => { ms().theme = b.dataset.th; save(); applyTheme(); $$('[data-th]').forEach(x => x.classList.toggle('on', x === b)); });
  $('#sExp').onclick = () => { const blob = new Blob([JSON.stringify({ app: 'GottaGo', v: 1, at: new Date().toISOString(), places: db.places, trips: db.trips, meta: db.meta }, null, 1)], { type: 'application/json' }); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'GottaGo backup ' + todayISO() + '.json'; a.click(); };
  $('#sImp').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    try { const j = JSON.parse(await f.text()); if (j.app !== 'GottaGo') throw new Error();
      if (!confirm('Add everything from this backup? Items with the same id are replaced.')) return;
      for (const c of ['places', 'trips', 'meta']) for (const [id, v] of Object.entries(j[c] || {})) put(c, id, v);
      toast('Backup restored'); closeSheet(true);
    } catch (err) { toast('That isn’t a GottaGo backup file.'); }
  };
  fetchFares('MCO', 'LIS').then(() => { const el = $('#tpState'); if (el) el.textContent = faresOn ? 'On: recent fares appear in place panels and your watch list updates daily.' : 'Off: prices come from the sites you open, and you can log what you see.'; });
  if ($('#sOut')) $('#sOut').onclick = () => { if (!confirm('Sign out on this device?')) return; LS.del('pass'); LS.del('db'); LS.del('queue'); location.reload(); };
}

/* ---------- start ---------- */
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('/sw.js').catch(() => {});
document.addEventListener('DOMContentLoaded', boot);
