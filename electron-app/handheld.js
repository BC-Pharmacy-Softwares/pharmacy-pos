const https = require('node:https');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PORT = 38443;
const token = () => crypto.randomBytes(32).toString('hex');

function createHandheld(directory, requestInventory) {
  const configPath = path.join(directory, 'handheld.json');
  let config;
  let server;
  let pairing;
  // Sessions belong to a named POS staff member and expire after an hour.
  const sessions = new Map();
  const digest = value => crypto.createHash('sha256').update(value).digest('hex');

  function save(next) {
    fs.writeFileSync(configPath + '.tmp', JSON.stringify(next), { mode: 0o600 });
    fs.renameSync(configPath + '.tmp', configPath);
    config = next;
  }

  async function load() {
    if (config) return;
    try {
      config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      const cert = await require('selfsigned').generate([{ name: 'commonName', value: 'Pharmacy POS Inventory' }], {
        keySize: 2048, days: 3650, algorithm: 'sha256',
      });
      save({ key: cert.private, cert: cert.cert });
    }
  }

  async function handle(req, res) {
    const reply = (status, body) => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(body));
    };
    const fail = (status, error) => reply(status, { error });
    if (req.method !== 'POST' ||
        !['/pair', '/lookup', '/count', '/product', '/product-save', '/receive-order',
          '/shelf-tags', '/stock-adjust', '/low-stock', '/activity',
          '/add-to-order'].includes(req.url)) {
      return fail(404, 'Unknown inventory operation.');
    }
    try {
      let raw = '';
      const limit = req.url === '/product-save' ? 580000
        : ['/receive-order', '/shelf-tags'].includes(req.url) ? 24576 : 4096;
      for await (const chunk of req) {
        raw += chunk.toString();
        if (raw.length > limit) {
          req.destroy();
          return;
        }
      }
      const body = JSON.parse(raw);
      if (!body || typeof body !== 'object' || Array.isArray(body)) return fail(400, 'Invalid request.');
      if (req.url === '/pair') {
        if (!pairing || pairing.expires < Date.now() || typeof body.code !== 'string' ||
            digest(body.code) !== pairing.code) return fail(403, 'Pairing expired or invalid.');
        const device = token();
        const session = pairing;
        pairing = null;
        sessions.set(digest(device), { staffId: session.staffId, expires: Date.now() + 3600000 });
        return reply(200, { device });
      }
      const auth = req.headers.authorization || '';
      const session = auth.startsWith('Bearer ') && sessions.get(digest(auth.slice(7)));
      if (!session || session.expires < Date.now()) return fail(401, 'Session ended. Pair again at the POS.');
      if (req.url === '/product-save' && body.photo != null) {
        if (typeof body.photo !== 'string' || body.photo.length > 280000 ||
            !/^[A-Za-z0-9+/]+={0,2}$/.test(body.photo)) return fail(400, 'Invalid product photo.');
        const jpeg = Buffer.from(body.photo, 'base64');
        if (jpeg.length < 4 || jpeg[0] !== 255 || jpeg[1] !== 216 ||
            jpeg.at(-2) !== 255 || jpeg.at(-1) !== 217 || jpeg.toString('base64') !== body.photo) {
          return fail(400, 'Product photo must be a JPEG.');
        }
      }
      const result = await requestInventory(req.url.slice(1), body, session.staffId);
      reply(result.status, result.body);
    } catch (error) {
      if (error instanceof SyntaxError) return fail(400, 'Invalid request.');
      fail(503, 'Inventory is unavailable. Retry from the handheld.');
    }
  }

  async function start(address) {
    if (server?.address()?.address === address) return;
    if (server) stop();
    const listener = https.createServer({ key: config.key, cert: config.cert }, handle);
    listener.maxConnections = 24;
    listener.requestTimeout = 10000;
    listener.headersTimeout = 5000;
    await new Promise((resolve, reject) => {
      listener.once('error', reject);
      listener.listen(PORT, address, resolve);
    });
    server = listener;
  }

  function stop() {
    pairing = null;
    sessions.clear();
    server?.close();
    server?.closeAllConnections();
    server = null;
  }

  async function manage(action, options = {}) {
    if (action === 'disable') {
      stop();
    } else if (action === 'pair') {
      const addresses = Object.values(os.networkInterfaces()).flat().filter(item =>
        item.family === 'IPv4' && !item.internal).map(item => item.address);
      if (!addresses.includes(options.address)) throw new Error('Select the Windows PC address on the staff network.');
      await load();
      await start(options.address);
      for (const [key, session] of sessions) {
        if (session.expires < Date.now()) sessions.delete(key);
      }
      const code = token();
      const fingerprint = new crypto.X509Certificate(config.cert).fingerprint256.replace(/:/g, '');
      pairing = { code: digest(code), expires: Date.now() + 120000, staffId: options.staffId };
      const payload = JSON.stringify({ host: options.address, port: PORT, fingerprint, code });
      return { qr: await require('qrcode').toDataURL(payload, { width: 360, margin: 3 }) };
    }
    return { enabled: Boolean(server), addresses: Object.values(os.networkInterfaces()).flat().filter(item =>
      item.family === 'IPv4' && !item.internal).map(item => item.address) };
  }

  return { manage, stop };
}

module.exports = { createHandheld };
