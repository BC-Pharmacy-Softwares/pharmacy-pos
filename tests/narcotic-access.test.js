/* Who may open the narcotic count book, and the PIN that gates it.
   Run:  node tests/narcotic-access.test.js

   Asked for: "Keep narcotic counting in settings and need a pin to enter,
   only Admin and Pharmacist can enter."

   The trap, and the reason this file exists: **there is no PHARMACIST role in
   this app.** The roles are ADMIN / MANAGER / CASHIER (Auth.roleLabel), and
   1.4.7 records what happens when code assumes otherwise — the checklist
   "Sign as" list silently matched nobody. A pharmacist is identified the way
   the rest of the app identifies one: by having a License # on their staff
   record. So a test that only checks role names would pass while locking
   every pharmacist out.

   The rule is lifted out of auth.js and run against a fake DB. */

const fs   = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');

let passed = 0, failed = 0;
const check = (name, cond) => {
  if (cond) { passed++; console.log(`  ok   ${name}`); }
  else { failed++; console.log(`  FAIL ${name}`); }
};

const authSrc     = fs.readFileSync(path.join(ROOT, 'js/auth.js'), 'utf8');
const settingsSrc = fs.readFileSync(path.join(ROOT, 'js/screens/settings.js'), 'utf8');
const narcSrc     = fs.readFileSync(path.join(ROOT, 'js/screens/narcotics.js'), 'utf8');

/* ── The real rule, lifted out of auth.js ───────────────────────────────── */
const block = authSrc.slice(authSrc.indexOf('  function staffRow(s) {'),
                            authSrc.indexOf('  return { setLockCallback'));
check('the access block was found in auth.js', block.length > 600);

function load(staffRows) {
  const DB = { getStaff: (id) => staffRows.find(r => r.staff_id === id) || null, logEvent() {} };
  let _currentStaff = null;
  const api = new Function('DB', 'getCurrent',
    'let _currentStaff = null;' +
    block.replace('const who = s || _currentStaff;', 'const who = s || getCurrent();') +
    '\nreturn { isPharmacist, isPharmacistOrAdmin, controlledUnlock, controlledLock, controlledUnlocked,' +
    '         CONTROLLED_UNLOCK_MS };'
  )(DB, () => _currentStaff);
  api.signIn = (row) => { _currentStaff = row; };
  return api;
}

const ADMIN    = { staff_id: 1, name: 'Ada',   role: 'ADMIN',    license_number: '' };
const RPH_CASH = { staff_id: 2, name: 'Raj',   role: 'CASHIER',  license_number: '12345' };
const MANAGER  = { staff_id: 3, name: 'Mo',    role: 'MANAGER',  license_number: '' };
const CASHIER  = { staff_id: 4, name: 'Cass',  role: 'CASHIER',  license_number: '' };
const RPH_BLANK= { staff_id: 5, name: 'Pat',   role: 'MANAGER',  license_number: '   ' };
const ALL = [ADMIN, RPH_CASH, MANAGER, CASHIER, RPH_BLANK];

