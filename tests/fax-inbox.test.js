/* Pushing received faxes into WinRx's fax inbox.
   Run:  node tests/fax-inbox.test.js

   The pharmacy's fax service already drops arriving faxes on the POS PC. The
   aim is to make them appear in WinRx's own fax inbox (WINMAIL_RECEIVED), so a
   pharmacist works them like any other incoming fax.

   What this guards, all of it learned the hard way elsewhere in this project:

   1. WinRx stores a fax as a FILE plus a row that names it — there is no blob
      column (proved for documents in 1.4.23). So the file must be written
      BEFORE the row, or WinRx lists an entry that answers "File Not Found".
   2. Whether that column holds a bare filename or a full path is not
      guessable, so the code reads the shape off an existing row instead of
      assuming one (gotcha 15: read a real payload before writing the writer).
   3. WINMAIL_RECEIVED has both FILENAME (the file) and NAME (the sender).
      Reading them the wrong way round files the fax under a person's name and
      shows the filename as the sender.
   4. EntryDate is varchar(20) in the owner's notes, so ordering by it sorts
      text, and writing a Date into it is a conversion error.

   No SQL Server is reachable from the dev machine, so the real blocks are
   lifted out of main.js and run against a fake pool. */

const fs   = require('fs');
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

const mainSrc = fs.readFileSync(path.join(ROOT, 'electron-app/main.js'), 'utf8');
const cut = (from, to) => {
  const a = mainSrc.indexOf(from), b = mainSrc.indexOf(to);
  if (a === -1 || b === -1 || b < a) throw new Error(`block ${from} not found in main.js`);
  return mainSrc.slice(a, b);
};

/* ── A pool that answers INFORMATION_SCHEMA from a fixture ──────────────── */
function fakePool(schema, { rows = {}, throwOn = null, patients = [] } = {}) {
  const calls = { sql: [], inputs: [] };
  const colRows = [];
  for (const [table, cols] of Object.entries(schema)) {
    for (const c of cols) {
      colRows.push({ TABLE_NAME: table, COLUMN_NAME: c.col, DATA_TYPE: c.type,
                     CHARACTER_MAXIMUM_LENGTH: c.max === undefined ? null : c.max });
    }
  }
  const pool = {
    request() {
      const inputs = {};
      const r = {
        input(k, _t, v) { inputs[k] = v; return r; },
        async query(q) {
          calls.sql.push(q);
          calls.inputs.push({ ...inputs });
          if (throwOn && throwOn.test(q)) throw new Error('SELECT permission denied');
          if (/INFORMATION_SCHEMA/.test(q)) {
            if (inputs.tbl !== undefined) return { recordset: colRows.filter(x => x.TABLE_NAME === inputs.tbl) };
            // the keyword sweep
            const keep = colRows.filter(x => /WINMAIL|FAX/i.test(x.TABLE_NAME));
            return { recordset: keep };
          }
          if (/FROM\s+PATIENT/.test(q)) {
            const want = String(inputs.phn || '').trim();
            return { recordset: patients
              .filter(p => String(p.PANUM).trim() === want)
              .map(p => ({ PANUM: String(p.PANUM).trim(), PASURNAME: p.PASURNAME, PAGIVEN: p.PAGIVEN })) };
          }
          const m = q.match(/FROM \[([A-Za-z0-9_]+)\]/);
          return { recordset: (m && rows[m[1]]) || [] };
        },
      };
      return r;
    },
  };
  return { pool, calls };
}

/* ── The real code, lifted out of main.js ───────────────────────────────── */
const faxBlock  = cut('  /* FAX-INBOX-BEGIN', '  /* FAX-INBOX-END */');
const pushBlock = cut('  /* FAX-PUSH-BEGIN',  '  /* FAX-PUSH-END */');
const erxBlock  = cut('  /* ERX-BEGIN',       '  /* ERX-END */');
check('the FAX-INBOX block was found in main.js', faxBlock.length  > 800);
check('the FAX-PUSH block was found in main.js',  pushBlock.length > 800);
check('the ERX block was found in main.js',       erxBlock.length  > 800);

function load(pool) {
  const type = (name) => Object.assign((n) => `${name}(${n})`, { toString: () => name });
  const sql = { VarChar: type('varchar'), Int: type('int'), DateTime: type('datetime') };
  return new Function('sqlPool', 'sql',
    faxBlock + pushBlock + erxBlock +
    '\nreturn { _discoverFaxTable, _faxSelectExpr, _faxOrderBy, _faxFolders, _isPlainIdent,' +
    '         _mapFaxCols, _faxNameShape, _faxDateValue, _resolveFaxPatient,' +
    '         _faxIsWritableText, _mapErxCols, _discoverErxTable, _isTextCol };'
  )(pool, sql);
}

