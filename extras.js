/* GottaGo — extras: recent fares, favorites and price watches, "what to do when I'm there", good-to-know facts. */
'use strict';

/* ---------- recent fares (optional free Travelpayouts cache via /api/prices) ---------- */
let faresOn = null; // null = unknown, true/false after the first call
async function fetchFares(from, to, start, end) {
  if (faresOn === false || !from || !to) return null;
  const qs = new URLSearchParams({ origin: from === 'WAS' ? 'WAS' : from, destination: to });
  if (start) qs.set('depart', start); if (end) qs.set('return', end);
  try {
    const r = await fetch('/api/prices?' + qs, { headers: { 'x-pass': store.pass || '' } });
    if (r.status === 503) { faresOn = false; return null; }
    if (!r.ok) return null;
    faresOn = true; return await r.json();
  } catch (e) { return null; }
}
const ago = iso => { const m = Math.round((Date.now() - new Date(iso)) / 6e4); return m < 2 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' days ago'; };
const stamp = iso => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

// Fare box: shows the newest cached fares, stamped with when you looked, plus a watch button and a "log a price" form.
function fareBox(el, q) { // q: {from, to, toName, start, end, adults, kids, url}
  const party = q.adults + (q.kids || []).length;
  const w = findWatch(q);
  el.innerHTML = `<div class="box"><h3>Recent prices</h3><div id="fareList"><p class="note" style="margin:0">${q.to ? 'Checking recent fares…' : 'Add an airport code to see recent fares.'}</p></div>
    ${w ? watchSummary(w) : ''}
    <div class="row" style="margin-top:10px">${w ? `<button class="btn sm ghost" data-unwatch>👁 Stop watching</button>` : `<button class="btn sm teal" data-watch>👁 Watch for price drops</button>`}<button class="btn sm ghost" data-logp>+ Log a price I saw</button></div>
    <div class="row" data-logform hidden style="margin-top:8px"><input type="number" min="1" placeholder="Total for ${party} (USD)" style="flex:1" data-lp><button class="btn sm teal" data-lpsave>Save with today’s time</button></div></div>`;
  el.querySelector('[data-logp]').onclick = () => { el.querySelector('[data-logform]').hidden = false; el.querySelector('[data-lp]').focus(); };
  el.querySelector('[data-lpsave]').onclick = () => {
    const p = +el.querySelector('[data-lp]').value; if (!(p > 0)) return toast('Enter the price you saw');
    const ww = findWatch(q) || addWatch(q);
    pushPrice(ww, p, 'me', 'total'); toast('Price logged ' + stamp(new Date().toISOString())); fareBox(el, q);
  };
  const wb = el.querySelector('[data-watch]'); if (wb) wb.onclick = () => { addWatch(q); toast('Watching ' + (q.toName || q.to) + ' for price drops'); fareBox(el, q); };
  const ub = el.querySelector('[data-unwatch]'); if (ub) ub.onclick = () => { put('watch', w.id, null); fareBox(el, q); };
  if (!q.to) return;
  fetchFares(q.from, q.to, q.start, q.end).then(r => {
    const list = el.querySelector('#fareList'); if (!list) return;
    if (!r) { list.innerHTML = faresOn === false ? `<p class="note" style="margin:0">Automatic fare snapshots are off. Open a site above to see today’s prices, then tap <b>Log a price I saw</b> to keep a timestamped record. (To turn on automatic snapshots, add a free Travelpayouts token: see Settings.)</p>` : '<p class="note" style="margin:0">Couldn’t check fares right now.</p>'; return; }
    const res = (r.results || []).slice(0, 4);
    if (!res.length) { list.innerHTML = `<p class="note" style="margin:0">No recent fares cached for ${esc(q.from)} → ${esc(q.to)}${q.start ? ' on those dates' : ''}. Checked ${stamp(r.at)}.</p>`; return; }
    const best = res[0]; const est = best.price * party;
    const ww = findWatch(q); if (ww) pushPrice(ww, best.price, 'auto', 'pp', best);
    list.innerHTML = `<div class="kpis" style="margin-bottom:8px"><div class="kpi"><b>${money(best.price)}</b><span>per person, cheapest recent</span></div><div class="kpi"><b>${money(est)}</b><span>≈ for your ${party} travelers</span></div></div>
      ${res.map(f => `<div class="item"><div class="grow"><div class="t">${money(f.price)} pp · ${esc(f.airline || '')} ${f.transfers === 0 ? '<span class="tag good">Nonstop</span>' : f.transfers != null ? `<span class="tag">${f.transfers} stop${f.transfers > 1 ? 's' : ''}</span>` : ''}</div><div class="d">${fmtD(f.depart)}${f.ret ? ' → ' + fmtD(f.ret) : ' · one way'}${f.found ? ' · seen ' + ago(f.found) : ''}</div></div>${safeUrl(f.link) ? `<a class="btn sm ghost" href="${esc(safeUrl(f.link))}" target="_blank" rel="noopener">See ↗</a>` : ''}</div>`).join('')}
      <p class="note" style="margin:6px 0 0">Checked ${stamp(r.at)}. Fares other travelers found in the last few days (Aviasales cache); the final price can differ.</p>`;
  });
}

