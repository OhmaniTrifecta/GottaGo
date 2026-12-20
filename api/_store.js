// GottaGo storage, modeled on Shelfie's: Vercel Blob (BLOB_READ_WRITE_TOKEN), one private JSON file per
// collection, plus private photo files. Every read and write needs the owner passcode (ADMIN_PASSCODE),
// because trip dates say when nobody is home.
// For local testing only: set LOCAL_STORE=/some/folder to keep the same files on disk instead.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const COLS = ['places', 'trips', 'meta', 'watch'];
const BLOB = !!process.env.BLOB_READ_WRITE_TOKEN;
const LOCAL = process.env.LOCAL_STORE || '';
const configured = () => (BLOB || !!LOCAL) && !!process.env.ADMIN_PASSCODE;

/* ---------- raw file access (Blob or local folder) ---------- */
let blobAccess = process.env.BLOB_ACCESS || 'private';
async function fileGet(name) {
  if (LOCAL) { try { return fs.readFileSync(path.join(LOCAL, name)); } catch (e) { return null; } }
  const { get } = require('@vercel/blob');
  let r;
  try { r = await get(name, { access: blobAccess, useCache: false }); }
  catch (e) {
    if (blobAccess === 'private') { blobAccess = 'public'; try { r = await get(name, { access: blobAccess, useCache: false }); } catch (e2) { return null; } }
    else return null;
  }
  if (!r || r.statusCode !== 200) return null;
  return Buffer.from(await new Response(r.stream).arrayBuffer());
}
async function filePut(name, buf, contentType) {
  if (LOCAL) { const p = path.join(LOCAL, name); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, buf); return; }
  const { put } = require('@vercel/blob');
  const opts = a => ({ access: a, addRandomSuffix: false, allowOverwrite: true, contentType, cacheControlMaxAge: 60 });
  try { await put(name, buf, opts(blobAccess)); }
  catch (e) { const other = blobAccess === 'private' ? 'public' : 'private'; await put(name, buf, opts(other)); blobAccess = other; }
}
async function fileDel(name) {
  if (LOCAL) { try { fs.unlinkSync(path.join(LOCAL, name)); } catch (e) {} return; }
  try { const { del, head } = require('@vercel/blob'); const h = await head(name); await del(h.url); } catch (e) {}
}

/* ---------- collections ---------- */
async function readCol(c) { const b = await fileGet('gg/' + c + '.json'); if (!b) return {}; try { return JSON.parse(b.toString('utf8')); } catch (e) { return {}; } }
async function writeCol(c, obj) { await filePut('gg/' + c + '.json', Buffer.from(JSON.stringify(obj)), 'application/json'); }
const storage = {
  async readAll() { const v = await Promise.all(COLS.map(readCol)); const out = {}; COLS.forEach((c, i) => { out[c] = v[i]; }); return out; },
  async applyOps(ops) {
    for (const c of [...new Set(ops.map(o => o.c))]) {
      const cur = await readCol(c);
      for (const o of ops) if (o.c === c) { if (o.data === null) delete cur[o.id]; else cur[o.id] = o.data; }
      await writeCol(c, cur);
    }
  },
};

/* ---------- passcode ---------- */
function passOk(pass) {
  const want = process.env.ADMIN_PASSCODE || '';
  if (!want || typeof pass !== 'string' || !pass) return false;
  const a = crypto.createHash('sha256').update(pass).digest();
  const b = crypto.createHash('sha256').update(want).digest();
  return crypto.timingSafeEqual(a, b);
}
const reqPass = req => String(req.headers['x-pass'] || '');

async function readBody(req, limit = 2e6) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) return req.body;
  const chunks = []; let size = 0;
  for await (const ch of req) { size += ch.length; if (size > limit) throw new Error('too large'); chunks.push(ch); }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch (e) { return {}; }
}

module.exports = { storage, passOk, reqPass, readBody, configured, COLS, fileGet, filePut, fileDel };
