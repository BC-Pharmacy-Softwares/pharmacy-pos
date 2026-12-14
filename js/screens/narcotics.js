/* ============================================================
   screens/narcotics.js — Narcotic & controlled drug inventory.

   The count book on screen. Every number here comes from Narcotics.*; this
   file renders and collects input and does not calculate a balance of its own
   (gotcha 12 — two places adding up the same figure is how AR came to show two
   different ones, and a narcotic count that contradicts itself is worse).

   Rendered INSIDE Settings → Narcotic Inventory via `renderInto` (2.1.8).
   Its own tab strip is `.narc-tab`, not
   Reports does. Per gotcha 11 that means NO new styles may be added under
   `.settings-v2` from here, and nothing here may restyle those shared classes.
   ============================================================ */

const NARC_TABS = [
  ['dashboard', '&#128202; On Hand'],
  ['count',     '&#128207; Physical Count'],
  ['movements', '&#128230; Receive &amp; Adjust'],
  ['register',  '&#128220; Drug Register'],
  ['ledger',    '&#128214; Register Page'],
  ['sync',      '&#128260; WinRx Dispenses'],
  ['reconcile', '&#9878;&#65039; Reconciliation'],
];

class NarcoticsScreen {
  constructor({ onNavigate }) {
    this._onNavigate = onNavigate;
    this._el        = null;
    this._tab       = 'dashboard';
    this._ndId      = null;      // drug open on the Register page
    this._from      = _narcMonthStart();
    this._to        = _narcToday();
    /* Blind count is the default and it is deliberate. Showing the book figure
       next to the input invites writing it down instead of counting, and a
       count that only ever matches the book is not a count. The expected number
       and the variance appear the moment the count is saved. */
    this._blind     = true;
    this._deps      = null;
  }

  /* ── Shell ─────────────────────────────────────────────────────────────── */
  /* The register now lives INSIDE Settings → Narcotic Inventory (2.1.8), so
     this route is only a doorway: an old deep link or a stray
     navigate('narcotics') lands on the page that holds it, which is also where
     the PIN is asked. Nothing is rendered here, so there is no second copy of
     the register to drift out of step with the embedded one. */
  render(params = {}) {
    const el = document.createElement('div');
    el.innerHTML = `<div style="padding:48px;text-align:center;color:var(--text-muted);">
        Opening Settings &rarr; Narcotic Inventory…</div>`;
    const go = () => {
      if (window.App && window.App.navigate) window.App.navigate('settings', { tab: 'narcotics' });
      else if (this._onNavigate) this._onNavigate('settings', { tab: 'narcotics' });
    };
    setTimeout(go, 0);
    return el;
  }

  /* Render the register into a container that somebody else owns — the
     Settings content area. No topbar and no Back button: the surrounding page
     already has both. `this._el` is the wrapper, so `_renderTab` and `_go`
     keep working unchanged and every panel method is reused as-is.

     The tab strip is `.narc-tab`, NOT `.settings-nav-item`: those styles are
     written for the full-height sidebar and Reports already shares them
     (gotcha 11), so reusing the class inside the settings content would drag
     sidebar styling in with it. */
  renderInto(container, params = {}) {
    if (params.tab)  this._tab  = params.tab;
    if (params.ndId) this._ndId = params.ndId;

    this._el = document.createElement('div');
    this._el.className = 'narc-embed';
    this._el.innerHTML = `
      <div class="narc-tabs">
        ${NARC_TABS.map(([id, label]) =>
          `<button type="button" class="narc-tab${id === this._tab ? ' active' : ''}" data-tab="${id}">${label}</button>`
        ).join('')}
      </div>
      <div id="narc-content"></div>`;

    this._el.querySelectorAll('[data-tab]').forEach(item => {
      item.addEventListener('click', () => {
        this._tab = item.dataset.tab;
        this._el.querySelectorAll('[data-tab]').forEach(i =>
          i.classList.toggle('active', i.dataset.tab === this._tab));
        this._renderTab();
      });
    });

    container.appendChild(this._el);
    this._renderTab();
    return this._el;
  }

  _go(tab, ndId) {
    if (ndId) this._ndId = ndId;
    this._tab = tab;
    this._el.querySelectorAll('[data-tab]').forEach(i =>
      i.classList.toggle('active', i.dataset.tab === tab));
    this._renderTab();
  }

  _renderTab() {
    const c = this._el.querySelector('#narc-content');
    c.innerHTML = '<div style="padding:24px;color:var(--text-muted);">Loading…</div>';
    const fn = {
      dashboard: () => this._renderDashboard(c),
      count:     () => this._renderCount(c),
      movements: () => this._renderMovements(c),
      register:  () => this._renderRegister(c),
      ledger:    () => this._renderLedger(c),
      sync:      () => this._renderSync(c),
      reconcile: () => this._renderReconcile(c),
    }[this._tab];
    try { Promise.resolve(fn && fn()).catch(e => this._fail(c, e)); }
    catch (e) { this._fail(c, e); }
    this._refreshHeadBadge();
  }

  _fail(c, e) {
    c.innerHTML = `<div style="padding:24px;">
      <div style="color:var(--danger);font-weight:600;margin-bottom:6px;">Could not open this page</div>
      <div style="color:var(--text-muted);font-size:13px;">${_narcEsc(e.message || e)}</div></div>`;
    console.error('Narcotics screen:', e);
  }

  async _refreshHeadBadge() {
    const el = this._el && this._el.querySelector('#narc-head-badge');
    if (!el) return;
    try {
      const { summary } = await this._balances();
      const bits = [];
      if (summary.open_variances) bits.push(`${summary.open_variances} unresolved discrepanc${summary.open_variances === 1 ? 'y' : 'ies'}`);
      if (summary.negative)       bits.push(`${summary.negative} negative`);
      if (summary.overdue)        bits.push(`${summary.overdue} count${summary.overdue === 1 ? '' : 's'} due`);
      el.innerHTML = bits.length
        ? `<span class="badge" style="background:#f8d7da;color:#842029;">&#9888; ${_narcEsc(bits.join(' · '))}</span>`
        : `<span class="badge" style="background:#d1e7dd;color:#0f5132;">&#10003; Book balanced</span>`;
    } catch (_) { el.innerHTML = ''; }
  }

  /* Is the perpetual actually current? Dispensing is the one side of the book
     the POS cannot see for itself: WinRx is the authority on what left the
     shelf, and importing it is a button somebody has to press. A prescription
     that is 100% covered never reaches the till either, so there is no second
     record to notice a gap — the book simply reads high and looks complete.
     This is the figure a pharmacist compares a physical count against, so the
     page says so before it shows a single balance.

     Same rule as SettingsHealth's check, and the threshold lives there so the
     two cannot disagree. */
  async _syncStaleness(rows) {
    try {
      const withDin = (rows || []).filter(r => r.din);
      if (!withDin.length) return null;      // nothing WinRx could contribute
      const last = String(await Config.get('narc_last_sync') || '').slice(0, 10);
      if (!last) {
        return { level: 'bad', html:
          '<strong>WinRx dispenses have never been imported.</strong> Nothing dispensed has come ' +
          'off this book, so every balance below reads high — do not compare a physical count ' +
          'against these figures yet.' };
      }
      const since = Narcotics.daysBetween(last, _narcToday());
      const limit = (typeof SettingsHealth !== 'undefined' && SettingsHealth.NARC_SYNC_STALE_DAYS) || 7;
      if (since != null && since > limit) {
        return { level: 'warn', html:
          `<strong>WinRx dispenses were last imported ${since} days ago.</strong> Anything ` +
          'dispensed since then is still sitting on this book, so the balances read high.' };
      }
      return null;
    } catch (_) { return null; }   // never break the page over a warning
  }

  async _balances() {
    const days = parseInt(await Config.get('narc_count_days'), 10);
    return Narcotics.balances({ globalCountDays: days > 0 ? days : null });
  }

  /* Settings → Narcotic Inventory can restrict who posts the adjustment that
     changes the balance. Read once per page render and cached on the instance,
     because _reconcileModal is synchronous. Recording a count is never
     restricted — anyone may count, and a count moves nothing. */
  async _loadPerms() {
    try {
      this._adjustAdminOnly = (await Config.get('narc_adjust_admin')) === 'true';
    } catch (_) { this._adjustAdminOnly = false; }
    this._mayAdjust = !this._adjustAdminOnly || (Auth.isAdmin && Auth.isAdmin());
  }