/* ---------- favorites + watch list ---------- */
function watchKey(q) { return [q.kind || 'flight', q.from || '', (q.to || q.toName || '').toUpperCase(), q.start || '', q.end || ''].join('|'); }
function findWatch(q) { const k = watchKey(q); return Object.values(db.watch || {}).find(w => w.key === k); }
function addWatch(q) {
  const w = { id: uid('w'), key: watchKey(q), kind: q.kind || 'flight', from: q.from || '', to: (q.to || '').toUpperCase(), toName: q.toName || q.to, start: q.start || '', end: q.end || '', adults: q.adults, kids: q.kids || [], url: safeUrl(q.url || ''), label: q.label || '', prices: [], target: null, created: Date.now() };
  put('watch', w.id, w); return w;
}
function pushPrice(w, p, src, unit, extra) {
  w = db.watch[w.id] || w; w.prices = w.prices || [];
  const last = w.prices[w.prices.length - 1];
  if (last && last.p === p && last.src === src && Date.now() - new Date(last.at) < 6 * 3600e3) { last.at = new Date().toISOString(); }
  else w.prices.push({ p, at: new Date().toISOString(), src, unit, airline: extra && extra.airline || '' });
  if (w.prices.length > 60) w.prices = w.prices.slice(-60);
  w.checked = new Date().toISOString();
  put('watch', w.id, w);
}
function priceTotal(w, pt) { return pt.unit === 'pp' ? pt.p * (w.adults + (w.kids || []).length) : pt.p; }
function watchTrend(w) {
  const ps = (w.prices || []); if (!ps.length) return null;
  const cur = ps[ps.length - 1]; const prev = ps.slice(0, -1).reverse().find(x => priceTotal(w, x) !== priceTotal(w, cur));
  const low = Math.min(...ps.map(x => priceTotal(w, x)));
  return { cur, now: priceTotal(w, cur), prev, diff: prev ? priceTotal(w, cur) - priceTotal(w, prev) : 0, low };
}
function watchSummary(w) {
  const t = watchTrend(w);
  if (!t) return `<p class="note" style="margin:8px 0 0">👁 Watching. No prices recorded yet.</p>`;
  return `<p style="margin:8px 0 0;font-size:14px">👁 Watching: latest <b>${money(t.now)}</b> (${stamp(t.cur.at)})${t.diff < 0 ? ` <span class="tag good">↓ ${money(-t.diff)}</span>` : t.diff > 0 ? ` <span class="tag bad">↑ ${money(t.diff)}</span>` : ''} · lowest seen ${money(t.low)}</p>`;
}
function drops() { return Object.values(db.watch || {}).filter(w => { const t = watchTrend(w); return t && (t.diff < 0 || (w.target && t.now <= w.target)); }); }
function sparkline(w) {
  const ps = (w.prices || []).map(x => priceTotal(w, x)); if (ps.length < 2) return '';
  const mn = Math.min(...ps), mx = Math.max(...ps), W = 120, H = 30; const r = mx - mn || 1;
  const pts = ps.map((v, i) => `${(i / (ps.length - 1) * W).toFixed(1)},${(H - 3 - (v - mn) / r * (H - 6)).toFixed(1)}`).join(' ');
  return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true"><polyline points="${pts}" fill="none" stroke="var(--acc2)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
}

