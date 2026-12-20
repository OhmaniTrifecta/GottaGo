// Cheapest recent fares from the free Travelpayouts / Aviasales Data API (cached searches, 2-7 days old).
// Needs TRAVELPAYOUTS_TOKEN. Prices are per passenger, in USD.
const TOKEN = () => process.env.TRAVELPAYOUTS_TOKEN || '';
const code = s => /^[A-Za-z]{3}$/.test(String(s || '')) ? String(s).toUpperCase() : '';
const day = s => /^\d{4}-\d{2}(-\d{2})?$/.test(String(s || '')) ? String(s) : '';
async function cheapestFares({ origin, destination, depart, ret }) {
  const o = code(origin), d = code(destination); if (!o || !d || !TOKEN()) return null;
  const q = new URLSearchParams({ origin: o, destination: d, currency: 'usd', sorting: 'price', limit: '8', unique: 'false', direct: 'false', token: TOKEN() });
  if (day(depart)) q.set('departure_at', day(depart)); if (day(ret)) { q.set('return_at', day(ret)); q.set('one_way', 'false'); } else if (day(depart)) q.set('one_way', 'true');
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 9000);
  try {
    const r = await fetch('https://api.travelpayouts.com/aviasales/v3/prices_for_dates?' + q, { signal: ctl.signal, headers: { 'Accept-Encoding': 'gzip' } });
    if (!r.ok) return { at: new Date().toISOString(), results: [] };
    const j = await r.json();
    const results = (j.data || []).map(x => ({ price: x.price, airline: x.airline || '', depart: String(x.departure_at || '').slice(0, 10), ret: String(x.return_at || '').slice(0, 10), transfers: x.transfers, found: x.found_at || '', link: x.link ? 'https://www.aviasales.com' + x.link : '' })).filter(x => x.price > 0);
    return { at: new Date().toISOString(), results };
  } catch (e) { return { at: new Date().toISOString(), results: [] }; } finally { clearTimeout(t); }
}
module.exports = { cheapestFares, faresConfigured: () => !!TOKEN() };