  /* ── On Hand ───────────────────────────────────────────────────────────── */
  async _renderDashboard(c) {
    const { rows, summary, cadence } = await this._balances();
    const syncWarn = await this._syncStaleness(rows);

    if (!rows.length) {
      c.innerHTML = `
        <div style="padding:28px;max-width:720px;">
          <h3 style="margin:0 0 10px;">No drugs in the narcotic register yet</h3>
          <p style="color:var(--text-muted);font-size:13px;line-height:1.6;">
            The count book is deliberately explicit: a drug is counted because someone put it in the
            register, never because the app guessed it was a narcotic. Start by adding the drugs you
            keep in the safe — the register can suggest them from what you have actually been
            dispensing in WinRx, and from the McKesson catalogue's narcotic flags.
          </p>
          <button class="btn btn-primary" id="narc-goto-register">&#128220; Open the Drug Register</button>
        </div>`;
      c.querySelector('#narc-goto-register').addEventListener('click', () => this._go('register'));
      return;
    }

    const tile = (label, val, bad) => `
      <div style="background:${bad ? '#f8d7da' : 'var(--surface2)'};border:1px solid var(--border);
            border-radius:var(--radius);padding:12px 16px;min-width:130px;">
        <div style="font-size:11px;text-transform:uppercase;color:${bad ? '#842029' : 'var(--text-muted)'};">${label}</div>
        <div style="font-size:24px;font-weight:700;color:${bad ? '#842029' : 'inherit'};">${val}</div>
      </div>`;

    c.innerHTML = `
      <div style="padding:18px;">
        <div style="display:flex;flex-wrap:wrap;gap:10px;margin-bottom:16px;">
          ${tile('Drugs in register', summary.drugs)}
          ${tile('Counts due', summary.overdue, summary.overdue > 0)}
          ${tile('Never counted', summary.never_counted, summary.never_counted > 0)}
          ${tile('Unresolved discrepancies', summary.open_variances, summary.open_variances > 0)}
          ${tile('Negative balances', summary.negative, summary.negative > 0)}
        </div>

        ${syncWarn ? `
          <div style="background:${syncWarn.level === 'bad' ? '#f8d7da' : '#fff3cd'};
                color:${syncWarn.level === 'bad' ? '#842029' : '#664d03'};
                border-radius:var(--radius);padding:10px 14px;margin-bottom:12px;font-size:13px;">
            ${syncWarn.html}
            <button class="btn btn-sm btn-outline" id="narc-open-sync" style="margin-left:8px;">
              Import dispenses</button>
          </div>` : ''}

        ${summary.negative ? `
          <div style="background:#f8d7da;color:#842029;border-radius:var(--radius);padding:10px 14px;
                margin-bottom:12px;font-size:13px;">
            <strong>A balance below zero is always wrong.</strong> More has been recorded leaving than
            ever came in — usually a receipt that was never entered, or a WinRx sync run before the
            opening count. Enter the missing receipt, or do a physical count and reconcile it.
          </div>` : ''}

        ${summary.open_variances ? `
          <div style="background:#fff3cd;color:#664d03;border-radius:var(--radius);padding:10px 14px;
                margin-bottom:12px;font-size:13px;">
            <strong>${summary.open_variances} count${summary.open_variances === 1 ? '' : 's'} found a
            discrepancy that no one has resolved.</strong> A discrepancy is settled by a signed
            adjustment, which keeps it visible on the register page rather than erasing it.
            <button class="btn btn-sm btn-outline" id="narc-open-var" style="margin-left:8px;">Resolve now</button>
          </div>` : ''}

        <div style="display:flex;gap:8px;align-items:center;margin-bottom:10px;flex-wrap:wrap;">
          <input id="narc-filter" placeholder="Filter by drug or DIN…" style="flex:1;min-width:200px;padding:7px 10px;" />
          <button class="btn btn-sm btn-outline" id="narc-csv">&#11015; CSV</button>
          <button class="btn btn-sm btn-outline" id="narc-print">&#128438; Print</button>
          <button class="btn btn-sm btn-primary" id="narc-count-go">&#128207; Start a count</button>
        </div>

        <div style="overflow:auto;">
        <table class="table" style="width:100%;font-size:13px;">
          <thead><tr>
            <th>Drug</th><th>Class</th><th>DIN</th>
            <th style="text-align:right;">On hand</th>
            <th>Last counted</th><th>Status</th><th></th>
          </tr></thead>
          <tbody id="narc-rows"></tbody>
        </table>
        </div>
        <div style="margin-top:10px;font-size:12px;color:var(--text-muted);">
          Counts are expected every ${cadence} days unless a drug sets its own interval.
          Change that in Settings → Narcotic Inventory.
        </div>
      </div>`;

    const body = c.querySelector('#narc-rows');
    const draw = (term = '') => {
      const t = term.trim().toLowerCase();
      const show = rows.filter(r => !t
        || (r.drug_name || '').toLowerCase().includes(t)
        || (r.strength || '').toLowerCase().includes(t)
        || String(r.din || '').includes(t));
      body.innerHTML = show.map(r => {
        const status = r.open_variance
          ? `<span class="badge" style="background:#f8d7da;color:#842029;">Discrepancy ${_narcSigned(r.last_variance)}</span>`
          : r.never_counted
            ? `<span class="badge" style="background:#e2e3e5;color:#41464b;">Never counted</span>`
            : r.count_overdue
              ? `<span class="badge" style="background:#fff3cd;color:#664d03;">Count due</span>`
              : `<span class="badge" style="background:#d1e7dd;color:#0f5132;">&#10003; Counted</span>`;
        return `<tr${r.negative ? ' style="background:#fff5f5;"' : ''}>
          <td><strong>${_narcEsc(r.drug_name)}</strong>${r.strength ? ' ' + _narcEsc(r.strength) : ''}
              ${r.form ? `<div style="font-size:11px;color:var(--text-muted);">${_narcEsc(r.form)}</div>` : ''}</td>
          <td style="font-size:12px;">${_narcEsc(r.class_label)}</td>
          <td style="font-family:monospace;font-size:12px;">${_narcEsc(r.din || '—')}</td>
          <td style="text-align:right;font-weight:700;${r.negative ? 'color:var(--danger);' : ''}">
              ${r.on_hand} <span style="font-weight:400;font-size:11px;color:var(--text-muted);">${_narcEsc(r.unit_label)}</span></td>
          <td style="font-size:12px;">${r.last_count_day
              ? `${_narcEsc(r.last_count_day)}<div style="font-size:11px;color:var(--text-muted);">${r.days_since_count} day(s) ago</div>`
              : '<span style="color:var(--text-muted);">—</span>'}</td>
          <td>${status}</td>
          <td style="text-align:right;white-space:nowrap;">
            <button class="btn btn-sm btn-outline" data-page="${r.nd_id}">Register page</button>
          </td>
        </tr>`;
      }).join('') || `<tr><td colspan="7" style="padding:14px;color:var(--text-muted);">No drug matches that.</td></tr>`;

      body.querySelectorAll('[data-page]').forEach(b =>
        b.addEventListener('click', () => this._go('ledger', parseInt(b.dataset.page, 10))));
    };
    draw();

    c.querySelector('#narc-open-sync')?.addEventListener('click', () => this._go('sync'));
    c.querySelector('#narc-filter').addEventListener('input', e => draw(e.target.value));
    c.querySelector('#narc-count-go').addEventListener('click', () => this._go('count'));
    const varBtn = c.querySelector('#narc-open-var');
    if (varBtn) varBtn.addEventListener('click', () => this._go('reconcile'));

    c.querySelector('#narc-csv').addEventListener('click', () => {
      _csvDownload([
        ['Drug', 'Strength', 'Form', 'Class', 'DIN', 'On hand', 'Unit',
         'Last counted', 'Days since', 'Count due every', 'Status', 'Last variance'],
        ...rows.map(r => [r.drug_name, r.strength, r.form, r.class_label, r.din, r.on_hand,
          r.unit_label, r.last_count_day || '', r.days_since_count == null ? '' : r.days_since_count,
          r.count_due_days,
          r.open_variance ? 'DISCREPANCY' : r.never_counted ? 'Never counted'
            : r.count_overdue ? 'Count due' : 'Counted',
          r.open_variance ? r.last_variance : '']),
      ], `narcotic_on_hand_${_narcToday()}.csv`);
    });

    c.querySelector('#narc-print').addEventListener('click', () => {
      ReportPrint.printReport([
        { type: 'kpis', title: 'Summary', items: [
          ['Drugs in register', summary.drugs], ['Counts due', summary.overdue],
          ['Never counted', summary.never_counted],
          ['Unresolved discrepancies', summary.open_variances],
          ['Negative balances', summary.negative]] },
        { type: 'table', title: 'Narcotic & controlled drugs on hand',
          headers: ['Drug', 'Class', 'DIN', { label: 'On hand', right: true }, 'Last counted', 'Status'],
          rows: rows.map(r => [
            `${r.drug_name}${r.strength ? ' ' + r.strength : ''}`, r.class_label, r.din || '—',
            `${r.on_hand} ${r.unit_label}`, r.last_count_day || 'never',
            r.open_variance ? `DISCREPANCY ${_narcSigned(r.last_variance)}`
              : r.never_counted ? 'never counted' : r.count_overdue ? 'count due' : 'counted']) },
      ], { title: 'Narcotic Inventory — On Hand', period: `As at ${_narcToday()}` },
        { orientation: 'landscape' });
    });
  }