/* ---------- Saved view: price watches + favorites ---------- */
function renderSaved() {
  const el = $('#v-saved'); const ws = Object.values(db.watch || {}).sort((a, b) => (b.checked || b.created || 0) > (a.checked || a.created || 0) ? 1 : -1);
  const favs = Object.values(db.places).filter(p => p.fav); const dr = drops();
  el.innerHTML = `<div class="pagehead"><div><div class="eyebrow">${dr.length ? dr.length + ' price drop' + (dr.length > 1 ? 's' : '') + '!' : 'Favorites & price watches'}</div><h1>Saved</h1></div>
    ${ws.some(w => w.kind === 'flight' && w.to) ? '<button class="btn ghost" id="wRefresh">↻ Check prices now</button>' : ''}</div>
    <div class="section" style="margin-top:6px"><h2>Price watch list</h2></div>
    ${ws.length ? `<div class="list">${ws.map(w => { const t = watchTrend(w); return `<div class="card"><div class="row" style="justify-content:space-between;align-items:flex-start"><div><div class="eyebrow">${{ flight: '✈️ Flight', stay: '🏨 Stay', cruise: '🚢 Cruise', other: '🏷️ Deal' }[w.kind] || '✈️'}</div>
      <h3 style="font-size:19px">${w.kind === 'flight' ? esc(w.from) + ' → ' + esc(w.toName || w.to) : esc(w.label || w.toName)}</h3>
      <div class="note">${w.start ? fmtD(w.start) + (w.end ? ' – ' + fmtD(w.end) : '') : 'Any dates'} · ${w.adults + (w.kids || []).length} travelers</div></div>${sparkline(w)}</div>
      ${t ? `<div class="row" style="margin-top:8px"><span class="price">${money(t.now)}</span>${t.diff < 0 ? `<span class="tag good">↓ ${money(-t.diff)} since ${fmtDs(t.prev.at.slice(0, 10))}</span>` : t.diff > 0 ? `<span class="tag bad">↑ ${money(t.diff)}</span>` : '<span class="tag">no change</span>'}${w.target && t.now <= w.target ? '<span class="tag gold">🎯 under your target</span>' : ''}</div>
        <div class="note">Latest ${stamp(t.cur.at)} (${t.cur.src === 'auto' ? 'automatic, per-person fare × travelers' : 'you logged it'}) · lowest ${money(t.low)} · ${w.prices.length} check${w.prices.length > 1 ? 's' : ''}</div>` : '<p class="note">No prices yet. Open the site and log what you see, or tap Check prices now.</p>'}
      <div class="row" style="margin-top:10px"><label class="field" style="flex:1">Alert me under ($ total)<input type="number" min="0" data-target="${esc(w.id)}" value="${w.target || ''}" placeholder="optional"></label>
        <label class="field" style="flex:1">Log a price ($ total)<input type="number" min="0" data-wlog="${esc(w.id)}" placeholder="what you see now"></label></div>
      <div class="row" style="margin-top:8px">${safeUrl(w.url) ? `<a class="btn sm" href="${esc(safeUrl(w.url))}" target="_blank" rel="noopener">Open deal ↗</a>` : ''}${w.kind === 'flight' && !w.url ? `<a class="btn sm" href="${esc(flightLinks({ adults: w.adults, kids: w.kids, start: w.start, end: w.end, dest: { name: w.toName } }, w.from, w.to)[0].u)}" target="_blank" rel="noopener">Google Flights ↗</a>` : ''}<button class="btn sm ghost danger" data-wdel="${esc(w.id)}">Remove</button></div></div>`; }).join('')}</div>`
      : `<div class="empty"><h3>No price watches yet</h3>Tap <b>Watch for price drops</b> on any place on the map, on a trip’s Flights tab, or on a saved deal. Each check is saved with its date and time, so you can see when prices fall.</div>`}
    <div class="section"><h2>Favorites</h2></div>
    ${favs.length ? `<div class="list">${favs.map(p => placeCard(p)).join('')}</div>` : '<div class="empty">Tap ♥ on any place to keep it here.</div>'}`;
  $$('[data-place]', el).forEach(b => b.onclick = e => { if (e.target.closest('[data-plan]')) return; openPlace(b.dataset.place); });
  $$('[data-plan]', el).forEach(b => b.onclick = e => { e.stopPropagation(); newTrip(b.dataset.plan); });
  $$('[data-wdel]', el).forEach(b => b.onclick = () => { put('watch', b.dataset.wdel, null); renderSaved(); });
  $$('[data-target]', el).forEach(i => i.onchange = () => { const w = db.watch[i.dataset.target]; w.target = +i.value || null; put('watch', w.id, w); renderSaved(); });
  $$('[data-wlog]', el).forEach(i => i.onchange = () => { const p = +i.value; if (p > 0) { pushPrice(db.watch[i.dataset.wlog], p, 'me', 'total'); toast('Price logged'); renderSaved(); } });
  if ($('#wRefresh')) $('#wRefresh').onclick = async () => {
    $('#wRefresh').textContent = 'Checking…'; let n = 0;
    for (const w of ws.filter(w => w.kind === 'flight' && w.to)) { const r = await fetchFares(w.from, w.to, w.start, w.end); if (r && r.results && r.results[0]) { pushPrice(w, r.results[0].price, 'auto', 'pp', r.results[0]); n++; } }
    toast(faresOn === false ? 'Automatic checks are off (see Settings)' : n ? `Updated ${n} watch${n > 1 ? 'es' : ''}` : 'No new fares found'); renderSaved();
  };
  hydratePhotos(el);
}

