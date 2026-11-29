/* ============================================================
   pharmacy-dashboard.js — WinRx / Pharmacy Dashboard API
   v9 — uses a configurable website Cloudflare Worker
        (worker_url — no Settings field; desktop uses the local SQL API) which is
        already deployed and working. No wrangler needed.

   Call pattern:
     fetch('<workerUrl>/endpointName', {
       method: 'POST',
       headers: { 'Content-Type': 'application/json' },
       body: JSON.stringify({ PHARMACY_ID: 71, ...params })
     })

   No X-POS-Key or auth header required for this worker.
   ============================================================ */

const PharmacyDashboardAPI = (() => {

  const DEFAULT_PID = 71;

  // When running as Electron app with local WinRx SQL, main.js injects this global.
  // The local Express server handles all API routes directly from SQL Server —
  // no Cloudflare Worker or internet needed.
  function _localApi() {
    return (typeof window !== 'undefined' && window.__WINRX_LOCAL_API__) || null;
  }

  async function _base() {
    if (_localApi()) return _localApi();
    const url = await Config.get('worker_url');
    if (!url) throw new Error('WinRx is not connected. Set it up in Settings → WinRx & McKesson → WinRx Connection.');
    return url.replace(/\/$/, '');
  }

  async function _pid() {
    const id = await Config.get('pharmacy_id');
    return parseInt(id) || DEFAULT_PID;
  }

  async function _headers() {
    // Local SQL API needs no auth header
    if (_localApi()) return { 'Content-Type': 'application/json' };
    const h   = { 'Content-Type': 'application/json' };
    const key = await Config.get('pos_key');
    if (key) h['X-POS-Key'] = key;
    return h;
  }

  /* POST JSON to the POS worker */
  async function _call(endpoint, params = {}) {
    const base    = await _base();
    const pid     = await _pid();
    const headers = await _headers();

    const resp = await fetch(`${base}/${endpoint}`, {
      method:  'POST',
      headers,
      body:    JSON.stringify({ PHARMACY_ID: pid, ...params }),
    });

    if (!resp.ok) {
      const text = await resp.text().catch(() => resp.statusText);
      // The local API answers errors as {"error":"…"}. Show the sentence, not
      // the raw JSON — staff were reading `API error 500: {"error":"Connection
      // is closed."}` (1.4.20).
      let msg = null;
      try { msg = JSON.parse(text)?.error || null; } catch (_) {}
      throw new Error(msg ? String(msg) : `API error ${resp.status}: ${text}`);
    }
    return resp.json();
  }

  /* ── Patient lookups ──────────────────────────────────────── */

  async function getPatient(phn) {
    const data = await _call('getPatient', { PHN: String(phn), ExternalID: '' });
    return _normalizePatient(data);
  }

  async function getPatients({ dob, phone, name } = {}) {
    // PD requires Area (3 digits) + Phone (7 digits) separately
    let area = '', ph = (phone || '').replace(/\D/g, '');
    if (/^\d{10}$/.test(ph)) { area = ph.slice(0, 3); ph = ph.slice(3); }

    const data = await _call('getPatients', {
      DOB:   dob   || '',
      Area:  area,
      Phone: ph,
      NAME:  name  || '',
    });
    const list = Array.isArray(data) ? data : (data.patients || data.results || [data]);
    return list.map(_normalizePatient).filter(p => p?.phn);
  }

  async function getPatientProfile(phn) {
    return _call('getPatientProfile', { PHN: String(phn), ExternalID: '', Stopped: 'N' });
  }

  /* All-patient billed copay totals for the AR dashboard.
     Returns [{ PHN, fills, billed }]. cutoff = ISO date (optional). */
  async function getAllBilled(cutoff, asOf) {
    return _call('getAllBilled', { Cutoff: cutoff || '', AsOf: asOf || '' });
  }

  /* AR (1.4.9) — one patient's billed fills with NO row cap, plus every Rx they own.
     Returns { fills: [{ RXNUM, RECOPAY, REEFDATE }], rxNumbers: [...] } */
  async function getPatientBilled(phn, cutoff, asOf) {
    return _call('getPatientBilled', { PHN: String(phn), Cutoff: cutoff || '', AsOf: asOf || '' });
  }

  /* AR dashboard — billed per patient per Rx, for everyone.
     Returns [{ PHN, RXNUM, Fills, Billed, FirstFill }] */
  async function getAllBilledByRx(cutoff, asOf) {
    return _call('getAllBilledByRx', { Cutoff: cutoff || '', AsOf: asOf || '' });
  }

  /* Rx number → owner PHN, so a copay is credited to the prescription's patient. */
  async function getRxOwners(rxNumbers) {
    return _call('getRxOwners', { RX: rxNumbers || [] });
  }

  /* ── Rx transaction ───────────────────────────────────────── */

  async function getRxTx(rxNum, branchCode) {
    const data = await _call('getRxTx', { NUM: String(rxNum), BR: String(branchCode) });
    return _normalizeRxTx(data, rxNum, branchCode);
  }

  /* ── Pharmacy info ────────────────────────────────────────── */

  async function getPharmacyInfo() {
    // getStore returns pharmacy/branch details
    const data = await _call('getStore');
    return {
      pharmacy_name:       data.Branch        || data.PharmacyName   || data.Name       || '',
      pharmacy_phone:      data.PHONE         || data.Phone          || data.Telephone  || '',
      pharmacy_fax:        data.FAX           || data.Fax            || '',
      pharmacy_email:      data.EMAIL         || data.Email          || '',
      pharmacy_website:    data.URL           || data.Website        || '',
      pharmacy_address:    data.ADDR1         || data.Address        || data.Street     || '',
      pharmacy_city:       data.CITY          || data.City           || '',
      pharmacy_province:   data.PROV          || data.Province       || '',
      pharmacy_postal:     data.PC            || data.PostalCode     || '',
      pharmacy_gst_number: data.GST           || data.GSTNumber      || '',
      pharmacy_pst_number: data.PST           || data.PSTNumber      || '',
    };
  }

  /* ── Worker health check ──────────────────────────────────── */

  async function ping() {
    try {
      const base    = await _base();
      const headers = await _headers();
      const resp    = await fetch(`${base}/ping`, {
        method:  'POST',
        headers,
        body:    '{}',
      });
      return resp.ok;
    } catch {
      return false;
    }
  }

  /* ── Normalization helpers ────────────────────────────────── */

  /* ── Send patient document (receipt PDF / HTML) ──────────────── */

  /**
   * Upload a receipt to the patient's documents in Pharmacy Dashboard.
   * Always routes via the Cloudflare Worker (even in local SQL mode) because
   * this is a write to PD, not a SQL read.
   * Silent failure — never blocks the POS.
   *
   * @param {string} phn         - Patient Health Number
   * @param {string} base64      - Base64-encoded document content
   * @param {string} [docType]   - 4-char document type (default "RCPT")
   * @returns {Promise<boolean>} - true if uploaded successfully
   */
  /* Attach a receipt to a patient in WinRx.

     WinRx keeps documents as FILES under its own PDF folder and stores only
     the filename in the document table — opening a row makes it look for
     <PDF folder>\\<filename>. So: write the PDF into that folder FIRST, then
     insert the row naming it. (Writing the row first would leave staff a
     listed document that answers "File Not Found" — which is what 1.4.22
     produced by sending the PDF as base64.)

     NEVER THROWS and never returns a bare false: it returns
     { ok:true, filename, table } or { ok:false, reason, message }, because
     the caller has to be able to say WHY nothing was attached. 1.4.23/1.4.24
     returned false with only a console line, so a pickup reported
     "saved (folder)" while nothing reached the patient's record at all. */
  async function saveDocument(phn, base64, docType = 'RCPT', staffName = '', filename = '') {
    const no = (reason, message) => ({ ok: false, reason, message });
    if (!phn || !base64 || !filename) return no('no-input', 'Nothing to file.');

    const pdfFolder = String(await Config.get('winrx_pdf_folder') || '').trim();
    if (!pdfFolder) {
      return no('no-folder',
        'the WinRx PDF folder is not set — Settings → WinRx & McKesson → WinRx Connection');
    }
    if (!window.electronAPI?.savePdfFile) {
      return no('no-desktop', 'this only works in the desktop app');
    }
    if (!_localApi()) {
      return no('no-local-api',
        'WinRx is not connected — Settings → WinRx & McKesson → WinRx Connection');
    }

    const name = String(filename).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 200);

    let wrote;
    try {
      wrote = await window.electronAPI.savePdfFile({ base64, filename: name, folderPath: pdfFolder });
    } catch (e) {
      return no('write-failed', `could not write into ${pdfFolder} — ${e.message}`);
    }
    if (!wrote?.ok) {
      return no('write-failed', `could not write into ${pdfFolder} — ${wrote?.error || 'unknown error'}`);
    }

    try {
      const tableOverride = await Config.get('doc_table_name') || '';
      const resp = await fetch(`${_localApi()}/saveDocument`, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          PHN:           String(phn),
          DocumentType:  String(docType).slice(0, 4).toUpperCase(),
          DocumentName:  name,
          Note:          'Pharmacy POS',
          UserId:        staffName || 'POS',
          TableOverride: tableOverride || undefined,
        }),
      });
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok || !json.ok) {
        return no('insert-failed', json.error || `HTTP ${resp.status}`);
      }
      console.log(`saveDocument: ${name} filed for PHN ${phn} → table: ${json.table || 'unknown'}`);
      return { ok: true, filename: name, table: json.table || null };
    } catch (e) {
      return no('insert-failed', e.message);
    }
  }

  /* Can the POS file a document into WinRx? Checks the two things that can
     stop it — the folder and the table — and writes NOTHING. Read-only, so it
     can be run from Settings without touching a patient's record. */
  async function checkDocumentFiling() {
    const out = { folder: null, folderOk: false, folderMsg: '', tableOk: false, tableMsg: '' };

    out.folder = String(await Config.get('winrx_pdf_folder') || '').trim();
    if (!out.folder) {
      out.folderMsg = 'Not set — nothing is attached to patients in WinRx.';
    } else if (!window.electronAPI?.checkFolder) {
      out.folderMsg = 'Cannot check from a browser — use the desktop app.';
    } else {
      const c = await window.electronAPI.checkFolder(out.folder);
      if (!c || !c.exists)     out.folderMsg = `Not found — is the WinRx drive connected? (${out.folder})`;
      else if (!c.isDir)       out.folderMsg = 'That path is a file, not a folder.';
      else if (!c.writable)    out.folderMsg = 'The POS is not allowed to write there.';
      else { out.folderOk = true; out.folderMsg = `Found and writable — ${out.folder}`; }
    }

    if (!_localApi()) {
      out.tableMsg = 'WinRx is not connected, so the document table cannot be checked.';
      return out;
    }
    try {
      const tableOverride = await Config.get('doc_table_name') || '';
      const url  = `${_localApi()}/list-document-tables` +
                   (tableOverride ? `?table=${encodeURIComponent(tableOverride)}` : '');
      const resp = await fetch(url);
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok)            out.tableMsg = json.error || `HTTP ${resp.status}`;
      else if (!json.recommended) out.tableMsg = 'No patient document table found in WinRx.';
      else if (!json.phnCol || !json.nameCol) {
        out.tableMsg = `${json.recommended} is missing a ${!json.phnCol ? 'patient' : 'filename'} column.`;
      } else {
        out.tableOk  = true;
        out.tableMsg = `${json.recommended} — patient ${json.phnCol}, filename ${json.nameCol}`;
      }
    } catch (e) {
      out.tableMsg = e.message;
    }
    return out;
  }

  /* ── getDrug ─────────────────────────────────────────────────── */

  async function getDrug(din) {
    const data = await _call('getDrug', { DIN: parseInt(din) || 0 });
    return data || null;
  }

  /* ── Normalization helpers ────────────────────────────────────── */

  // Full Pharmacy Dashboard getPatient / getPatients response field mapping.
  // Covers all fields from the PD API docs + local SQL equivalents.
  function _normalizePatient(d) {
    if (!d) return null;
    return {
      phn:         String(d.PHN        || d.phn          || '').trim(),   // WinRx pads PHNs
      surname:     d.SURNAME    || d.LastName   || d.surname    || '',
      given_name:  d.GIVEN      || d.FirstName  || d.given_name || '',
      sex:         d.SEX        || d.sex        || null,          // M/F/U
      dob:         d.BIRTHDATE  || d.DOB        || d.dob        || null,
      // Address — PD returns ADDR1/ADDR2/ADDR3
      address:     d.ADDR1      || d.Address    || d.address    || d.STREET1 || null,
      address2:    d.ADDR2      || d.STREET2    || d.address2   || null,
      address3:    d.ADDR3      || d.address3   || null,
      city:        d.CITY       || d.City       || d.city       || null,
      province:    d.PROV       || d.Province   || d.province   || null,
      postal_code: d.PC         || d.PostalCode || d.postal_code || null,
      // Phone — PD splits area code and number
      area_code:   d.AREA       || d.AreaCode   || d.area_code  || null,
      phone:       d.PHONE      || d.Phone      || d.phone      || null,
      cell:        d.CELL       || d.Cell       || d.cell       || null,
      email:       d.EMAIL      || d.Email      || d.email      || null,
      allergies:   d.ALLERGY    || d.Allergies  || d.allergies  || null,
      facility:    d.FACILITY   || d.facility   || null,         // facility code
      route:       d.ROUTE      || d.route      || null,         // delivery route
      plans:       Array.isArray(d.PLANS) ? d.PLANS : [],        // insurance plans
    };
  }

  function _normalizeRxTx(d, rxNum, branchCode) {
    if (!d) return null;

    // RECOPAY = patient copay (total amount owing at counter)
    const copay = parseFloat(
      d.RECOPAY || d.Copay || d.copay || d.PatientAmount || d.patient_amount || 0
    ) || 0;

    // Drug name — PD returns DRUG field; local SQL also returns DRUG
    const drug = d.DRUG || d.DrugName  || d.drug_name  || d.Description || null;
    const din  = d.DIN  || d.din       || null;
    const phn  = d.PHN  || d.phn       || null;

    // Build description with drug name if available
    const fillQty = parseInt(d.REQTY || d.Quantity || 0) || 0;
    const desc    = drug
      ? (fillQty ? `${drug} [Qty:${fillQty}]` : drug)
      : `Rx ${rxNum}`;

    return {
      item_type:      'RX',
      rx_number:      String(rxNum),
      branch_code:    branchCode != null ? String(branchCode) : null,
      din,
      description:    desc,
      drug_name:      drug,
      quantity:       1,              // 1 billing unit; copay covers the whole fill
      unit_price:     copay,
      gst_applicable: false,
      pst_applicable: false,
      line_total:     copay,
      fill_qty:       fillQty,
      fill_date:      d.REEFDATE || d.fill_date || null,
      orig_date:      d.ORIGDATE || d.orig_date || null,
      days_supply:    parseInt(d.RXDAYS || 0) || null,
      refills_auth:   parseInt(d.RXLIM  || 0) || null,
      sig:            d.RXSIG    || null,        // prescriber directions
      cost:           parseFloat(d.RECOST  || 0) || 0,
      fee:            parseFloat(d.REFEE   || 0) || 0,
      upcharge:       parseFloat(d.REUPCHG || 0) || 0,
      compound_fee:   parseFloat(d.RECMPDCHG || 0) || 0,
      fill_user:      d.REUSERID || null,
      plan_id:        d.PLANID   || null,
      raw:            d,
      patient_phn:    phn,
      patient:        d.PATIENT || null,   // full patient object when joined directly from SQL
    };
  }

  /* Save a receipt PDF to the WinRx document inbox folder.
     filename: e.g. "RCPT60004A.pdf"
     base64:   PDF as base64 string
     Uses IPC directly — does NOT require WinRx SQL to be connected. */
  async function savePdfToFolder(base64, filename) {
    const folderPath = await Config.get('doc_folder_path');
    if (!folderPath) return { ok: false, reason: 'no-folder-configured' };

    // Prefer direct IPC (always available in Electron, no SQL dependency)
    if (window.electronAPI?.savePdfFile) {
      try {
        const result = await window.electronAPI.savePdfFile({ base64, filename, folderPath });
        if (result?.ok) {
          console.log(`savePdfToFolder: saved ${filename} → ${result.path}`);
          return { ok: true, path: result.path };
        }
        throw new Error(result?.error || 'save failed');
      } catch (e) {
        console.warn('savePdfToFolder IPC error:', e.message);
        return { ok: false, reason: e.message };
      }
    }

    // Fallback: HTTP API (only if local SQL API is running)
    if (!_localApi()) return { ok: false, reason: 'no-local-api' };
    try {
      const resp = await fetch(`${_localApi()}/save-pdf-file`, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ base64, filename, folderPath }),
      });
      const json = await resp.json().catch(() => ({}));
      if (!resp.ok || !json.ok) throw new Error(json.error || `HTTP ${resp.status}`);
      console.log(`savePdfToFolder: saved ${filename} → ${json.path}`);
      return { ok: true, path: json.path };
    } catch (e) {
      console.warn('savePdfToFolder error:', e.message);
      return { ok: false, reason: e.message };
    }
  }

  /* ── Fax inbox (WinRx WINMAIL_RECEIVED) ──────────────────────────────

     getFaxInbox is READ ONLY — it is how the real row shape and WinRx's own
     fax folder get read off a genuine row instead of guessed at.
     pushFax hands one received fax to WinRx: normally by MOVING the file into
     WinRx's fax folder and letting WinMail list it itself (2.1.13).  */

  async function getFaxInbox({ limit = 5, table } = {}) {
    if (!_localApi()) throw new Error('WinRx is not connected → Settings → WinRx & McKesson → WinRx Connection.');
    const resp = await fetch(`${_localApi()}/getFaxInbox`, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ Limit: limit, TableOverride: table || undefined }),
    });
    const json = await resp.json().catch(() => ({}));
    if (!resp.ok || !json.ok) throw new Error(json.error || `HTTP ${resp.status}`);
    return json;
  }

  /* Hand one received fax to WinRx.

     2.1.13, from the real system: WinMail watches its inbound fax folder and
     writes its own inbox row on the next Refresh, so the POS puts the FILE
     there and stops. The row it used to insert as well turned up as a second,
     blank entry for the same fax.

     No PHN any more. ERX was ruled out — it has no column that can
     hold a file — and nothing else about where a fax goes depends on knowing
     the patient, so asking for one only slowed the counter down. The patient
     is assigned in WinMail, where the fax is. The source file is still
     COPIED, never moved: the pharmacy's own fax stays where it arrived.

     `fax_inbox_write_row` is the escape hatch for an install whose WinMail
     does NOT watch its folder: then the POS writes the row itself, over the
     SQL route, exactly as 2.1.12 did. */
  async function pushFax({ sourcePath, faxNumber, name, note, pages, dryRun, phn, force } = {}) {
    if (!sourcePath) throw new Error('No fax file chosen');

    // Blank folder = the feature is off, exactly like winrx_pdf_folder.
    const faxFolder = String(await Config.get('winrx_fax_folder') || '').trim();
    if (!faxFolder) {
      return { ok: false, skipped: true,
               error: 'No WinRx fax folder set — nothing was sent. Settings → WinRx & McKesson → WinRx Inbound Fax.' };
    }
    const writeRow = String(await Config.get('fax_inbox_write_row') || '') === 'true';

    if (!writeRow) {
      if (!window.electronAPI || !window.electronAPI.copyFaxFile) {
        return { ok: false, error: 'Sending faxes to WinRx needs the desktop app.' };
      }
      if (dryRun) {
        return { ok: true, dryRun: true, importedByWinRx: true, wouldCopyTo: faxFolder,
                 note: 'The file would be copied into the WinRx fax folder. WinRx lists it itself on Refresh.' };
      }
      const copied = await window.electronAPI.copyFaxFile({ sourcePath, destFolder: faxFolder, force });
      if (!copied || !copied.ok) return { ...(copied || {}), ok: false };
      const out = { ok: true, importedByWinRx: true, table: 'WinRx fax inbox',
                    file: copied.file, stored: copied.stored };
      _recordFaxPush({ sourcePath, json: out, phn: '' });
      return out;
    }

    if (!_localApi()) throw new Error('WinRx is not connected → Settings → WinRx & McKesson → WinRx Connection.');

    const resp = await fetch(`${_localApi()}/pushFax`, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({
        SourcePath:    sourcePath,
        FaxFolder:     faxFolder,
        PHN:           (phn && String(phn).trim()) || undefined,
        FaxNumber:     faxNumber || undefined,
        Name:          name      || undefined,
        Note:          note      || undefined,
        Pages:         pages     || undefined,
        TableOverride: (await Config.get('fax_table_name')) || undefined,
        DryRun:        dryRun === true || undefined,
      }),
    });
    const json = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(json.error || `HTTP ${resp.status}`);

    if (!json.dryRun && !dryRun) _recordFaxPush({ sourcePath, json, phn });
    return json;
  }

  /* Record what we filed. WinRx's own row knows the file it ended up with, not
     the file it came from, so this is the only place that can answer "has this
     arriving fax already been pushed?" — which is what stops the same fax
     going across twice by accident. A dry run records nothing, and a failure
     to record must never undo a fax WinRx has already taken. */
  function _recordFaxPush({ sourcePath, json, phn }) {
    if (!json || !json.ok) return;
    try {
      const who = (typeof Auth !== 'undefined' && Auth.current && Auth.current()) || null;
      DB.addFaxPush({
        source_name:   String(sourcePath).split(/[\\/]/).pop(),
        source_path:   sourcePath,
        stored_name:   json.stored || null,
        winrx_table:   json.table  || null,
        phn:           (json.patient && json.patient.phn)   || phn || null,
        patient_label: (json.patient && json.patient.label) || null,
        staff_name:    who ? who.name : null,
      });
    } catch (e) { console.warn('pushFax: filed, but not recorded locally:', e.message); }
  }

  /* ── Narcotic inventory (2.1.3) ────────────────────────────────────────
     Both are read-only. The count book lives in the POS database; WinRx is
     only asked what was dispensed and which drugs are worth registering.    */

  /* Fills for a set of DINs. Reversed fills come back WITH their REREVDATE —
     the ledger records the dispense and the reversal as two movements, so
     unlike AR this must not filter them out. */
  async function getNarcoticDispenses({ DINs = [], From = null, To = null } = {}) {
    if (!DINs.length) return { fills: [], dins: 0 };
    const data = await _call('getNarcoticDispenses', {
      DINs: DINs.map(String), From: From || null, To: To || null,
    });
    return { fills: data.fills || [], dins: data.dins || 0, refillFk: data.refillFk || null };
  }

  /* Candidates for the narcotic register, ranked by what has actually been
     dispensed. `scheduleColumn` is null when WinRx has no column that looks
     like a schedule flag — the list still works, it just carries no flag. */
  async function getDrugCandidates({ Days = 90, Limit = 400 } = {}) {
    const data = await _call('getDrugCandidates', { Days, Limit });
    return {
      scheduleColumn: data.scheduleColumn || null,
      columns: data.columns || [],
      drugs: data.drugs || [],
      days: data.days || Days,
    };
  }

  return { getPatient, getPatients, getPatientProfile, getAllBilled, getPatientBilled, getAllBilledByRx, getRxOwners,
           getRxTx, getDrug, saveDocument, checkDocumentFiling, savePdfToFolder, ping, getPharmacyInfo,
           getFaxInbox, pushFax,
           getNarcoticDispenses, getDrugCandidates };
  // v10: dedicated POS worker; POST + JSON body; X-POS-Key auth; PHARMACY_ID in body
})();
