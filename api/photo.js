// Private trip photos.
// POST   /api/photo  { pass, id, data: "<base64 JPEG>" }  -> { ok }
// GET    /api/photo?id=ID   (header x-pass)              -> the JPEG
// DELETE /api/photo?id=ID   (header x-pass)
const { passOk, reqPass, readBody, configured, fileGet, filePut, fileDel } = require('./_store');
const validId = id => typeof id === 'string' && /^[\w-]{6,80}$/.test(id);

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!configured()) { res.status(503).json({ error: 'Storage is not set up yet.' }); return; }
  try {
    if (req.method === 'POST') {
      const body = await readBody(req, 4.2e6);
      if (!passOk(body.pass)) { res.status(401).json({ error: 'Wrong passcode.' }); return; }
      if (!validId(body.id) || typeof body.data !== 'string') { res.status(400).json({ error: 'Bad request.' }); return; }
      const buf = Buffer.from(body.data, 'base64');
      if (buf.length < 100 || buf.length > 3e6 || buf[0] !== 0xff || buf[1] !== 0xd8) { res.status(400).json({ error: 'Photo must be a JPEG under 3 MB.' }); return; }
      await filePut('gg/photos/' + body.id + '.jpg', buf, 'image/jpeg');
      res.status(200).json({ ok: true });
      return;
    }
    const id = String((req.query && req.query.id) || new URL(req.url, 'http://x').searchParams.get('id') || '');
    if (!passOk(reqPass(req))) { res.status(401).json({ error: 'Wrong passcode.' }); return; }
    if (!validId(id)) { res.status(400).json({ error: 'Bad request.' }); return; }
    if (req.method === 'GET') {
      const buf = await fileGet('gg/photos/' + id + '.jpg');
      if (!buf) { res.status(404).end(); return; }
      res.setHeader('Content-Type', 'image/jpeg');
      res.setHeader('Cache-Control', 'private, max-age=86400');
      res.status(200).end(buf);
      return;
    }
    if (req.method === 'DELETE') { await fileDel('gg/photos/' + id + '.jpg'); res.status(200).json({ ok: true }); return; }
    res.status(405).json({ error: 'Method not allowed.' });
  } catch (e) {
    res.status(500).json({ error: 'Could not reach storage.' });
  }
};
