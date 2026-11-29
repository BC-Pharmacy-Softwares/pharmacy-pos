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
  check('the gate returns before the page is rendered',
    gate.indexOf('return;') !== -1 && /return;\s*\n\s*\}\s*\n\s*\}/.test(gate));

  console.log('\nthe register is IN Settings, not on a screen of its own');
  check('counting is still a Settings page',
    /case 'narcotics':\s*this\._renderNarcotics\(content\);/.test(settingsSrc));
  check('the Settings page renders the register into itself',
    /new NarcoticsScreen\(\{[\s\S]{0,200}\}\);[\s\S]{0,160}renderInto\(content\.querySelector\('#nx-open'\)\)/.test(settingsSrc));
  check('the "open a separate screen" button is gone',
    !/id="nx-open">[\s\S]{0,40}Open the Narcotic Register/.test(settingsSrc));
  check('#nx-open still exists, so every Fix → link still lands somewhere',
    /id="nx-open"/.test(settingsSrc));
  check('a failed embed reports instead of leaving the page blank',
    /narcotic register could not be loaded/.test(settingsSrc));
  check('the instance is dropped when Settings goes away',
    /this\._narc && this\._narc\.detach/.test(settingsSrc));

  // The old route must not keep a second, ungated copy of the register.
  check('the standalone route no longer renders the book',
    /render\(params = \{\}\) \{[\s\S]{0,700}navigate\('settings', \{ tab: 'narcotics' \}\)/.test(narcSrc));
  check('and it builds no tab strip or content area of its own',
    !/id="narc-content"[\s\S]{0,200}topbar/.test(narcSrc) &&
    (narcSrc.match(/id="narc-content"/g) || []).length === 1);
  check('renderInto reuses the panels rather than copying them',
    /renderInto\(container, params = \{\}\)[\s\S]{0,900}this\._renderTab\(\)/.test(narcSrc));
  check('no stray Back button handler left behind',
    !/this\.onNavigate\b/.test(narcSrc));

  // Style leak: Reports already shares .settings-nav-item (gotcha 11).
  const css = fs.readFileSync(path.join(ROOT, 'css/style.css'), 'utf8');
  check('the embedded tabs do not reuse the sidebar class',
    !/class="settings-nav-item/.test(narcSrc) && /class="narc-tab/.test(narcSrc));
  check('and those tabs are styled', /\.narc-tab\b/.test(css) && /\.narc-tab\.active/.test(css));
  check('tab clicks are scoped to the embed, not the whole document',
    /this\._el\.querySelectorAll\('\[data-tab\]'\)/.test(narcSrc) &&
    !/document\.querySelectorAll\('\[data-tab\]'\)/.test(narcSrc));

  /* ── 2.1.12: the PIN opened nothing ──────────────────────────────────────
     The unlock handler called this.render(), which BUILDS A NEW SCREEN and
     returns it for the router to insert. Nothing inserted it, so the page was
     rendered into an orphan while the lock screen stayed up — and this._el
     then pointed at the orphan, so the sidebar stopped working too. Leaving
     Settings and coming back was the only way in. */
  console.log('\n── entering the PIN opens the page ──');
  check('the unlock handler re-renders the live page, not a new screen',
    /_askControlledPin\(\)\) this\._openTab\(tab, sel\)/.test(settingsSrc));
  check('and never calls render() from inside the gate',
    !/_askControlledPin\(\)\) this\.render\(/.test(settingsSrc));
  check('the reason is written down where the next person will read it',
    /render\(\) builds a WHOLE NEW screen element/.test(settingsSrc));
  check('the previous register instance is dropped before a re-render',
    /Drop the previous instance first[\s\S]{0,200}this\._narc = new NarcoticsScreen/.test(settingsSrc));

  /* ── Starting the count book over ─────────────────────────────────────── */
  console.log('\n── starting the count book over ──');
  const dbSrc = fs.readFileSync(path.join(ROOT, 'js/db.js'), 'utf8');
  check('there is one reset, and it empties the book wholesale',
    /function narcResetBook\(\{ alsoDrugs = false \} = \{\}\)/.test(dbSrc));
  check('it takes no date range and no single drug — a partial delete would lie',
    !/function narcResetBook\([^)]*from|function narcResetBook\([^)]*ndId/.test(dbSrc));
  check('the ledger goes first, because narcotic_ledger references the register',
    dbSrc.indexOf("DELETE FROM narcotic_ledger") < dbSrc.indexOf("if (alsoDrugs) _db.run('DELETE FROM narcotic_drugs')"));
  check('it runs in a transaction, so a half-cleared book is impossible',
    /_inTransaction\(\(\) => \{[\s\S]{0,260}DELETE FROM narcotic_ledger/.test(dbSrc));
  check('it reports what it deleted rather than claiming success',
    /return \{ entries, drugs: alsoDrugs \? drugs : 0 \}/.test(dbSrc));
  check('and it is exported', /narcResetBook/.test(dbSrc.slice(dbSrc.lastIndexOf('return {'))));
  check('the ledger is still append-only everywhere else: no other DELETE',
    (dbSrc.match(/DELETE FROM narcotic_(ledger|drugs)/g) || []).length === 2);

  check('only an Admin is offered it',
    /!Auth\.isAdmin\(\) \|\| !\(health\.summary\.drugs \|\| drugs\.length\) \? '' :/.test(settingsSrc));
  check('and the handler checks again rather than trusting the markup',
    /const reset = async \(alsoDrugs\) => \{\s*\n?\s*if \(!Auth\.isAdmin\(\)\) return;/.test(settingsSrc));
  check('a mis-click is not enough — the word has to be typed',
    /_confirmNarcReset/.test(settingsSrc) &&
    /value\.trim\(\)\.toUpperCase\(\) !== 'RESET'/.test(settingsSrc));
  check('it says there is no undo', /cannot be undone/i.test(settingsSrc));
  check('it says what to use instead once the book is in real use',
    /void[\s\S]{0,200}count[\s\S]{0,200}register page/i.test(settingsSrc));
  check('both scopes are offered: the book alone, or the register with it',
    /id="nx-reset-book"/.test(settingsSrc) && /id="nx-reset-all"/.test(settingsSrc));
  check('a controlled-drug record being wiped is logged',
    /NARCOTIC_RESET/.test(settingsSrc) && /Audit\.configChange\(`Narcotic count book cleared/.test(settingsSrc));
  check('a failure is reported, not swallowed',
    /Could not clear the count book/.test(settingsSrc));
  check('the page re-reads itself afterwards',
    /this\._openTab\('narcotics'\)/.test(settingsSrc));

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