/* ---------- what to do when I'm there ---------- */
const lmMem = {};
const SKIP = /\b(station|school|college|university|company|hospital|neighbou?rhood|district|suburb|municipality|village|street|road|avenue|highway|airport|parish|ward|constituency|electoral|hotel|bank|office|apartment|residential|football club|stadium of)\b/i;
async function landmarks(o) {
  const key = (+o.lat).toFixed(2) + ',' + (+o.lon).toFixed(2); if (lmMem[key]) return lmMem[key];
  try {
    const u = `https://en.wikipedia.org/w/api.php?action=query&generator=geosearch&ggscoord=${(+o.lat).toFixed(4)}%7C${(+o.lon).toFixed(4)}&ggsradius=10000&ggslimit=50&prop=pageimages%7Cdescription%7Ccoordinates%7Cpageprops&piprop=thumbnail&pithumbsize=240&format=json&origin=*`;
    const j = await (await fetch(u)).json();
    const out = Object.values((j.query && j.query.pages) || {}).filter(p => p.thumbnail && !SKIP.test(p.description || '') && !SKIP.test(p.title)).map(p => ({ name: p.title, desc: p.description || '', img: p.thumbnail.source, lat: p.coordinates && p.coordinates[0].lat, lon: p.coordinates && p.coordinates[0].lon, url: 'https://en.wikipedia.org/wiki/' + encodeURIComponent(p.title.replace(/ /g, '_')) }))
      .map(x => ({ ...x, k: km(o, x) || 0 })).sort((a, b) => a.k - b.k).slice(0, 24);
    return (lmMem[key] = out);
  } catch (e) { return (lmMem[key] = []); }
}
function ticketLinks(name, city) {
  const q = enc(name + (city ? ' ' + city : ''));
  return `<a href="https://www.getyourguide.com/s/?q=${q}" target="_blank" rel="noopener">Tickets: GetYourGuide ↗</a> · <a href="https://www.viator.com/searchResults/all?text=${q}" target="_blank" rel="noopener">Viator ↗</a> · <a href="https://www.google.com/search?q=${enc(name + ' ' + (city || '') + ' tickets price official site')}" target="_blank" rel="noopener">Official price ↗</a>`;
}
// Renders the "What to do when I'm there" box into el. o = {name,country,lat,lon,starterId}; trip optional (adds to its plan).
function thingsToDo(el, o, trip) {
  const city = wvTitle(o.name);
  el.innerHTML = `<div class="box"><h3>What to do when you’re there</h3>
    <div class="chips" style="margin-bottom:8px"><button class="chip on" data-td="lm">🏛️ Landmarks</button><button class="chip" data-td="wv">🎟️ Sights with prices</button></div>
    <div data-tdbody><p class="note">Finding landmarks near ${esc(city)}…</p></div></div>`;
  const body = el.querySelector('[data-tdbody]');
  const addBtn = (name, kind, note, url) => trip ? `<button class="btn sm" data-tadd data-n="${esc(name)}" data-k="${kind}" data-note="${esc(note || '')}" data-u="${esc(url || '')}">+ Add to trip</button>` : '';
  const wireAdd = () => body.querySelectorAll('[data-tadd]').forEach(b => b.onclick = () => { trip.items = trip.items || []; if (trip.items.some(i => i.name === b.dataset.n)) { toast('Already in your plan'); return; } trip.items.push({ id: uid('i'), kind: b.dataset.k, name: b.dataset.n, note: b.dataset.note, url: b.dataset.u, done: false }); saveTrip(trip); b.textContent = 'Added ✓'; b.disabled = true; });
  const showLm = async () => {
    body.innerHTML = '<p class="note">Finding landmarks…</p>';
    const L = await landmarks(o);
    const st = o.starterId && SBYID[o.starterId] ? SBYID[o.starterId].see || [] : [];
    body.innerHTML = (L.length ? L.map(x => `<div class="item"><img src="${esc(x.img)}" alt="" loading="lazy" style="width:64px;height:64px;object-fit:cover;border-radius:10px;flex:none"><div class="grow"><div class="t">${esc(x.name)}</div><div class="d">${esc(x.desc)}${x.k > 0.3 ? ' · ' + (x.k * .621).toFixed(1) + ' mi from center' : ''}</div><div class="d" style="margin-top:2px"><a href="${esc(x.url)}" target="_blank" rel="noopener">About ↗</a> · ${ticketLinks(x.name, city)}</div></div>${addBtn(x.name, 'see', x.desc, x.url)}</div>`).join('')
      : `<p class="note">No photographed landmarks found within 6 miles.${st.length ? ' GottaGo’s picks: ' + st.map(esc).join(', ') + '.' : ''}</p>`) + '<p class="note" style="margin:6px 0 0">Landmarks and photos from Wikipedia, closest first.</p>';
    wireAdd();
  };
  const showWv = async () => {
    body.innerHTML = '<p class="note">Loading sights and prices from Wikivoyage…</p>';
    const r = await wikivoyage(o.name);
    const items = r.items.filter(x => x.kind !== 'eat').slice(0, 40);
    const link = `<a href="https://en.wikivoyage.org/wiki/${enc(r.title.replace(/ /g, '_'))}" target="_blank" rel="noopener">Full Wikivoyage guide ↗</a>`;
    body.innerHTML = (items.length ? items.map(x => `<div class="item"><span class="kind ${x.kind}">${x.kind}</span><div class="grow"><div class="t">${esc(x.name)}</div>${x.price ? `<div class="d">🎟️ <b>${esc(x.price)}</b></div>` : ''}${x.hours ? `<div class="d">🕒 ${esc(x.hours)}</div>` : ''}${x.note ? `<div class="d">${esc(x.note)}</div>` : ''}<div class="d" style="margin-top:2px">${safeUrl(x.url) ? `<a href="${esc(safeUrl(x.url))}" target="_blank" rel="noopener">Official site ↗</a> · ` : ''}${ticketLinks(x.name, city)}</div></div>${addBtn(x.name, x.kind, (x.price ? x.price + '. ' : '') + (x.note || ''), x.url)}</div>`).join('')
      : `<p class="note">No listings on that page (big cities split them into district pages).</p>`) + `<p class="note" style="margin:6px 0 0">${link} · prices as listed by Wikivoyage travelers (CC BY-SA); check before you go.</p>`;
    wireAdd();
  };
  el.querySelectorAll('[data-td]').forEach(b => b.onclick = () => { el.querySelectorAll('[data-td]').forEach(x => x.classList.toggle('on', x === b)); b.dataset.td === 'lm' ? showLm() : showWv(); });
  showLm();
}

