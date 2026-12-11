/* The address check behind the Google product feed — the CHECK-URL block in
   electron-app/main.js.
   Run:  node tests/google-url-check.test.js

   Why this exists. Until 2.1.67 the product feed published a photo address
   and a product page address for every row without ever loading either, and
   on 2026-12-11 Merchant Center refused six products for a photo that would
   not load and eight for a page that would not. This block is what looks
   first, so what it must get right is:
     • It REFUSES the pharmacy's own network. The addresses come out of a
       settings box, so this channel must never become a way to reach WinRx,
       the Clover bridge or anything else on the LAN from a feed template.
     • A host that will not answer HEAD is retried with GET. Reporting a
       working photo as broken would drop a product that was perfectly fine,
       which is the opposite of the fault being fixed.
     • It never reads a body, and it always gives up — an unreachable host
       must not hang the nightly feed build.

   The guard is tested against real addresses. The HTTP half is tested against
   a REAL http server over the REAL fetch — only the address is swapped in, so
   the guard does not refuse 127.0.0.1 — plus a fake fetch for the cases a
   real server cannot stage on demand. */

const fs   = require('fs');
const http = require('http');
const path = require('path');
const ROOT = path.join(__dirname, '..');

let passed = 0, failed = 0;
const check = (name, cond) => {
  if (cond) { passed++; console.log(`  ok   ${name}`); }
  else { failed++; console.log(`  FAIL ${name}`); }
};
const eq = (name, actual, expected) => {
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a === e) { passed++; console.log(`  ok   ${name}`); }
  else { failed++; console.log(`  FAIL ${name}\n         expected ${e}\n         actual   ${a}`); }
};

const mainSrc = fs.readFileSync(path.join(ROOT, 'electron-app', 'main.js'), 'utf8');

/* isPrivateIPv4 lives in the terminal block and is SHARED, deliberately: a
   second copy of "what counts as the local network" is how the two would
   drift apart. Lifting both proves this block calls that one. */
const priv  = mainSrc.slice(mainSrc.indexOf('/* Terminals live on the'), mainSrc.indexOf('/* Never let a card number'));
const block = mainSrc.slice(mainSrc.indexOf('/* CHECK-URL-BEGIN'), mainSrc.indexOf('/* CHECK-URL-END */'));
const U = new Function(priv + block +
  '; return { urlCheckRefusal, checkOneUrl, checkUrlList, isPrivateIPv4, URL_CHECK_MAX, URL_CHECK_CONCURRENCY };')();

const server = (handler) => new Promise((resolve) => {
  const s = http.createServer(handler);
  s.listen(0, '127.0.0.1', () => resolve({ s, port: s.address().port }));
});

