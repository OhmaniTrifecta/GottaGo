/* GottaGo — trip plans: list, sheet, deal links, saved deals, do/see/eat, budget, videos and tips. */
'use strict';
const TRIP_TYPES = [['fly', '✈️ Fly'], ['cruise', '🚢 Cruise'], ['drive', '🚗 Road trip'], ['train', '🚆 Train']];
const BUDGET_CATS = [['flights', 'Flights & transport'], ['stay', 'Stay'], ['cruise', 'Cruise fare'], ['food', 'Food'], ['activities', 'Activities & tickets'], ['local', 'Getting around'], ['shopping', 'Shopping & souvenirs'], ['other', 'Other']];
const FLIGHT_SITES = ['Google Flights', 'Skyscanner', 'Kayak', 'Airline direct', 'Other'];
const STAY_SITES = ['Booking.com', 'Airbnb', 'Hotels.com', 'Vrbo', 'Hotel direct', 'Other'];
const CRUISE_SITES = ['Royal Caribbean', 'MSC', 'Carnival', 'Norwegian', 'Celebrity', 'Disney', 'Travel agent', 'Other'];

function newTrip(placeId, forceType) {
  const p = db.places[placeId]; if (!p) return;
  const s = settings(); const d = p.starterId ? SBYID[p.starterId] : null;
  const nh = nearestHome(p);
  let type = forceType || (d && d.port === 'home' ? 'cruise' : (nh && nh.k < 450 ? 'drive' : 'fly'));
  const t = { id: uid('tr'), title: (type === 'cruise' ? 'Cruise from ' : '') + p.name, placeId, type, status: 'planning',
    dest: { name: p.name, country: p.country, lat: p.lat, lon: p.lon, airport: p.airport || (d && d.a) || '', starterId: p.starterId || null },
    start: '', end: '', adults: s.adults, kids: s.kids.slice(), from: nh && type !== 'drive' ? (s.home.includes(nh.ap.code) ? nh.ap.code : s.from) : s.from,
    cruise: { line: '', ship: '', calls: [] }, flightDeals: [], stayDeals: [], cruiseDeals: [], items: [], budget: {}, spends: [], videos: [], notes: '', travelHrs: null, created: Date.now() };
  if (type === 'cruise' && d && d.port !== 'home') { t.cruise.calls = [d.id]; t.title = 'Cruise to ' + p.name; const hp = nearestHomePort(); if (hp) setDestFromStarter(t, hp.id); }
  put('trips', t.id, t);
  toast('Trip plan started');
  openTrip(t.id, 'overview');
}
function nearestHomePort() { const from = homePoint(); return STARTER.filter(d => d.port === 'home').sort((a, b) => km(from, a) - km(from, b))[0]; }
function setDestFromStarter(t, sid) { const d = SBYID[sid]; if (!d) return; t.dest = { name: d.n, country: d.c, lat: d.lat, lon: d.lon, airport: d.a || '', starterId: d.id }; }

/* ---------- trip numbers ---------- */
function tripDays(t) { return t.start && t.end ? Math.max(1, daysBetween(t.start, t.end) + 1) : 7; }
function tripHours(t) { return t.travelHrs != null && t.travelHrs !== '' ? +t.travelHrs : travelHours(t.dest, t.type, t.from); }
function planned(t) { return Object.values(t.budget || {}).reduce((a, v) => a + (+v || 0), 0); }
function spent(t, cat) { return (t.spends || []).filter(x => !cat || x.cat === cat).reduce((a, x) => a + (+x.amt || 0), 0); }
function cheapest(list) { return (list || []).filter(x => +x.price > 0).sort((a, b) => a.price - b.price)[0]; }
function tripCost(t) {
  const pl = planned(t); if (pl > 0) return { total: pl, src: 'planned' };
  const e = estimate(t.dest, { days: tripDays(t), type: t.type, from: t.from, adults: t.adults, kids: t.kids });
  const fd = cheapest(t.flightDeals), sd = cheapest(t.stayDeals), cd = cheapest(t.cruiseDeals);
  if (fd || sd || cd) {
    const food = e.stay * (t.type === 'cruise' ? 1 : 0.45);
    return { total: Math.round((fd ? +fd.price : (t.type === 'cruise' ? 0 : e.travel)) + (sd ? +sd.price : (t.type === 'cruise' ? 0 : e.stay * 0.55)) + (cd ? +cd.price : 0) + food), src: 'deals + estimate' };
  }
  return { total: e.total, src: 'rough estimate' };
}