  /* ── Physical count ────────────────────────────────────────────────────── */
  async _renderCount(c) {
    await this._loadPerms();
    const { rows } = await this._balances();
    const pharmacists = _narcPharmacists();

    if (!rows.length) {
      c.innerHTML = `<div style="padding:24px;color:var(--text-muted);">
        Add drugs to the register first.</div>`;
      return;
    }

    c.innerHTML = `
      <div style="padding:18px;">
        <h3 style="margin:0 0 4px;">Physical count</h3>
        <p style="color:var(--text-muted);font-size:13px;margin:0 0 14px;max-width:760px;line-height:1.6;">
          Count the shelf, type what you counted, and sign. Saving a count does
          <strong>not</strong> change the balance — it records what you counted against what the book
          expected. If they differ, the book is brought into line by a separate signed adjustment, so
          the discrepancy stays on the register page permanently. That record is the point of a
          perpetual inventory.
        </p>

        <div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin-bottom:14px;
              background:var(--surface2);border:1px solid var(--border);border-radius:var(--radius);padding:12px 14px;">
          <label style="display:flex;align-items:center;gap:6px;font-size:13px;">
            <input type="checkbox" id="narc-blind" ${this._blind ? 'checked' : ''} />
            <strong>Blind count</strong>
          </label>
          <span style="font-size:12px;color:var(--text-muted);max-width:430px;">
            Hides the book figure while you type. On by default — a count you can see the answer to
            is not really a count.
          </span>
          <span style="flex:1;"></span>
          <button class="btn btn-sm btn-outline" id="narc-count-sheet">&#128438; Print a blank count sheet</button>
        </div>

        <div style="display:grid;grid-template-columns:2fr 1fr 1fr;gap:10px;margin-bottom:14px;max-width:760px;">
          <div>
            <label style="font-size:11px;text-transform:uppercase;color:var(--text-muted);">Counted &amp; signed by (pharmacist)</label>
            <select id="narc-rph" style="width:100%;margin-top:3px;">
              ${pharmacists.map(p => `<option value="${p.staff_id}">${_narcEsc(p.name)}${p.license_number ? ` — CPBC ${_narcEsc(p.license_number)}` : ''}</option>`).join('')}
              <option value="">Other / type manually…</option>
            </select>
          </div>
          <div>
            <label style="font-size:11px;text-transform:uppercase;color:var(--text-muted);">Name</label>
            <input id="narc-rph-name" style="width:100%;margin-top:3px;" placeholder="Full legal name" />
          </div>
          <div>
            <label style="font-size:11px;text-transform:uppercase;color:var(--text-muted);">CPBC #</label>
            <input id="narc-rph-lic" style="width:100%;margin-top:3px;" />
          </div>
        </div>
        ${pharmacists.length ? '' : `
          <div style="background:#fff3cd;color:#664d03;border-radius:var(--radius);padding:10px 14px;
                margin-bottom:12px;font-size:13px;">
            No staff member has a License # set, so the "Sign as" list is empty — type the name and
            CPBC # by hand, or add the License # in Settings → Staff &amp; Pharmacists.
          </div>`}

        <div style="overflow:auto;">
        <table class="table" style="width:100%;font-size:13px;">
          <thead><tr>
            <th>Drug</th><th>DIN</th>
            <th style="width:130px;">Counted</th>
            <th class="narc-exp" style="text-align:right;">Book says</th>
            <th class="narc-exp" style="text-align:right;">Difference</th>
            <th>Last counted</th><th style="width:90px;"></th>
          </tr></thead>
          <tbody id="narc-count-rows">
            ${rows.map(r => `
              <tr data-nd="${r.nd_id}">
                <td><strong>${_narcEsc(r.drug_name)}</strong>${r.strength ? ' ' + _narcEsc(r.strength) : ''}</td>
                <td style="font-family:monospace;font-size:12px;">${_narcEsc(r.din || '—')}</td>
                <td><input type="number" step="any" class="narc-cnt" style="width:110px;padding:5px 7px;" /></td>
                <td class="narc-exp" style="text-align:right;">${r.on_hand} <span style="font-size:11px;color:var(--text-muted);">${_narcEsc(r.unit_label)}</span></td>
                <td class="narc-exp narc-diff" style="text-align:right;color:var(--text-muted);">—</td>
                <td style="font-size:12px;">${r.last_count_day ? _narcEsc(r.last_count_day) : '<span style="color:var(--text-muted);">never</span>'}</td>
                <td style="text-align:right;"><button class="btn btn-sm btn-primary narc-save-cnt">Save</button></td>
              </tr>`).join('')}
          </tbody>
        </table>
        </div>
        <div id="narc-count-status" style="margin-top:12px;font-size:13px;"></div>
      </div>`;

    const applyBlind = () => {
      this._blind = c.querySelector('#narc-blind').checked;
      c.querySelectorAll('.narc-exp').forEach(el => { el.style.display = this._blind ? 'none' : ''; });
    };
    applyBlind();
    c.querySelector('#narc-blind').addEventListener('change', applyBlind);

    const sel = c.querySelector('#narc-rph');
    const syncRph = () => {
      const p = pharmacists.find(x => String(x.staff_id) === sel.value);
      c.querySelector('#narc-rph-name').value = p ? p.name : '';
      c.querySelector('#narc-rph-lic').value  = p ? (p.license_number || '') : '';
    };
    sel.addEventListener('change', syncRph);
    syncRph();

    // Live difference, only meaningful when the book figure is on screen anyway.
    c.querySelectorAll('tr[data-nd]').forEach(tr => {
      const nd  = parseInt(tr.dataset.nd, 10);
      const row = rows.find(r => r.nd_id === nd);
      const inp = tr.querySelector('.narc-cnt');
      inp.addEventListener('input', () => {
        const cell = tr.querySelector('.narc-diff');
        const v = parseFloat(inp.value);
        if (!Number.isFinite(v)) { cell.textContent = '—'; cell.style.color = 'var(--text-muted)'; return; }
        const d = Narcotics.round3(v - row.on_hand);
        cell.textContent = _narcSigned(d);
        cell.style.color = d === 0 ? 'var(--success)' : 'var(--danger)';
        cell.style.fontWeight = d === 0 ? '400' : '700';
      });
    });

    const status = c.querySelector('#narc-count-status');
    c.querySelectorAll('.narc-save-cnt').forEach(btn => {
      btn.addEventListener('click', async () => {
        const tr  = btn.closest('tr');
        const nd  = parseInt(tr.dataset.nd, 10);
        const inp = tr.querySelector('.narc-cnt');
        const rph = c.querySelector('#narc-rph-name').value.trim();
        const lic = c.querySelector('#narc-rph-lic').value.trim();
        try {
          const res = Narcotics.recordCount(nd, inp.value, {
            staff_name: Auth.current()?.name || null,
            rph_name: rph, rph_license: lic,
          });
          const row = rows.find(r => r.nd_id === nd);
          Audit.log('NARC_COUNT',
            `Counted ${row.drug_name}: ${res.counted} vs book ${res.expected} (${_narcSigned(res.variance)})`);

          if (Math.abs(res.variance) < 1e-9) {
            tr.style.background = '#d1e7dd';
            btn.textContent = '✓ Matches';
            btn.disabled = true;
            inp.disabled = true;
            status.innerHTML = `<span style="color:var(--success);">✓ ${_narcEsc(row.drug_name)} counted
              ${res.counted} — matches the book.</span>`;
          } else {
            tr.style.background = '#f8d7da';
            btn.disabled = true;
            inp.disabled = true;
            btn.textContent = 'Counted';
            status.innerHTML = `<span style="color:var(--danger);font-weight:600;">
              ${_narcEsc(row.drug_name)}: counted ${res.counted}, book says ${res.expected}
              — difference ${_narcSigned(res.variance)}.</span>
              <div style="font-size:12px;color:var(--text-muted);margin-top:4px;">
                The count is recorded. Resolve the difference on the Reconciliation page — it needs a
                reason and a pharmacist's signature, and stays on the register page afterwards.</div>`;
            this._reconcileModal(res.entry_id, row, res);
          }
          this._refreshHeadBadge();
        } catch (e) {
          status.innerHTML = `<span style="color:var(--danger);">${_narcEsc(e.message)}</span>`;
        }
      });
    });

    c.querySelector('#narc-count-sheet').addEventListener('click', () => {
      /* A blank sheet on purpose: the quantity column is empty so whoever walks
         the shelf writes what is there, not what the screen said. */
      ReportPrint.printReport([
        { type: 'html', html: `<p style="font-size:12px;">Count the shelf and write the quantity in the
          box. Do not copy from the computer — the book figure is entered afterwards.</p>` },
        { type: 'table', title: 'Narcotic & controlled count sheet',
          headers: ['Drug', 'DIN', 'Unit', 'Counted', 'Initials', 'Notes'],
          widths:  ['43%', '11%', '10%', '12%', '9%', '15%'],
          rows: rows.map(r => [
            _narcEsc(`${r.drug_name}${r.strength ? ' ' + r.strength : ''}`),
            _narcEsc(r.din || '—'), _narcEsc(r.unit_label),
            '&nbsp;', '&nbsp;', '&nbsp;']) },
        { type: 'html', html: `<p style="margin-top:24px;font-size:12px;">
            Counted by: ______________________  CPBC #: ____________  Date: ____________<br><br>
            Pharmacist signature: ______________________________</p>` },
      ], { title: 'Narcotic Count Sheet', period: _narcToday() }, { orientation: 'portrait' });
    });
  }

  /* Offered the moment a count comes out wrong, because that is when the person
     who counted is still standing there and knows why. */
  _reconcileModal(countEntryId, row, res) {
    const pharmacists = _narcPharmacists();
    const ov = document.createElement('div');
    ov.className = 'modal-overlay';
    ov.style.zIndex = '9600';

    /* Restricted by Settings → Narcotic Inventory. The count is already saved
       and the discrepancy is already on record — only the balance change is
       held back, so nothing is lost by stopping here. */
    if (this._mayAdjust === false) {
      ov.innerHTML = `
        <div class="modal" style="max-width:520px;">
          <h3 style="margin:0 0 8px;">Discrepancy recorded — an Admin must adjust the book</h3>
          <div style="background:#f8d7da;color:#842029;border-radius:var(--radius);padding:10px 14px;
                font-size:13px;margin-bottom:12px;">
            Counted <strong>${res.counted}</strong>, book says <strong>${res.expected}</strong>
            — difference <strong>${_narcSigned(res.variance)}</strong>.
          </div>
          <p style="font-size:13px;color:var(--text-muted);line-height:1.6;">
            The count is saved and the discrepancy is on the register page, so nothing has been lost.
            This pharmacy restricts who may post the adjustment that changes the balance
            (Settings → Narcotic Inventory). Ask an Admin to resolve it on the Reconciliation page.
          </p>
          <div style="display:flex;justify-content:flex-end;">
            <button class="btn btn-primary" id="narc-rc-close">OK</button>
          </div>
        </div>`;
      document.body.appendChild(ov);
      ov.querySelector('#narc-rc-close').addEventListener('click', () => ov.remove());
      return;
    }

    ov.innerHTML = `
      <div class="modal" style="max-width:560px;">
        <h3 style="margin:0 0 6px;">Discrepancy — ${_narcEsc(row.drug_name)}${row.strength ? ' ' + _narcEsc(row.strength) : ''}</h3>
        <div style="background:#f8d7da;color:#842029;border-radius:var(--radius);padding:10px 14px;
              font-size:13px;margin-bottom:12px;">
          Counted <strong>${res.counted}</strong>, book says <strong>${res.expected}</strong>
          — difference <strong>${_narcSigned(res.variance)} ${_narcEsc(row.unit_label)}</strong>.
        </div>
        <p style="font-size:12px;color:var(--text-muted);margin:0 0 12px;line-height:1.55;">
          Adjusting the book keeps the count AND this adjustment on the register page — nothing is
          erased. If the drug is actually missing or stolen, record it as a
          <strong>Loss / theft</strong> on the Receive &amp; Adjust page instead: that is a reportable
          event in Canada, and filing it as a routine count correction hides it.
        </p>
        <div class="form-group">
          <label>Why does the book differ? <span style="color:var(--danger);">*</span></label>
          <input id="narc-rc-reason" style="width:100%;" placeholder="e.g. receipt from invoice 88213 was never entered" />
        </div>
        <div style="display:grid;grid-template-columns:1fr 2fr 1fr;gap:10px;">
          <div class="form-group"><label>Sign as</label>
            <select id="narc-rc-sel" style="width:100%;">
              ${pharmacists.map(p => `<option value="${p.staff_id}">${_narcEsc(p.name)}</option>`).join('')}
              <option value="">Other…</option>
            </select></div>
          <div class="form-group"><label>Pharmacist <span style="color:var(--danger);">*</span></label>
            <input id="narc-rc-name" style="width:100%;" /></div>
          <div class="form-group"><label>CPBC #</label>
            <input id="narc-rc-lic" style="width:100%;" /></div>
        </div>
        <div id="narc-rc-err" style="color:var(--danger);font-size:13px;min-height:18px;"></div>
        <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:8px;">
          <button class="btn btn-outline" id="narc-rc-later">Leave it open</button>
          <button class="btn btn-primary" id="narc-rc-ok">Adjust the book</button>
        </div>
      </div>`;
    document.body.appendChild(ov);

    const sel = ov.querySelector('#narc-rc-sel');
    const syncSel = () => {
      const p = pharmacists.find(x => String(x.staff_id) === sel.value);
      ov.querySelector('#narc-rc-name').value = p ? p.name : '';
      ov.querySelector('#narc-rc-lic').value  = p ? (p.license_number || '') : '';
    };
    sel.addEventListener('change', syncSel);
    syncSel();

    const close = () => ov.remove();
    ov.querySelector('#narc-rc-later').addEventListener('click', close);
    ov.querySelector('#narc-rc-ok').addEventListener('click', () => {
      const err = ov.querySelector('#narc-rc-err');
      try {
        const r = Narcotics.reconcileCount(countEntryId, {
          reason: ov.querySelector('#narc-rc-reason').value.trim(),
          rph_name: ov.querySelector('#narc-rc-name').value.trim(),
          rph_license: ov.querySelector('#narc-rc-lic').value.trim(),
          staff_name: Auth.current()?.name || null,
        });
        Audit.log('NARC_ADJUST',
          `Book adjusted ${_narcSigned(r.variance)} for ${row.drug_name} after count #${countEntryId}`);
        close();
        this._refreshHeadBadge();
      } catch (e) { err.textContent = e.message; }
    });
  }

