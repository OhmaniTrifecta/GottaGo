// GET  /api/data  (header x-pass)          -> { places, trips, meta, watch }
// POST /api/data  { pass, ops:[{c,id,data|null}] }
const { storage, passOk, reqPass, readBody, configured, COLS } = require('./_store');

const validId = id => typeof id === 'string' && id.length > 0 && id.length <= 120 && /^[\w.-]+$/.test(id);

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!configured()) { res.status(503).json({ error: 'Storage is not set up yet.' }); return; }
  try {
    if (req.method === 'GET') {
      if (!passOk(reqPass(req))) { res.status(401).json({ error: 'Wrong passcode.' }); return; }
      res.status(200).json(await storage.readAll());
      return;
    }
    if (req.method === 'POST') {
      const body = await readBody(req);
      if (!passOk(body.pass)) { res.status(401).json({ error: 'Wrong passcode.' }); return; }
      const ops = Array.isArray(body.ops) ? body.ops : [];
      if (!ops.length || ops.length > 300) { res.status(400).json({ error: 'Bad request.' }); return; }
      for (const o of ops) {
        if (!o || !COLS.includes(o.c) || !validId(o.id)) { res.status(400).json({ error: 'Bad request.' }); return; }
        if (o.data !== null && (typeof o.data !== 'object' || JSON.stringify(o.data).length > 200000)) { res.status(400).json({ error: 'Bad request.' }); return; }
      }
      await storage.applyOps(ops);
      res.status(200).json({ ok: true });
      return;
    }
    res.setHeader('Allow', 'GET, POST');
    res.status(405).json({ error: 'Method not allowed.' });
  } catch (e) {
    res.status(500).json({ error: 'Could not reach storage.' });
  }
};