(async () => {

/* ═══ 1. the guard ════════════════════════════════════════════════════════ */
console.log('\n1. the local network is refused, whatever is typed in the box');

eq('an ordinary https address passes', U.urlCheckRefusal('https://www.pill4.me/a.jpg'), '');
eq('plain http passes too',            U.urlCheckRefusal('http://example.com/a.jpg'),   '');

for (const bad of ['http://127.0.0.1/a.jpg', 'https://10.0.0.5/a.jpg', 'http://192.168.1.9/x',
                   'https://172.16.4.4/x', 'http://169.254.1.1/x', 'http://localhost:3001/x',
                   'http://pos.localhost/x', 'http://[::1]/x', 'http://[fe80::1]/x']) {
  eq(`refused: ${bad}`, U.urlCheckRefusal(bad), 'a local address');
}
eq('a public address that merely looks local is not refused',
  U.urlCheckRefusal('https://192.168.1.9.example.com/a.jpg'), '');
eq('172.32 is public and is NOT refused (the range stops at 31)',
  U.urlCheckRefusal('https://172.32.0.1/a.jpg'), '');

eq('file: refused',            U.urlCheckRefusal('file:///etc/passwd'),        'not an http address');
eq('data: refused',            U.urlCheckRefusal('data:image/png;base64,AA'),  'not an http address');
eq('an address with a sign-in refused',
  U.urlCheckRefusal('https://user:pw@example.com/a.jpg'), 'the address carries a sign-in');
eq('nonsense refused',         U.urlCheckRefusal('not a url'),                 'not a web address');
eq('blank refused',            U.urlCheckRefusal(''),                          'not a web address');
check('the guard uses the shared local-network rule rather than a copy of it',
  /isPrivateIPv4\(host\)/.test(block) && !/172\s*&&/.test(block));

/* ═══ 2. what the server answers ══════════════════════════════════════════ */
console.log('\n2. a real server over the real fetch');

const seen = [];
const { s, port } = await server((req, res) => {
  seen.push(`${req.method} ${req.url}`);
  if (req.url === '/good.jpg')   { res.writeHead(200, { 'Content-Type': 'image/jpeg' }); res.end('xx'); return; }
  if (req.url === '/gone.jpg')   { res.writeHead(404); res.end('no'); return; }
  if (req.url === '/nohead.jpg') {
    if (req.method === 'HEAD') { res.writeHead(405); res.end(); return; }
    res.writeHead(200); res.end('xx'); return;
  }
  if (req.url === '/hang.jpg')   { return; }           // never answers
  res.writeHead(500); res.end();
});
/* The real fetch, the real server, the real HEAD/GET — only the address is
   swapped past the guard, which would (rightly) refuse 127.0.0.1. */
const local = (url, opts) => fetch(`http://127.0.0.1:${port}${new URL(url).pathname}`, opts);

let r = await U.checkOneUrl('https://host.example/good.jpg', local);
check('a 200 is ok', r.ok === true && r.status === 200);
check('and it asked with HEAD, so no picture was downloaded', seen.includes('HEAD /good.jpg'));
check('the body was never fetched', !seen.includes('GET /good.jpg'));

r = await U.checkOneUrl('https://host.example/gone.jpg', local);
check('a 404 is not ok', r.ok === false && r.status === 404);
eq('and it says what the server answered', r.reason, 'the server answered 404');

r = await U.checkOneUrl('https://host.example/nohead.jpg', local);
check('a host that refuses HEAD is retried with GET and passes', r.ok === true && r.status === 200);
check('both methods really were tried',
  seen.includes('HEAD /nohead.jpg') && seen.includes('GET /nohead.jpg'));

const began = Date.now();
r = await U.checkOneUrl('https://host.example/hang.jpg', local);
check('a host that never answers gives up rather than hanging the build', r.ok === false);
check('and it gives up inside the 8-second limit', Date.now() - began < 9500);
s.close();

/* ═══ 3. the cases a real server cannot stage on demand ═══════════════════ */
console.log('\n3. a refused connection, and the shape of a batch');

const dead = () => Promise.reject(Object.assign(new Error('nope'), { name: 'TypeError' }));
r = await U.checkOneUrl('https://host.example/a.jpg', dead);
check('a host that cannot be reached is not ok', r.ok === false && r.status === 0);
eq('and it says so in words a pharmacist can act on', r.reason, 'could not be reached');

const okFetch = () => Promise.resolve({ ok: true, status: 200, body: null });
let asked = [];
const counting = (url) => { asked.push(url); return okFetch(); };

let out = await U.checkUrlList(['https://a.test/1', 'https://a.test/1', 'https://a.test/2'], counting);
eq('the same address is asked once, not once per product', asked.length, 2);
eq('and one verdict comes back per distinct address', out.length, 2);
check('every verdict names its own address',
  out.every(v => typeof v.url === 'string' && 'ok' in v));

asked = [];
out = await U.checkUrlList(['https://a.test/1', '', null, '  ', 'https://a.test/2'], counting);
eq('blanks are dropped rather than reported as broken', out.length, 2);

out = await U.checkUrlList('not a list', counting);
eq('junk in place of a list answers nothing instead of throwing', out.length, 0);

asked = [];
await U.checkUrlList(Array.from({ length: U.URL_CHECK_MAX + 50 }, (_, i) => `https://a.test/${i}`), counting);
eq('a runaway list is capped', asked.length, U.URL_CHECK_MAX);

/* The nightly build must not open one connection per product at a website
   that may be a small shared host. */
let live = 0, peak = 0;
const slow = () => { live++; peak = Math.max(peak, live);
  return new Promise(res => setTimeout(() => { live--; res({ ok: true, status: 200, body: null }); }, 15)); };
await U.checkUrlList(Array.from({ length: 40 }, (_, i) => `https://a.test/${i}`), slow);
check(`never more than ${U.URL_CHECK_CONCURRENCY} connections at once (peak ${peak})`,
  peak <= U.URL_CHECK_CONCURRENCY);

/* ═══ 4. wiring ═══════════════════════════════════════════════════════════ */
console.log('\n4. wiring');

check('the handler is registered in main.js',
  /ipcMain\.handle\('check-urls'/.test(mainSrc));
check('it passes the real fetch to the shared checker, keeping no second copy',
  /checkUrlList\(urls, fetch\)/.test(mainSrc));
check('a thrown check is reported, never swallowed into a green result',
  /check-urls'[\s\S]{0,320}catch \(e\) \{ return \{ ok: false, error: e\.message \}/.test(mainSrc));
check('preload exposes it',
  /checkUrls: \(urls\) => ipcRenderer\.invoke\('check-urls', urls\)/
    .test(fs.readFileSync(path.join(ROOT, 'electron-app', 'preload.js'), 'utf8')));

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
})();
