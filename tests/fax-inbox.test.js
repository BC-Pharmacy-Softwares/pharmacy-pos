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
check('the FAX-INBOX block was found in main.js', faxBlock.length  > 800);
check('the FAX-PUSH block was found in main.js',  pushBlock.length > 800);

function load(pool) {
  const type = (name) => Object.assign((n) => `${name}(${n})`, { toString: () => name });
  const sql = { VarChar: type('varchar'), Int: type('int'), DateTime: type('datetime') };
  return new Function('sqlPool', 'sql',
    faxBlock + pushBlock +
    '\nreturn { _discoverFaxTable, _faxSelectExpr, _faxOrderBy, _faxFolders, _isPlainIdent,' +
    '         _mapFaxCols, _faxNameShape, _faxDateValue, _resolveFaxPatient,' +
    '         _isWritableText };'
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
    const yes = (t, extra = {}) => m._isWritableText({ col: 'X', type: t, ...extra });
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
    check('nothing at all is not writable',    !m._isWritableText(null));

    // The three that actually broke WinMail: left NULL by 2.1.10.
    const map = m._mapFaxCols(WINMAIL);
    const mapped = new Set(Object.values(map).filter(Boolean).map(c => c.col.toUpperCase()));
    for (const col of ['SRFAXID', 'SRFAXFILENAME']) {
      check(`${col} is not one of the mapped columns, so only the blanket fill reaches it`,
        !mapped.has(col));
      check(`${col} is text, so the blanket fill does reach it`,
        m._isWritableText(WINMAIL.find(c => c.col.toUpperCase() === col)));
    }
    check('the identity ID column would be skipped',
      !m._isWritableText({ col: 'ID', type: 'int', identity: true }));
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
      /for \(const c of cols\)[\s\S]{0,260}_isWritableText\(c\)[\s\S]{0,260}add\(c, sql\.VarChar\(8000\), ''\)/.test(route));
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
                                  mainSrc.indexOf("ipcMain.handle('copy-fax-file'"));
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
    check('the API asks for no PHN at all',
      !/cleanPhn/.test(push) && !/'erx'/.test(push));
    check('getErxInbox is not exported any more', !/\bgetErxInbox\b/.test(exports));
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
    check('the page says one fax becomes one entry',
      /one fax becomes\s*\n?\s*<strong>one entry<\/strong>/.test(settings));
    check('and that the arriving file is only ever copied',
      /copied\s*&mdash;\s*never moved, renamed or\s*\n?\s*deleted/.test(settings));

    check('Send no longer refuses with no PHN', !/Enter the patient\\'s PHN first/.test(settings));
    check('the result names the inbox it went to',
      /Filed in \$\{r\.table\}/.test(settings));
    check('and tells staff the one thing they must do next',
      /press Refresh in WinMail to see it/.test(settings));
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
      /if \(!json \|\| !json\.ok\) return;/.test(pd) &&
      /if \(!json\.dryRun && !dryRun\) _recordFaxPush/.test(pd));
    check('a failed local record does not undo a filed fax',
      /addFaxPush\([\s\S]{0,600}catch \(e\)[\s\S]{0,120}not recorded locally/.test(pd));
    check('the waiting list marks what has already gone across',
      /getFaxPushIndex/.test(settings) && /Not pushed/.test(settings));
    check('sending the same fax twice asks first, and says what happens',
      /already sent to WinRx on[\s\S]{0,400}second copy[\s\S]{0,120}Send it again/.test(settings));
    check('there is a list of everything pushed', /id="fax-history"/.test(settings) &&
      /getFaxPushes/.test(settings));
    /* Just the history renderer: settings.js is 5k lines and "Patient" or
       "Inbox" appears all over it, so a whole-file match would pass or fail
       for reasons that have nothing to do with this table. */
    const hist = settings.slice(settings.indexOf('const renderHistory'),
                                settings.indexOf('const renderHistory') + 2200);
    check('it names the arriving file, what it became in WinRx and who sent it',
      /Fax that arrived[\s\S]{0,200}Filed in WinRx as[\s\S]{0,120}By<\/th>/.test(hist));
    /* Patient and Inbox were columns that read the same on every row: nothing
       has collected a PHN since 2.1.13 (the patient is assigned in WinMail,
       where the fax is), so Patient was always "not assigned", and there is
       one fax inbox, so Inbox was always "WinRx fax inbox". A column that
       cannot vary is noise in a table read at a counter. */
    check('…and keeps no column that is the same on every row',
      !/>Patient</.test(hist) && !/>Inbox</.test(hist) &&
      !/patient_label/.test(hist) && !/winrx_table/.test(hist));
    check('both lists refresh after a push without a reload',
      /renderHistory\(\);/.test(settings) && /data-sent=/.test(settings));
    /* A `const` arrow called before its line would throw. The declaration is
       matched exactly, so a changed signature fails here instead of making
       indexOf return -1 and the comparison pass for the wrong reason. */
    check('renderHistory is declared before it is called at the end',
      settings.includes('const renderHistory = async () =>') &&
      settings.indexOf('const renderHistory = async () =>') < settings.lastIndexOf('renderHistory();'));

    /* The Windows task runs outside the app and cannot write to the POS
       database, so a fax it copied showed as gone on the waiting list while
       the history said nothing had ever been pushed. */
    check('the history includes what the schedule copied',
      /const scheduledPushes = async \(\)/.test(settings) &&
      /rows\.concat\(await scheduledPushes\(\)\)/.test(settings));
    check('…read from the run log, which is the only place it is recorded',
      /faxSchedule\(\{ action: 'log' \}\)[\s\S]{0,200}copied \(\.\+\?\) -> /.test(settings));
    check('…only copy lines, never a STOP or a FAILED line',
      /\^\(\\d\{4\}-\\d\{2\}-\\d\{2\} \\d\{2\}:\\d\{2\}:\\d\{2\}\)\\s\+copied /.test(settings));
    check('…labelled so it is clear nobody pressed a button',
      /staff_name: 'Windows schedule'/.test(settings));
    check('…and both sources shown newest first',
      /rows\.sort\(\(a, b\) => new Date\(b\.pushed_at\) - new Date\(a\.pushed_at\)\)/.test(settings));
    check('a failed log read does not lose the POS\'s own history',
      /try \{ rows = rows\.concat\(await scheduledPushes\(\)\); \} catch \(_\) \{\}/.test(settings));
    check('the section no longer claims to be only what was sent by hand',
      /sent by hand here, or\s*\n?\s*copied by the schedule/.test(settings));
    check('and Clear says the schedule\'s runs are not in it',
      /the schedule's runs stay in its run log/.test(settings));


    const health = fs.readFileSync(path.join(ROOT, 'js/utils/settings-health.js'), 'utf8');
    check('a half-set-up fax push is reported as setup, not warn',
      /fax_in_folder && !c\.winrx_fax_folder[\s\S]{0,120}'setup'/.test(health));
    check('"Settings → WinRx & McKesson → WinRx Inbound Fax" becomes a link',
      /'Settings → WinRx & McKesson → WinRx Inbound Fax',\s*'fax'/.test(health));
    check('and no message still names the old page',
      ![health, settings, pd, mainSrc].some(f => /McKesson → Fax[^a-zA-Z]/.test(f)));
  }

  /* ── ERX is gone, and must stay gone (2.1.13) ─────────────────────────────
     Read off the real database on 2026-11-29: ERX's ~80 columns are a
     structured prescription — XDRUG, XSIG, XQTY, XREFILLS, XDRSURNAME,
     XSTATUS — with no filename, path or image column anywhere, and XFAX is
     the sender's fax NUMBER. A scanned fax cannot live there, so the code
     that tried was deleted rather than left to refuse for ever. The column
     list is kept in docs/data-mapping-reference.md so nobody re-derives it. */
  {
    console.log('\n── ERX cannot hold a fax, and the code for it is gone ──');
    const pd       = fs.readFileSync(path.join(ROOT, 'js/api/pharmacy-dashboard.js'), 'utf8');
    const settings = fs.readFileSync(path.join(ROOT, 'js/screens/settings.js'), 'utf8');
    const doc      = fs.readFileSync(path.join(ROOT, 'docs/data-mapping-reference.md'), 'utf8');

    check('no ERX writer is left in main.js',
      !/_mapErxCols|_discoverErxTable|getErxInbox/.test(mainSrc));
    check('and /pushFax has one destination again',
      !/target === 'erx'/.test(mainSrc) && !/ErxFolder|ErxTableOverride/.test(mainSrc));
    check('nothing in the renderer calls ERX any more',
      !/getErxInbox|erx_table_name|winrx_erx_folder/.test(pd + settings));
    check('the dead route is out of SQL_ROUTES (gotcha 16)',
      !/'\/getErxInbox'/.test(mainSrc));
    check('why it was dropped is recorded where main.js is read',
      /ERX was ruled out[\s\S]{0,400}no\s*\n?\s*filename, path or image column/.test(mainSrc));
    check('and the real column list is kept, so nobody re-reads it to find out',
      /XDRUG/.test(doc) && /XSIG/.test(doc) && /XREFILLS/.test(doc) &&
      /NO filename, path, image or blob column/i.test(doc));
    check('the page says a patient is not asked for, and why',
      /No patient is asked for/.test(settings) &&
      /ERX cannot hold\s*\n?\s*a fax on this WinRx/.test(settings));
    check('the waiting list has no PHN box left',
      !/data-phn=/.test(settings) && !/data-dest=/.test(settings));
    check('and no patient lookup runs from it',
      !/PharmacyDashboardAPI\.getPatient\(v\)/.test(settings));
  }

  /* ── WinRx imports the file itself (2.1.13) ───────────────────────────────
     Observed on the real system: the POS dropped the file in WinRx's fax
     folder AND wrote an inbox row, and WinMail — which watches that folder —
     wrote its own row on Refresh. Two rows for one fax, and the POS's one was
     blank. So for the fax inbox the POS now copies the file and stops. */
  {
    console.log('\n── WinRx lists the fax itself ──');
    const pd       = fs.readFileSync(path.join(ROOT, 'js/api/pharmacy-dashboard.js'), 'utf8');
    const push     = pd.slice(pd.indexOf('async function pushFax('), pd.indexOf('function _recordFaxPush('));
    const settings = fs.readFileSync(path.join(ROOT, 'js/screens/settings.js'), 'utf8');
    const preload  = fs.readFileSync(path.join(ROOT, 'electron-app/preload.js'), 'utf8');

    check('a fax is copied, not inserted',
      /if \(!writeRow\) \{/.test(push) &&
      push.indexOf("copyFaxFile({ sourcePath, destFolder: faxFolder, force })") !== -1);
    check('and that path never reaches the SQL route',
      push.indexOf("if (!writeRow) {") < push.indexOf("fetch(`${_localApi()}/pushFax`"));
    check('so a fax still gets across with WinRx SQL down',
      push.indexOf("_localApi()) throw new Error") > push.indexOf("if (!writeRow) {"));
    check('the source file is still only ever copied',
      !/unlink|rename|removeSource/.test(push));
    check('the escape hatch is a setting, not a code change',
      /Config\.get\('fax_inbox_write_row'\)/.test(push) && /id="fax-write-row"/.test(settings));
    check('it is off by default, so one fax makes one row',
      /String\(await Config\.get\('fax_inbox_write_row'\) \|\| ''\) === 'true'/.test(push));
    check('a dry run copies nothing',
      /if \(dryRun\) \{[\s\S]{0,300}importedByWinRx: true/.test(push) &&
      push.indexOf('if (dryRun)') < push.indexOf('await window.electronAPI.copyFaxFile'));
    check('both paths record through the one helper',
      (push.match(/_recordFaxPush\(/g) || []).length === 2 &&
      (pd.match(/function _recordFaxPush/g) || []).length === 1);
    check('and recording still cannot undo a fax WinRx has taken',
      /catch \(e\) \{ console\.warn\('pushFax: filed, but not recorded locally:'/.test(pd));

    const ipc = mainSrc.slice(mainSrc.indexOf("ipcMain.handle('copy-fax-file'"),
                              mainSrc.indexOf("ipcMain.handle('check-folder'"));
    check('the copy IPC exists and is exposed',  ipc.length > 400 && /copyFaxFile:/.test(preload));
    check('it touches no database at all',       !/sqlPool|sql\./.test(ipc));
    check('it copies and never moves or deletes',
      /copyFile\(/.test(ipc) && !/unlink\(|rename\(/.test(ipc));
    check('no folder means nothing is copied',   /if \(!destFolder\)/.test(ipc));
    check('and it is NOT behind the SQL middleware (gotcha 17)',
      !/'\/copy-fax-file'/.test(mainSrc.slice(mainSrc.indexOf('const SQL_ROUTES'),
                                              mainSrc.indexOf('expressApp.use(SQL_ROUTES'))));
    check('the till says a copied fax needs Refresh in WinMail',
      /press Refresh in WinMail/.test(settings));
    /* The owner chose to keep the escape hatch, so its label has to carry what
       we actually saw here: switching it on brings the duplicate back. */
    check('the hatch says plainly what happens if it is switched on here',
      /listed <strong>twice<\/strong>/.test(settings) &&
      /the POS's\s*\n?\s*entry being the blank one/.test(settings));
    check('and says what it is actually for',
      /only where a fax copied into the folder never\s*\n?\s*appears in WinMail/.test(settings));
    check('saving it on warns rather than just confirming',
      /expected to list the fax twice/.test(settings));
  }

  /* ── Clearing the local push log ──────────────────────────────────────── */
  {
    console.log('\n── clearing the pushed-into-WinRx log ──');
    const dbSrc    = fs.readFileSync(path.join(ROOT, 'js/db.js'), 'utf8');
    const settings = fs.readFileSync(path.join(ROOT, 'js/screens/settings.js'), 'utf8');
    check('there is a clear, and it reports what it removed',
      /function clearFaxPushes\(\)[\s\S]{0,300}return n;/.test(dbSrc));
    check('it only touches the POS\'s own table',
      /function clearFaxPushes\(\)[\s\S]{0,300}DELETE FROM fax_pushes/.test(dbSrc) &&
      !/function clearFaxPushes\(\)[\s\S]{0,300}WINMAIL|function clearFaxPushes\(\)[\s\S]{0,300}ERX/.test(dbSrc));
    check('and it is exported', /clearFaxPushes/.test(dbSrc.slice(dbSrc.lastIndexOf('return {'))));
    check('the button asks first',   /Clear all \$\{n\} entries from this log/.test(settings));
    check('it says WinRx is untouched',
      /Nothing is removed from WinRx/.test(settings));
    check('it warns that the "already pushed" marker goes with it',
      /stop being marked as pushed/.test(settings));
    check('an empty log says so rather than asking',
      /Nothing to clear\./.test(settings));
    check('it is audited',  /FAX_LOG_CLEARED/.test(settings));
    check('and the list is redrawn afterwards',
      /clearFaxPushes\(\)[\s\S]{0,900}renderHistory\(\)/.test(settings));
  }

  /* ── Sending on a schedule, driven from inside Settings (2.1.14) ─────────
     The owner asked for faxes to go across on their own every few minutes,
     and for the schedule to be controlled from the app rather than from Task
     Scheduler. Two things have to hold: a fax must never go twice (in WinMail
     that is two faxes), and the schedule must not drag the POS back into
     writing to the WinRx database. */
  {
    console.log('\n── the 5-minute Windows schedule ──');
    const settings = fs.readFileSync(path.join(ROOT, 'js/screens/settings.js'), 'utf8');
    const preload  = fs.readFileSync(path.join(ROOT, 'electron-app/preload.js'), 'utf8');
    const sch = cut('/* FAX-SCHEDULE', '/* FAX-SCHEDULE-END */');

    // One shared list, or the two senders duplicate each other's work.
    const list = cut('/* The one record of which arriving faxes', '/* FAX-SCHEDULE');
    check('one "already copied" list lives in userData',
      /faxSentLog = \(\) => path\.join\(app\.getPath\('userData'\), 'fax-sent\.log'\)/.test(list));
    check('the manual copy reads it before copying',
      /if \(!force && \(await faxSentKeys\(\)\)\.has\(key\)\)/.test(list));
    check('and writes to it only after the copy succeeded',
      list.indexOf('copyFile(sourcePath, dest)') < list.indexOf('appendFile(faxSentLog()'));
    check('the scheduled script reads and writes the same list',
      /\$Log = /.test(sch) && /faxSentLog\(\)/.test(sch) &&
      /Add-Content -LiteralPath \$Log/.test(sch) && /\$seen\.ContainsKey\(\$key\)/.test(sch));
    check('both key a fax the same way — name and size, never a timestamp',
      /faxKey\s+= \(name, size\) => `\$\{name\}\|\$\{size\}`/.test(list) &&
      /\$key = \$f\.Name \+ '\|' \+ \$f\.Length/.test(sch));
    check('the waiting list shows what the schedule already took',
      /sent: seen\.has\(faxKey\(name, st\.size\)\)/.test(list) &&
      /by the schedule/.test(settings));
    check('a deliberate resend is still possible',
      /force: !!gone/.test(settings) && /destFolder: faxFolder, force/.test(
        fs.readFileSync(path.join(ROOT, 'js/api/pharmacy-dashboard.js'), 'utf8')));

    // The whole point of 2.1.13: the POS hands over a file and stops.
    check('the scheduled script only ever copies',
      /Copy-Item -LiteralPath/.test(sch) &&
      !/Remove-Item|Move-Item|Invoke-Sqlcmd|System\.Data\.SqlClient/.test(sch));
    check('and it is not behind the SQL middleware (gotcha 17)',
      !/'\/fax-schedule'/.test(mainSrc.slice(mainSrc.indexOf('const SQL_ROUTES'),
                                             mainSrc.indexOf('expressApp.use(SQL_ROUTES'))));
    check('it copies only fax-shaped files',
      /pdf\|tif\|tiff\|png\|jpg\|jpeg/.test(sch));
    check('a folder it cannot reach is reported, not silently skipped',
      /STOP - the incoming fax folder is not reachable[\s\S]{0,60}exit 1/.test(sch) &&
      /STOP - the WinRx fax folder is not reachable[\s\S]{0,60}exit 1/.test(sch));

    // Controlled from in the app — the owner's second message.
    check('status, create, run and remove are all available',
      /action === 'status'/.test(sch) && /action === 'remove'/.test(sch) &&
      /action === 'run'/.test(sch) && /\/Create/.test(sch));
    check('and exposed to the renderer',  /faxSchedule: \(params\)/.test(preload));
    check('the page has a switch, an interval and a run-now',
      /id="fax-sched-on"/.test(settings) && /id="fax-sched-off"/.test(settings) &&
      /id="fax-sched-mins"/.test(settings) && /id="fax-sched-run"/.test(settings));
    check('it says on load whether Windows is already doing it',
      /refreshSched\(\)/.test(settings) && /sched\('status'\)/.test(settings));
    check('the interval is clamped in main.js, not trusted from the page',
      /Math\.min\(Math\.max\(parseInt\(minutes, 10\) \|\| 5, 1\), 1440\)/.test(sch));
    check('a non-Windows machine is told why, not left silent',
      /process\.platform !== 'win32'/.test(sch) && /unsupported: true/.test(sch));
    check('the command is shown so it can be run by hand',
      /faxTaskCommand/.test(sch) && /id="fax-sched-cmd"/.test(settings));
    check('the folders are baked into the script, not quoted through schtasks',
      /psStr\(src\)/.test(sch) && !/-Src /.test(sch));

    /* Reported from the floor: a PowerShell window popped up on the till
       every five minutes. Task Scheduler runs a console program in the
       logged-on session, and -WindowStyle Hidden only hides the window after
       the console host has drawn it, so it still flashes. */
    check('the task launches wscript, never PowerShell directly',
      /wscript\.exe "\$\{faxVbsPath\(\)\}"/.test(sch) &&
      !/const faxTaskRun\s+= \(\) => `powershell/.test(sch));
    check('and wscript starts PowerShell with window style 0',
      /WScript\.Shell"\)\.Run "powershell\.exe/.test(sch) && /, 0, False/.test(sch));
    check('the launcher is written alongside the script',
      /writeFile\(faxVbsPath\(\), faxVbs\(\)/.test(sch));
    check('the script path is quoted inside the VBS, not pasted bare',
      /Chr\(34\) & \$\{vbsStr\(faxScriptPath\(\)\)\} & Chr\(34\)/.test(sch));
    check('a task made before this still copies, and the page says to redo it',
      /windowless: \/wscript\/i\.test\(r\.out\)/.test(sch) &&
      /still shows a PowerShell window/.test(settings) &&
      /Press <strong>Turn on<\/strong> once/.test(settings));
    check('switching it on or off is audited',
      /Fax auto-send scheduled every/.test(settings) && /Fax auto-send schedule removed/.test(settings));
    check('a failed schtasks reports its own error rather than claiming success',
      /ok: r\.ok, created: r\.ok/.test(sch) && /error: r\.error/.test(sch));
    check('both folders must be set before a task is created',
      /if \(!srcFolder \|\| !destFolder\)/.test(sch));
  }

  /* The page was trimmed in 2.1.14 — the diagnostics folded away. A deep link
     into a collapsed <details> would otherwise flash where nobody can see it,
     which is the dead-link trap of 2.1.9 in a new shape. */
  {
    console.log('\n── the page after the tidy-up ──');
    const settings = fs.readFileSync(path.join(ROOT, 'js/screens/settings.js'), 'utf8');
    check('a deep link opens the section it lands in',
      /for \(let d = el\.closest\('details'\); d; d = d\.parentElement\.closest\('details'\)\) d\.open = true;/.test(settings));
    check('the diagnostics are behind one summary',
      /Advanced &amp; diagnostics/.test(settings));
    check('the stale "enter the PHN" instruction is gone',
      !/enter the PHN and/.test(settings));
    check('and so is the claim that nothing is ever sent automatically',
      !/Nothing is sent automatically/.test(settings));

    /* The feature shipped in 2.1.2 with nothing in the user guide and stayed
       undocumented for nineteen releases — long enough that the gap had to be
       rediscovered by reading the code. These pin the facts a user acts on,
       not the prose around them. */
    console.log('\nthe user guide');
    const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
    check('the guide has a section for inbound faxes, listed in the contents',
      /^## \d+\. Inbound Faxes → WinRx$/m.test(readme) &&
      /\[Inbound Faxes → WinRx\]\(#\d+-inbound-faxes--winrx\)/.test(readme));
    check('…it names both folders and says a blank WinRx folder pushes nothing',
      /Incoming Faxes/.test(readme) && /WinRx Fax Inbox/.test(readme) &&
      /Leave the WinRx folder blank and nothing is ever pushed/.test(readme));
    check('…and tells staff where the fax is listed and where the patient is assigned',
      /Refresh in WinMail/.test(readme) && /Assign the patient in WinMail/.test(readme));
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
