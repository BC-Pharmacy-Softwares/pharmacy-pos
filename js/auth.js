/* ============================================================
   auth.js — Staff authentication, session management, auto-lock
   ============================================================ */

const Auth = (() => {
  const AUTO_LOCK_MS    = 5 * 60 * 1000; // 5 minutes
  const MAX_FAILURES    = 5;
  const LOCKOUT_MS      = 30 * 1000;     // 30-second lockout after 5 bad PINs
  let _currentStaff     = null;
  let _lockTimer        = null;
  let _onLock           = null;
  let _failedAttempts   = 0;
  let _lockedUntil      = 0;

  function setLockCallback(fn) { _onLock = fn; }

  function _resetTimer() {
    clearTimeout(_lockTimer);
    _lockTimer = setTimeout(() => {
      if (_currentStaff) {
        DB.logEvent(_currentStaff.name, 'LOGOUT', 'Auto-lock after inactivity');
        // Give the active POS screen a chance to hold its cart before navigating away
        if (typeof window !== 'undefined' && window._posHoldCart) {
          try { window._posHoldCart(); } catch(_) {}
        }
        _currentStaff = null;
        if (_onLock) _onLock();
      }
    }, AUTO_LOCK_MS);
  }

  /* Reset inactivity timer on any user action */
  function touch() { if (_currentStaff) _resetTimer(); }

  /* Returns null on success, or an error string on failure / lockout */
  async function login(pin) {
    const now = Date.now();
    if (now < _lockedUntil) {
      const secsLeft = Math.ceil((_lockedUntil - now) / 1000);
      return { error: `Too many failed attempts. Try again in ${secsLeft}s.` };
    }

    const allStaff = DB.getStaffByPin();
    for (const s of allStaff) {
      const match = await bcrypt.compare(pin, s.pin);
      if (match && s.active) {
        _failedAttempts = 0;
        _currentStaff   = s;
        _resetTimer();
        DB.logEvent(s.name, 'LOGIN', `Staff login: ${s.name}`);
        return { staff: s };
      }
    }

    _failedAttempts++;
    if (_failedAttempts >= MAX_FAILURES) {
      _lockedUntil    = Date.now() + LOCKOUT_MS;
      _failedAttempts = 0;
      DB.logEvent(null, 'LOGIN_LOCKOUT', `PIN lockout after ${MAX_FAILURES} failed attempts`);
      return { error: `Too many failed attempts. Locked for 30 seconds.` };
    }

    DB.logEvent(null, 'LOGIN_FAIL', `Failed PIN attempt (${_failedAttempts}/${MAX_FAILURES})`);
    return { staff: null };
  }

  function logout() {
    if (_currentStaff) DB.logEvent(_currentStaff.name, 'LOGOUT', 'Manual logout');
    _currentStaff = null;
    controlledLock();                 // never carry a narcotic unlock past a logout
    clearTimeout(_lockTimer);
  }

  /* ── Controlled-drug access ───────────────────────────────────────────────
     Who may open the narcotic count book: an Admin, or a pharmacist.

     There is NO PHARMACIST role in this app — the roles are ADMIN / MANAGER /
     CASHIER (see roleLabel) — so a pharmacist is identified the way the rest
     of the app identifies one: by having a License # on their staff record,
     the same rule the checklist "Sign as" list uses. 1.4.7 is the warning
     here: code that tested for a PHARMACIST role silently matched nobody.

     A Manager without a licence therefore cannot open it, and a Cashier who
     IS a licensed pharmacist can. The staff row is re-read from the database
     rather than taken from the login snapshot, so a License # added a minute
     ago takes effect without signing out.

     The PIN unlock lives here, not in a screen, so that both the Settings
     page and the register itself ask the same question and a logout clears
     it. */
  function staffRow(s) {
    const who = s || _currentStaff;
    if (!who) return null;
    const id = who.staff_id != null ? who.staff_id : who.id;
    try { return (id != null && DB.getStaff) ? (DB.getStaff(id) || who) : who; }
    catch (_) { return who; }
  }

  function isPharmacist() {
    const s = staffRow();
    return !!s && String(s.license_number || '').trim() !== '';
  }

  function isPharmacistOrAdmin() {
    const s = staffRow();
    if (!s) return false;
    return String(s.role || '').toUpperCase() === 'ADMIN' || isPharmacist();
  }

  let _controlledUntil = 0;
  let _controlledWho   = null;
  const CONTROLLED_UNLOCK_MS = 10 * 60 * 1000;

  function controlledUnlock() {
    const s = staffRow();
    if (!s) return false;
    _controlledUntil = Date.now() + CONTROLLED_UNLOCK_MS;
    _controlledWho   = s.staff_id != null ? s.staff_id : s.id;
    return true;
  }

  function controlledLock() { _controlledUntil = 0; _controlledWho = null; }

  function controlledUnlocked() {
    const s = staffRow();
    if (!s) return false;
    const id = s.staff_id != null ? s.staff_id : s.id;
    if (_controlledWho !== null && id !== _controlledWho) return false;   // not your unlock
    return Date.now() < _controlledUntil;
  }

  function current() { return _currentStaff; }
  function isLoggedIn() { return _currentStaff !== null; }

  /* ADMIN = super-admin tier (API creds, staff mgmt, backup) */
  function isAdmin() { return _currentStaff?.role === 'ADMIN'; }

  /* MANAGER = mid tier — all settings except the 3 protected ones.
     isManager() returns true for both MANAGER and ADMIN (higher includes lower). */
  function isManager() {
    const r = _currentStaff?.role;
    return r === 'MANAGER' || r === 'ADMIN';
  }

  /* Role display label */
  function roleLabel(role) {
    if (role === 'ADMIN')   return 'Admin';
    if (role === 'MANAGER') return 'Manager';
    return 'Cashier';
  }

  async function hashPin(pin) {
    return bcrypt.hash(pin, 10);
  }

  /* Verify a PIN against a specific staff member WITHOUT changing the current
     session — used for sign-off counter-signatures on a shared terminal. */
  async function verifyPin(staffId, pin) {
    if (!pin) return false;
    const s = DB.getStaff(staffId);
    if (!s || !s.active) return false;
    try { return await bcrypt.compare(pin, s.pin); }
    catch { return false; }
  }

  async function createInitialAdmin(name, pin) {
    const hashed = await hashPin(pin);
    return DB.createStaff(name, hashed, 'ADMIN');
  }

  return { setLockCallback, touch, login, logout, current, isLoggedIn, isAdmin, isManager, roleLabel, hashPin, verifyPin, createInitialAdmin,
           isPharmacist, isPharmacistOrAdmin, controlledUnlock, controlledLock, controlledUnlocked };
})();