/* ---------- Trips view ---------- */
let tripSort = LS.get('tsort', 'date');
function renderTrips() {
  const el = $('#v-trips'); const all = Object.values(db.trips); const today = todayISO();
  const keyFns = {
    date: (a, b) => (a.start || '9999').localeCompare(b.start || '9999'),
    price: (a, b) => tripCost(a).total - tripCost(b).total,
    perday: (a, b) => tripCost(a).total / tripDays(a) - tripCost(b).total / tripDays(b),
    time: (a, b) => (tripHours(a) ?? 99) - (tripHours(b) ?? 99),
    best: (a, b) => tripSeason(b).s - tripSeason(a).s,
  };
  const sorter = keyFns[tripSort] || keyFns.date;
  const upcoming = all.filter(t => t.status !== 'done' && (!t.end || t.end >= today) && t.start).sort(sorter);
  const ideas = all.filter(t => t.status !== 'done' && !t.start).sort(sorter);
  const past = all.filter(t => t.status === 'done' || (t.end && t.end < today)).sort((a, b) => (b.start || '').localeCompare(a.start || ''));
  all.forEach(t => loadClimate(t.dest, debounceRender));
  const next = upcoming.slice().sort(keyFns.date)[0];
  el.innerHTML = `<div class="pagehead"><div><div class="eyebrow">${next ? countdown(next) : 'Where to next?'}</div><h1>Trips</h1></div>
      <button class="btn acc" id="tNew">+ New trip</button></div>
    ${all.length ? `<div class="toolbar"><select id="tsort" aria-label="Sort">${[['date', 'Soonest first'], ['price', 'Price (lowest)'], ['perday', 'Cost per day'], ['time', 'Travel time (shortest)'], ['best', 'Best time to travel']].map(([k, l]) => `<option value="${k}"${k === tripSort ? ' selected' : ''}>Sort: ${l}</option>`).join('')}</select></div>` : ''}
    ${upcoming.length ? `<div class="section"><h2>Coming up</h2></div><div class="list">${upcoming.map(tripCard).join('')}</div>` : ''}
    ${ideas.length ? `<div class="section"><h2>Still planning</h2><span class="note">no dates yet</span></div><div class="list">${ideas.map(tripCard).join('')}</div>` : ''}
    ${past.length ? `<div class="section"><h2>Past trips</h2></div><div class="list">${past.map(tripCard).join('')}</div>` : ''}
    ${all.length ? '' : `<div class="empty"><h3>No trips yet</h3>Start one from your wishlist or tap + New trip. Each plan has deal links already filled in for your airports, dates and family, plus stays, things to do, a budget and saved videos.<div class="row" style="justify-content:center;margin-top:14px"><button class="btn teal" id="tNew2">Plan a trip</button><a class="btn ghost" href="#discover">Get ideas</a></div></div>`}`;
  $('#tNew').onclick = () => openFind('trip'); if ($('#tNew2')) $('#tNew2').onclick = () => openFind('trip');
  if ($('#tsort')) $('#tsort').onchange = e => { tripSort = e.target.value; LS.set('tsort', tripSort); renderTrips(); };
  $$('[data-topen]', el).forEach(b => b.onclick = () => openTrip(b.dataset.topen));
}
function countdown(t) { const n = daysBetween(todayISO(), t.start); return n > 1 ? `${n} days until ${t.dest.name}` : n === 1 ? `${t.dest.name} tomorrow!` : n === 0 ? `${t.dest.name} starts today!` : `On your ${t.dest.name} trip`; }
function tripSeason(t) {
  const o = { starterId: t.dest.starterId, lat: t.dest.lat, lon: t.dest.lon };
  if (t.start) { const m = parseD(t.start).getMonth() + 1; let r = monthScore(o, m); for (const c of (t.type === 'cruise' ? t.cruise.calls : [])) { const cs = monthScore({ starterId: c, lat: SBYID[c]?.lat, lon: SBYID[c]?.lon }, m); r = { s: (r.s + cs.s) / 2, why: [...new Set([...r.why, ...cs.why])] }; } return { ...r, m }; }
  const b = bestMonths(o).sort((a, b) => b.s - a.s)[0]; return { s: b.s, why: [], m: null, best: b.m };
}
function tripCard(t) {
  const c = tripCost(t), sp = spent(t), pl = planned(t), hrs = tripHours(t), se = tripSeason(t);
  const icon = { fly: '✈️', cruise: '🚢', drive: '🚗', train: '🚆' }[t.type] || '✈️';
  return `<button class="pcard" data-topen="${esc(t.id)}"><div class="ph" style="${gradient(t.dest.name)};height:96px"><span class="big">${icon}</span>
    <div class="badges">${t.status === 'booked' ? '<span class="tag">✓ Booked</span>' : ''}${t.start ? `<span class="tag">${fmtDs(t.start)}${t.end ? ' – ' + fmtDs(t.end) : ''}</span>` : ''}</div></div>
    <div class="bd"><h3>${esc(t.title)}</h3><div class="sub">${esc(t.dest.name)}${t.type === 'cruise' && t.cruise.calls.length ? ' → ' + t.cruise.calls.map(id => SBYID[id] ? SBYID[id].n : '').filter(Boolean).slice(0, 3).map(esc).join(', ') + (t.cruise.calls.length > 3 ? '…' : '') : ''}</div>
    <div class="meta"><span class="tag">${money(c.total)} ${c.src === 'planned' ? 'planned' : 'est.'}</span><span class="tag">${money(c.total / tripDays(t))}/day</span>${hrs != null ? `<span class="tag">${hrs} h travel</span>` : ''}
      <span class="tag ${se.s >= 2.5 ? 'good' : se.s >= 1 ? 'teal' : se.s < 0 ? 'bad' : ''}">${se.m ? scoreLabel(se.s) : se.best ? 'Best: ' + MONTHS[se.best - 1] : ''}</span></div>
    ${pl ? `<div class="bar" title="Spent ${money(sp)} of ${money(pl)}"><i class="${sp > pl ? 'over' : ''}" style="width:${Math.min(100, sp / pl * 100)}%"></i></div><div class="note">${money(sp)} spent of ${money(pl)}</div>` : ''}
    </div></button>`;
}

/* ---------- deal links (filled in, no live prices) ---------- */
const enc = encodeURIComponent;
const yymmdd = s => s.slice(2, 4) + s.slice(5, 7) + s.slice(8, 10);
function flightLinks(t, origin, destCode) {
  const o = origin, d = (destCode || '').toUpperCase(); const a = t.adults, kids = t.kids || []; const out = [];
  const gq = `Flights from ${o} to ${d || t.dest.name}${t.start ? ' on ' + t.start : ''}${t.start && t.end ? ' through ' + t.end : ''}${t.start && !t.end ? ' one way' : ''} for ${a} adult${a > 1 ? 's' : ''}${kids.length ? ' and ' + kids.length + ' child' + (kids.length > 1 ? 'ren' : '') : ''}`;
  out.push({ n: 'Google Flights', u: `https://www.google.com/travel/flights?q=${enc(gq)}&curr=USD&hl=en`, s: kids.length ? 'Check kids’ ages in the passenger box' : '' });
  if (d) {
    const so = o === 'WAS' ? 'wasa' : o.toLowerCase();
    out.push({ n: 'Skyscanner', u: `https://www.skyscanner.com/transport/flights/${so}/${d.toLowerCase()}/${t.start ? yymmdd(t.start) + '/' + (t.end ? yymmdd(t.end) + '/' : '') : ''}?adultsv2=${a}${kids.length ? '&childrenv2=' + kids.join('%7C') : ''}&cabinclass=economy&rtn=${t.end ? 1 : 0}&preferdirects=false`, s: '' });
    out.push({ n: 'Kayak', u: t.start ? `https://www.kayak.com/flights/${o}-${d}/${t.start}${t.end ? '/' + t.end : ''}/${a}adults${kids.length ? '/children-' + kids.join('-') : ''}?sort=price_a` : `https://www.kayak.com/explore/${o}-${d}`, s: t.start ? '' : 'Explore cheapest dates' });
  }
  return out;
}
function stayWindow(t) {
  if (t.type === 'cruise') return t.start ? { ci: addDays(t.start, -1), co: t.start, label: 'the night before you sail' } : { ci: '', co: '', label: 'the night before you sail' };
  return { ci: t.start, co: t.end || (t.start ? addDays(t.start, 1) : ''), label: '' };
}
function stayLinks(t, where) {
  const { ci, co } = stayWindow(t); const a = t.adults, kids = t.kids || [], k = kids.length; const loc = where;
  const ch = k ? kids.map(x => '1_' + x).join(',') : '';
  return [
    { n: 'Booking.com', u: `https://www.booking.com/searchresults.html?ss=${enc(loc)}${ci ? `&checkin=${ci}&checkout=${co}` : ''}&group_adults=${a}&group_children=${k}${kids.map(x => '&age=' + x).join('')}&no_rooms=1&selected_currency=USD` },
    { n: 'Airbnb', u: `https://www.airbnb.com/s/${enc(loc)}/homes?${ci ? `checkin=${ci}&checkout=${co}&` : ''}adults=${a}&children=${k}` },
    { n: 'Hotels.com', u: `https://www.hotels.com/Hotel-Search?destination=${enc(loc)}${ci ? `&startDate=${ci}&endDate=${co}` : ''}&rooms=1&adults=${a}${k ? '&children=' + ch : ''}` },
    { n: 'Vrbo', u: `https://www.vrbo.com/search?destination=${enc(loc)}${ci ? `&startDate=${ci}&endDate=${co}` : ''}&adults=${a}${k ? '&children=' + ch : ''}` },
  ];
}
function cruiseLinks(t) {
  const d = SBYID[t.dest.starterId]; const when = t.start ? MONTHS_L[parseD(t.start).getMonth()] + ' ' + parseD(t.start).getFullYear() : '';
  const lines = LINES.filter(l => !t.cruise.line ? (!d || !d.lines || d.lines.includes(l.k)) : l.k === t.cruise.line);
  const calls = t.cruise.calls.map(id => SBYID[id] ? SBYID[id].n.replace(/ \(.*\)/, '') : '').filter(Boolean);
  return lines.map(l => ({ n: l.n, u: `https://www.google.com/search?q=${enc(`${l.n} cruise from ${t.dest.name}${calls.length ? ' to ' + calls.slice(0, 3).join(' ') : ''} ${when}`)}`, s: 'Sailings search', site: l.url, club: l.club }));
}
function driveLink(t) { const h = homePoint(t.from); return `https://www.google.com/maps/dir/?api=1&origin=${enc(h.name + ' airport')}&destination=${enc(t.dest.name + ', ' + t.dest.country)}&travelmode=driving`; }
const linkBtn = l => `<a class="linkbtn" href="${esc(safeUrl(l.u))}" target="_blank" rel="noopener">${esc(l.n)} ↗<small>${esc(l.s || 'Opens filled in')}</small></a>`;