/* ── Fixtures: WINMAIL_RECEIVED as the owner's notes describe it ─────────── */
const WINMAIL = [
  { col: 'EntryDate',     type: 'varchar', max: 20  },
  { col: 'Message',       type: 'text',    max: -1  },
  { col: 'Guid',          type: 'varchar', max: 36  },
  { col: 'NAME',          type: 'varchar', max: 50  },
  { col: 'FAXNUM',        type: 'varchar', max: 50  },
  { col: 'PAGES',         type: 'varchar', max: 5   },
  { col: 'FILENAME',      type: 'varchar', max: 200 },
  { col: 'ID',            type: 'int'               },
  { col: 'Note',          type: 'varchar', max: 200 },
  { col: 'SRFaxID',       type: 'varchar', max: 100 },
  { col: 'SRFaxFileName', type: 'varchar', max: 300 },
  { col: 'Unread',        type: 'int'               },
  { col: 'FaxPHN',        type: 'varchar', max: 13  },
];
const SCHEMA = {
  WINMAIL_RECEIVED:    WINMAIL,
  WINMAIL_RECEIVEDLOG: WINMAIL,
  WINMAIL_SENDLOG:     [{ col: 'FILENAME', type: 'varchar', max: 200 }],
  SRFAX:               [{ col: 'SRFAXSETTING1', type: 'nvarchar', max: 100 }],
  PATIENT:             [{ col: 'PANUM', type: 'varchar', max: 20 }],
};