const COUNTRY_FACTS = {PT:'EUR|Euro|€|Portuguese|right|+351',ES:'EUR|Euro|€|Spanish|right|+34',FR:'EUR|Euro|€|French|right|+33',GB:'GBP|Pound sterling|£|English|left|+44',IT:'EUR|Euro|€|Italian|right|+39',NL:'EUR|Euro|€|Dutch|right|+31',IE:'EUR|Euro|€|English, Irish|left|+353',IS:'ISK|Icelandic króna|kr|Icelandic|right|+354',CH:'CHF|Swiss franc|CHF|German, French, Italian|right|+41',CZ:'CZK|Czech koruna|Kč|Czech|right|+420',AT:'EUR|Euro|€|German|right|+43',DE:'EUR|Euro|€|German|right|+49',HR:'EUR|Euro|€|Croatian|right|+385',GR:'EUR|Euro|€|Greek|right|+30',TR:'TRY|Turkish lira|₺|Turkish|right|+90',NO:'NOK|Norwegian krone|kr|Norwegian|right|+47',BE:'EUR|Euro|€|Dutch, French, German|right|+32',DK:'DKK|Danish krone|kr|Danish|right|+45',SE:'SEK|Swedish krona|kr|Swedish|right|+46',FI:'EUR|Euro|€|Finnish, Swedish|right|+358',PL:'PLN|Polish złoty|zł|Polish|right|+48',HU:'HUF|Hungarian forint|Ft|Hungarian|right|+36',MT:'EUR|Euro|€|Maltese, English|left|+356',MC:'EUR|Euro|€|French|right|+377',AE:'AED|UAE dirham|د.إ|Arabic|right|+971',JO:'JOD|Jordanian dinar|JD|Arabic|right|+962',EG:'EGP|Egyptian pound|E£|Arabic|right|+20',MA:'MAD|Moroccan dirham|DH|Arabic, Berber, French|right|+212',IL:'ILS|Israeli shekel|₪|Hebrew, Arabic|right|+972',QA:'QAR|Qatari riyal|QR|Arabic|right|+974',SA:'SAR|Saudi riyal|SR|Arabic|right|+966',ZA:'ZAR|South African rand|R|English, Afrikaans, Zulu + 9 more|left|+27',KE:'KES|Kenyan shilling|KSh|Swahili, English|left|+254',TZ:'TZS|Tanzanian shilling|TSh|Swahili, English|left|+255',JP:'JPY|Japanese yen|¥|Japanese|left|+81',KR:'KRW|South Korean won|₩|Korean|right|+82',CN:'CNY|Chinese yuan|¥|Chinese|right|+86',SG:'SGD|Singapore dollar|S$|English, Malay, Mandarin, Tamil|left|+65',TH:'THB|Thai baht|฿|Thai|left|+66',ID:'IDR|Indonesian rupiah|Rp|Indonesian|left|+62',VN:'VND|Vietnamese đồng|₫|Vietnamese|right|+84',PH:'PHP|Philippine peso|₱|Filipino, English|right|+63',MY:'MYR|Malaysian ringgit|RM|Malay|left|+60',IN:'INR|Indian rupee|₹|Hindi, English|left|+91',AU:'AUD|Australian dollar|A$|English|left|+61',NZ:'NZD|New Zealand dollar|NZ$|English, Māori|left|+64',MX:'MXN|Mexican peso|$|Spanish|right|+52',CR:'CRC|Costa Rican colón|₡|Spanish|right|+506',PE:'PEN|Peruvian sol|S/|Spanish, Quechua|right|+51',BR:'BRL|Brazilian real|R$|Portuguese|right|+55',AR:'ARS|Argentine peso|$|Spanish|right|+54',CO:'COP|Colombian peso|$|Spanish|right|+57',CL:'CLP|Chilean peso|$|Spanish|right|+56',EC:'USD|US dollar|$|Spanish|right|+593',PA:'PAB|Panamanian balboa (US dollars used)|B/.|Spanish|right|+507',GT:'GTQ|Guatemalan quetzal|Q|Spanish|right|+502',HN:'HNL|Honduran lempira|L|Spanish|right|+504',BZ:'BZD|Belize dollar|BZ$|English|right|+501',DO:'DOP|Dominican peso|RD$|Spanish|right|+1',AW:'AWG|Aruban florin|ƒ|Dutch, Papiamento|right|+297',JM:'JMD|Jamaican dollar|J$|English|left|+1',BS:'BSD|Bahamian dollar (US dollars accepted)|B$|English|left|+1',KY:'KYD|Cayman dollar|CI$|English|left|+1',SX:'XCG|Caribbean guilder (US dollars widely used)|Cg|Dutch, English|right|+1',MF:'EUR|Euro|€|French|right|+590',BB:'BBD|Barbadian dollar|Bds$|English|left|+1',LC:'XCD|East Caribbean dollar|EC$|English|left|+1',AG:'XCD|East Caribbean dollar|EC$|English|left|+1',CW:'XCG|Caribbean guilder|Cg|Dutch, Papiamento|right|+599',BM:'BMD|Bermudian dollar (US dollars accepted)|$|English|left|+1',HT:'HTG|Haitian gourde|G|French, Haitian Creole|right|+509',TC:'USD|US dollar|$|English|left|+1',VG:'USD|US dollar|$|English|left|+1',KN:'XCD|East Caribbean dollar|EC$|English|left|+1',GD:'XCD|East Caribbean dollar|EC$|English|left|+1',TT:'TTD|Trinidad and Tobago dollar|TT$|English|left|+1',CU:'CUP|Cuban peso|$|Spanish|right|+53',US:'USD|US dollar|$|English|right|+1',PR:'USD|US dollar|$|Spanish, English|right|+1',VI:'USD|US dollar|$|English|right|+1',CA:'CAD|Canadian dollar|C$|English, French|right|+1'};
/* ---------- good to know: weather now, currency, language, time, driving side, advisories ---------- */
const gtkMem = {};
async function goodToKnow(el, o) {
  el.innerHTML = '<div class="box"><h3>Good to know</h3><p class="note" style="margin:0">Looking up local info…</p></div>';
  const key = (+o.lat).toFixed(1) + ',' + (+o.lon).toFixed(1);
  try {
    const info = gtkMem[key] || (gtkMem[key] = await (async () => {
      const [geo, wx] = await Promise.all([
        fetch(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${(+o.lat).toFixed(4)}&longitude=${(+o.lon).toFixed(4)}&localityLanguage=en`).then(r => r.json()).catch(() => null),
        fetch(`https://api.open-meteo.com/v1/forecast?latitude=${(+o.lat).toFixed(3)}&longitude=${(+o.lon).toFixed(3)}&current=temperature_2m,weather_code&daily=temperature_2m_max,temperature_2m_min&forecast_days=1&temperature_unit=fahrenheit&timezone=auto`).then(r => r.json()).catch(() => null),
      ]);
      const cc = geo && geo.countryCode;
      let country = null, rate = null;
      const f = cc && COUNTRY_FACTS[cc];
      if (f) {
        const [cur, name, sym, langs, side, idd] = f.split('|');
        country = { cur, name, sym, langs, side, idd };
        if (cur !== 'USD') { const fx = await fetch('https://open.er-api.com/v6/latest/USD').then(r => r.json()).catch(() => null); rate = fx && fx.rates && fx.rates[cur] ? { cur, v: fx.rates[cur], at: fx.time_last_update_utc } : null; }
      }
      return { geo, wx, country, rate, cc };
    })());
    const { wx, country, rate, cc } = info;
    const rows = [];
    if (wx && wx.current) {
      const off = wx.utc_offset_seconds / 3600; const mine = -new Date().getTimezoneOffset() / 60; const d = off - mine;
      rows.push(['🌡️ Weather now', `${Math.round(wx.current.temperature_2m)}°F${wx.daily ? ` (today ${Math.round(wx.daily.temperature_2m_min[0])}–${Math.round(wx.daily.temperature_2m_max[0])}°F)` : ''}`]);
      rows.push(['🕒 Local time', `${new Date(Date.now() + d * 3600e3).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })} (${d === 0 ? 'same as you' : (d > 0 ? '+' : '') + d + ' h from you'})`]);
    }
    if (country) {
      rows.push(['💵 Money', `${esc(country.name)} (${esc(country.sym)})${rate ? ` · $1 ≈ ${rate.v < 10 ? rate.v.toFixed(2) : Math.round(rate.v).toLocaleString()} ${esc(country.cur)}` : country.cur === 'USD' ? ' · same as home' : ''}`]);
      rows.push(['🗣️ Language', esc(country.langs)]);
      rows.push(['🚗 Driving', `On the ${esc(country.side)}`]);
      rows.push(['📞 Calling code', esc(country.idd)]);
    }
    const abroad = cc && cc !== 'US' && cc !== 'PR' && cc !== 'VI';
    el.innerHTML = `<div class="box"><h3>Good to know</h3>${rows.length ? rows.map(([k, v]) => `<div class="item"><div style="width:130px;flex:none;font-weight:600">${k}</div><div class="grow">${v}</div></div>`).join('') : '<p class="note" style="margin:0">Couldn’t load local info right now.</p>'}
      ${abroad ? `<p style="margin:10px 0 0;font-size:14px">🛂 US passport: check entry rules and the safety level on <a href="https://travel.state.gov/content/travel/en/traveladvisories/traveladvisories.html" target="_blank" rel="noopener">travel.state.gov ↗</a>. Kids need their own passports.</p>` : ''}
      <p class="note" style="margin:6px 0 0">From Open-Meteo and open.er-api.com${rate ? ' (rate from ' + esc(String(rate.at).slice(5, 16)) + ')' : ''}.</p></div>`;
  } catch (e) { el.innerHTML = '<div class="box"><h3>Good to know</h3><p class="note" style="margin:0">Couldn’t load local info right now.</p></div>'; }
}