/* ---------- trip sheet ---------- */
let tripTab = 'overview';
function openTrip(id, tab) {
  const t = db.trips[id]; if (!t) return;
  if (tab) tripTab = tab;
  const tabs = [['overview', 'Overview'], ['getting', t.type === 'cruise' ? 'Cruise & flights' : t.type === 'fly' ? 'Flights' : 'Getting there'], ['stays', 'Stays'], ['todo', 'Do, see & eat'], ['budget', 'Budget'], ['videos', 'Videos & tips']];
  openSheet(`<div class="sh"><h2 id="tTitle">${esc(t.title)}</h2>${closeBtn}</div>
    <div class="stabs">${tabs.map(([k, l]) => `<button data-tt="${k}" class="${k === tripTab ? 'on' : ''}">${l}</button>`).join('')}</div>
    <div class="sb" id="tBody"></div>`);
  $$('[data-tt]').forEach(b => b.onclick = () => { tripTab = b.dataset.tt; $$('[data-tt]').forEach(x => x.classList.toggle('on', x === b)); drawTripTab(id); $('#tBody').scrollTop = 0; });
  drawTripTab(id);
}
function saveTrip(t) { put('trips', t.id, t); }
function drawTripTab(id) {
  const t = db.trips[id]; if (!t) return; const body = $('#tBody'); if (!body) return;
  ({ overview: tabOverview, getting: tabGetting, stays: tabStays, todo: tabTodo, budget: tabBudget, videos: tabVideos }[tripTab] || tabOverview)(t, body);
}