(async () => {
  console.log('\nfinding WinRx\'s fax inbox');
  {
    const { pool } = fakePool(SCHEMA);
    const m = load(pool);
    const found = await m._discoverFaxTable(null);
    eq('WINMAIL_RECEIVED is chosen', found.table, 'WINMAIL_RECEIVED');
    check('its columns come back', found.cols.length === WINMAIL.length);
    check('the other fax tables are offered as candidates',
      found.candidates.includes('WINMAIL_SENDLOG') && found.candidates.includes('SRFAX'));
    check('a …LOG table is never the answer', found.table !== 'WINMAIL_RECEIVEDLOG');
    eq('…LOG tables sort to the end',
      found.candidates.filter(t => /LOG/.test(t)),
      ['WINMAIL_RECEIVEDLOG', 'WINMAIL_SENDLOG']);
    check('PATIENT is not dragged in', !found.candidates.includes('PATIENT'));
  }

  console.log('\na differently named inbox');
  {
    const { pool } = fakePool({ FAXINBOX: WINMAIL, PATIENT: [{ col: 'PANUM', type: 'varchar', max: 20 }] });
    const m = load(pool);
    const found = await m._discoverFaxTable(null);
    eq('found by keyword when WINMAIL_RECEIVED is absent', found.table, 'FAXINBOX');
  }
  {
    const { pool } = fakePool({ PATIENT: [{ col: 'PANUM', type: 'varchar', max: 20 }] });
    const m = load(pool);
    const found = await m._discoverFaxTable(null);
    eq('no fax module at all → no table, and it says so rather than guessing', found.table, null);
  }

  console.log('\nnaming the table by hand');
  {
    const { pool } = fakePool(SCHEMA);
    const m = load(pool);
    eq('a real table is used', (await m._discoverFaxTable('WINMAIL_RECEIVEDLOG')).table, 'WINMAIL_RECEIVEDLOG');
    eq('a table WinRx does not have → null', (await m._discoverFaxTable('NOPE')).table, null);
    const bad = await m._discoverFaxTable('WINMAIL; DROP TABLE PATIENT--');
    check('an injection attempt is refused, not queried', bad.bad === true && bad.table === null);
    check('a plain name passes', m._isPlainIdent('WINMAIL_RECEIVED'));
    check('a quoted name does not', !m._isPlainIdent("a'b"));
    check('a bracketed name does not', !m._isPlainIdent('[x]'));
  }

  console.log('\nwhich column is which (FILENAME is the file, NAME is the sender)');
  {
    const { pool } = fakePool(SCHEMA);
    const m = load(pool);
    const map = m._mapFaxCols(WINMAIL);
    eq('the file column is FILENAME', map.fileCol.col, 'FILENAME');
    eq('the sender name column is NAME', map.nameCol.col, 'NAME');
    check('NAME is never taken for the file column', map.fileCol.col !== 'NAME');
    eq('the patient link is FaxPHN', map.phnCol.col, 'FaxPHN');
    eq('the sender number is FAXNUM', map.faxNumCol.col, 'FAXNUM');
    eq('pages', map.pagesCol.col, 'PAGES');
    eq('the date is EntryDate', map.dateCol.col, 'EntryDate');
    eq('unread', map.unreadCol.col, 'Unread');
    eq('the note column is Note, not SRFaxFileName', map.noteCol.col, 'Note');
    eq('guid', map.guidCol.col, 'Guid');
    // FaxPHN must win over a plain PANUM if both are present.
    const withBoth = m._mapFaxCols([{ col: 'PANUM', type: 'varchar' }, { col: 'FaxPHN', type: 'varchar' },
                                    { col: 'FILENAME', type: 'varchar' }]);
    eq('FaxPHN is preferred over PANUM', withBoth.phnCol.col, 'FaxPHN');
    const noFile = m._mapFaxCols([{ col: 'NAME', type: 'varchar' }]);
    eq('a table with no file column reports none', noFile.fileCol, null);
  }

  console.log('\nthe filename shape is read, not assumed');
  {
    const { pool } = fakePool(SCHEMA);
    const m = load(pool);
    eq('a full Windows path',        m._faxNameShape('D:\\WinRX\\fax\\abc.pdf'), 'full');
    eq('a UNC path',                 m._faxNameShape('\\\\SERVER\\fax\\abc.pdf'), 'full');
    eq('a relative path',            m._faxNameShape('2026-11\\abc.pdf'), 'sub');
    eq('a bare filename',            m._faxNameShape('abc.pdf'), 'bare');
    eq('nothing to learn from',      m._faxNameShape(null), 'unknown');
    eq('an empty string',            m._faxNameShape('   '), 'unknown');
  }

  console.log('\nreading rows without dragging a fax body into the UI');
  {
    const { pool } = fakePool(SCHEMA);
    const m = load(pool);
    const byCol = {};
    for (const c of WINMAIL) byCol[c.col] = m._faxSelectExpr(c);
    check('a text column is previewed, not selected whole',
      /LEFT\(CAST\(\[Message\] AS nvarchar\(4000\)\), 400\)/.test(byCol.Message.expr));
    eq('the preview keeps the column name', byCol.Message.as, 'Message');
    check('an ordinary varchar is selected plainly', byCol.FILENAME.expr === '[FILENAME]');
    const img = m._faxSelectExpr({ col: 'IMG', type: 'image' });
    check('a binary column yields only its size', /DATALENGTH\(\[IMG\]\)/.test(img.expr));
    eq('and is renamed so a byte count is not mistaken for content', img.as, 'IMG bytes');
  }

  console.log('\nnewest first, without sorting dates as text');
  {
    const { pool } = fakePool(SCHEMA);
    const m = load(pool);
    const o = m._faxOrderBy(WINMAIL);
    eq('the integer ID is preferred over varchar EntryDate', o.by, 'ID');
    eq('and it sorts descending', o.expr, '[ID] DESC');
    const noId = m._faxOrderBy(WINMAIL.filter(c => c.col !== 'ID'));
    check('with no id, a varchar date is used but flagged as a text sort',
      /sorted as text/.test(noId.by) && noId.expr === '[EntryDate] DESC');
    const realDate = m._faxOrderBy([{ col: 'EntryDate', type: 'datetime' }]);
    eq('a real datetime column is not flagged', realDate.by, 'EntryDate');
    eq('nothing to order by at all', m._faxOrderBy([{ col: 'X', type: 'varchar' }]).expr, null);
  }

  console.log('\nthe folder WinRx reads, taken off its own rows');
  {
    const { pool } = fakePool(SCHEMA);
    const m = load(pool);
    const rows = [
      { FILENAME: 'D:\\WinRX\\fax\\0001.pdf', NAME: 'Dr Smith', PAGES: '2' },
      { FILENAME: 'D:\\WinRX\\fax\\0002.pdf', NAME: 'Dr Jones', PAGES: '1' },
      { FILENAME: '\\\\NAS\\faxes\\0003.pdf', NAME: 'Clinic',   PAGES: '3' },
    ];
    eq('each folder with how many rows point at it', m._faxFolders(rows),
      [{ folder: 'D:\\WinRX\\fax', count: 2 }, { folder: '\\\\NAS\\faxes', count: 1 }]);
    eq('a bare filename yields no folder', m._faxFolders([{ FILENAME: 'abc.pdf' }]), []);
    eq('a sender name is never read as a path', m._faxFolders([{ NAME: 'Dr Smith' }]), []);
    eq('a bare drive letter is not a folder', m._faxFolders([{ FILENAME: 'D:\\abc.pdf' }]), []);
    eq('no rows', m._faxFolders([]), []);
    eq('null rows', m._faxFolders(null), []);
    eq('a number in a column is ignored', m._faxFolders([{ PAGES: 3 }]), []);
  }

  console.log('\nwriting EntryDate into the column it actually is');
  {
    const { pool } = fakePool(SCHEMA);
    const m = load(pool);
    const when = new Date(2026, 10, 28, 17, 2, 9);          // 28 Nov 2026, 17:02:09 local
    const asText = m._faxDateValue({ col: 'EntryDate', type: 'varchar', max: 20 }, when);
    check('a varchar column gets a string', asText.asText === true && typeof asText.value === 'string');
    eq('built from local time, not UTC — evening faxes must not file under tomorrow',
      asText.value, '2026-11-28 17:02:09');
    check('and is never longer than the column', asText.value.length <= 20);
    const short = m._faxDateValue({ col: 'EntryDate', type: 'varchar', max: 10 }, when);
    eq('a shorter column is truncated, not rejected', short.value, '2026-11-28');
    const asDate = m._faxDateValue({ col: 'EntryDate', type: 'datetime' }, when);
    check('a datetime column gets a Date', asDate.asText === false && asDate.value instanceof Date);
    const none = m._faxDateValue(null, when);
    check('no date column at all does not throw', none && none.value instanceof Date);
  }

  console.log('\na fax must name a patient (the owner\'s requirement)');
  {
    const { pool, calls } = fakePool(SCHEMA, {
      patients: [{ PANUM: ' 9876543210 ', PASURNAME: 'Smith', PAGIVEN: 'John' }],
    });
    const m = load(pool);

    const none = await m._resolveFaxPatient('');
    check('no PHN is refused', none.ok === false && /required/i.test(none.error));
    const blank = await m._resolveFaxPatient('   ');
    check('whitespace is not a patient', blank.ok === false);
    const missing = await m._resolveFaxPatient('0000000000');
    check('a PHN WinRx does not have is refused', missing.ok === false);
    check('and the refusal quotes the number staff typed', /0000000000/.test(missing.error));

    const ok = await m._resolveFaxPatient('9876543210');
    check('a real patient resolves', ok.ok === true);
    eq('the PHN is trimmed to WinRx\'s own value', ok.phn, '9876543210');
    eq('the label is what staff will read in the inbox', ok.label, 'Smith, John');

    // Gotcha: WinRx pads PANUM, so the lookup has to trim both sides.
    const padded = await m._resolveFaxPatient('  9876543210  ');
    check('a padded PHN still finds the patient', padded.ok === true);
    check('the lookup trims WinRx\'s column too',
      calls.sql.some(q => /LTRIM\(RTRIM\(PANUM\)\) = @phn/.test(q)));
    check('the PHN is a parameter, never interpolated',
      !calls.sql.some(q => /9876543210/.test(q)));

  }
  {
    const { pool } = fakePool(SCHEMA, { patients: [{ PANUM: '42', PASURNAME: 'Okafor', PAGIVEN: '  ' }] });
    const m = load(pool);
    const half = await m._resolveFaxPatient('42');
    eq('a patient with a surname but no given name', half.label, 'Okafor');
  }
  {
    const { pool } = fakePool(SCHEMA, { patients: [{ PANUM: '55', PASURNAME: '', PAGIVEN: '' }] });
    const m = load(pool);
    const r = await m._resolveFaxPatient('55');
    eq('a nameless patient record falls back to the PHN', r.label, '55');
  }

  console.log('\na row must never carry a NULL text column (2.1.11)');
  {
    const { pool } = fakePool(SCHEMA);
    const m = load(pool);
    const yes = (t, extra = {}) => m._faxIsWritableText({ col: 'X', type: t, ...extra });
    check('varchar can take an empty string',  yes('varchar'));
    check('nvarchar too',                      yes('nvarchar'));
    check('char and nchar too',                yes('char') && yes('nchar'));
    check('text and ntext too',                yes('text') && yes('ntext'));
    check('an int is left alone',              !yes('int'));
    check('a datetime is left alone',          !yes('datetime'));
    check('an image is left alone',            !yes('image'));
    check('a uniqueidentifier is left alone',  !yes('uniqueidentifier'));
    // Writing either of these fails the whole INSERT.
    check('an identity column is never written', !yes('varchar', { identity: true }));
    check('a computed column is never written',  !yes('varchar', { computed: true }));
    check('nothing at all is not writable',    !m._faxIsWritableText(null));

    // The three that actually broke WinMail: left NULL by 2.1.10.
    const map = m._mapFaxCols(WINMAIL);
    const mapped = new Set(Object.values(map).filter(Boolean).map(c => c.col.toUpperCase()));
    for (const col of ['SRFAXID', 'SRFAXFILENAME']) {
      check(`${col} is not one of the mapped columns, so only the blanket fill reaches it`,
        !mapped.has(col));
      check(`${col} is text, so the blanket fill does reach it`,
        m._faxIsWritableText(WINMAIL.find(c => c.col.toUpperCase() === col)));
    }
    check('the identity ID column would be skipped',
      !m._faxIsWritableText({ col: 'ID', type: 'int', identity: true }));
  }

  console.log('\nwiring in main.js');
  {
    const route = mainSrc.slice(mainSrc.indexOf("expressApp.post('/pushFax'"),
                                mainSrc.indexOf('  /* /save-pdf-file'));
    check('the route was found', route.length > 500);
    // The whole lesson of 1.4.23, as an assertion.
    check('the file is copied BEFORE the row is inserted',
      route.indexOf('copyFile(') !== -1 &&
      route.indexOf('copyFile(') < route.indexOf('INSERT INTO'));
    check('a failed copy files no row',
      /copyFile[\s\S]{0,200}catch[\s\S]{0,200}Nothing was filed/.test(route));
    check('a failed insert takes the orphan copy back out',
      route.indexOf('unlink(destPath)') > route.indexOf('INSERT INTO'));
    check('the pharmacy\'s own fax file is copied, never moved',
      /copyFile/.test(route) && !/\brename\(|\bunlink\(sourcePath/.test(route));
    check('no WinRx fax folder means no row at all',
      /if \(!faxFolder\)[\s\S]{0,260}skipped: true/.test(route));
    check('the table name is only ever a discovered one, in brackets',
      /INSERT INTO \[\$\{table\}\]/.test(route));
    check('every value is a parameter, not interpolated',
      /VALUES \(\$\{insertVals\.join\(', '\)\}\)/.test(route) && /request\.input\(key, type, value\)/.test(route));
    check('a column cannot be listed twice (SQL Server rejects the whole insert)',
      /insertCols\.some\(c => c\.toUpperCase\(\) === col\.col\.toUpperCase\(\)\)/.test(route));
    check('the fax is filed unread so staff see it', /add\(m\.unreadCol, sql\.Int, 1\)/.test(route));
    check('a read-only login is explained rather than shown as a raw SQL error',
      /permission\|denied[\s\S]{0,200}read-only/.test(route));
    check('every writable text column is filled, not just the mapped ones',
      /for \(const c of cols\)[\s\S]{0,260}_faxIsWritableText\(c\)[\s\S]{0,260}add\(c, sql\.VarChar\(8000\), ''\)/.test(route));
    check('the blanket fill runs AFTER the mapped values, so it cannot overwrite one',
      route.indexOf('add(m.msgCol') < route.indexOf('for (const c of cols)'));
    check('and it skips a column already given a value',
      /for \(const c of cols\)[\s\S]{0,300}insertCols\.some\(x => x\.toUpperCase\(\) === c\.col\.toUpperCase\(\)\)[\s\S]{0,80}continue/.test(route));
    check('identity and computed columns are detected, not guessed',
      /COLUMNPROPERTY\([\s\S]{0,200}'IsIdentity'/.test(mainSrc) &&
      /COLUMNPROPERTY\([\s\S]{0,200}'IsComputed'/.test(mainSrc));
    check('the reason is recorded where the next person will read it',
      /DBNull[\s\S]{0,200}before the grid paints/.test(route));
    check('the patient is resolved BEFORE anything is copied',
      route.indexOf('_resolveFaxPatient(') !== -1 &&
      route.indexOf('_resolveFaxPatient(') < route.indexOf('copyFile('));
    check('an unresolved patient files nothing',
      /if \(!patient\.ok\) return res\.status\(400\)/.test(route));
    check('a table with no patient column is refused',
      /if \(!m\.phnCol\)[\s\S]{0,200}cannot be tied to a patient/.test(route));
    check('the row stores WinRx\'s own PANUM, not the typed string',
      /add\(m\.phnCol, sql\.VarChar\(20\), patient\.phn\)/.test(route));
    check('the inbox NAME column carries the patient when nothing better is given',
      /patient\.label/.test(route));
    check('a dry run writes nothing',
      route.indexOf('dryRun: true') !== -1 &&
      route.indexOf('dryRun: true') < route.indexOf('copyFile('));

    const inbox = mainSrc.slice(mainSrc.indexOf("expressApp.all('/getFaxInbox'"),
                                mainSrc.indexOf('  /* FAX-PUSH-BEGIN'));
    check('the inbox route was found', inbox.length > 400);
    check('reading the inbox never writes', !/INSERT|UPDATE|DELETE/.test(inbox));
    check('the row count is capped', /Math\.min\(Math\.max\(parseInt/.test(inbox));
    check('the limit is a parameter', /input\('limit', sql\.Int, limit\)/.test(inbox));
    check('a missing fax table does not point at a setting that cannot fix it',
      !/Settings → .*Fax/.test(inbox));

    const listed = (mainSrc.match(/const SQL_ROUTES = \[([\s\S]*?)\];/) || [, ''])[1];
    check('/getFaxInbox is behind the reconnect check', listed.includes("'/getFaxInbox'"));
    check('/pushFax is behind the reconnect check',     listed.includes("'/pushFax'"));

    const listing = mainSrc.slice(mainSrc.indexOf("ipcMain.handle('list-fax-files'"),
                                  mainSrc.indexOf("  // Folder health for Settings"));
    check('listing the incoming folder was found', listing.length > 300);
    check('listing it never changes it', !/unlink|rename|writeFile|copyFile/.test(listing));
    check('only fax-shaped files are listed', /pdf\|tif\|tiff/.test(listing));
    check('newest first', /b\.modified - a\.modified/.test(listing));
  }

  console.log('\nthe renderer side');
  {
    const pd = fs.readFileSync(path.join(ROOT, 'js/api/pharmacy-dashboard.js'), 'utf8');
    const push = pd.slice(pd.indexOf('async function pushFax'), pd.indexOf('  return { getPatient'));
    // Asserted by name, not by position: other sessions append to this same
    // return list, and being last is not what matters.
    const exports = (pd.match(/return \{ getPatient([\s\S]*?)\};/) || [, ''])[1];
    check('getFaxInbox is exported', /\bgetFaxInbox\b/.test(exports));
    check('pushFax is exported',     /\bpushFax\b/.test(exports));
    check('a blank WinRx fax folder stops before the route is called',
      push.indexOf('winrx_fax_folder') < push.indexOf("fetch(`${_localApi()}/pushFax`"));
    /* 2.1.12: a PHN is no longer required — it ROUTES. The old refusal here is
       what left arriving faxes with no known patient stuck on the PC. */
    check('the API no longer refuses a fax with no patient',
      !/A patient PHN is required before a fax can be filed/.test(push));
    check('the API routes on the PHN: patient → erx, blank → winmail',
      /cleanPhn \? 'erx' : 'winmail'/.test(push));
    check('and sends that target to the route', /Target:\s*where/.test(push));
    check('getErxInbox is exported', /\bgetErxInbox\b/.test(exports));
    check('the folder comes from config, not from the caller',
      /Config\.get\('winrx_fax_folder'\)/.test(push));

    const settings = fs.readFileSync(path.join(ROOT, 'js/screens/settings.js'), 'utf8');
    check('the Fax page is in the nav, under its new name',
      /\{ id: 'fax', label: 'WinRx Inbound Fax'/.test(settings));
    check('the Fax page renders',                  /case 'fax':/.test(settings) && /_renderFax\(content\)/.test(settings));
    // Gotcha 11: a setting missing from SETTINGS_SEARCH works but cannot be found.
    for (const sel of ['#fax-table']) {
      check(`${sel} is findable by search`, new RegExp(`sel: '${sel}'`).test(settings));
      check(`${sel} exists on the page`,    settings.includes(`id="${sel.slice(1)}"`));
    }
    check('the PHN box is no longer marked required',
      !/placeholder="required"/.test(settings));
    check('the page says what the PHN decides',
      /PHN decides where each fax goes/.test(settings));
    check('the destination is shown per row, and follows the PHN box',
      /data-dest=/.test(settings) && /const showDest =/.test(settings) &&
      /addEventListener\('input', \(\) => showDest/.test(settings));
    check('the patient is resolved and shown before Send is pressed',
      /PharmacyDashboardAPI\.getPatient\(v\)/.test(settings) && /data-who=/.test(settings));
    check('Send no longer refuses with no PHN', !/Enter the patient\\'s PHN first/.test(settings));
    check('the result names the inbox it went to',
      /Filed in \$\{r\.table\}/.test(settings));
    check('and says plainly when no patient was assigned',
      /no patient — to be assigned in WinRx/.test(settings));
    // 2.1.9: both fax folders moved to Folders & Backup → Save Folders, where
    // every other folder the POS uses already lives.
    check('the incoming folder is a Save Folders row',
      /key: 'fax_in_folder', id: 'fd-fax-in', readOnly: true/.test(settings));
    check('the WinRx fax folder is a Save Folders row',
      /key: 'winrx_fax_folder', id: 'fd-fax-winrx'/.test(settings));
    check('only the folder the POS writes to is checked for write access',
      /!r\.readOnly && !res\.writable/.test(settings));
    check('the incoming folder is the read-only one',
      /id: 'fd-fax-in', readOnly: true/.test(settings) &&
      !/id: 'fd-fax-winrx', readOnly/.test(settings));
    check('a missing folder is still reported for both', /!res\.exists/.test(settings));
    check('both are findable by search, under Save Folders',
      /sel: '#fd-fax-in'/.test(settings) && /sel: '#fd-fax-winrx'/.test(settings) &&
      /tab: 'folders', sel: '#fd-fax-in'/.test(settings));
    check('the Fax page no longer owns folder inputs',
      !/id="fax-in-folder"/.test(settings) && !/id="fax-winrx-folder"/.test(settings));
    check('but it still shows both paths and links to where they are set',
      /Change in Save Folders/.test(settings) &&
      /data-goto="folders" data-goto-field="#fd-fax-in"/.test(settings));
    check('the now-unused folder-status helper is gone, not left behind',
      !/_faxFolderStatus/.test(settings));
    const healthSrc = fs.readFileSync(path.join(ROOT, 'js/utils/settings-health.js'), 'utf8');
    check('the dead-link check: SettingsHealth points at the folder\'s new home',
      /'#fd-fax-winrx'/.test(healthSrc) && !/'#fax-winrx-folder'/.test(healthSrc));

    // "see what fax came in and what has been pushed to WinMail"
    console.log('\nwhat has been pushed');
    const db = fs.readFileSync(path.join(ROOT, 'js/db.js'), 'utf8');
    check('pushes are recorded in their own table',
      /CREATE TABLE IF NOT EXISTS fax_pushes/.test(db));
    check('the table keeps the file that ARRIVED, not just the one written',
      /source_name\s+TEXT NOT NULL/.test(db) && /stored_name\s+TEXT/.test(db));
    check('and who it was filed for, and by whom',
      /phn\s+TEXT/.test(db) && /patient_label TEXT/.test(db) && /staff_name\s+TEXT/.test(db));
    check('the helpers are exported', /addFaxPush, getFaxPushes, getFaxPushIndex,/.test(db));
    check('a push is recorded only when one really happened',
      /if \(json\.ok && !json\.dryRun && !dryRun\)[\s\S]{0,400}addFaxPush/.test(pd));
    check('a failed local record does not undo a filed fax',
      /addFaxPush\([\s\S]{0,600}catch \(e\)[\s\S]{0,120}not recorded locally/.test(pd));
    check('the waiting list marks what has already gone across',
      /getFaxPushIndex/.test(settings) && /Not pushed/.test(settings));
    check('pushing the same fax twice asks first',
      /already pushed into WinRx on[\s\S]{0,120}Push it again/.test(settings));
    check('there is a list of everything pushed', /id="fax-history"/.test(settings) &&
      /getFaxPushes/.test(settings));
    check('it names the arriving file, the inbox and what it became in WinRx',
      /Fax that arrived[\s\S]{0,300}Inbox[\s\S]{0,120}Filed in WinRx as/.test(settings) &&
      /r\.winrx_table/.test(settings));
    check('both lists refresh after a push without a reload',
      /renderHistory\(\);/.test(settings) && /data-sent=/.test(settings));
    check('renderHistory is declared before it is called at the end',
      settings.indexOf('const renderHistory = () =>') < settings.lastIndexOf('renderHistory();'));


    const health = fs.readFileSync(path.join(ROOT, 'js/utils/settings-health.js'), 'utf8');
    check('a half-set-up fax push is reported as setup, not warn',
      /fax_in_folder && !c\.winrx_fax_folder[\s\S]{0,120}'setup'/.test(health));
    check('"Settings → WinRx & McKesson → WinRx Inbound Fax" becomes a link',
      /'Settings → WinRx & McKesson → WinRx Inbound Fax',\s*'fax'/.test(health));
    check('and no message still names the old page',
      ![health, settings, pd, mainSrc].some(f => /McKesson → Fax[^a-zA-Z]/.test(f)));
  }

  /* ── Routing: PHN → ERX, no PHN → the fax inbox (2.1.12) ──────────────── */
  {
    console.log('\n── where a pushed fax goes ──');
    const m = load(fakePool({}));

    /* ERX as the owner's notes describe it: two known columns and nothing
       else. The point of these is that the writer must NOT invent a place. */
    const ERX_KNOWN_ONLY = [
      { col: 'XID',     type: 'int' },
      { col: 'XFAX',    type: 'varchar', max: 20 },
      { col: 'XSOURCE', type: 'varchar', max: 10 },
    ];
    const bare = m._mapErxCols(ERX_KNOWN_ONLY);
    check('XFAX is read as a fax NUMBER, never as the file',
      bare.faxNumCol && bare.faxNumCol.col === 'XFAX' && !bare.fileCol);
    check('an ERX with no file column cannot take a fax', !bare.fileCol);
    check('XSOURCE is found, so a POS row can be told apart from WinRx\'s own',
      !!bare.sourceCol && bare.sourceCol.col === 'XSOURCE');

    /* And if this install's ERX does carry a file and a patient. */
    const ERX_FULL = ERX_KNOWN_ONLY.concat([
      { col: 'XPHN',      type: 'varchar', max: 13 },
      { col: 'XFILENAME', type: 'varchar', max: 200 },
      { col: 'XDATE',     type: 'datetime' },
      { col: 'XNOTE',     type: 'varchar', max: 200 },
    ]);
    const full = m._mapErxCols(ERX_FULL);
    eq('the file column is the filename one', full.fileCol.col, 'XFILENAME');
    eq('the patient column is XPHN',          full.phnCol.col,  'XPHN');
    eq('and XFAX is still the fax number',    full.faxNumCol.col, 'XFAX');

    /* A numeric column named …FAXNUM must never be chosen for the file name:
       that is 1.4.22's "the row lists and then says File Not Found". */
    const trap = m._mapErxCols([{ col: 'XFAXNUMFILE', type: 'int' },
                                { col: 'XBODY', type: 'ntext', max: -1 }]);
    check('a non-text column is never used for the file name',
      !trap.fileCol || m._isTextCol(trap.fileCol));

    check('the ERX table name is still validated before interpolation',
      !m._isPlainIdent('ERX; DROP TABLE PATIENT') && m._isPlainIdent('ERX'));

    /* Wiring in the route itself. */
    const route = mainSrc.slice(mainSrc.indexOf("expressApp.post('/pushFax'"),
                                mainSrc.indexOf("expressApp.post('/save-pdf-file'"));
    check('a PHN routes to ERX and a blank one to the fax inbox',
      /\(phnWanted \? 'erx' : 'winmail'\)/.test(route));
    check('the caller can force either one',
      /forced === 'erx' \|\| forced === 'winmail'/.test(route));
    check('ERX is asked for its own table, the fax inbox for its own',
      /target === 'erx' \? await _discoverErxTable\([\s\S]{0,60}_discoverFaxTable\(override\)/.test(route));
    check('and mapped with its own column rules',
      /target === 'erx' \? _mapErxCols\(cols\) : _mapFaxCols\(cols\)/.test(route));
    check('a fax is REFUSED, not re-routed, when ERX cannot hold it',
      /if \(!m\.fileCol\)[\s\S]{0,400}cannot be attached to it/.test(route) &&
      /Leave the PHN blank/.test(route));
    check('the refusal prints ERX\'s real columns, so the next step is obvious',
      /columns: cols\.map\(c => c\.col\)/.test(route));
    check('forcing ERX with no PHN is refused',
      /target === 'erx' && !phnWanted/.test(route));
    check('no PHN means the patient is never looked up',
      /if \(phnWanted\) \{[\s\S]{0,200}_resolveFaxPatient\(phnWanted\)/.test(route));
    check('and no patient column is invented for it',
      /if \(patient\.phn\) add\(m\.phnCol/.test(route));
    check('an unassigned fax says so in the inbox rather than naming nobody',
      /no patient assigned yet/.test(route));
    check('a POS row in ERX is marked as one',
      /target === 'erx'\) add\(m\.sourceCol, sql\.VarChar\(20\), 'POS'\)/.test(route));
    check('the file still goes in before the row, on both paths',
      route.indexOf('copyFile(') < route.indexOf('INSERT INTO'));
    check('and the blanket "never write NULL" fill still runs for both',
      /for \(const c of cols\)[\s\S]{0,260}_faxIsWritableText\(c\)/.test(route));
    check('the reply says which inbox it went to',
      /ok: true, target, table, file: destPath/.test(route));

    /* The ERX folder. One folder is the common case; two is the exception. */
    check('ERX falls back to the fax folder when it has none of its own',
      /target === 'erx' \? \(b\.ErxFolder \|\| b\.FaxFolder\) : b\.FaxFolder/.test(route));

    /* The inspector is the only thing that can settle the mapping, so it must
       be read-only and must say whether filing is possible at all. */
    const erxRoute = mainSrc.slice(mainSrc.indexOf("expressApp.all('/getErxInbox'"),
                                   mainSrc.indexOf("expressApp.post('/pushFax'"));
    check('/getErxInbox writes nothing',
      !/INSERT |UPDATE |DELETE /.test(erxRoute));
    check('it reports the mapping the writer would use', /mapping:/.test(erxRoute));
    check('and whether a fax can be filed there at all',
      /canFile: !!\(m\.fileCol && m\.phnCol\)/.test(erxRoute));
    check('/getErxInbox is behind the reconnect middleware (gotcha 16)',
      /'\/getErxInbox'/.test(mainSrc.slice(mainSrc.indexOf('const SQL_ROUTES'),
                                           mainSrc.indexOf('expressApp.use(SQL_ROUTES'))));
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
