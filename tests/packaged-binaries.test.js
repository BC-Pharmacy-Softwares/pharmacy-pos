/* tests/packaged-binaries.test.js — what native code ships inside the installer
 * (2.1.61).
 *
 * Windows Defender has flagged this unsigned installer as
 * Trojan:Win32/Wacatac.B!ml on 2.1.45, 2.1.47 and 2.1.60 — an ML/reputation
 * verdict, so the trigger is never stated. The one thing we can do about the
 * input is not ship executable code we do not run, and know exactly what we
 * do ship. See docs/defender-false-positive.md.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const PKG = JSON.parse(read('electron-app/package.json'));
const MAIN = read('electron-app/main.js');

test('the PuTTY Pageant helper is excluded from the package', () => {
  const files = PKG.build.files;
  assert.ok(files.includes('node_modules/**'),
    'the whole dependency tree is still packaged');
  assert.ok(files.includes('!node_modules/ssh2/util/**'),
    'except ssh2/util — a 50 KB Win32 console executable that brokers credentials ' +
    'with PuTTY’s Pageant SSH agent, plus its C source and its build script');

  /* The exclusion has to come after the glob that pulls it in, or it does
     nothing at all. */
  assert.ok(files.indexOf('!node_modules/ssh2/util/**') > files.indexOf('node_modules/**'),
    'an exclusion listed before its glob is silently ignored by electron-builder');
});

test('nothing in the app can reach it, which is why dropping it is safe', () => {
  /* ssh2 only spawns pagent.exe when a PageantAgent is constructed, i.e. for
     `agent` authentication. The one SFTP connection this app makes is
     password-authenticated, so that path is never taken. */
  const start = MAIN.indexOf('client.connect({');
  assert.ok(start > 0, 'the SFTP connect moved');
  const block = MAIN.slice(start, MAIN.indexOf('});', start));
  assert.ok(/password: saved\.password/.test(block), 'it authenticates with a password');
  assert.ok(!/\bagent\s*:/.test(block), 'never with an SSH agent');
  assert.ok(!/privateKey/.test(block), 'and never with a key file');

  assert.ok(!/pagent/i.test(MAIN), 'nothing in main.js names the helper');
});

test('ssh2 is the only dependency that ships a binary at all', () => {
  /* If this ever fails, a new dependency has brought native code into the
     installer. That is not forbidden — but it must be a decision somebody
     made, not something that arrived with an `npm install`, because it is
     exactly the sort of thing the Defender heuristic reacts to. */
  const lock = JSON.parse(read('electron-app/package-lock.json'));
  const names = Object.keys(lock.packages || {})
    .filter(k => k.startsWith('node_modules/'))
    .map(k => k.slice('node_modules/'.length));

  /* Packages known to ship compiled artefacts. Checked against a real
     `npm ci --omit=dev` of this exact lockfile: ssh2 was the only hit. */
  const KNOWN_BINARY_SHIPPERS = ['ssh2'];
  const unexpected = names.filter(n => /^(bufferutil|utf-8-validate|sharp|canvas|sqlite3|better-sqlite3|node-pty|keytar|robotjs|usb|serialport|@serialport)/.test(n));
  assert.deepEqual(unexpected, [],
    'a dependency that compiles or bundles native code was added — ' +
    'check what binary it puts in the installer and whether it is used');
  assert.ok(KNOWN_BINARY_SHIPPERS.every(n => names.includes(n)),
    'ssh2 is still a dependency, so the exclusion above is still needed');
});

test('the Clover bridge, which is bundled whole, stays pure JavaScript', () => {
  /* extraResources copies the repo into resources/app and only excludes the
     ROOT node_modules (`!/node_modules/**`), so clover-local-pay/node_modules
     ships in full. */
  const bridge = JSON.parse(read('clover-local-pay/package.json'));
  assert.deepEqual(Object.keys(bridge.dependencies || {}).sort(),
    ['dotenv', 'express', 'uuid', 'ws'],
    'all four are pure JS — a native addon here would ship unexamined');
});

