/* ============================================================
   utils/narcotics.js — Narcotic & controlled drug perpetual inventory.

   The count book. Balance = the sum of every non-voided movement for a drug,
   and this file is the ONLY place that sum is interpreted — balances, the
   printed register, the count sheet, the variance report and SettingsHealth all
   come through here. AR (gotcha 12) is the cautionary tale: two places adding up
   the same money is how the old app came to show two different balances, and a
   narcotic count that disagrees with itself is a regulatory problem, not a
   cosmetic one.

   Rules, and why each one is here:

   • A drug is counted because it is in the REGISTER, never because the app
     inferred it. WinRx and the McKesson catalogue only suggest candidates; a
     human confirms each one. An inferred narcotic list silently misses drugs,
     and "we thought the column meant that" is not an answer during an audit.

   • The ledger is APPEND-ONLY. Corrections are new entries; a wrong entry is
     voided with a reason and the person's name, and stays on the printed page
     struck through. Nothing is edited or deleted, ever.

   • A PHYSICAL COUNT DOES NOT SET THE BALANCE. It records what was counted,
     what the book expected, and the difference. Bringing the book into line is
     a SEPARATE, signed adjustment that references the count. So a discrepancy
     is permanently visible after it is resolved — which is the entire purpose
     of a perpetual inventory. A count that silently overwrote the balance would
     erase exactly the evidence the regulation asks you to keep.

   • Signs are derived from the entry type, never passed in. A caller that gets
     to choose the sign is how 1.4.5 pushed +$1 to a terminal for a refund.

   • The WinRx sync is re-runnable. Dispenses are keyed by REFILLID, so running
     it twice cannot double-count a fill. A reversed fill (REREVDATE set) is
     recorded as the dispense AND a matching reversal, both dated — not as a
     missing dispense, because the drug did leave the shelf and come back.

   Loss or theft is a reportable event in Canada (Health Canada, within 10 days
   of discovery). This file flags and totals it; it does not file the report.
   ============================================================ */

