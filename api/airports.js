// GET /api/airports?q=orlando  -> { results:[{code, name, city, country, type, lat, lon}] }
// Free Aviasales/Travelpayouts autocomplete (no token needed), passed through this site.
module.exports = async (req, res) => {
  const q = String((req.query && req.query.q) || new URL(req.url, 'http://x').searchParams.get('q') || '').trim().slice(0, 60);
  if (q.length < 2) { res.status(200).json({ results: [] }); return; }
  const u = 'https://autocomplete.travelpayouts.com/places2?locale=en&types[]=airport&types[]=city&term=' + encodeURIComponent(q);
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 6000);
  try {
    const r = await fetch(u, { signal: ctl.signal });
    const j = r.ok ? await r.json() : [];
    const results = (Array.isArray(j) ? j : []).filter(x => x && /^[A-Z]{3}$/.test(x.code || '')).slice(0, 10).map(x => ({
      code: x.code, type: x.type, name: x.name, city: x.city_name || x.name, country: x.country_name || '',
      lat: x.coordinates && x.coordinates.lat, lon: x.coordinates && x.coordinates.lon,
    }));
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.status(200).json({ results });
  } catch (e) { res.status(200).json({ results: [] }); } finally { clearTimeout(t); }
};
