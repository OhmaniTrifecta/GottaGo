// Daily (Vercel Cron): adds a fresh fare snapshot to every flight on the watch list.
// Vercel sends "Authorization: Bearer $CRON_SECRET" when CRON_SECRET is set; otherwise runs at most every 12 hours.
const { storage, configured, fileGet, filePut } = require('./_store');
const { cheapestFares, faresConfigured } = require('./_fares');
module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!configured() || !faresConfigured()) { res.status(200).json({ skipped: 'not set up' }); return; }
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.authorization !== 'Bearer ' + secret) { res.status(401).end(); return; }
  if (!secret) {
    const last = await fileGet('gg/cron-last.txt');
    if (last && Date.now() - +last.toString() < 12 * 3600e3) { res.status(200).json({ skipped: 'ran recently' }); return; }
    await filePut('gg/cron-last.txt', Buffer.from(String(Date.now())), 'text/plain');
  }
  const all = await storage.readAll(); const ops = [];
  for (const w of Object.values(all.watch || {})) {
    if (w.kind !== 'flight' || !w.to || !w.from) continue;
    if (w.start && w.start < new Date().toISOString().slice(0, 10)) continue;
    const r = await cheapestFares({ origin: w.from, destination: w.to, depart: w.start, ret: w.end });
    const best = r && r.results && r.results[0]; if (!best) continue;
    w.prices = (w.prices || []).concat({ p: best.price, at: r.at, src: 'auto', unit: 'pp', airline: best.airline }).slice(-60);
    w.checked = r.at; ops.push({ c: 'watch', id: w.id, data: w });
  }
  if (ops.length) await storage.applyOps(ops);
  res.status(200).json({ updated: ops.length });
};