function tabOverview(t, body) {
  const c = tripCost(t), hrs = tripHours(t), se = tripSeason(t); const est = estimate(t.dest, { days: tripDays(t), type: t.type, from: t.from, adults: t.adults, kids: t.kids });
  const homePorts = STARTER.filter(d => d.port === 'home'); const calls = STARTER.filter(d => d.port === 'call');
  const destPt = { starterId: t.dest.starterId, lat: t.dest.lat, lon: t.dest.lon };
  loadClimate(destPt, () => { const s = $('#tStrip'); if (s) s.innerHTML = monthStrip(destPt, true, t.start ? parseD(t.start).getMonth() + 1 : undefined); });
  body.innerHTML = `<div class="stack">
    <label class="field">Trip name<input type="text" id="tN" value="${esc(t.title)}"></label>
    <div class="chips" id="tType">${TRIP_TYPES.map(([k, l]) => `<button class="chip${t.type === k ? ' on' : ''}" data-ty="${k}">${l}</button>`).join('')}</div>
    <div class="grid2"><label class="field">${t.type === 'cruise' ? 'Sail date' : 'Start'}<input type="date" id="tS" value="${esc(t.start)}"></label><label class="field">${t.type === 'cruise' ? 'Return date' : 'End'}<input type="date" id="tE" value="${esc(t.end)}"></label></div>
    ${t.type === 'cruise' ? `<div class="box"><h3>Cruise</h3>
      <label class="field">Departure port<select id="tPort">${homePorts.map(d => `<option value="${d.id}"${t.dest.starterId === d.id ? ' selected' : ''}>${esc(d.n)}</option>`).join('')}${t.dest.starterId && !SBYID[t.dest.starterId]?.port ? `<option value="" selected>${esc(t.dest.name)}</option>` : ''}</select></label>
      <div class="grid2" style="margin-top:8px"><label class="field">Cruise line<select id="tLine"><option value="">Any line</option>${LINES.map(l => `<option value="${l.k}"${t.cruise.line === l.k ? ' selected' : ''}>${esc(l.n)}</option>`).join('')}</select></label>
      <label class="field">Ship<input type="text" id="tShip" value="${esc(t.cruise.ship || '')}" placeholder="e.g. Utopia of the Seas"></label></div>
      <div class="field" style="margin-top:10px">Ports of call</div>
      <div class="chips" id="tCalls" style="margin-top:6px">${calls.filter(d => t.cruise.calls.includes(d.id) || ((km(t.dest, d) || 0) < 3200 && (!t.cruise.line || (d.lines || []).includes(t.cruise.line)))).map(d => `<button class="chip${t.cruise.calls.includes(d.id) ? ' on' : ''}" data-call="${d.id}">${esc(d.n)}</button>`).join('')}</div></div>` : ''}
    <div class="box"><h3>Who’s going</h3><div class="grid2"><label class="field">Adults<input type="number" id="tA" min="1" max="9" value="${t.adults}"></label><label class="field">Kids’ ages<input type="text" id="tK" value="${esc((t.kids || []).join(', '))}" placeholder="none"></label></div></div>
    <div class="box"><h3>From</h3><div class="chips" id="tFrom">${[...settings().home, 'WAS'].map(c => `<button class="chip${t.from === c ? ' on' : ''}" data-fr="${c}">${c === 'WAS' ? 'All DC airports' : c}</button>`).join('')}</div>
      ${t.type !== 'cruise' ? `<div class="row" style="margin-top:10px"><label class="field" style="flex:1">Destination airport code<input type="text" id="tAp" maxlength="4" style="text-transform:uppercase" value="${esc(t.dest.airport || '')}" placeholder="e.g. LIS"></label></div>` : ''}</div>
    <div class="kpis">
      <div class="kpi"><b>${money(c.total)}</b><span>${c.src === 'planned' ? 'planned budget' : c.src === 'deals + estimate' ? 'saved deals + estimate' : 'rough estimate'}</span></div>
      <div class="kpi"><b>${money(c.total / tripDays(t))}</b><span>per day (${tripDays(t)} days)</span></div>
      <div class="kpi"><b>${hrs != null ? hrs + ' h' : '—'}</b><span>travel time ${t.travelHrs != null && t.travelHrs !== '' ? '(yours)' : '(est.)'}</span></div>
      <div class="kpi"><b>${se.m ? scoreLabel(se.s) : se.best ? MONTHS[se.best - 1] : '—'}</b><span>${se.m ? 'for ' + MONTHS_L[se.m - 1] + (se.why.length ? ': ' + se.why.join(', ') : '') : 'best month to go'}</span></div>
    </div>
    <div class="box"><h3>Best time to travel</h3><div id="tStrip">${monthStrip(destPt, true, t.start ? parseD(t.start).getMonth() + 1 : undefined)}</div>
      <p class="note" style="margin:8px 0 0">Season, crowds and storm months${t.dest.starterId ? '' : ' (not known for this place)'} plus average highs and rainy days from three years of Open-Meteo weather.</p></div>
    <div class="box"><h3>Travel time</h3><div class="row"><input type="number" id="tH" step="0.5" min="0" style="max-width:140px" value="${t.travelHrs ?? ''}" placeholder="${travelHours(t.dest, t.type, t.from) ?? ''}"><span class="note">hours door to door. Leave blank to use the estimate${t.type === 'fly' ? ' (flight time from distance, plus a connection on long hauls)' : ''}.</span></div></div>
    <div class="box"><h3>Status</h3><div class="seg">${[['planning', 'Planning'], ['booked', 'Booked'], ['done', 'Done']].map(([k, l]) => `<button data-sts="${k}" class="${t.status === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
    <div class="box"><h3>Notes</h3><textarea id="tNotes" placeholder="Confirmation numbers, packing reminders, ideas…">${esc(t.notes || '')}</textarea></div>
    <p class="note">Rough estimate if you booked nothing yet: ${money(est.total)} (${t.type === 'cruise' ? 'fare guess ≈ $125 per person per night plus getting to the port' : money(est.travel) + ' getting there, ' + money(est.stay) + ' for stay, food and fun'}). Your saved deals and budget replace it.</p>
    <div class="row"><button class="btn ghost" id="tPlace">Open ${esc(t.dest.name)}</button><button class="btn ghost danger" id="tDel">Delete trip</button></div>
  </div>`;
  const re = () => tabOverview(t, body);
  $('#tN').onchange = e => { t.title = e.target.value.trim() || t.dest.name; saveTrip(t); $('#tTitle').textContent = t.title; };
  $$('[data-ty]').forEach(b => b.onclick = () => { t.type = b.dataset.ty; if (t.type === 'cruise' && !SBYID[t.dest.starterId]?.port) { const hp = nearestHomePort(); if (hp) setDestFromStarter(t, hp.id); } saveTrip(t); openTrip(t.id); });
  $('#tS').onchange = e => { t.start = e.target.value; if (t.end && t.end < t.start) t.end = ''; saveTrip(t); re(); };
  $('#tE').onchange = e => { t.end = e.target.value; if (t.start && t.end < t.start) { toast('End is before the start'); t.end = ''; } saveTrip(t); re(); };
  if ($('#tPort')) $('#tPort').onchange = e => { if (e.target.value) setDestFromStarter(t, e.target.value); saveTrip(t); re(); };
  if ($('#tLine')) $('#tLine').onchange = e => { t.cruise.line = e.target.value; saveTrip(t); re(); };
  if ($('#tShip')) $('#tShip').onchange = e => { t.cruise.ship = e.target.value; saveTrip(t); };
  $$('[data-call]').forEach(b => b.onclick = () => { const c = b.dataset.call; t.cruise.calls = t.cruise.calls.includes(c) ? t.cruise.calls.filter(x => x !== c) : [...t.cruise.calls, c]; b.classList.toggle('on'); saveTrip(t); });
  $('#tA').onchange = e => { t.adults = Math.max(1, Math.min(9, +e.target.value || 1)); saveTrip(t); re(); };
  $('#tK').onchange = e => { t.kids = e.target.value.split(/[,\s]+/).map(x => parseInt(x, 10)).filter(x => x >= 0 && x < 18); saveTrip(t); re(); };
  $$('[data-fr]').forEach(b => b.onclick = () => { t.from = b.dataset.fr; saveTrip(t); re(); });
  if ($('#tAp')) $('#tAp').onchange = e => { t.dest.airport = e.target.value.trim().toUpperCase(); saveTrip(t); const p = db.places[t.placeId]; if (p && !p.airport) { p.airport = t.dest.airport; put('places', p.id, p); } };
  $('#tH').onchange = e => { t.travelHrs = e.target.value === '' ? null : +e.target.value; saveTrip(t); re(); };
  $$('[data-sts]').forEach(b => b.onclick = () => { t.status = b.dataset.sts; saveTrip(t); $$('[data-sts]').forEach(x => x.classList.toggle('on', x === b)); if (t.status === 'done') markVisited(t); });
  let nt; $('#tNotes').oninput = e => { t.notes = e.target.value; clearTimeout(nt); nt = setTimeout(() => saveTrip(t), 500); };
  $('#tPlace').onclick = () => { if (db.places[t.placeId]) openPlace(t.placeId); else { const pl = ensurePlace(t.dest.starterId ? { starterId: t.dest.starterId } : t.dest, 'wish', true); t.placeId = pl.id; saveTrip(t); openPlace(pl.id); } };
  $('#tDel').onclick = () => { if (!confirm(`Delete the trip “${t.title}”? Saved deals, budget and videos go with it.`)) return; put('trips', t.id, null); closeSheet(true); };
}
function markVisited(t) {
  const ids = [t.placeId, ...(t.type === 'cruise' ? t.cruise.calls.map(c => ensurePlace({ starterId: c }, 'wish', true).id) : [])];
  for (const id of ids) { const p = db.places[id]; if (!p) continue; p.status = 'visited'; p.visits = p.visits || []; if (t.start && !p.visits.some(v => v.from === t.start)) p.visits.push({ id: uid('v'), from: t.start, to: t.end || t.start, trip: t.id }); put('places', id, p); }
  toast('Marked as been there. Rate it on the Places tab!');
}

/* ---------- saved deals ---------- */
function dealsBox(t, key, sites, label) {
  const list = (t[key] || []).slice().sort((a, b) => (+a.price || 1e9) - (+b.price || 1e9));
  const best = cheapest(list);
  return `<div class="box" data-deals="${key}"><h3>Saved ${label} deals</h3>
    ${list.length ? list.map(x => `<div class="item"><div class="grow"><div class="t">${esc(x.what || x.site)} ${x === best ? '<span class="tag good">Cheapest</span>' : ''}</div><div class="d">${esc(x.site)}${x.note ? ' · ' + esc(x.note) : ''} · saved ${fmtDs(x.saved)}</div></div>
      <div style="text-align:right"><div class="price">${money(x.price)}</div>${safeUrl(x.url) ? `<a href="${esc(safeUrl(x.url))}" target="_blank" rel="noopener" class="note">Open ↗</a>` : ''}<br><button class="btn sm ghost" data-dwatch="${esc(x.id)}" style="margin-top:4px">👁 Watch</button> <button class="btn sm ghost danger" data-ddel="${esc(x.id)}" style="margin-top:4px">Remove</button></div></div>`).join('') : '<p class="note" style="margin:0 0 8px">Found a good price? Save it here to compare.</p>'}
    <div class="grid2" style="margin-top:10px"><label class="field">Site<select data-f="dSite">${sites.map(s => `<option>${esc(s)}</option>`).join('')}</select></label><label class="field">Total price (USD)<input type="number" data-f="dPrice" min="0" step="1" placeholder="for everyone"></label></div>
    <label class="field" style="margin-top:8px">What is it<input type="text" data-f="dWhat" placeholder="${key === 'stayDeals' ? 'e.g. Hotel name, 2 queens, breakfast' : key === 'cruiseDeals' ? 'e.g. Balcony cabin, 7 nights, no gratuities' : 'e.g. Nonstop, 1 bag each'}"></label>
    <div class="grid2" style="margin-top:8px"><label class="field">Link<input type="url" data-f="dUrl" placeholder="Paste the deal page"></label><label class="field">Note<input type="text" data-f="dNote" placeholder="optional"></label></div>
    <button class="btn sm teal" data-f="dAdd" style="margin-top:10px">Save deal</button></div>`;
}
function wireDeals(t, key, redraw) {
  const box = document.querySelector(`[data-deals="${key}"]`); if (!box) return;
  const g = n => box.querySelector(`[data-f="${n}"]`);
  g('dAdd').onclick = () => {
    const price = +g('dPrice').value; const url = g('dUrl').value.trim();
    if (!price && !url) { toast('Add a price or a link'); return; }
    if (url && !safeUrl(url)) { toast('That link doesn’t look right'); return; }
    t[key] = t[key] || []; t[key].push({ id: uid('d'), site: g('dSite').value, price: price || 0, what: g('dWhat').value.trim(), url: safeUrl(url), note: g('dNote').value.trim(), saved: todayISO() });
    saveTrip(t); redraw(); toast('Deal saved');
  };
  box.querySelectorAll('[data-dwatch]').forEach(b => b.onclick = () => {
    const x = t[key].find(d => d.id === b.dataset.dwatch); const kind = key === 'stayDeals' ? 'stay' : key === 'cruiseDeals' ? 'cruise' : 'flight';
    const q = { kind: kind === 'flight' ? 'other' : kind, label: (x.what || x.site) + ' · ' + t.dest.name, toName: (x.what || x.site) + ' · ' + t.dest.name, start: t.start, end: t.end, adults: t.adults, kids: t.kids, url: x.url, from: x.site };
    const w = findWatch(q) || addWatch(q); if (x.price > 0) pushPrice(w, +x.price, 'me', 'total'); toast('On your watch list: log new prices there to spot drops');
  });
  box.querySelectorAll('[data-ddel]').forEach(b => b.onclick = () => { t[key] = t[key].filter(x => x.id !== b.dataset.ddel); saveTrip(t); redraw(); });
}

function tabGetting(t, body) {
  const redraw = () => tabGetting(t, body);
  let html = '<div class="stack">';
  if (t.type === 'cruise') {
    const d = SBYID[t.dest.starterId]; const cl = cruiseLinks(t);
    html += `<div class="box"><h3>Find sailings from ${esc(t.dest.name)}</h3><div class="linkgrid">${cl.map(l => linkBtn(l)).join('')}</div>
      <p class="note" style="margin:8px 0 0">Each link searches that line’s sailings${t.start ? ' for ' + MONTHS_L[parseD(t.start).getMonth()] : ''}. Line sites: ${cl.map(l => `<a href="${esc(l.site)}" target="_blank" rel="noopener">${esc(l.n)}</a>${l.club ? ` (sign in for ${esc(l.club)} offers)` : ''}`).join(', ')}.</p></div>`;
    html += dealsBox(t, 'cruiseDeals', CRUISE_SITES, 'cruise');
    const hp = nearestHome(t.dest);
    if (hp && hp.k < 400) html += `<div class="box"><h3>Getting to the port</h3><p style="margin:0">${esc(t.dest.name)} is about ${Math.round(hp.k * 0.62 * 1.25)} miles by road from ${hp.ap.code}.</p><div class="linkgrid" style="margin-top:8px">${linkBtn({ n: 'Driving directions', u: `https://www.google.com/maps/dir/?api=1&origin=${enc(hp.ap.name + ' airport')}&destination=${enc(t.dest.name + ', ' + t.dest.country)}`, s: 'Google Maps' })}</div></div>`;
    else html += `<div class="box"><h3>Flights to the port</h3><div class="linkgrid">${flightLinks({ ...t, end: t.end }, t.from, d && d.a).map(linkBtn).join('')}</div><p class="note" style="margin:8px 0 0">Fly in the day before you sail.</p></div>` + dealsBox(t, 'flightDeals', FLIGHT_SITES, 'flight');
  } else if (t.type === 'drive') {
    html += `<div class="box"><h3>Drive</h3><div class="linkgrid">${linkBtn({ n: 'Google Maps directions', u: driveLink(t), s: 'From ' + homePoint(t.from).name })}</div></div>`;
    html += dealsBox(t, 'flightDeals', ['Rental car', 'Gas', 'Tolls', 'Other'], 'travel');
  } else if (t.type === 'train') {
    html += `<div class="box"><h3>Trains</h3><div class="linkgrid">${linkBtn({ n: 'Amtrak', u: 'https://www.amtrak.com/home', s: 'Enter your stations' })}${linkBtn({ n: 'Search routes', u: `https://www.google.com/search?q=${enc('train from ' + homePoint(t.from).name + ' to ' + t.dest.name)}`, s: 'Google' })}${linkBtn({ n: 'Rome2Rio', u: `https://www.rome2rio.com/map/${enc(homePoint(t.from).name)}/${enc(t.dest.name)}`, s: 'Compare all ways' })}</div></div>`;
    html += dealsBox(t, 'flightDeals', ['Amtrak', 'Rail operator', 'Other'], 'train');
  } else {
    const origins = t.from === 'WAS' ? ['WAS'] : [t.from];
    html += `<div class="box"><h3>Flights ${esc(t.from)} → ${esc(t.dest.airport || t.dest.name)}</h3>
      ${t.start ? '' : '<p class="note" style="margin:0 0 8px">Add dates on Overview for exact links.</p>'}
      ${t.dest.airport ? '' : '<p class="note" style="margin:0 0 8px">Add the destination airport code on Overview to get Skyscanner and Kayak links too.</p>'}
      ${origins.map(o => `<div class="linkgrid">${flightLinks(t, o, t.dest.airport).map(linkBtn).join('')}</div>`).join('')}
      <div class="chips" style="margin-top:10px">${[...settings().home, 'WAS'].filter(c => c !== t.from).map(c => `<button class="chip" data-alt="${c}">Try from ${c === 'WAS' ? 'all DC airports' : c}</button>`).join('')}</div>
      <p class="note" style="margin:8px 0 0">${t.adults} adult${t.adults > 1 ? 's' : ''}${(t.kids || []).length ? ' + kids aged ' + t.kids.join(' and ') : ''}. Prices show on each site; GottaGo doesn’t pay for live price feeds.</p></div>`;
    html += '<div id="tripFares"></div>' + dealsBox(t, 'flightDeals', FLIGHT_SITES, 'flight');
  }
  body.innerHTML = html + '</div>';
  $$('[data-alt]', body).forEach(b => b.onclick = () => { t.from = b.dataset.alt; saveTrip(t); redraw(); });
  wireDeals(t, 'flightDeals', redraw);
  wireDeals(t, 'cruiseDeals', redraw);
  if ($('#tripFares')) fareBox($('#tripFares'), { from: t.from, to: t.dest.airport, toName: t.dest.name, start: t.start, end: t.end, adults: t.adults, kids: t.kids, url: flightLinks(t, t.from, t.dest.airport)[0].u });
}

function tabStays(t, body) {
  const redraw = () => tabStays(t, body);
  const w = stayWindow(t); const where = t.dest.name.replace(/ \(.*\)/, '').replace(/^Port /, '') + (t.dest.country ? ', ' + t.dest.country : '');
  body.innerHTML = `<div class="stack"><div class="box"><h3>${t.type === 'cruise' ? 'Pre-cruise hotel near ' + esc(t.dest.name) : 'Stays in ' + esc(t.dest.name)}</h3>
    ${w.ci ? `<p class="note" style="margin:0 0 8px">${fmtD(w.ci)} → ${fmtD(w.co)}${w.label ? ' (' + w.label + ')' : ''} · ${t.adults} adult${t.adults > 1 ? 's' : ''}${(t.kids || []).length ? ' + kids ' + t.kids.join(', ') : ''}</p>` : '<p class="note" style="margin:0 0 8px">Add dates on Overview for exact links.</p>'}
    <div class="linkgrid">${stayLinks(t, where).map(linkBtn).join('')}</div></div>
    ${dealsBox(t, 'stayDeals', STAY_SITES, 'stay')}</div>`;
  wireDeals(t, 'stayDeals', redraw);
}

/* ---------- do / see / eat ---------- */
const wvMem = {};
function wvTitle(name) { return String(name).replace(/\(.*?\)/g, '').split(/[&,]/)[0].replace(/^Port of /, '').trim(); }
function splitTop(s) { const out = []; let depth = 0, cur = ''; for (let i = 0; i < s.length; i++) { const two = s.slice(i, i + 2); if (two === '{{' || two === '[[') { depth++; cur += two; i++; continue; } if ((two === '}}' || two === ']]') && depth > 0) { depth--; cur += two; i++; continue; } if (s[i] === '|' && depth === 0) { out.push(cur); cur = ''; continue; } cur += s[i]; } out.push(cur); return out; }
function wikiClean(s) { return String(s || '').replace(/\{\{[^{}]*\}\}/g, '').replace(/\[\[(?:[^|\]]*\|)?([^\]]*)\]\]/g, '$1').replace(/\[https?:\/\/\S+\s([^\]]+)\]/g, '$1').replace(/'{2,}/g, '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim(); }
async function wikivoyage(name) {
  const title = wvTitle(name); if (title in wvMem) return wvMem[title];
  try {
    const r = await fetch(`https://en.wikivoyage.org/w/api.php?action=parse&page=${enc(title)}&prop=wikitext&format=json&origin=*&redirects=1`);
    const j = await r.json(); const wt = j.parse && j.parse.wikitext && j.parse.wikitext['*']; if (!wt) throw new Error();
    const out = []; const re = /\{\{\s*(see|do|eat|drink|listing)\s*(?=\|)/gi; let m;
    while ((m = re.exec(wt)) && out.length < 150) {
      let j2 = m.index + 2, depth = 1;
      while (j2 < wt.length && depth > 0) { if (wt.startsWith('{{', j2)) { depth++; j2 += 2; } else if (wt.startsWith('}}', j2)) { depth--; j2 += 2; } else j2++; }
      const parts = splitTop(wt.slice(m.index + 2, j2 - 2)); const kindRaw = parts.shift().trim().toLowerCase(); const prm = {};
      for (const p of parts) { const k = p.indexOf('='); if (k > 0) prm[p.slice(0, k).trim().toLowerCase()] = p.slice(k + 1).trim(); }
      const nameC = wikiClean(prm.name); if (!nameC) continue;
      const kind = kindRaw === 'see' ? 'see' : kindRaw === 'eat' || kindRaw === 'drink' ? 'eat' : kindRaw === 'do' ? 'do' : ((prm.type || '').toLowerCase().match(/see|do|eat/) || ['do'])[0];
      let desc = wikiClean(prm.content || prm.description || ''); if (desc.length > 180) desc = desc.slice(0, 177) + '…';
      out.push({ kind, name: nameC, note: desc, url: safeUrl(prm.url || ''), price: wikiClean(prm.price || '').slice(0, 120), hours: wikiClean(prm.hours || '').slice(0, 120) });
      re.lastIndex = j2;
    }
    return (wvMem[title] = { title: j.parse.title, items: out });
  } catch (e) { return (wvMem[title] = { title, items: [] }); }
}
function starterSuggestions(t) {
  const ids = [t.dest.starterId, ...(t.type === 'cruise' ? t.cruise.calls : [])].filter(Boolean);
  const out = [];
  for (const id of ids) { const d = SBYID[id]; if (!d) continue; for (const k of ['see', 'do', 'eat']) for (const n of d[k] || []) out.push({ kind: k, name: n, where: ids.length > 1 ? d.n : '', note: '' }); }
  return out;
}
let todoFilter = 'all';
function tabTodo(t, body) {
  const redraw = () => tabTodo(t, body);
  const items = t.items || [];
  const have = new Set(items.map(i => i.name.toLowerCase()));
  const sugg = starterSuggestions(t).filter(s => !have.has(s.name.toLowerCase()));
  const show = x => todoFilter === 'all' || x.kind === todoFilter;
  const places = [t.dest, ...(t.type === 'cruise' ? t.cruise.calls.map(c => SBYID[c]).filter(Boolean).map(d => ({ name: d.n })) : [])];
  body.innerHTML = `<div class="stack">
    <div class="chips">${[['all', 'All'], ['see', 'See'], ['do', 'Do'], ['eat', 'Eat']].map(([k, l]) => `<button class="chip${todoFilter === k ? ' on' : ''}" data-tf="${k}">${l}</button>`).join('')}</div>
    <div class="box"><h3>Your plan</h3>${items.filter(show).length ? items.filter(show).map(i => `<div class="item"><input type="checkbox" data-done="${esc(i.id)}"${i.done ? ' checked' : ''} aria-label="Done"><span class="kind ${i.kind}">${i.kind}</span><div class="grow"><div class="t" style="${i.done ? 'text-decoration:line-through;opacity:.6' : ''}">${esc(i.name)}</div>${i.where || i.note ? `<div class="d">${i.where ? esc(i.where) + (i.note ? ' · ' : '') : ''}${esc(i.note || '')}</div>` : ''}</div>${safeUrl(i.url) ? `<a class="note" href="${esc(safeUrl(i.url))}" target="_blank" rel="noopener">↗</a>` : ''}<button class="btn sm ghost danger" data-idel="${esc(i.id)}" aria-label="Remove">×</button></div>`).join('') : '<p class="note" style="margin:0">Tap suggestions below to add them, or add your own.</p>'}
      <div class="row" style="margin-top:10px"><select id="iK" style="width:auto"><option value="see">See</option><option value="do">Do</option><option value="eat">Eat</option></select><input type="text" id="iN" placeholder="Add your own" style="flex:1"><button class="btn sm teal" id="iAdd">Add</button></div></div>
    ${sugg.filter(show).length ? `<div class="box"><h3>Suggestions</h3>${sugg.filter(show).map((s, i) => `<div class="item"><span class="kind ${s.kind}">${s.kind}</span><div class="grow"><div class="t">${esc(s.name)}</div>${s.where ? `<div class="d">${esc(s.where)}</div>` : ''}</div><button class="btn sm" data-sadd="${i}">+ Add</button></div>`).join('')}</div>` : ''}
    <div id="tripTodoLm"></div>
    <div class="box"><h3>More from Wikivoyage</h3><div class="chips">${places.map((p, i) => `<button class="chip" data-wv="${i}">Load ideas for ${esc(wvTitle(p.name))}</button>`).join('')}</div><div id="wvOut"></div></div>
  </div>`;
  const filtered = sugg.filter(show);
  $$('[data-tf]', body).forEach(b => b.onclick = () => { todoFilter = b.dataset.tf; redraw(); });
  $$('[data-done]', body).forEach(b => b.onchange = () => { const i = t.items.find(x => x.id === b.dataset.done); i.done = b.checked; saveTrip(t); redraw(); });
  $$('[data-idel]', body).forEach(b => b.onclick = () => { t.items = t.items.filter(x => x.id !== b.dataset.idel); saveTrip(t); redraw(); });
  $$('[data-sadd]', body).forEach(b => b.onclick = () => { const s = filtered[+b.dataset.sadd]; t.items = t.items || []; t.items.push({ id: uid('i'), kind: s.kind, name: s.name, where: s.where, note: s.note || '', done: false }); saveTrip(t); redraw(); });
  if (t.dest.lat != null) thingsToDo($('#tripTodoLm'), t.dest, t);
  const addOwn = () => { const n = $('#iN').value.trim(); if (!n) return; t.items = t.items || []; t.items.push({ id: uid('i'), kind: $('#iK').value, name: n, done: false }); saveTrip(t); redraw(); };
  $('#iAdd').onclick = addOwn; $('#iN').onkeydown = e => { if (e.key === 'Enter') addOwn(); };
  $$('[data-wv]', body).forEach(b => b.onclick = async () => {
    const p = places[+b.dataset.wv]; const out = $('#wvOut'); out.innerHTML = '<p class="note">Loading…</p>';
    const r = await wikivoyage(p.name); if (!$('#wvOut')) return;
    const list = r.items.filter(x => !have.has(x.name.toLowerCase())).filter(show).slice(0, 60);
    const link = `<a href="https://en.wikivoyage.org/wiki/${enc(r.title.replace(/ /g, '_'))}" target="_blank" rel="noopener">Open the full Wikivoyage guide ↗</a>`;
    out.innerHTML = list.length ? list.map((x, i) => `<div class="item"><span class="kind ${x.kind}">${x.kind}</span><div class="grow"><div class="t">${esc(x.name)}</div>${x.note ? `<div class="d">${esc(x.note)}</div>` : ''}</div><button class="btn sm" data-wadd="${i}">+ Add</button></div>`).join('') + `<p class="note">${link} · text from Wikivoyage (CC BY-SA)</p>`
      : `<p class="note">No listings on that page (big cities split them into district pages). ${link}</p>`;
    $$('[data-wadd]', out).forEach(bb => bb.onclick = () => { const x = list[+bb.dataset.wadd]; t.items = t.items || []; t.items.push({ id: uid('i'), kind: x.kind, name: x.name, note: x.note, url: x.url, where: places.length > 1 ? wvTitle(p.name) : '', done: false }); saveTrip(t); bb.textContent = 'Added ✓'; bb.disabled = true; have.add(x.name.toLowerCase()); });
  });
}

/* ---------- budget ---------- */
function tabBudget(t, body) {
  const redraw = () => tabBudget(t, body);
  t.budget = t.budget || {}; t.spends = t.spends || [];
  const cats = BUDGET_CATS.filter(([k]) => k !== 'cruise' || t.type === 'cruise' || t.budget.cruise);
  const pl = planned(t), sp = spent(t);
  body.innerHTML = `<div class="stack">
    <div class="kpis"><div class="kpi"><b>${money(pl)}</b><span>planned</span></div><div class="kpi"><b>${money(sp)}</b><span>spent</span></div><div class="kpi"><b style="color:${pl && sp > pl ? 'var(--bad)' : 'var(--good)'}">${pl ? money(Math.abs(pl - sp)) : '—'}</b><span>${pl && sp > pl ? 'over' : 'left'}</span></div><div class="kpi"><b>${money((pl || sp) / tripDays(t))}</b><span>per day</span></div></div>
    <div class="box"><h3>Planned vs. spent</h3>
      <div class="budget-row note" style="font-weight:700"><span>Category</span><span>Planned</span><span>Spent</span></div>
      ${cats.map(([k, l]) => { const p = +t.budget[k] || 0, s = spent(t, k); return `<div class="budget-row"><span><b style="font-size:14px">${l}</b>${p || s ? `<div class="bar" style="margin-top:6px"><i class="${s > p ? 'over' : ''}" style="width:${p ? Math.min(100, s / p * 100) : (s ? 100 : 0)}%"></i></div>` : ''}</span><input type="number" min="0" step="10" data-bp="${k}" value="${p || ''}" placeholder="0"><span>${money(s)}</span></div>`; }).join('')}
      <div class="row" style="margin-top:10px"><button class="btn sm" id="bFill">Fill planned from saved deals & estimates</button></div></div>
    <div class="box"><h3>Log spending</h3>
      <div class="grid3"><label class="field">Category<select id="sCat">${cats.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label><label class="field">Amount (USD)<input type="number" id="sAmt" min="0" step="0.01"></label><label class="field">Date<input type="date" id="sDate" value="${todayISO()}"></label></div>
      <label class="field" style="margin-top:8px">What for<input type="text" id="sNote" placeholder="e.g. Deposit, dinner, tickets"></label>
      <button class="btn sm teal" id="sAdd" style="margin-top:10px">Add</button>
      ${t.spends.length ? `<div style="margin-top:10px">${t.spends.slice().sort((a, b) => (b.date || '').localeCompare(a.date || '')).map(x => `<div class="item"><div class="grow"><div class="t">${esc(x.note || (BUDGET_CATS.find(c => c[0] === x.cat) || [, x.cat])[1])}</div><div class="d">${esc((BUDGET_CATS.find(c => c[0] === x.cat) || [, x.cat])[1])} · ${fmtD(x.date)}</div></div><div class="price">${money(x.amt)}</div><button class="btn sm ghost danger" data-sdel="${esc(x.id)}" aria-label="Remove">×</button></div>`).join('')}</div>` : ''}
    </div></div>`;
  $$('[data-bp]', body).forEach(i => i.onchange = () => { const v = +i.value; if (v > 0) t.budget[i.dataset.bp] = v; else delete t.budget[i.dataset.bp]; saveTrip(t); redraw(); });
  $('#bFill').onclick = () => {
    const e = estimate(t.dest, { days: tripDays(t), type: t.type, from: t.from, adults: t.adults, kids: t.kids });
    const fd = cheapest(t.flightDeals), sd = cheapest(t.stayDeals), cd = cheapest(t.cruiseDeals);
    const set = (k, v) => { if (!(+t.budget[k] > 0) && v > 0) t.budget[k] = Math.round(v); };
    if (t.type === 'cruise') { set('cruise', cd ? +cd.price : e.travel * 0.8); set('flights', fd ? +fd.price : 0); set('stay', sd ? +sd.price : 0); set('activities', e.stay * 1.2); set('food', e.stay * 0.4); }
    else { set('flights', fd ? +fd.price : e.travel); set('stay', sd ? +sd.price : e.stay * 0.5); set('food', e.stay * 0.3); set('activities', e.stay * 0.15); set('local', e.stay * 0.05); }
    saveTrip(t); redraw(); toast('Filled the empty categories');
  };
  $('#sAdd').onclick = () => { const a = +$('#sAmt').value; if (!(a > 0)) { toast('Enter an amount'); return; } t.spends.push({ id: uid('s'), cat: $('#sCat').value, amt: a, date: $('#sDate').value, note: $('#sNote').value.trim() }); saveTrip(t); redraw(); };
  $$('[data-sdel]', body).forEach(b => b.onclick = () => { t.spends = t.spends.filter(x => x.id !== b.dataset.sdel); saveTrip(t); redraw(); });
}

/* ---------- videos & tips ---------- */
function videoInfo(url) {
  const u = safeUrl(url); if (!u) return null; const x = new URL(u); const h = x.hostname.replace(/^www\.|^m\./, '');
  if (h === 'youtu.be' || h.endsWith('youtube.com')) {
    const id = h === 'youtu.be' ? x.pathname.slice(1) : (x.searchParams.get('v') || (x.pathname.match(/\/(shorts|embed|live)\/([\w-]+)/) || [])[2]);
    return { p: 'yt', label: 'YouTube', thumb: id && /^[\w-]{6,20}$/.test(id) ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : '' };
  }
  if (h.endsWith('tiktok.com')) return { p: 'tt', label: 'TikTok' };
  if (h.endsWith('instagram.com')) return { p: 'ig', label: 'Instagram' };
  return { p: '', label: h };
}
function tabVideos(t, body) {
  const redraw = () => tabVideos(t, body); t.videos = t.videos || [];
  body.innerHTML = `<div class="stack"><div class="box"><h3>Save a video or tip</h3>
    <label class="field">Link (YouTube, TikTok, Instagram or any page)<input type="url" id="vU" placeholder="Paste a link (optional for a plain tip)"></label>
    <label class="field" style="margin-top:8px">Notes<textarea id="vN" placeholder="What’s the tip? e.g. Book Sintra tickets online, go at opening"></textarea></label>
    <button class="btn sm teal" id="vAdd" style="margin-top:10px">Save</button></div>
    <div class="box"><h3>Saved (${t.videos.length})</h3>${t.videos.length ? t.videos.slice().reverse().map(v => { const i = v.url ? videoInfo(v.url) : null; return `<div class="vid">${i ? `<a class="th ${i.p}" href="${esc(safeUrl(v.url))}" target="_blank" rel="noopener">${i.thumb ? `<img src="${esc(i.thumb)}" alt="" loading="lazy">` : esc(i.label)}</a>` : '<div class="th" style="background:var(--panel2);color:var(--mute)">TIP</div>'}
      <div class="grow" style="flex:1"><div class="t">${esc(v.note || (i ? i.label + ' video' : 'Tip'))}</div><div class="d note">${i ? `<a href="${esc(safeUrl(v.url))}" target="_blank" rel="noopener">Open on ${esc(i.label)} ↗</a> · ` : ''}${fmtDs(v.saved)}</div></div>
      <button class="btn sm ghost danger" data-vdel="${esc(v.id)}" aria-label="Remove">×</button></div>`; }).join('') : '<p class="note" style="margin:0">Paste travel videos and tips you find so they’re all in one place for this trip.</p>'}</div></div>`;
  $('#vAdd').onclick = () => { const u = $('#vU').value.trim(), n = $('#vN').value.trim(); if (!u && !n) { toast('Paste a link or write a tip'); return; } if (u && !safeUrl(u)) { toast('That link doesn’t look right'); return; } t.videos.push({ id: uid('v'), url: safeUrl(u), note: n, saved: todayISO() }); saveTrip(t); redraw(); };
  $$('[data-vdel]', body).forEach(b => b.onclick = () => { t.videos = t.videos.filter(x => x.id !== b.dataset.vdel); saveTrip(t); redraw(); });
}