  /* ── Receive & adjust ──────────────────────────────────────────────────── */
  async _renderMovements(c) {
    const { rows } = await this._balances();
    const pharmacists = _narcPharmacists();
    const types = Object.entries(Narcotics.TYPES)
      .filter(([k, v]) => k !== 'count' && k !== 'count_adjust')
      .map(([k, v]) => [k, v.label, v.dir]);

    if (!rows.length) {
      c.innerHTML = `<div style="padding:24px;color:var(--text-muted);">Add drugs to the register first.</div>`;
      return;
    }

    c.innerHTML = `
      <div style="padding:18px;max-width:900px;">
        <h3 style="margin:0 0 4px;">Receive &amp; adjust</h3>
        <p style="color:var(--text-muted);font-size:13px;margin:0 0 16px;line-height:1.6;">
          Stock arriving from a supplier, and anything that leaves other than a dispense — loss, theft,
          breakage, expiry, a return or a transfer. Dispenses come from WinRx automatically and are not
          entered here. McKesson invoices received through Reports → Order Suggestions also post
          themselves here.
        </p>

        <div style="background:var(--surface2);border:1px solid var(--border);border-radius:var(--radius);padding:16px;">
          <div style="display:grid;grid-template-columns:2fr 1fr;gap:12px;">
            <div class="form-group"><label>Drug <span style="color:var(--danger);">*</span></label>
              <select id="nm-drug" style="width:100%;">
                ${rows.map(r => `<option value="${r.nd_id}" data-pack="${r.pack_size || ''}" data-unit="${_narcEsc(r.unit_label)}">
                  ${_narcEsc(r.drug_name)}${r.strength ? ' ' + _narcEsc(r.strength) : ''}${r.din ? ` (DIN ${_narcEsc(r.din)})` : ''}
                </option>`).join('')}
              </select></div>
            <div class="form-group"><label>What happened <span style="color:var(--danger);">*</span></label>
              <select id="nm-type" style="width:100%;">
                ${types.map(([k, label, dir]) => `<option value="${k}">${dir > 0 ? '＋' : '－'} ${_narcEsc(label)}</option>`).join('')}
              </select></div>
          </div>

          <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px;">
            <div class="form-group"><label>Quantity (units)</label>
              <input id="nm-qty" type="number" step="any" style="width:100%;" /></div>
            <div class="form-group"><label>…or packages</label>
              <input id="nm-packs" type="number" step="any" style="width:100%;" />
              <div id="nm-pack-hint" style="font-size:11px;color:var(--text-muted);margin-top:3px;"></div></div>
            <div class="form-group"><label>Date</label>
              <input id="nm-date" type="date" value="${_narcToday()}" style="width:100%;" /></div>
          </div>

          <div id="nm-supplier-box" style="display:grid;grid-template-columns:1fr 1fr 1fr 1fr;gap:12px;">
            <div class="form-group"><label>Supplier</label><input id="nm-supplier" style="width:100%;" placeholder="McKesson" /></div>
            <div class="form-group"><label>Invoice #</label><input id="nm-invoice" style="width:100%;" /></div>
            <div class="form-group"><label>Lot #</label><input id="nm-lot" style="width:100%;" /></div>
            <div class="form-group"><label>Expiry</label><input id="nm-expiry" type="month" style="width:100%;" /></div>
          </div>

          <div class="form-group"><label id="nm-reason-lbl">Reason</label>
            <input id="nm-reason" style="width:100%;" placeholder="Required for loss, breakage and expiry" /></div>

          <div id="nm-rph-box" style="display:grid;grid-template-columns:1fr 2fr 1fr;gap:12px;">
            <div class="form-group"><label>Sign as</label>
              <select id="nm-rph-sel" style="width:100%;">
                ${pharmacists.map(p => `<option value="${p.staff_id}">${_narcEsc(p.name)}</option>`).join('')}
                <option value="">Other…</option>
              </select></div>
            <div class="form-group"><label>Pharmacist</label><input id="nm-rph-name" style="width:100%;" /></div>
            <div class="form-group"><label>CPBC #</label><input id="nm-rph-lic" style="width:100%;" /></div>
          </div>

          <div class="form-group"><label>Note</label><input id="nm-note" style="width:100%;" /></div>

          <div id="nm-warn" style="font-size:12px;min-height:18px;margin-bottom:6px;"></div>
          <div id="nm-err" style="color:var(--danger);font-size:13px;min-height:18px;"></div>
          <button class="btn btn-primary" id="nm-save">Record this movement</button>
        </div>

        <h4 style="margin:22px 0 8px;">Recent movements entered by hand</h4>
        <div id="nm-recent" style="overflow:auto;"></div>
      </div>`;

    const typeSel = c.querySelector('#nm-type');
    const drugSel = c.querySelector('#nm-drug');

    const syncType = () => {
      const t = typeSel.value;
      const needRph = Narcotics.needsRph(t);
      const needRsn = Narcotics.needsReason(t);
      c.querySelector('#nm-rph-box').style.display      = needRph ? 'grid' : 'none';
      c.querySelector('#nm-supplier-box').style.display = (t === 'receipt' || t === 'return' || t === 'transfer_in' || t === 'transfer_out') ? 'grid' : 'none';
      c.querySelector('#nm-reason-lbl').innerHTML = needRsn
        ? 'Reason <span style="color:var(--danger);">*</span>' : 'Reason';
      const warn = c.querySelector('#nm-warn');
      warn.innerHTML = t === 'loss'
        ? `<span style="color:#842029;background:#f8d7da;padding:4px 8px;border-radius:4px;">
            <strong>Loss or theft is reportable.</strong> In Canada this must be reported to Health
            Canada within 10 days of discovery. Recording it here creates your inventory record — it
            does not file the report.</span>`
        : '';
    };
    typeSel.addEventListener('change', syncType);

    const syncPack = () => {
      const o = drugSel.selectedOptions[0];
      const pack = parseFloat(o && o.dataset.pack);
      c.querySelector('#nm-pack-hint').textContent = pack > 0
        ? `1 package = ${pack} ${o.dataset.unit}`
        : 'No pack size set for this drug — enter units.';
    };
    drugSel.addEventListener('change', syncPack);

    const rphSel = c.querySelector('#nm-rph-sel');
    const syncRph = () => {
      const p = pharmacists.find(x => String(x.staff_id) === rphSel.value);
      c.querySelector('#nm-rph-name').value = p ? p.name : '';
      c.querySelector('#nm-rph-lic').value  = p ? (p.license_number || '') : '';
    };
    rphSel.addEventListener('change', syncRph);

    syncType(); syncPack(); syncRph();

    const drawRecent = () => {
      const recent = DB.narcLedger({ includeVoided: true })
        .filter(e => e.source === 'manual' && e.entry_type !== 'count')
        .slice(-40).reverse();
      c.querySelector('#nm-recent').innerHTML = recent.length ? `
        <table class="table" style="width:100%;font-size:12px;">
          <thead><tr><th>Date</th><th>Drug</th><th>What</th>
            <th style="text-align:right;">Qty</th><th>Reason</th><th>Signed</th><th></th></tr></thead>
          <tbody>${recent.map(e => `
            <tr style="${e.voided ? 'opacity:.5;text-decoration:line-through;' : ''}">
              <td>${_narcEsc(String(e.entry_date).slice(0, 10))}</td>
              <td>${_narcEsc(e.drug_name)}${e.strength ? ' ' + _narcEsc(e.strength) : ''}</td>
              <td>${_narcEsc(Narcotics.typeLabel(e.entry_type))}</td>
              <td style="text-align:right;font-weight:600;">${_narcSigned(e.qty)}</td>
              <td>${_narcEsc(e.reason || '')}</td>
              <td>${_narcEsc(e.rph_name || e.staff_name || '')}</td>
              <td style="text-align:right;">${e.voided
                ? `<span style="font-size:11px;">voided</span>`
                : `<button class="btn btn-sm btn-outline" data-void="${e.entry_id}">Void</button>`}</td>
            </tr>`).join('')}</tbody></table>`
        : `<div style="color:var(--text-muted);font-size:13px;">Nothing entered by hand yet.</div>`;

      c.querySelectorAll('[data-void]').forEach(b =>
        b.addEventListener('click', () => this._voidModal(parseInt(b.dataset.void, 10), drawRecent)));
    };
    drawRecent();

    c.querySelector('#nm-save').addEventListener('click', () => {
      const err = c.querySelector('#nm-err');
      err.textContent = '';
      const expiryRaw = c.querySelector('#nm-expiry').value;
      try {
        const ndId = parseInt(drugSel.value, 10);
        Narcotics.addMovement({
          nd_id: ndId,
          entry_type: typeSel.value,
          qty: c.querySelector('#nm-qty').value,
          packs: c.querySelector('#nm-packs').value,
          entry_date: c.querySelector('#nm-date').value || undefined,
          supplier: c.querySelector('#nm-supplier').value.trim() || null,
          invoice_no: c.querySelector('#nm-invoice').value.trim() || null,
          lot_number: c.querySelector('#nm-lot').value.trim() || null,
          expiry: expiryRaw || null,
          reason: c.querySelector('#nm-reason').value.trim() || null,
          rph_name: c.querySelector('#nm-rph-name').value.trim() || null,
          rph_license: c.querySelector('#nm-rph-lic').value.trim() || null,
          note: c.querySelector('#nm-note').value.trim() || null,
          staff_name: Auth.current()?.name || null,
          source: 'manual',
        });
        const drug = rows.find(r => r.nd_id === ndId);
        Audit.log('NARC_MOVE',
          `${Narcotics.typeLabel(typeSel.value)} — ${drug ? drug.drug_name : 'nd#' + ndId}`);
        ['#nm-qty', '#nm-packs', '#nm-reason', '#nm-note', '#nm-lot'].forEach(s => { c.querySelector(s).value = ''; });
        err.innerHTML = `<span style="color:var(--success);">✓ Recorded.</span>`;
        drawRecent();
        this._refreshHeadBadge();
      } catch (e) { err.textContent = e.message; }
    });
  }

  _voidModal(entryId, done) {
    const e = DB.narcEntry(entryId);
    if (!e) return;
    const ov = document.createElement('div');
    ov.className = 'modal-overlay';
    ov.style.zIndex = '9600';
    ov.innerHTML = `
      <div class="modal" style="max-width:480px;">
        <h3 style="margin:0 0 6px;">Void this entry</h3>
        <p style="font-size:12px;color:var(--text-muted);line-height:1.55;">
          The entry is <strong>not deleted</strong> — it stays on the register page struck through,
          with your name and this reason beside it, and stops counting towards the balance. That is
          how a count book corrects a mistake.
        </p>
        <div style="background:var(--surface2);border-radius:var(--radius);padding:10px 12px;font-size:13px;margin-bottom:10px;">
          ${_narcEsc(String(e.entry_date).slice(0, 10))} ·
          ${_narcEsc(Narcotics.typeLabel(e.entry_type))} · ${_narcSigned(e.qty)}
        </div>
        <div class="form-group"><label>Why? <span style="color:var(--danger);">*</span></label>
          <input id="nv-reason" style="width:100%;" placeholder="e.g. entered twice" /></div>
        <div id="nv-err" style="color:var(--danger);font-size:13px;min-height:18px;"></div>
        <div style="display:flex;gap:8px;justify-content:flex-end;">
          <button class="btn btn-outline" id="nv-cancel">Cancel</button>
          <button class="btn btn-danger" id="nv-ok">Void it</button>
        </div>
      </div>`;
    document.body.appendChild(ov);
    ov.querySelector('#nv-cancel').addEventListener('click', () => ov.remove());
    ov.querySelector('#nv-ok').addEventListener('click', () => {
      try {
        DB.voidNarcoticEntry(entryId, Auth.current()?.name || null,
          ov.querySelector('#nv-reason').value.trim());
        Audit.log('NARC_VOID', `Voided narcotic ledger entry #${entryId}`);
        ov.remove();
        if (done) done();
        this._refreshHeadBadge();
      } catch (err) { ov.querySelector('#nv-err').textContent = err.message; }
    });
  }