(async () => {
  console.log('\nwho may enter');
  {
    const a = load(ALL);
    a.signIn(ADMIN);    check('an Admin may, with no licence',          a.isPharmacistOrAdmin() === true);
    a.signIn(RPH_CASH); check('a licensed pharmacist may, even as a Cashier', a.isPharmacistOrAdmin() === true);
    a.signIn(MANAGER);  check('a Manager with no licence may NOT',      a.isPharmacistOrAdmin() === false);
    a.signIn(CASHIER);  check('a plain Cashier may not',                a.isPharmacistOrAdmin() === false);
    a.signIn(RPH_BLANK);check('a whitespace-only licence is not a licence', a.isPharmacistOrAdmin() === false);
    a.signIn(null);     check('nobody signed in may not',               a.isPharmacistOrAdmin() === false);
    a.signIn(RPH_CASH); check('isPharmacist is about the licence, not the role', a.isPharmacist() === true);
    a.signIn(ADMIN);    check('an Admin is not thereby a pharmacist',   a.isPharmacist() === false);
  }

  console.log('\nthe licence is read live, not from the login snapshot');
  {
    const rows = JSON.parse(JSON.stringify(ALL));
    const a = load(rows);
    const stale = { staff_id: 3, name: 'Mo', role: 'MANAGER', license_number: '' };
    a.signIn(stale);
    check('locked out before the licence is added', a.isPharmacistOrAdmin() === false);
    rows.find(r => r.staff_id === 3).license_number = '99887';   // Admin adds it in Settings → Staff
    check('in as soon as an Admin adds their License #, without signing out',
      a.isPharmacistOrAdmin() === true);
  }

  console.log('\nthe PIN unlock');
  {
    const a = load(ALL);
    a.signIn(ADMIN);
    check('locked until the PIN is entered', a.controlledUnlocked() === false);
    a.controlledUnlock();
    check('unlocked after it is', a.controlledUnlocked() === true);
    a.controlledLock();
    check('and lockable again', a.controlledUnlocked() === false);

    a.controlledUnlock();
    a.signIn(RPH_CASH);
    check('another person does not inherit that unlock', a.controlledUnlocked() === false);
    a.signIn(ADMIN);
    check('the person who unlocked it still has it', a.controlledUnlocked() === true);

    a.signIn(null);
    check('nobody signed in is never unlocked', a.controlledUnlocked() === false);
  }

  console.log('\nwiring');
  check('logout clears the unlock', /_currentStaff = null;\s*\n\s*controlledLock\(\);/.test(authSrc));
  check('the rule is exported for both screens',
    /isPharmacist, isPharmacistOrAdmin, controlledUnlock, controlledLock, controlledUnlocked/.test(authSrc));

  // Settings is where it lives, and where the PIN is asked.
  check('the narcotic page is marked controlled in the nav',
    /\{ id: 'narcotics', label: 'Narcotic Inventory', controlled: true,/.test(settingsSrc));
  check('a controlled page refuses anyone who is not Admin or pharmacist',
    /found\.page\.controlled[\s\S]{0,400}_mayOpenControlled\(\)[\s\S]{0,600}Admin or Pharmacist Only/.test(settingsSrc));
  check('and asks for a PIN before rendering it',
    /_controlledUnlocked\(\)[\s\S]{0,500}Enter your PIN[\s\S]{0,400}nx-unlock/.test(settingsSrc));
  check('the PIN is checked against the signed-in person, not a name typed in',
    /Auth\.verifyPin\(parseInt\(id, 10\), pin\)/.test(settingsSrc));
  check('a wrong PIN does not unlock',
    /if \(!ok\)[\s\S]{0,260}return;/.test(settingsSrc));
  check('both a failed and a successful entry are logged',
    /NARCOTIC_ACCESS', 'Failed PIN/.test(settingsSrc) && /NARCOTIC_ACCESS', 'Opened/.test(settingsSrc));
  const gate = settingsSrc.slice(settingsSrc.indexOf("if (found.page.controlled)"),
                                 settingsSrc.indexOf('  _renderTab(tab)'));
  check('the gating code was found', gate.length > 800);
  check('Settings does not keep its own copy of the rule',
    !/license_number/.test(gate) && /Auth\.isPharmacistOrAdmin\(\)/.test(gate));
  check('nor its own unlock clock', !/Date\.now\(\) [<>]/.test(gate));
  check('the Open-the-register button is gated too, not just the page',
    /nx-open[\s\S]{0,320}_mayOpenControlled\(\)[\s\S]{0,260}navigate\('narcotics'\)/.test(settingsSrc));

  // And the register screen cannot be walked into directly.
  check('the register screen checks for itself',
    /Auth\.isPharmacistOrAdmin\(\) && Auth\.controlledUnlocked\(\)/.test(narcSrc));
  check('it renders a locked page rather than the book',
    /Locked[\s\S]{0,400}Settings &rarr; Narcotic Inventory/.test(narcSrc));
  check('its Back button uses the real callback property',
    /this\._onNavigate && this\._onNavigate\('pos'\)/.test(narcSrc) && !/this\.onNavigate\b/.test(narcSrc));
  check('counting still lives in Settings — the nav entry is still there',
    /case 'narcotics':\s*this\._renderNarcotics\(content\);/.test(settingsSrc));

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
