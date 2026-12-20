// GET /api/prices?origin=MCO&destination=LIS&depart=2027-04-10&return=2027-04-18   (header x-pass)
// -> { at, results:[{price, airline, depart, ret, transfers, found, link}] }   503 when no TRAVELPAYOUTS_TOKEN.
const { passOk, reqPass, configured } = require('./_store');
const { cheapestFares, faresConfigured } = require('./_fares');
module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!faresConfigured()) { res.status(503).json({ error: 'Fare snapshots are not set up.' }); return; }
  if (configured() && !passOk(reqPass(req))) { res.status(401).json({ error: 'Wrong passcode.' }); return; }
  const q = req.query || Object.fromEntries(new URL(req.url, 'http://x').searchParams);
  const r = await cheapestFares({ origin: q.origin, destination: q.destination, depart: q.depart, ret: q.return });
  if (!r) { res.status(400).json({ error: 'Bad request.' }); return; }
  res.status(200).json(r);
};