  /* ── Drug register ─────────────────────────────────────────────────────── */
  async _renderRegister(c) {
    const drugs = DB.narcDrugs({ activeOnly: false });

    c.innerHTML = `
      <div style="padding:18px;">
        <h3 style="margin:0 0 4px;">Drug register</h3>
        <p style="color:var(--text-muted);font-size:13px;margin:0 0 16px;max-width:820px;line-height:1.6;">
          The drugs this pharmacy keeps a count on. A drug is counted because it is listed here —
          nothing is counted because the app inferred it was a narcotic. The suggestion buttons below
          propose candidates from WinRx dispensing history and the McKesson catalogue, but you confirm
          each one, so the register always reflects a decision someone made.
        </p>

        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px;">
          <button class="btn btn-primary btn-sm" id="nr-add">+ Add a drug</button>
          <button class="btn btn-outline btn-sm" id="nr-suggest-winrx">&#128269; Suggest from WinRx dispensing</button>
          <button class="btn btn-outline btn-sm" id="nr-suggest-cat">&#128269; Suggest from McKesson catalogue</button>
          <span style="flex:1;"></span>
          <button class="btn btn-outline btn-sm" id="nr-csv">&#11015; CSV</button>
        </div>
        <div id="nr-suggest" style="margin-bottom:14px;"></div>

        <div style="overflow:auto;">
        <table class="table" style="width:100%;font-size:13px;">
          <thead><tr><th>Drug</th><th>Class</th><th>DIN</th><th>Pack</th>
            <th>Count every</th><th>Source</th><th>Status</th><th></th></tr></thead>
          <tbody>${drugs.length ? drugs.map(d => `
            <tr style="${d.active ? '' : 'opacity:.55;'}">
              <td><strong>${_narcEsc(d.drug_name)}</strong>${d.strength ? ' ' + _narcEsc(d.strength) : ''}
                ${d.form ? `<div style="font-size:11px;color:var(--text-muted);">${_narcEsc(d.form)}</div>` : ''}</td>
              <td style="font-size:12px;">${_narcEsc(Narcotics.classLabel(d.drug_class))}</td>
              <td style="font-family:monospace;font-size:12px;">${_narcEsc(d.din || '—')}</td>
              <td style="font-size:12px;">${d.pack_size ? `${d.pack_size} ${_narcEsc(d.unit_label || 'unit')}` : '—'}</td>
              <td style="font-size:12px;">${d.count_every_days ? d.count_every_days + ' days' : 'default'}</td>
              <td style="font-size:11px;color:var(--text-muted);">${_narcEsc(d.source || 'manual')}</td>
              <td>${d.active
                ? '<span class="badge" style="background:#d1e7dd;color:#0f5132;">Active</span>'
                : '<span class="badge" style="background:#e2e3e5;color:#41464b;">Retired</span>'}</td>
              <td style="text-align:right;white-space:nowrap;">
                <button class="btn btn-sm btn-outline" data-edit="${d.nd_id}">Edit</button>
                <button class="btn btn-sm btn-outline" data-active="${d.nd_id}" data-to="${d.active ? 0 : 1}">
                  ${d.active ? 'Retire' : 'Restore'}</button>
              </td>
            </tr>`).join('')
            : `<tr><td colspan="8" style="padding:16px;color:var(--text-muted);">
                 The register is empty. Add a drug, or try a suggestion button above.</td></tr>`}
          </tbody>
        </table>
        </div>
        <div style="margin-top:10px;font-size:12px;color:var(--text-muted);max-width:820px;">
          <strong>Retire, don't delete.</strong> A retired drug stops appearing on count sheets but
          keeps every movement ever recorded against it, so its register page still prints. Deleting
          it would delete the history.
        </div>
      </div>`;

    c.querySelector('#nr-add').addEventListener('click', () => this._drugModal(null));
    c.querySelectorAll('[data-edit]').forEach(b =>
      b.addEventListener('click', () => this._drugModal(parseInt(b.dataset.edit, 10))));
    c.querySelectorAll('[data-active]').forEach(b =>
      b.addEventListener('click', () => {
        DB.setNarcoticDrugActive(parseInt(b.dataset.active, 10), parseInt(b.dataset.to, 10));
        this._renderTab();
      }));

    c.querySelector('#nr-csv').addEventListener('click', () => {
      _csvDownload([
        ['Drug', 'Strength', 'Form', 'Class', 'DIN', 'Pack size', 'Unit',
         'Count every (days)', 'Source', 'Active', 'Notes'],
        ...drugs.map(d => [d.drug_name, d.strength, d.form, Narcotics.classLabel(d.drug_class),
          d.din, d.pack_size, d.unit_label, d.count_every_days, d.source,
          d.active ? 'yes' : 'no', d.notes]),
      ], `narcotic_register_${_narcToday()}.csv`);
    });

    const box = c.querySelector('#nr-suggest');
    c.querySelector('#nr-suggest-cat').addEventListener('click', () => {
      let list = [];
      try { list = Narcotics.suggestFromCatalogue(); }
      catch (e) { box.innerHTML = `<span style="color:var(--danger);">${_narcEsc(e.message)}</span>`; return; }
      this._drawSuggestions(box, list,
        'From the McKesson catalogue and the POS behind-the-counter flags. ' +
        'Remember the catalogue\'s indicator is a code, not a sentence: "C" is controlled and ' +
        '"N" is a narcotic that is not controlled — "N" has never meant "no".');
    });

    c.querySelector('#nr-suggest-winrx').addEventListener('click', async () => {
      box.innerHTML = '<span style="color:var(--text-muted);font-size:13px;">Asking WinRx…</span>';
      try {
        const res = await Narcotics.suggestFromWinRx({ days: 180 });
        const note = res.filtered
          ? `Only drugs whose <code>DRUG.${_narcEsc(res.scheduleColumn)}</code> is
             <strong>${_narcEsc(res.codes.join('" or "'))}</strong> — narcotic or controlled —
             ranked by fills in the last 180 days. Everything else dispensed is left out.
             You still confirm each one before it enters the register.`
          : (res.reason
              ? _narcEsc(res.reason)
              : `Ranked by fills in the last 180 days, <strong>unfiltered</strong> — judge each drug
                 yourself.`);
        this._drawSuggestions(box, res.rows, note);
      } catch (e) {
        box.innerHTML = `<div style="color:var(--danger);font-size:13px;">${SettingsLink.linkify(_narcEsc(e.message))}</div>`;
      }
    });
  }

  _drawSuggestions(box, all, note) {
    if (!all.length) {
      box.innerHTML = `<div style="background:var(--surface2);border:1px solid var(--border);
        border-radius:var(--radius);padding:12px 14px;font-size:13px;color:var(--text-muted);">
        Nothing to suggest — everything found is already in the register.</div>`;
      return;
    }
    /* The McKesson catalogue can offer hundreds of candidates at once, and each
       row carries a <select>. Draw a page of them: a table of a thousand
       drop-downs is slow to build and nobody reads it anyway. Added drugs drop
       out of the suggestions, so pressing the button again brings the next
       page — no paging state to keep. */
    const CAP  = 150;
    const list = all.slice(0, CAP);
    const more = all.length - list.length;
    box.innerHTML = `
      <div style="background:var(--surface2);border:1px solid var(--border);border-radius:var(--radius);padding:14px;">
        <div style="font-size:12px;color:var(--text-muted);margin-bottom:10px;line-height:1.55;">${note}</div>
        <div style="font-size:12px;margin-bottom:8px;">
          <strong>${all.length} candidate${all.length === 1 ? '' : 's'}</strong> not yet in the register${
            more > 0 ? ` — showing the first ${list.length}. Add the ones you want, then press the
              suggestion button again for the remaining ${more}.` : '.'}
        </div>
        <div style="max-height:320px;overflow:auto;">
        <table class="table" style="width:100%;font-size:12px;">
          <thead><tr><th style="width:28px;"></th><th>Drug</th><th>DIN</th><th>Why</th>
            <th>Class</th></tr></thead>
          <tbody>${list.map((s, i) => `
            <tr>
              <td><input type="checkbox" data-sug="${i}" /></td>
              <td>${_narcEsc(s.drug_name || '(no name)')}</td>
              <td style="font-family:monospace;">${_narcEsc(s.din || '—')}</td>
              <td style="color:var(--text-muted);">${_narcEsc(s.why || '')}</td>
              <td><select data-sugclass="${i}" style="padding:3px 5px;font-size:12px;">
                ${Object.entries(Narcotics.CLASSES).map(([k, v]) =>
                  `<option value="${k}"${k === s.drug_class ? ' selected' : ''}>${_narcEsc(v)}</option>`).join('')}
              </select></td>
            </tr>`).join('')}</tbody>
        </table>
        </div>
        <div style="margin-top:10px;display:flex;gap:8px;align-items:center;">
          <button class="btn btn-sm btn-primary" id="nr-sug-add">Add the ticked drugs</button>
          <button class="btn btn-sm btn-outline" id="nr-sug-all">Tick all ${list.length} shown</button>
          <span id="nr-sug-status" style="font-size:12px;"></span>
        </div>
      </div>`;

    box.querySelector('#nr-sug-all').addEventListener('click', () =>
      box.querySelectorAll('[data-sug]').forEach(cb => { cb.checked = true; }));

    const addBtn = box.querySelector('#nr-sug-add');
    addBtn.addEventListener('click', () => {
      const status = box.querySelector('#nr-sug-status');
      /* ONE call, so the database is written once however many are ticked.
         A loop of DB.saveNarcoticDrug() rewrote and re-encrypted the whole
         database per drug — ticking a full narcotic list is what hung the app
         for half an hour and left it unable to take a scan (see _persist()
         in db.js). */
      const picked = [...box.querySelectorAll('[data-sug]:checked')].map(cb => {
        const i = parseInt(cb.dataset.sug, 10);
        const s = list[i];
        return {
          din: s.din, drug_name: s.drug_name, form: s.form || null,
          pack_size: s.pack_size || null,
          drug_class: box.querySelector(`[data-sugclass="${i}"]`).value,
          product_id: s.product_id || null,
          custom_product_id: s.custom_product_id || null,
          mckesson_item_no: s.mckesson_item_no || null,
          source: s.source || 'manual',
          notes: s.why ? `Added from a suggestion — ${s.why}` : null,
        };
      });
      if (!picked.length) {
        status.innerHTML = '<span style="color:var(--text-muted);">Tick the drugs to add first.</span>';
        return;
      }
      addBtn.disabled = true;
      status.innerHTML = `<span style="color:var(--text-muted);">Adding ${picked.length}…</span>`;
      let res;
      try {
        res = DB.saveNarcoticDrugs(picked);
      } catch (e) {
        addBtn.disabled = false;
        status.innerHTML = `<span style="color:var(--danger);">Nothing was added — ${_narcEsc(e.message)}</span>`;
        return;
      }
      Audit.log('NARC_REGISTER', `Added ${res.added} drug(s) to the narcotic register`);
      // Say what did NOT go in as well as what did; a count on its own hides a
      // row the database refused.
      status.innerHTML = `<span style="color:var(--success);">✓ Added ${res.added}.</span>` +
        (res.failed.length
          ? ` <span style="color:var(--danger);">${res.failed.length} could not be added
              (${_narcEsc(res.failed[0].reason)}).</span>`
          : '');
      setTimeout(() => this._renderTab(), 600);
    });
  }

