/* The pharmaid logo on Settings → About & Updates.
   Run:  node tests/branding.test.js

   Small, but it guards a real failure mode: the logo is a FILE, and the web
   app is shipped by electron-builder's extraResources filter. A new exclusion
   in that filter, a moved file or a changed path would leave a broken image on
   the About page in the installed app — and nothing else in the suite looks at
   packaging. */

const fs   = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');

let passed = 0, failed = 0;
const check = (name, cond) => {
  if (cond) { passed++; console.log(`  ok   ${name}`); }
  else { failed++; console.log(`  FAIL ${name}`); }
};

const LOGO = 'img/pharmaid-logo.png';
const settings = fs.readFileSync(path.join(ROOT, 'js/screens/settings.js'), 'utf8');
const pkg      = JSON.parse(fs.readFileSync(path.join(ROOT, 'electron-app/package.json'), 'utf8'));

console.log('\nthe logo file');
const abs = path.join(ROOT, LOGO);
check('img/pharmaid-logo.png exists', fs.existsSync(abs));
if (fs.existsSync(abs)) {
  const buf = fs.readFileSync(abs);
  check('it is a real PNG', buf.slice(1, 4).toString() === 'PNG');
  // 1.4.21: the mark must keep its transparent corners or it shows a white
  // box on any dark surface. 256 is the frame the ICO carries.
  const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20);
  check('it is 256x256', w === 256 && h === 256);
  check('it has an alpha channel', buf[25] === 6);     // IHDR colour type 6 = RGBA
  check('it is small enough to ship', buf.length < 400 * 1024);
}

console.log('\nthe About page uses it');
check('the page references the logo by that path', settings.includes(LOGO));
check('the image has an id so a load failure can hide it',
  /id="about-pharmaid-logo"/.test(settings));
check('a missing file hides the image instead of showing a broken icon',
  /about-pharmaid-logo[\s\S]{0,400}addEventListener\('error'[\s\S]{0,120}display = 'none'/.test(settings));
check('there is a line about pharmaid, not just a logo',
  /built by\s*\n?\s*pharmaid for Canadian/.test(settings.replace(/\s+/g, ' ')) ||
  /pharmaid for Canadian pharmacies/.test(settings.replace(/\s+/g, ' ')));
check('the link still opens in the real browser, not the POS window',
  /id="about-pharmaid"/.test(settings) &&
  /about-pharmaid'\)[\s\S]{0,300}openExternal/.test(settings));
// Gold is ~1.9:1 on white (1.4.21) — it must never carry text here.
check('no gold text on the light card', !/#F2B23E|#f2b23e/.test(settings));

console.log('\nit actually ships');
const extra  = (pkg.build && pkg.build.extraResources) || [];
const filter = (extra[0] && extra[0].filter) || [];
check('the web app is shipped from the repo root', extra.length > 0 && extra[0].to === 'app');
check('nothing in the build filter excludes img/',
  !filter.some(f => typeof f === 'string' && f.startsWith('!') && /(^!img|^!\*\*\/img)/.test(f)));
check('the catch-all include is still there', filter.includes('**/*'));

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
