// POST /api/auth { pass } -> 200 if it matches ADMIN_PASSCODE
const { passOk, readBody, configured } = require('./_store');
module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!configured()) { res.status(503).json({ error: 'Storage is not set up yet.' }); return; }
  if (req.method !== 'POST') { res.status(405).json({ error: 'Method not allowed.' }); return; }
  const body = await readBody(req);
  if (passOk(body.pass)) res.status(200).json({ ok: true });
  else res.status(401).json({ error: 'Wrong passcode.' });
};