  _drugModal(ndId) {
    const d = ndId ? DB.narcDrug(ndId) : null;
    const ov = document.createElement('div');
    ov.className = 'modal-overlay';
    ov.style.zIndex = '9600';
    const v = (k, dflt = '') => _narcEsc(d && d[k] != null ? d[k] : dflt);
    ov.innerHTML = `
      <div class="modal" style="max-width:620px;">
        <h3 style="margin:0 0 12px;">${d ? 'Edit' : 'Add'} a register drug</h3>
        <div style="display:grid;grid-template-columns:2fr 1fr;gap:12px;">
          <div class="form-group"><label>Drug name <span style="color:var(--danger);">*</span></label>
            <input id="nd-name" style="width:100%;" value="${v('drug_name')}" placeholder="e.g. Hydromorphone" /></div>
          <div class="form-group"><label>Strength</label>
            <input id="nd-strength" style="width:100%;" value="${v('strength')}" placeholder="2 mg" /></div>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px;">
          <div class="form-group"><label>DIN</label>
            <input id="nd-din" style="width:100%;" value="${v('din')}" />
            <div style="font-size:11px;color:var(--text-muted);margin-top:3px;">
              Needed to match WinRx fills. Without it, dispenses can't be imported.</div></div>
          <div class="form-group"><label>Form</label>
            <input id="nd-form" style="width:100%;" value="${v('form')}" placeholder="tablet" /></div>
          <div class="form-group"><label>Class</label>
            <select id="nd-class" style="width:100%;">
              ${Object.entries(Narcotics.CLASSES).map(([k, label]) =>
                `<option value="${k}"${d && d.drug_class === k ? ' selected' : ''}>${_narcEsc(label)}</option>`).join('')}
            </select></div>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px;">
          <div class="form-group"><label>Pack size</label>
            <input id="nd-pack" type="number" step="any" style="width:100%;" value="${v('pack_size')}" />
            <div style="font-size:11px;color:var(--text-muted);margin-top:3px;">Units per package.</div></div>
          <div class="form-group"><label>Unit</label>
            <input id="nd-unit" style="width:100%;" value="${v('unit_label', 'tablet')}" /></div>
          <div class="form-group"><label>Count every (days)</label>
            <input id="nd-days" type="number" style="width:100%;" value="${v('count_every_days')}" placeholder="default" /></div>
        </div>
        <div class="form-group"><label>McKesson item #</label>
          <input id="nd-item" style="width:100%;" value="${v('mckesson_item_no')}" />
          <div style="font-size:11px;color:var(--text-muted);margin-top:3px;">
            Lets a received McKesson invoice post straight into this drug's ledger.</div></div>
        <div class="form-group"><label>Notes</label>
          <input id="nd-notes" style="width:100%;" value="${v('notes')}" /></div>
        <div id="nd-err" style="color:var(--danger);font-size:13px;min-height:18px;"></div>
        <div style="display:flex;gap:8px;justify-content:flex-end;">
          <button class="btn btn-outline" id="nd-cancel">Cancel</button>
          <button class="btn btn-primary" id="nd-save">Save</button>
        </div>
      </div>`;
    document.body.appendChild(ov);
    ov.querySelector('#nd-cancel').addEventListener('click', () => ov.remove());
    ov.querySelector('#nd-save').addEventListener('click', () => {
      try {
        DB.saveNarcoticDrug({
          nd_id: ndId || undefined,
          drug_name: ov.querySelector('#nd-name').value.trim(),
          strength: ov.querySelector('#nd-strength').value.trim(),
          din: ov.querySelector('#nd-din').value.trim(),
          form: ov.querySelector('#nd-form').value.trim(),
          drug_class: ov.querySelector('#nd-class').value,
          pack_size: ov.querySelector('#nd-pack').value,
          unit_label: ov.querySelector('#nd-unit').value.trim(),
          count_every_days: ov.querySelector('#nd-days').value,
          mckesson_item_no: ov.querySelector('#nd-item').value.trim(),
          notes: ov.querySelector('#nd-notes').value.trim(),
          product_id: d ? d.product_id : null,
          custom_product_id: d ? d.custom_product_id : null,
          source: d ? d.source : 'manual',
          active: d ? d.active : 1,
        });
        Audit.log('NARC_REGISTER',
          `${ndId ? 'Edited' : 'Added'} register drug ${ov.querySelector('#nd-name').value.trim()}`);
        ov.remove();
        this._renderTab();
      } catch (e) { ov.querySelector('#nd-err').textContent = e.message; }
    });
  }

  /* ── Register page (the binder page) ──────────────────────────────────── */
  async _renderLedger(c) {
    const drugs = DB.narcDrugs({ activeOnly: false });
    if (!drugs.length) {
      c.innerHTML = `<div style="padding:24px;color:var(--text-muted);">Add drugs to the register first.</div>`;
      return;
    }
    if (!this._ndId || !drugs.some(d => d.nd_id === this._ndId)) this._ndId = drugs[0].nd_id;

    c.innerHTML = `
      <div style="padding:18px;">
        <div style="display:flex;gap:8px;align-items:flex-end;flex-wrap:wrap;margin-bottom:14px;">
          <div><label style="font-size:11px;text-transform:uppercase;color:var(--text-muted);">Drug</label>
            <select id="nl-drug" style="min-width:260px;padding:6px 8px;display:block;margin-top:3px;">
              ${drugs.map(d => `<option value="${d.nd_id}"${d.nd_id === this._ndId ? ' selected' : ''}>
                ${_narcEsc(d.drug_name)}${d.strength ? ' ' + _narcEsc(d.strength) : ''}${d.active ? '' : ' (retired)'}
              </option>`).join('')}
            </select></div>
          <div><label style="font-size:11px;text-transform:uppercase;color:var(--text-muted);">From</label>
            <input type="date" id="nl-from" value="${this._from}" style="display:block;margin-top:3px;padding:6px 8px;" /></div>
          <div><label style="font-size:11px;text-transform:uppercase;color:var(--text-muted);">To</label>
            <input type="date" id="nl-to" value="${this._to}" style="display:block;margin-top:3px;padding:6px 8px;" /></div>
          <button class="btn btn-sm btn-outline" id="nl-month">This month</button>
          <button class="btn btn-sm btn-outline" id="nl-year">This year</button>
          <button class="btn btn-sm btn-outline" id="nl-all">All time</button>
          <span style="flex:1;"></span>
          <button class="btn btn-sm btn-outline" id="nl-csv">&#11015; CSV</button>
          <button class="btn btn-sm btn-primary" id="nl-print">&#128438; Print the page</button>
        </div>
        <div id="nl-body"></div>
      </div>`;

    const draw = () => {
      const page = Narcotics.register(this._ndId, {
        from: this._from || null, to: this._to || null, includeVoided: true,
      });
      const unit = page.unit;
      c.querySelector('#nl-body').innerHTML = `
        <div style="display:flex;gap:16px;flex-wrap:wrap;margin-bottom:12px;font-size:13px;">
          <div><span style="color:var(--text-muted);">Opening</span>
            <strong style="margin-left:6px;">${page.opening} ${_narcEsc(unit)}</strong></div>
          <div><span style="color:var(--text-muted);">Closing</span>
            <strong style="margin-left:6px;${page.closing < 0 ? 'color:var(--danger);' : ''}">${page.closing} ${_narcEsc(unit)}</strong></div>
          <div><span style="color:var(--text-muted);">Movements</span>
            <strong style="margin-left:6px;">${page.rows.filter(r => r.entry_type !== 'count').length}</strong></div>
        </div>
        <div style="overflow:auto;">
        <table class="table" style="width:100%;font-size:12px;">
          <thead><tr>
            <th>Date</th><th>What</th><th>Rx / Ref</th><th>Patient / Supplier</th>
            <th style="text-align:right;">In</th><th style="text-align:right;">Out</th>
            <th style="text-align:right;">Balance</th><th>Signed</th><th></th>
          </tr></thead>
          <tbody>
            <tr style="background:var(--surface2);">
              <td colspan="6"><em>Balance brought forward</em></td>
              <td style="text-align:right;font-weight:700;">${page.opening}</td><td colspan="2"></td>
            </tr>
            ${page.rows.map(r => {
              if (r.entry_type === 'count') {
                const v = r.variance;
                return `<tr style="background:${Math.abs(v) < 1e-9 ? '#e7f5ec' : '#fdecea'};${r.voided ? 'opacity:.5;' : ''}">
                  <td>${_narcEsc(String(r.entry_date).slice(0, 10))}</td>
                  <td colspan="5"><strong>Physical count</strong> — counted ${r.counted_qty},
                    book said ${r.expected_qty}
                    ${Math.abs(v) < 1e-9 ? '(matched)' : `<strong>(difference ${_narcSigned(v)})</strong>`}</td>
                  <td></td>
                  <td>${_narcEsc(r.rph_name || r.staff_name || '')}</td><td></td></tr>`;
              }
              const q = r.qty_signed;
              return `<tr style="${r.voided ? 'opacity:.5;text-decoration:line-through;' : ''}">
                <td>${_narcEsc(String(r.entry_date).slice(0, 10))}</td>
                <td>${_narcEsc(r.type_label)}${r.reason ? `<div style="font-size:11px;color:var(--text-muted);">${_narcEsc(r.reason)}</div>` : ''}</td>
                <td style="font-family:monospace;">${_narcEsc(r.rx_number || r.invoice_no || r.source_ref || '')}</td>
                <td>${_narcEsc(r.patient_name || r.supplier || '')}${r.lot_number ? `<div style="font-size:11px;color:var(--text-muted);">Lot ${_narcEsc(r.lot_number)}</div>` : ''}</td>
                <td style="text-align:right;">${q > 0 ? q : ''}</td>
                <td style="text-align:right;">${q < 0 ? Math.abs(q) : ''}</td>
                <td style="text-align:right;font-weight:600;">${r.voided ? '' : r.running}</td>
                <td>${_narcEsc(r.who || '')}</td>
                <td style="text-align:right;">${r.voided
                  ? `<span style="font-size:10px;" title="${_narcEsc(r.voided_reason || '')}">voided</span>`
                  : (r.source === 'manual'
                      ? `<button class="btn btn-sm btn-outline" data-void="${r.entry_id}">Void</button>` : '')}</td>
              </tr>`;
            }).join('') || `<tr><td colspan="9" style="padding:14px;color:var(--text-muted);">
                No movements in this period.</td></tr>`}
          </tbody>
        </table>
        </div>
        <div style="margin-top:10px;font-size:12px;color:var(--text-muted);max-width:820px;">
          A struck-through row was voided — it is kept on the page on purpose and does not count
          towards the balance. Imported dispenses can't be voided here; correct them in WinRx and
          record the difference as an adjustment.
        </div>`;

      c.querySelectorAll('[data-void]').forEach(b =>
        b.addEventListener('click', () => this._voidModal(parseInt(b.dataset.void, 10), draw)));

      c.querySelector('#nl-csv').onclick = () => {
        _csvDownload([
          ['Date', 'Type', 'Rx/Ref', 'Patient/Supplier', 'Lot', 'In', 'Out', 'Balance',
           'Signed', 'Reason', 'Voided', 'Void reason'],
          ['', 'Balance brought forward', '', '', '', '', '', page.opening, '', '', '', ''],
          ...page.rows.map(r => [
            String(r.entry_date).slice(0, 10),
            r.entry_type === 'count'
              ? `Physical count (counted ${r.counted_qty}, book ${r.expected_qty})` : r.type_label,
            r.rx_number || r.invoice_no || r.source_ref || '',
            r.patient_name || r.supplier || '', r.lot_number || '',
            r.qty_signed > 0 ? r.qty_signed : '', r.qty_signed < 0 ? Math.abs(r.qty_signed) : '',
            r.voided || r.entry_type === 'count' ? '' : r.running,
            r.who || '', r.reason || '', r.voided ? 'yes' : '', r.voided_reason || '']),
        ], `narcotic_register_${(page.drug.drug_name || 'drug').replace(/\W+/g, '_')}_${_narcToday()}.csv`);
      };

      c.querySelector('#nl-print').onclick = () => {
        const d = page.drug;
        ReportPrint.printReport([
          { type: 'html', html: `<p style="font-size:13px;">
              <strong>${_narcEsc(d.drug_name)}${d.strength ? ' ' + _narcEsc(d.strength) : ''}</strong>
              ${d.form ? ' · ' + _narcEsc(d.form) : ''}
              ${d.din ? ' · DIN ' + _narcEsc(d.din) : ''}
              · ${_narcEsc(Narcotics.classLabel(d.drug_class))}<br>
              Opening balance ${page.opening} ${_narcEsc(unit)} &nbsp;·&nbsp;
              Closing balance <strong>${page.closing} ${_narcEsc(unit)}</strong></p>` },
          { type: 'table',
            headers: ['Date', 'What', 'Rx / Ref', 'Patient / Supplier',
              { label: 'In', right: true }, { label: 'Out', right: true },
              { label: 'Balance', right: true }, 'Signed'],
            rows: [['', 'Balance brought forward', '', '', '', '', String(page.opening), ''],
              ...page.rows.map(r => r.entry_type === 'count'
                ? [String(r.entry_date).slice(0, 10),
                   `PHYSICAL COUNT — counted ${r.counted_qty}, book ${r.expected_qty}` +
                   (Math.abs(r.variance) < 1e-9 ? ' (matched)' : ` (difference ${_narcSigned(r.variance)})`),
                   '', '', '', '', '', r.rph_name || r.staff_name || '']
                : [String(r.entry_date).slice(0, 10),
                   (r.voided ? '[VOIDED] ' : '') + r.type_label + (r.reason ? ' — ' + r.reason : ''),
                   r.rx_number || r.invoice_no || r.source_ref || '',
                   r.patient_name || r.supplier || '',
                   r.qty_signed > 0 ? String(r.qty_signed) : '',
                   r.qty_signed < 0 ? String(Math.abs(r.qty_signed)) : '',
                   r.voided ? '' : String(r.running), r.who || ''])] },
          { type: 'html', html: `<p style="margin-top:20px;font-size:11px;">
              Voided entries are shown and do not count towards the balance.<br><br>
              Reviewed by: ______________________  CPBC #: ____________  Date: ____________</p>` },
        ], { title: 'Narcotic Register Page',
             period: `${page.from || 'start'} to ${page.to || _narcToday()}` },
          { orientation: 'landscape' });
      };
    };

    const resetAndDraw = () => { draw(); };
    c.querySelector('#nl-drug').addEventListener('change', e => {
      this._ndId = parseInt(e.target.value, 10); resetAndDraw();
    });
    c.querySelector('#nl-from').addEventListener('change', e => { this._from = e.target.value; resetAndDraw(); });
    c.querySelector('#nl-to').addEventListener('change',   e => { this._to   = e.target.value; resetAndDraw(); });
    c.querySelector('#nl-month').addEventListener('click', () => {
      this._from = _narcMonthStart(); this._to = _narcToday();
      c.querySelector('#nl-from').value = this._from; c.querySelector('#nl-to').value = this._to; draw();
    });
    c.querySelector('#nl-year').addEventListener('click', () => {
      this._from = _narcToday().slice(0, 4) + '-01-01'; this._to = _narcToday();
      c.querySelector('#nl-from').value = this._from; c.querySelector('#nl-to').value = this._to; draw();
    });
    c.querySelector('#nl-all').addEventListener('click', () => {
      this._from = ''; this._to = '';
      c.querySelector('#nl-from').value = ''; c.querySelector('#nl-to').value = ''; draw();
    });
    draw();
  }