test('the packaging check LISTS the archive rather than grepping it', () => {
  /* 2.1.61 searched app.asar's raw bytes for the text "pagent" and failed its
     own build: ssh2/lib/agent.js carries that word in six error messages and
     ships whatever happens. Measured on a real Windows pack of this tree, a
     correctly cleaned app.asar still holds 9 raw "pagent" byte matches. The
     file LIST holds none, which is why the check reads that instead. */
  const wf = read('.github/workflows/release.yml');
  const start = wf.indexOf('- name: No unused executable in the package');
  assert.ok(start > 0, 'the packaging check moved');
  const block = wf.slice(start, wf.indexOf('Code signing', start));
  assert.ok(block.length > 200, 'the lifted block is the check');

  assert.ok(/asar@[\d.]+ list/.test(block), 'it lists the archive entries');
  assert.ok(!/Select-String -Path \$asar/.test(block),
    'and never greps the archive bytes — that is what broke 2.1.61');
  assert.ok(/exe\|dll\|node\|bat/.test(block),
    'it looks for executable extensions, not for one known name');
  assert.ok(/throw /.test(block), 'and fails the build rather than only warning');
});

test('the database engine is fetched the same way everywhere, and checked', () => {
  /* lib/sql-wasm.{js,wasm} and lib/bcrypt.min.js are git-ignored, so every
     build path has to fetch them. The release workflow has since 1.4.9;
     BUILD-WINDOWS.bat never did, which is how a local build of 2.1.63
     installed cleanly and then opened on "sql.js not loaded". */
  const wf  = read('.github/workflows/release.yml');
  const bat = read('electron-app/BUILD-WINDOWS.bat');
  const setup = read('setup.bat');

  const urls = (text) => (text.match(/https:\/\/cdnjs\.cloudflare\.com\/ajax\/libs\/[^\s"')]+/g) || [])
    .filter(u => /sql\.js|bcryptjs/.test(u))
    .map(u => u.replace(/["')]+$/, ''));
  const set = (text) => [...new Set(urls(text))].sort();

  const expected = [
    'https://cdnjs.cloudflare.com/ajax/libs/bcryptjs/2.4.3/bcrypt.min.js',
    'https://cdnjs.cloudflare.com/ajax/libs/sql.js/1.10.2/sql-wasm.js',
    'https://cdnjs.cloudflare.com/ajax/libs/sql.js/1.10.2/sql-wasm.wasm',
  ];
  assert.deepEqual(set(wf), expected, 'the release workflow fetches all three, pinned');
  assert.deepEqual(set(bat), expected, 'and so does BUILD-WINDOWS.bat, at the same versions');
  assert.deepEqual(set(setup), expected, 'and setup.bat — three copies that must not drift');

  /* And neither build path may trust that they reached the package. */
  assert.ok(/resources\/app\/lib\/sql-wasm\.wasm/.test(wf) && /throw /.test(wf),
    'the workflow fails the build if the engine is not packaged');
  assert.ok(/resources\\app\\lib\\sql-wasm\.wasm/.test(bat),
    'and BUILD-WINDOWS.bat refuses to call such a build Done');
  assert.ok(/Do not share this build/.test(bat), 'saying plainly not to share it');
});

test('the release reports whether it was signed, and the runbook exists', () => {
  const wf = read('.github/workflows/release.yml');
  assert.ok(/Sign the installer \(Azure Trusted Signing\)/.test(wf));
  assert.ok(/if: env\.AZ_CLIENT != ''/.test(wf),
    'signing is skipped while the credentials are unset, rather than failing the build');
  assert.ok(/Installer is NOT signed/.test(wf),
    'and an unsigned build says so in the log instead of going out quietly');
  assert.ok(fs.existsSync(path.join(ROOT, 'docs/defender-false-positive.md')),
    'the runbook the warning points at is really there');
});