const Narcotics = (() => {

  /* Movement types. `dir` is the sign the type always carries, so no caller
     decides it. 'count' is 0 — see the rule above. */
  const TYPES = {
    receipt:      { label: 'Received',           dir: +1, group: 'in'  },
    reversal:     { label: 'Rx reversed',        dir: +1, group: 'in'  },
    refund:       { label: 'Sale refunded',      dir: +1, group: 'in'  },
    transfer_in:  { label: 'Transfer in',        dir: +1, group: 'in'  },
    count_adjust: { label: 'Count adjustment',   dir:  0, group: 'adj' },
    dispense:     { label: 'Dispensed (Rx)',     dir: -1, group: 'out' },
    sale:         { label: 'Sold at till',       dir: -1, group: 'out' },
    loss:         { label: 'Loss / theft',       dir: -1, group: 'out' },
    breakage:     { label: 'Breakage / spill',   dir: -1, group: 'out' },
    expiry:       { label: 'Expired / destroyed',dir: -1, group: 'out' },
    return:       { label: 'Returned to supplier', dir: -1, group: 'out' },
    transfer_out: { label: 'Transfer out',       dir: -1, group: 'out' },
    count:        { label: 'Physical count',     dir:  0, group: 'count' },
  };

  /* Types that must carry a pharmacist sign-off. A drug leaving the shelf
     without a patient behind it is the set a regulator looks at first. */
  const RPH_REQUIRED = ['loss', 'breakage', 'expiry', 'return',
                        'transfer_in', 'transfer_out', 'count_adjust'];
  const REASON_REQUIRED = ['loss', 'breakage', 'expiry', 'adjustment', 'count_adjust'];

  const CLASSES = {
    narcotic:   'Narcotic',
    controlled: 'Controlled',
    targeted:   'Targeted (benzodiazepine)',
    btc:        'Behind-the-counter (Sch. II)',
  };

  const DEFAULT_COUNT_DAYS = 30;

  /* Injected for tests; the app uses the globals. */
  let _deps = null;
  function _setDeps(d) { _deps = d; }
  function _DB()     { return (_deps && _deps.DB)     || (typeof DB     !== 'undefined' ? DB     : null); }
  function _API()    { return (_deps && _deps.API)    || (typeof PharmacyDashboardAPI !== 'undefined' ? PharmacyDashboardAPI : null); }
  function _Config() { return (_deps && _deps.Config) || (typeof Config !== 'undefined' ? Config : null); }

  function round3(n) { return Math.round((Number(n) || 0) * 1000) / 1000; }
  function num(n)    { const v = parseFloat(n); return Number.isFinite(v) ? v : 0; }

  /* DINs reach us from WinRx (a float), McKesson (a padded string), a scan and a
     typed box. Compare them stripped, the way AR.normRx does for Rx numbers. */
  function normDin(din) {
    const d = String(din == null ? '' : din).replace(/\D/g, '').replace(/^0+/, '');
    return d || null;
  }

  function typeLabel(t)  { return (TYPES[t] || {}).label || t; }
  function classLabel(c) { return CLASSES[c] || c; }
  function isOut(t)      { return (TYPES[t] || {}).dir === -1; }
  function needsRph(t)   { return RPH_REQUIRED.includes(t); }
  function needsReason(t){ return REASON_REQUIRED.includes(t); }

  function dateOnly(v) {
    if (!v) return null;
    return String(v instanceof Date ? _localIso(v) : v).slice(0, 10);
  }
  function _localIso(d) {
    const p = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T` +
           `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  }
  function _today() { return dateOnly(_localIso(new Date())); }

  /* Whole days between two YYYY-MM-DD dates. Parsed as a plain date string, not
     through new Date(), so a timezone cannot shift the day (gotcha 3). */
  function daysBetween(fromDay, toDay) {
    const p = s => {
      const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || ''));
      return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : null;
    };
    const a = p(fromDay), b = p(toDay);
    if (a == null || b == null) return null;
    return Math.round((b - a) / 86400000);
  }

  /* ── The balance table ────────────────────────────────────────────────────
     One row per registered drug: what the book says is on hand, when it was
     last counted, whether that count is overdue, and whether its last count
     left a variance nobody has settled.                                     */
  function balances({ asOf = null, globalCountDays = null } = {}) {
    const db   = _DB();
    const rows = db.narcBalanceRows();
    const cadence = num(globalCountDays) > 0 ? num(globalCountDays) : DEFAULT_COUNT_DAYS;
    const today = asOf ? dateOnly(asOf) : _today();

    /* Both of these used to be a query PER DRUG inside the map below, and this
       table is rebuilt on every tab change: with 70 drugs registered and a
       ledger full of imported WinRx fills, drawing the dashboard meant ~140
       ledger scans and the page took tens of seconds. Same numbers, two
       queries. The arithmetic itself is untouched and still only lives here. */
    const latestCounts = db.narcLatestCounts();
    const asOfBalances = asOf ? db.narcBalancesAsOf(today) : null;

    const out = rows.map(r => {
      const onHand = round3(asOf ? (asOfBalances.get(r.nd_id) || 0) : num(r.on_hand));
      const lastCountDay = dateOnly(r.last_count_at);
      const sinceCount   = lastCountDay ? daysBetween(lastCountDay, today) : null;
      const due = num(r.count_every_days) > 0 ? num(r.count_every_days) : cadence;

      // The newest count for this drug, and whether an adjustment settled it.
      const last    = latestCounts.get(r.nd_id) || null;
      const lastVar = last ? round3(num(last.counted_qty) - num(last.expected_qty)) : 0;
      const openVar = !!(last && Math.abs(lastVar) > 1e-9 && num(last.settled_n) === 0);

      return {
        nd_id: r.nd_id, din: r.din, drug_name: r.drug_name, strength: r.strength,
        form: r.form, unit_label: r.unit_label || 'unit', drug_class: r.drug_class,
        class_label: classLabel(r.drug_class),
        pack_size: r.pack_size, product_id: r.product_id,
        custom_product_id: r.custom_product_id, mckesson_item_no: r.mckesson_item_no,
        on_hand: onHand,
        negative: onHand < 0,          // a book balance below zero is always wrong
        move_count: num(r.move_count),
        never_counted: !lastCountDay,
        last_count_at: r.last_count_at || null,
        last_count_day: lastCountDay,
        days_since_count: sinceCount,
        count_due_days: due,
        count_overdue: lastCountDay ? sinceCount > due : num(r.move_count) > 0,
        last_move_at: r.last_move_at || null,
        last_count_id: last ? last.entry_id : null,
        last_variance: lastVar,
        open_variance: openVar,
      };
    });

    const summary = {
      drugs: out.length,
      overdue: out.filter(r => r.count_overdue).length,
      never_counted: out.filter(r => r.never_counted).length,
      open_variances: out.filter(r => r.open_variance).length,
      negative: out.filter(r => r.negative).length,
      total_units: round3(out.reduce((s, r) => s + r.on_hand, 0)),
    };
    return { rows: out, summary, asOf: today, cadence };
  }

  /* Every count with a variance that no adjustment has settled. This is the
     list a pharmacist has to work through, and the one SettingsHealth counts. */
  function openVariances() {
    const db = _DB();
    return db.narcCounts({})
      .map(c => ({
        ...c,
        variance: round3(num(c.counted_qty) - num(c.expected_qty)),
      }))
      .filter(c => Math.abs(c.variance) > 1e-9 && num(c.settled_n) === 0);
  }

  /* ── The register page for one drug ───────────────────────────────────────
     The binder page: every movement in order with a running balance carried
     down the column. The opening balance is everything before `from`, so a page
     for one month still starts from the right number.                       */
  function register(ndId, { from = null, to = null, includeVoided = true } = {}) {
    const db   = _DB();
    const drug = db.narcDrug(ndId);
    if (!drug) throw new Error('That drug is not in the narcotic register.');

    let opening = 0;
    if (from) {
      const prior = db.narcLedger({ ndId, to: _dayBefore(from), includeVoided: false });
      opening = round3(prior.reduce((s, e) => s + num(e.qty), 0));
    }

    let bal = opening;
    const rows = db.narcLedger({ ndId, from, to, includeVoided }).map(e => {
      const counted = e.entry_type === 'count';
      // A voided entry never moves the balance, but it is still printed.
      if (!e.voided && !counted) bal = round3(bal + num(e.qty));
      return {
        ...e,
        type_label: typeLabel(e.entry_type),
        qty_signed: counted ? null : num(e.qty),
        running: counted ? null : bal,
        variance: counted ? round3(num(e.counted_qty) - num(e.expected_qty)) : null,
        who: e.rph_name || e.staff_name || null,
      };
    });

    return {
      drug, opening, closing: round3(bal), rows,
      from: from || null, to: to || null,
      unit: drug.unit_label || 'unit',
    };
  }

  function _dayBefore(day) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(day || ''));
    if (!m) return day;
    const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]) - 86400000);
    return d.toISOString().slice(0, 10);
  }

  /* ── Physical count ───────────────────────────────────────────────────────
     Records the count and snapshots what the book expected AT THAT MOMENT. The
     expected figure is taken here rather than recomputed later, because a later
     movement would change the answer and make the variance unreproducible. */
  function recordCount(ndId, countedQty, { staff_name, rph_name, rph_license,
                                           note, entry_date } = {}) {
    const db = _DB();
    if (!db.narcDrug(ndId)) throw new Error('That drug is not in the narcotic register.');
    if (countedQty == null || countedQty === '' || !Number.isFinite(parseFloat(countedQty)))
      throw new Error('Enter the quantity you counted.');
    if (!rph_name) throw new Error('A physical count must be signed by the pharmacist who counted.');

    const day      = entry_date ? dateOnly(entry_date) : _today();
    const expected = round3(db.narcBalanceAsOf(ndId, day));
    const counted  = round3(parseFloat(countedQty));

    const id = db.addNarcoticEntry({
      nd_id: ndId, entry_type: 'count', qty: 0,
      entry_date: entry_date || undefined, source: 'manual',
      counted_qty: counted, expected_qty: expected,
      staff_name, rph_name, rph_license, note,
    });
    return { entry_id: id, counted, expected, variance: round3(counted - expected) };
  }

  /* Settle a count's variance with its own signed adjustment. The count row is
     untouched — the discrepancy stays on the page, and this entry says who
     accepted it and why. */
  function reconcileCount(countEntryId, { reason, rph_name, rph_license, staff_name, note } = {}) {
    const db    = _DB();
    const count = db.narcEntry(countEntryId);
    if (!count || count.entry_type !== 'count') throw new Error('That is not a physical count entry.');
    if (count.voided) throw new Error('That count has been voided.');
    if (!reason)   throw new Error('Say why the book is being adjusted — this is the audit trail.');
    if (!rph_name) throw new Error('A count adjustment must be signed by a pharmacist.');

    const already = db.narcCounts({ ndId: count.nd_id })
      .find(c => c.entry_id === countEntryId);
    if (already && num(already.settled_n) > 0)
      throw new Error('That count has already been reconciled.');

    const variance = round3(num(count.counted_qty) - num(count.expected_qty));
    if (Math.abs(variance) < 1e-9) throw new Error('That count had no variance to reconcile.');

    const id = db.addNarcoticEntry({
      nd_id: count.nd_id, entry_type: 'count_adjust', qty: variance,
      source: 'manual', count_id: countEntryId,
      reason, rph_name, rph_license, staff_name,
      note: note || `Reconciles count #${countEntryId}`,
    });
    return { entry_id: id, variance };
  }

  /* ── Movements typed in by staff ──────────────────────────────────────────
     receipt / loss / breakage / expiry / return / transfer. The guards here are
     the whole value of the function: a loss with no reason and no pharmacist is
     not a record of anything.                                               */
  function addMovement({ nd_id, entry_type, qty, packs, ...rest }) {
    const db   = _DB();
    const drug = db.narcDrug(nd_id);
    if (!drug) throw new Error('That drug is not in the narcotic register.');
    if (!TYPES[entry_type] || entry_type === 'count' || entry_type === 'count_adjust')
      throw new Error('Pick what kind of movement this is.');

    // Receipts are easier to enter as packages. pack_size converts them, and if
    // it is not set the number is taken as units rather than silently becoming 0.
    let units = num(qty);
    if ((units === 0) && num(packs) > 0) {
      if (!(num(drug.pack_size) > 0))
        throw new Error(`${drug.drug_name} has no pack size set, so packages can't be converted. ` +
                        'Enter the number of units, or set a pack size in the drug register.');
      units = num(packs) * num(drug.pack_size);
    }
    if (!(Math.abs(units) > 0)) throw new Error('Enter a quantity.');

    if (needsReason(entry_type) && !rest.reason)
      throw new Error(`A ${typeLabel(entry_type).toLowerCase()} entry needs a reason.`);
    if (needsRph(entry_type) && !rest.rph_name)
      throw new Error(`A ${typeLabel(entry_type).toLowerCase()} entry must be signed by a pharmacist.`);

    return db.addNarcoticEntry({ nd_id, entry_type, qty: units, ...rest });
  }

  /* ── WinRx dispense sync ──────────────────────────────────────────────────
     Turn WinRx fills into ledger entries. Pure: takes fills, returns entries,
     so the mapping is testable without SQL Server. `existingRefs` is the set of
     REFILLIDs already in the book, which is what makes the sync re-runnable.

     A reversed fill produces TWO entries. The drug physically left and came
     back, and a narcotic book that shows neither has lost both movements.    */
  function mapFills(fills, drugsByDin, existingRefs = new Set()) {
    const entries = [], skipped = { duplicate: 0, unregistered: 0, noQty: 0 };
    const unregistered = new Map();

    for (const f of (fills || [])) {
      const din  = normDin(f.DIN != null ? f.DIN : f.RXDIN);
      const drug = din ? drugsByDin.get(din) : null;
      if (!drug) {
        skipped.unregistered++;
        if (din) {
          if (!unregistered.has(din)) {
            unregistered.set(din, { din, drug_name: null, fills: 0, qty: 0 });
          }
          const u = unregistered.get(din);
          // The first fill for an unknown DIN may carry no drug name while a
          // later one does. Take the first name that turns up, otherwise the
          // pharmacist is shown a bare number to identify.
          if (!u.drug_name) u.drug_name = f.DrugName || f.DGDESC || null;
          u.fills++; u.qty = round3(u.qty + Math.abs(num(f.Qty != null ? f.Qty : f.REQTY)));
        }
        continue;
      }

      const ref = String(f.FillId != null ? f.FillId : f.REFILLID);
      const qty = Math.abs(num(f.Qty != null ? f.Qty : f.REQTY));
      if (!(qty > 0)) { skipped.noQty++; continue; }
      if (existingRefs.has(ref)) { skipped.duplicate++; continue; }

      const filled   = dateOnly(f.FillDate != null ? f.FillDate : f.REEFDATE);
      const reversed = dateOnly(f.ReversedDate != null ? f.ReversedDate : f.REREVDATE);
      const common = {
        nd_id: drug.nd_id, source: 'winrx',
        rx_number: f.RxNumber != null ? String(f.RxNumber) : (f.RXNUM != null ? String(f.RXNUM) : null),
        patient_name: f.PatientName || null,
        note: 'Imported from WinRx',
      };

      entries.push({ ...common, entry_type: 'dispense', qty,
                     entry_date: filled, source_ref: ref });
      if (reversed) {
        entries.push({ ...common, entry_type: 'reversal', qty,
                       entry_date: reversed, source_ref: ref,
                       note: 'Fill reversed in WinRx' });
      }
    }
    return { entries, skipped, unregistered: [...unregistered.values()] };
  }

  /* Pull fills from WinRx for the registered DINs and append what is new. */
  async function syncWinRx({ from, to, staff_name } = {}) {
    const db  = _DB();
    const api = _API();
    if (!api) throw new Error('WinRx is not connected.');

    const drugs = db.narcDrugs({ activeOnly: true }).filter(d => d.din);
    if (!drugs.length) {
      return { imported: 0, entries: 0, skipped: { duplicate: 0, unregistered: 0, noQty: 0 },
               unregistered: [], dins: 0,
               message: 'No drug in the register has a DIN, so there is nothing to match WinRx fills against.' };
    }
    const byDin = new Map(drugs.map(d => [normDin(d.din), d]));

    const { fills } = await api.getNarcoticDispenses({
      DINs: [...byDin.keys()], From: from, To: to,
    });

    const existing = new Set([
      ...db.narcExistingRefs('winrx', 'dispense'),
      ...db.narcExistingRefs('winrx', 'reversal'),
    ]);
    // A reversal can arrive on a later sync than its dispense, so a REFILLID
    // already booked as a dispense must not block its reversal.
    const haveDispense = new Set(db.narcExistingRefs('winrx', 'dispense'));
    const haveReversal = new Set(db.narcExistingRefs('winrx', 'reversal'));

    const mapped = mapFills(fills, byDin, new Set());
    const fresh  = mapped.entries.filter(e =>
      e.entry_type === 'dispense' ? !haveDispense.has(e.source_ref)
                                  : !haveReversal.has(e.source_ref));
    const dupes = mapped.entries.length - fresh.length;

    const n = fresh.length
      ? db.addNarcoticEntries(fresh.map(e => ({ ...e, staff_name })))
      : 0;

    /* "Dispensed but not in the register" needs its OWN query, and this is the
       whole reason it does. /getNarcoticDispenses is filtered to the register's
       DINs (WHERE RXDIN IN (…)), so it can never return a fill for a drug that
       is missing from the register — asking it and then counting the misses
       would always report zero and quietly imply the register was complete.
       That is precisely this project's recurring fault: a query that succeeds
       and shows less than the truth (1.4.10, 1.4.13, 1.4.16, 1.4.18). So the
       gap is found with the UNFILTERED candidate query instead, and a narcotic
       nobody registered can actually be noticed. */
    let unregistered = mapped.unregistered;
    try {
      const days = from ? Math.max(1, (daysBetween(dateOnly(from), _today()) || 0) + 1) : 90;
      const cand = await api.getDrugCandidates({ Days: Math.min(1095, days), Limit: 500 });
      const known = new Set(db.narcDrugs({ activeOnly: false })
        .map(d => normDin(d.din)).filter(Boolean));
      const seen = new Map(unregistered.map(u => [u.din, u]));
      (cand.drugs || []).forEach(d => {
        const din = normDin(d.DIN);
        if (!din || known.has(din) || seen.has(din)) return;
        seen.set(din, { din, drug_name: d.DrugName || null,
                        fills: num(d.Fills), qty: round3(num(d.Qty)) });
      });
      unregistered = [...seen.values()];
    } catch (e) {
      // The import itself succeeded; losing the gap check must not fail it.
      console.warn('could not check for unregistered narcotics:', e.message);
    }

    return {
      imported: n, entries: mapped.entries.length,
      fills: (fills || []).length,
      skipped: { ...mapped.skipped, duplicate: mapped.skipped.duplicate + dupes },
      unregistered,
      dins: byDin.size, from, to, existing: existing.size,
    };
  }

  /* ── Register suggestions ─────────────────────────────────────────────────
     Candidates only. Nothing here writes to the register; the pharmacist picks.

     Two sources, deliberately. The catalogue's narcotic_indicator is a known
     quantity (gotcha 13: 'C' controlled, 'N' narcotic non-controlled, blank
     neither — 'N' does NOT mean "no"). WinRx's own schedule column is a guess
     until it has been seen on a real database, so what WinRx offers instead is
     the thing that needs no schema knowledge at all: the drugs this pharmacy
     has actually been dispensing.                                           */
  function suggestFromCatalogue() {
    const db = _DB();
    const parser = typeof WebcatParser !== 'undefined' ? WebcatParser : null;

    /* Already-registered drugs are matched on all three keys, not just the DIN:
       a custom product has no DIN, so a DIN-only check would keep offering one
       that is already in the register. */
    const reg = db.narcDrugs({ activeOnly: false });
    const haveDin  = new Set(reg.map(d => normDin(d.din)).filter(Boolean));
    const haveProd = new Set(reg.map(d => d.product_id).filter(Boolean));
    const haveCust = new Set(reg.map(d => d.custom_product_id).filter(Boolean));
    const haveItem = new Set(reg.map(d => d.mckesson_item_no).filter(Boolean));

    return db.narcCatalogueCandidates().filter(p => {
      const cls = parser ? parser.narcoticClass(p.narcotic_indicator) : null;
      const btc = p.schedule_flag === 'btc' || p.schedule_flag === 'btc_ctrl';
      if (!cls && !btc) return false;
      const din = normDin(p.din);
      return !(din && haveDin.has(din))
          && !(p.product_id && haveProd.has(p.product_id))
          && !(p.custom_product_id && haveCust.has(p.custom_product_id))
          && !(p.mckesson_item_no && haveItem.has(p.mckesson_item_no));
    }).map(p => {
      const cls = parser ? parser.narcoticClass(p.narcotic_indicator) : null;
      return {
        din: normDin(p.din), drug_name: p.description,
        mckesson_item_no: p.mckesson_item_no, product_id: p.product_id,
        custom_product_id: p.custom_product_id || null,
        drug_class: cls === 'controlled' ? 'controlled'
                  : cls === 'narcotic'   ? 'narcotic'
                  : p.schedule_flag === 'btc_ctrl' ? 'controlled' : 'btc',
        source: 'mckesson',
        why: cls ? `McKesson narcotic indicator "${p.narcotic_indicator}"` : 'Flagged behind-the-counter in the POS',
      };
    });
  }

  async function suggestFromWinRx({ days = 90 } = {}) {
    const api = _API();
    if (!api) throw new Error('WinRx is not connected.');
    const db   = _DB();
    const have = new Set(db.narcDrugs({ activeOnly: false }).map(d => normDin(d.din)).filter(Boolean));

    const res = await api.getDrugCandidates({ Days: days });
    /* The route filters to the schedule codes; this is the second line of
       defence, so a route that answered unfiltered cannot quietly put ordinary
       stock in front of a pharmacist as a narcotic suggestion. */
    const CODES = (res.codes && res.codes.length ? res.codes : ['N', 'C'])
      .map(c => String(c).toUpperCase());
    const code = (d) => String(d.ScheduleFlag == null ? '' : d.ScheduleFlag).trim().toUpperCase();
    return {
      scheduleColumn: res.scheduleColumn || null,
      filtered: res.filtered !== false,
      codes: CODES,
      reason: res.reason || null,
      columns: res.columns || [],
      rows: (res.drugs || [])
        .filter(d => !have.has(normDin(d.DIN)))
        .filter(d => res.filtered === false || CODES.includes(code(d)))
        .map(d => ({
          din: normDin(d.DIN), drug_name: d.DrugName || null,
          form: d.Form || null, pack_size: d.PackSize || null,
          fills: num(d.Fills), qty: round3(num(d.Qty)),
          flag: d.ScheduleFlag == null ? null : String(d.ScheduleFlag).trim(),
          // C = controlled, N = narcotic (not controlled) — the same reading as
          // the WEBCAT indicator, where "N" has never meant "no" (gotcha 13).
          drug_class: code(d) === 'C' ? 'controlled' : 'narcotic',
          source: 'winrx',
          why: d.ScheduleFlag
            ? `WinRx ${res.scheduleColumn} = "${String(d.ScheduleFlag).trim()}"`
            : `${num(d.Fills)} fill(s) in the last ${days} days`,
        })),
    };
  }

  /* ── Hooks from the till and from receiving ───────────────────────────────
     Both are best-effort by design: a narcotic entry must never be the reason a
     sale or a stock receipt fails. They return null when the product is not in
     the register, which is the normal case for ordinary stock.              */
  function recordSale({ product, quantity, transaction_id, staff_name, rph_name,
                        patient_name, din, drug_name }) {
    try {
      const db = _DB();
      const drug = db.findNarcoticDrugByProduct({
        source: product && product._product_source, product_id: product && product._product_id,
        mckesson_item_no: product && product.mckesson_item_no,
        din: din || (product && product.din),
      });
      if (!drug) return null;
      if (db.narcEntryExists('pos', String(transaction_id) + ':' + drug.nd_id, 'sale')) return null;
      return db.addNarcoticEntry({
        nd_id: drug.nd_id, entry_type: 'sale', qty: Math.abs(num(quantity) || 1),
        source: 'pos', source_ref: String(transaction_id) + ':' + drug.nd_id,
        patient_name: patient_name || null, staff_name, rph_name,
        note: drug_name ? `Till sale — ${drug_name}` : 'Till sale',
      });
    } catch (e) { console.warn('narcotic sale entry failed:', e.message); return null; }
  }

  function recordRefund({ nd_id, quantity, transaction_id, staff_name, rph_name, reason }) {
    try {
      const db = _DB();
      if (!nd_id) return null;
      if (db.narcEntryExists('pos', String(transaction_id) + ':' + nd_id, 'refund')) return null;
      return db.addNarcoticEntry({
        nd_id, entry_type: 'refund', qty: Math.abs(num(quantity) || 1),
        source: 'pos', source_ref: String(transaction_id) + ':' + nd_id,
        staff_name, rph_name, reason, note: 'Refunded at the till',
      });
    } catch (e) { console.warn('narcotic refund entry failed:', e.message); return null; }
  }

  /* A received McKesson invoice line. Keyed by invoice + item, so re-receiving
     the same invoice cannot add the stock twice. */
  function recordReceipt({ product, units, invoice_no, supplier, staff_name, din, item_no }) {
    try {
      const db = _DB();
      const drug = db.findNarcoticDrugByProduct({
        source: 'catalog', product_id: product && product.product_id,
        mckesson_item_no: item_no || (product && product.mckesson_item_no),
        din: din || (product && product.din),
      });
      if (!drug) return null;
      const ref = `${invoice_no || 'noinv'}:${item_no || drug.nd_id}`;
      if (db.narcEntryExists('mckesson', ref, 'receipt')) return null;
      return db.addNarcoticEntry({
        nd_id: drug.nd_id, entry_type: 'receipt', qty: Math.abs(num(units)),
        source: 'mckesson', source_ref: ref,
        supplier: supplier || 'McKesson', invoice_no: invoice_no || null,
        staff_name, note: 'Received from a McKesson invoice',
      });
    } catch (e) { console.warn('narcotic receipt entry failed:', e.message); return null; }
  }

  /* ── Reports ──────────────────────────────────────────────────────────────  */

  /* Loss, theft, breakage and destruction over a period — the numbers behind a
     Health Canada loss report and the year-end return. */
  function lossSummary({ from, to } = {}) {
    const db = _DB();
    const rows = db.narcLedger({ from, to, includeVoided: false })
      .filter(e => ['loss', 'breakage', 'expiry'].includes(e.entry_type));
    const byType = {};
    rows.forEach(e => {
      byType[e.entry_type] = round3((byType[e.entry_type] || 0) + Math.abs(num(e.qty)));
    });
    return {
      rows: rows.map(e => ({ ...e, type_label: typeLabel(e.entry_type), units: Math.abs(num(e.qty)) })),
      byType, total: round3(rows.reduce((s, e) => s + Math.abs(num(e.qty)), 0)),
      reportable: rows.filter(e => e.entry_type === 'loss'),
    };
  }

  /* Dispensed vs received vs counted over a period, per drug — the shape of the
     reconciliation an inspector asks for. */
  function periodReconciliation({ from, to } = {}) {
    const db = _DB();
    const drugs = db.narcDrugs({ activeOnly: true });
    return drugs.map(d => {
      const opening = round3(db.narcBalanceAsOf(d.nd_id, _dayBefore(dateOnly(from) || _today())));
      const rows    = db.narcLedger({ ndId: d.nd_id, from, to, includeVoided: false });
      const sum = t => round3(rows.filter(e => e.entry_type === t)
        .reduce((s, e) => s + Math.abs(num(e.qty)), 0));
      const closing = round3(rows.filter(e => e.entry_type !== 'count')
        .reduce((s, e) => s + num(e.qty), opening));
      const counts = rows.filter(e => e.entry_type === 'count');
      return {
        nd_id: d.nd_id, drug_name: d.drug_name, strength: d.strength,
        drug_class: d.drug_class, class_label: classLabel(d.drug_class),
        unit: d.unit_label || 'unit',
        opening,
        received: sum('receipt') + sum('transfer_in'),
        dispensed: sum('dispense') + sum('sale'),
        reversed: sum('reversal') + sum('refund'),
        lost: sum('loss') + sum('breakage') + sum('expiry'),
        returned: sum('return') + sum('transfer_out'),
        adjusted: round3(rows.filter(e => e.entry_type === 'count_adjust')
          .reduce((s, e) => s + num(e.qty), 0)),
        closing,
        counts: counts.length,
        last_counted: counts.length ? counts[counts.length - 1].counted_qty : null,
      };
    });
  }

  return {
    TYPES, CLASSES, RPH_REQUIRED, REASON_REQUIRED, DEFAULT_COUNT_DAYS,
    normDin, typeLabel, classLabel, isOut, needsRph, needsReason, daysBetween, round3,
    balances, openVariances, register,
    recordCount, reconcileCount, addMovement,
    mapFills, syncWinRx, suggestFromCatalogue, suggestFromWinRx,
    recordSale, recordRefund, recordReceipt,
    lossSummary, periodReconciliation,
    _setDeps,
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = Narcotics;