  /* ── WinRx dispense sync ───────────────────────────────────────────────── */
  async _renderSync(c) {
    const drugs = DB.narcDrugs({ activeOnly: true });
    const withDin = drugs.filter(d => d.din);
    const last = await Config.get('narc_last_sync');

    c.innerHTML = `
      <div style="padding:18px;max-width:860px;">
        <h3 style="margin:0 0 4px;">Import dispenses from WinRx</h3>
        <p style="color:var(--text-muted);font-size:13px;margin:0 0 16px;line-height:1.6;">
          WinRx is where dispensing happens, so it is the authority on what left the shelf. This pulls
          the fills for the registered drugs and writes them into the count book as
          <em>Dispensed (Rx)</em> movements. It is safe to run as often as you like — each fill is
          keyed by its WinRx fill id, so running it twice cannot count a fill twice.
        </p>

        <div style="background:var(--surface2);border:1px solid var(--border);border-radius:var(--radius);padding:16px;">
          <div style="display:flex;gap:12px;align-items:flex-end;flex-wrap:wrap;">
            <div><label style="font-size:11px;text-transform:uppercase;color:var(--text-muted);">From</label>
              <input type="date" id="ns-from" value="${_narcMonthStart()}" style="display:block;margin-top:3px;padding:6px 8px;" /></div>
            <div><label style="font-size:11px;text-transform:uppercase;color:var(--text-muted);">To</label>
              <input type="date" id="ns-to" value="${_narcToday()}" style="display:block;margin-top:3px;padding:6px 8px;" /></div>
            <button class="btn btn-primary" id="ns-run">&#128260; Import dispenses</button>
          </div>
          <div style="margin-top:10px;font-size:12px;color:var(--text-muted);">
            ${withDin.length} of ${drugs.length} registered drug(s) have a DIN and can be matched.
            ${last ? `Last import: ${_narcEsc(String(last))}.` : 'Never imported.'}
          </div>
          ${withDin.length < drugs.length ? `
            <div style="margin-top:8px;background:#fff3cd;color:#664d03;border-radius:var(--radius);
                  padding:8px 12px;font-size:12px;">
              ${drugs.length - withDin.length} registered drug(s) have no DIN, so their WinRx fills
              cannot be found and their balance will only ever reflect what is entered by hand.
              Add the DIN in the Drug Register.
            </div>` : ''}
        </div>

        <div id="ns-out" style="margin-top:16px;"></div>

        <div style="margin-top:20px;font-size:12px;color:var(--text-muted);line-height:1.6;">
          <strong>A reversed fill is recorded twice, on purpose</strong> — once as the dispense and once
          as the reversal, each on its own date. The drug did leave the shelf and come back, and a
          count book that shows neither has lost two real movements. Accounts Receivable filters
          reversals out because no money is owed on one; inventory must not.
        </div>
      </div>`;

    c.querySelector('#ns-run').addEventListener('click', async () => {
      const btn = c.querySelector('#ns-run');
      const out = c.querySelector('#ns-out');
      btn.disabled = true; btn.textContent = 'Importing…';
      out.innerHTML = '';
      try {
        const res = await Narcotics.syncWinRx({
          from: c.querySelector('#ns-from').value || null,
          to:   c.querySelector('#ns-to').value   || null,
          staff_name: Auth.current()?.name || null,
        });
        await Config.set('narc_last_sync', _narcNow());
        Audit.log('NARC_SYNC', `Imported ${res.imported} WinRx dispense movement(s)`);

        out.innerHTML = `
          <div style="background:${res.imported ? '#d1e7dd' : 'var(--surface2)'};
                border:1px solid var(--border);border-radius:var(--radius);padding:14px;">
            <div style="font-weight:600;margin-bottom:6px;">
              ${res.message ? _narcEsc(res.message)
                : `✓ ${res.imported} movement(s) added to the count book.`}
            </div>
            <div style="font-size:12px;color:var(--text-muted);line-height:1.7;">
              ${res.fills != null ? `WinRx returned ${res.fills} fill(s) for ${res.dins} DIN(s).<br>` : ''}
              ${res.skipped ? `Already in the book: ${res.skipped.duplicate} ·
                 not in the register: ${res.skipped.unregistered} ·
                 no quantity: ${res.skipped.noQty}` : ''}
            </div>
          </div>
          ${(res.unregistered || []).length ? `
            <div style="margin-top:14px;background:#fff3cd;color:#664d03;border-radius:var(--radius);padding:14px;">
              <strong>${res.unregistered.length} drug(s) have been dispensed recently but are not
              in the register</strong>, so nothing is being counted for them. This is the safety net
              against a narcotic nobody added: it comes from WinRx's full dispensing history, not from
              the import above, because the import only ever asks about drugs you have already
              registered. If any of these is a narcotic or a controlled drug, add it in the Drug
              Register — then re-run this import and its fills will be picked up.
              <div style="max-height:220px;overflow:auto;margin-top:8px;">
              <table class="table" style="width:100%;font-size:12px;background:#fff;">
                <thead><tr><th>DIN</th><th>Drug</th><th style="text-align:right;">Fills</th>
                  <th style="text-align:right;">Qty</th></tr></thead>
                <tbody>${res.unregistered
                  .sort((a, b) => b.fills - a.fills).slice(0, 100).map(u => `
                  <tr><td style="font-family:monospace;">${_narcEsc(u.din)}</td>
                    <td>${_narcEsc(u.drug_name || '—')}</td>
                    <td style="text-align:right;">${u.fills}</td>
                    <td style="text-align:right;">${u.qty}</td></tr>`).join('')}</tbody>
              </table>
              </div>
            </div>` : ''}`;
        this._refreshHeadBadge();
      } catch (e) {
        out.innerHTML = `<div style="color:var(--danger);font-size:13px;">
          ${SettingsLink.linkify(_narcEsc(e.message))}</div>`;
      } finally {
        btn.disabled = false; btn.textContent = '🔄 Import dispenses';
      }
    });
  }

  /* ── Reconciliation ───────────────────────────────────────────────────── */
  async _renderReconcile(c) {
    await this._loadPerms();
    const open = Narcotics.openVariances();
    const from = this._from || _narcMonthStart();
    const to   = this._to   || _narcToday();
    const recon = Narcotics.periodReconciliation({ from, to });
    const loss  = Narcotics.lossSummary({ from, to });

    c.innerHTML = `
      <div style="padding:18px;">
        <h3 style="margin:0 0 14px;">Reconciliation</h3>

        <div style="margin-bottom:20px;">
          <h4 style="margin:0 0 8px;">Unresolved discrepancies</h4>
          ${open.length ? `
            <div style="overflow:auto;">
            <table class="table" style="width:100%;font-size:13px;">
              <thead><tr><th>Counted on</th><th>Drug</th>
                <th style="text-align:right;">Counted</th><th style="text-align:right;">Book said</th>
                <th style="text-align:right;">Difference</th><th>Counted by</th><th></th></tr></thead>
              <tbody>${open.map(o => `
                <tr style="background:#fdecea;">
                  <td>${_narcEsc(String(o.entry_date).slice(0, 10))}</td>
                  <td><strong>${_narcEsc(o.drug_name)}</strong>${o.strength ? ' ' + _narcEsc(o.strength) : ''}</td>
                  <td style="text-align:right;">${o.counted_qty}</td>
                  <td style="text-align:right;">${o.expected_qty}</td>
                  <td style="text-align:right;font-weight:700;color:var(--danger);">${_narcSigned(o.variance)}</td>
                  <td>${_narcEsc(o.rph_name || o.staff_name || '')}</td>
                  <td style="text-align:right;">
                    <button class="btn btn-sm btn-primary" data-rc="${o.entry_id}">Resolve</button></td>
                </tr>`).join('')}</tbody>
            </table>
            </div>`
            : `<div style="background:#d1e7dd;color:#0f5132;border-radius:var(--radius);padding:10px 14px;font-size:13px;">
                 ✓ Every count is either matched or settled by a signed adjustment.</div>`}
        </div>

        <div style="display:flex;gap:8px;align-items:flex-end;flex-wrap:wrap;margin-bottom:12px;">
          <div><label style="font-size:11px;text-transform:uppercase;color:var(--text-muted);">From</label>
            <input type="date" id="nrc-from" value="${from}" style="display:block;margin-top:3px;padding:6px 8px;" /></div>
          <div><label style="font-size:11px;text-transform:uppercase;color:var(--text-muted);">To</label>
            <input type="date" id="nrc-to" value="${to}" style="display:block;margin-top:3px;padding:6px 8px;" /></div>
          <span style="flex:1;"></span>
          <button class="btn btn-sm btn-outline" id="nrc-csv">&#11015; CSV</button>
          <button class="btn btn-sm btn-primary" id="nrc-print">&#128438; Print</button>
        </div>

        <h4 style="margin:0 0 8px;">Period reconciliation</h4>
        <div style="overflow:auto;">
        <table class="table" style="width:100%;font-size:12px;">
          <thead><tr><th>Drug</th>
            <th style="text-align:right;">Opening</th><th style="text-align:right;">Received</th>
            <th style="text-align:right;">Dispensed</th><th style="text-align:right;">Returned to stock</th>
            <th style="text-align:right;">Loss/expiry</th><th style="text-align:right;">Out</th>
            <th style="text-align:right;">Adjusted</th><th style="text-align:right;">Closing</th>
            <th style="text-align:right;">Counts</th></tr></thead>
          <tbody>${recon.map(r => `
            <tr><td>${_narcEsc(r.drug_name)}${r.strength ? ' ' + _narcEsc(r.strength) : ''}</td>
              <td style="text-align:right;">${r.opening}</td>
              <td style="text-align:right;">${r.received || ''}</td>
              <td style="text-align:right;">${r.dispensed || ''}</td>
              <td style="text-align:right;">${r.reversed || ''}</td>
              <td style="text-align:right;${r.lost ? 'color:var(--danger);font-weight:600;' : ''}">${r.lost || ''}</td>
              <td style="text-align:right;">${r.returned || ''}</td>
              <td style="text-align:right;${r.adjusted ? 'font-weight:600;' : ''}">${r.adjusted ? _narcSigned(r.adjusted) : ''}</td>
              <td style="text-align:right;font-weight:700;${r.closing < 0 ? 'color:var(--danger);' : ''}">${r.closing}</td>
              <td style="text-align:right;">${r.counts || ''}</td></tr>`).join('')
            || `<tr><td colspan="10" style="padding:14px;color:var(--text-muted);">No registered drugs.</td></tr>`}
          </tbody>
        </table>
        </div>

        <h4 style="margin:22px 0 8px;">Loss, breakage and expiry in this period</h4>
        ${loss.rows.length ? `
          ${loss.reportable.length ? `
            <div style="background:#f8d7da;color:#842029;border-radius:var(--radius);padding:10px 14px;
                  font-size:13px;margin-bottom:10px;">
              <strong>${loss.reportable.length} loss/theft entr${loss.reportable.length === 1 ? 'y' : 'ies'}
              in this period.</strong> Loss or theft of a controlled substance must be reported to
              Health Canada within 10 days of discovery. These are your inventory records — the report
              itself is filed separately.
            </div>` : ''}
          <table class="table" style="width:100%;font-size:12px;">
            <thead><tr><th>Date</th><th>Drug</th><th>What</th>
              <th style="text-align:right;">Units</th><th>Reason</th><th>Pharmacist</th></tr></thead>
            <tbody>${loss.rows.map(r => `
              <tr><td>${_narcEsc(String(r.entry_date).slice(0, 10))}</td>
                <td>${_narcEsc(r.drug_name)}</td><td>${_narcEsc(r.type_label)}</td>
                <td style="text-align:right;">${r.units}</td>
                <td>${_narcEsc(r.reason || '')}</td>
                <td>${_narcEsc(r.rph_name || '')}</td></tr>`).join('')}</tbody>
          </table>`
        : `<div style="color:var(--text-muted);font-size:13px;">None recorded in this period.</div>`}
      </div>`;

    c.querySelectorAll('[data-rc]').forEach(b =>
      b.addEventListener('click', () => {
        const id = parseInt(b.dataset.rc, 10);
        const o  = open.find(x => x.entry_id === id);
        this._reconcileModal(id,
          { drug_name: o.drug_name, strength: o.strength, unit_label: o.unit_label || 'unit' },
          { counted: o.counted_qty, expected: o.expected_qty, variance: o.variance });
      }));

    const reload = () => {
      this._from = c.querySelector('#nrc-from').value;
      this._to   = c.querySelector('#nrc-to').value;
      this._renderTab();
    };
    c.querySelector('#nrc-from').addEventListener('change', reload);
    c.querySelector('#nrc-to').addEventListener('change', reload);

    c.querySelector('#nrc-csv').addEventListener('click', () => {
      _csvDownload([
        ['Drug', 'Strength', 'Class', 'Unit', 'Opening', 'Received', 'Dispensed',
         'Returned to stock', 'Loss/expiry', 'Out', 'Adjusted', 'Closing', 'Counts'],
        ...recon.map(r => [r.drug_name, r.strength, r.class_label, r.unit, r.opening, r.received,
          r.dispensed, r.reversed, r.lost, r.returned, r.adjusted, r.closing, r.counts]),
      ], `narcotic_reconciliation_${from}_${to}.csv`);
    });

    c.querySelector('#nrc-print').addEventListener('click', () => {
      ReportPrint.printReport([
        open.length ? { type: 'table', title: 'Unresolved discrepancies',
          headers: ['Counted on', 'Drug', { label: 'Counted', right: true },
            { label: 'Book said', right: true }, { label: 'Difference', right: true }, 'Counted by'],
          rows: open.map(o => [String(o.entry_date).slice(0, 10),
            `${o.drug_name}${o.strength ? ' ' + o.strength : ''}`,
            String(o.counted_qty), String(o.expected_qty), _narcSigned(o.variance),
            o.rph_name || o.staff_name || '']) } : { skip: true },
        { type: 'table', title: 'Period reconciliation',
          headers: ['Drug', { label: 'Opening', right: true }, { label: 'Received', right: true },
            { label: 'Dispensed', right: true }, { label: 'Returned', right: true },
            { label: 'Loss/expiry', right: true }, { label: 'Out', right: true },
            { label: 'Adjusted', right: true }, { label: 'Closing', right: true }],
          rows: recon.map(r => [`${r.drug_name}${r.strength ? ' ' + r.strength : ''}`,
            String(r.opening), String(r.received), String(r.dispensed), String(r.reversed),
            String(r.lost), String(r.returned), r.adjusted ? _narcSigned(r.adjusted) : '0',
            String(r.closing)]) },
        loss.rows.length ? { type: 'table', title: 'Loss, breakage and expiry',
          headers: ['Date', 'Drug', 'What', { label: 'Units', right: true }, 'Reason', 'Pharmacist'],
          rows: loss.rows.map(r => [String(r.entry_date).slice(0, 10), r.drug_name, r.type_label,
            String(r.units), r.reason || '', r.rph_name || '']) } : { skip: true },
        { type: 'html', html: `<p style="margin-top:20px;font-size:11px;">
            Reviewed by: ______________________  CPBC #: ____________  Date: ____________</p>` },
      ], { title: 'Narcotic Reconciliation', period: `${from} to ${to}` }, { orientation: 'landscape' });
    });
  }

  detach() { this._el = null; }
}

/* ── Small helpers, prefixed so they cannot collide with the other screens'
   own globals (settings.js and reports.js both define bare _dateStr/_esc). ── */
function _narcEsc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function _narcToday() {
  const d = new Date(), p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
function _narcNow() {
  const d = new Date(), p = n => String(n).padStart(2, '0');
  return `${_narcToday()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
function _narcMonthStart() { return _narcToday().slice(0, 7) + '-01'; }
/* Always shows the sign, because "3" and "-3" look alike in a hurry and the
   direction of a narcotic discrepancy is the whole point of reading it. */
function _narcSigned(n) {
  const v = Number(n) || 0;
  return (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v);
}
/* Staff who can counter-sign. Same rule as checklists.js: a License # is what
   makes someone a pharmacist here, because this app has no PHARMACIST role
   (ADMIN / MANAGER / CASHIER only) — see the 1.4.7 gotcha. */
function _narcPharmacists() {
  return (DB.getAllStaff ? DB.getAllStaff() : [])
    .filter(p => p.active && (p.license_number || p.role === 'PHARMACIST'));
}
