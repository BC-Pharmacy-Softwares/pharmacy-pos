/* WinRx schema handling in electron-app/main.js.
   Run:  node tests/winrx-schema.test.js

   Two faults found by cross-checking a WinRx table reference (the owner's
   notes, docs/winrx-schema.md) against the queries in main.js:

   1. /saveDocument could never find WinRx's own DOCUMENTS table. The patient
      column there is DTNUM, and the rule only accepted PANUM / PHN / PATPHN —
      so DOCUMENTS was not even a candidate, and naming it by hand failed the
      same way, with an error pointing at a setting that did not exist.
      1a. Fixing that revealed the deeper fault, confirmed on the real system:
      WinRx stores documents as FILES under its PDF folder and keeps only the
      filename in the table. 1.4.22 inserted the PDF as base64, so the row
      listed in WinRx and then answered "File Not Found". The row must name a
      file the POS has already written into that folder.
   2. REFILL joins RX on RERXNUM here but REFILLRXNUM on other installs. Every
      AR query hard-coded RERXNUM, so the other name broke all of them.

   No SQL Server is reachable from the dev machine, so the real code is lifted
   out of main.js and run against a fake pool that answers INFORMATION_SCHEMA
   from a schema fixture. */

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
function fakePool(schema, opts = {}) {
  const calls = { schemaQueries: 0, sql: [] };
  const rows = [];
  for (const [table, cols] of Object.entries(schema)) {
    for (const c of cols) {
      rows.push({ TABLE_NAME: table, COLUMN_NAME: c.col, DATA_TYPE: c.type,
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
          if (opts.schemaThrows && /INFORMATION_SCHEMA/.test(q)) throw new Error('SELECT permission denied');
          if (/INFORMATION_SCHEMA/.test(q)) {
            calls.schemaQueries++;
            if (/TABLE_NAME = 'REFILL'/.test(q)) {
              return { recordset: (schema.REFILL || []).map(c => ({ COLUMN_NAME: c.col })) };
            }
            if (inputs.tbl !== undefined) {                 // one named table
              return { recordset: rows.filter(x => x.TABLE_NAME === inputs.tbl) };
            }
            return { recordset: rows };                     // the broad sweep
          }
          return { recordset: [] };
        },
      };
      return r;
    },
  };
  return { pool, calls };
}

/* ── The real code, lifted out of main.js ───────────────────────────────── */
const fkBlock  = cut('/* REFILL-FK-BEGIN', '/* REFILL-FK-END */');
const docBlock = cut('  /* DOC-TABLE-BEGIN', '  /* DOC-TABLE-END */');
check('the REFILL-FK block was found in main.js',  fkBlock.length  > 400);
check('the DOC-TABLE block was found in main.js', docBlock.length > 800);

function loadFk(pool) {
  const quiet = { log() {}, warn() {}, error() {} };
  return new Function('sqlPool', 'console',
    'let refillRxCol = null;\n' + fkBlock +
    '\nreturn { refillRxColumn, safeSqlName, reset: () => { refillRxCol = null; },' +
    '         get cached() { return refillRxCol; } };'
  )(pool, quiet);
}

function loadDoc(pool) {
  const sql = { VarChar: 'varchar' };
  return new Function('sqlPool', 'sql',
    docBlock + '\nreturn { _discoverDocTable, _mapCols, _isPhnCol, _isNameCol };'
  )(pool, sql);
}

/* ── Schema fixtures ────────────────────────────────────────────────────── */
const DOCUMENTS_COLS = [                      // WinRx's real one, per the reference
  { col: 'DTNUM',     type: 'varchar',  max: 20 },
  { col: 'DTTYPE',    type: 'varchar',  max: 4  },
  { col: 'DTNAME',    type: 'varchar',  max: 80 },
  { col: 'DTDATE',    type: 'datetime'          },
  { col: 'DTNOTE',    type: 'text'              },
  { col: 'DTAILMENT', type: 'varchar',  max: 40 },
];
const WINRX = {
  PATIENT:   [{ col: 'PANUM', type: 'varchar', max: 20 }, { col: 'PANOTES', type: 'text' }],
  DOCUMENTS: DOCUMENTS_COLS,
  REFILL:    [{ col: 'REFILLID', type: 'int' }, { col: 'RERXNUM', type: 'float' },
              { col: 'REEFDATE', type: 'datetime' }, { col: 'RECOPAY', type: 'money' }],
  BRANCH:    [{ col: 'BRID', type: 'int' }, { col: 'BRDESC', type: 'varchar', max: 60 }],
};

(async () => {

console.log('\nthe document table: the fault, and the fix');
{
  const { pool } = fakePool(WINRX);
  const d = loadDoc(pool);

  // The old rule, verbatim, for the record.
  const oldHasPhn = cols => cols.map(c => c.col.toUpperCase())
    .some(n => n.includes('PANUM') || n === 'PHN' || n === 'PATPHN');
  check('OLD rule: DOCUMENTS was not even a candidate', oldHasPhn(DOCUMENTS_COLS) === false);

  check('DTNUM is recognised as the patient column', d._isPhnCol('DTNUM'));
  check('PANUM still is',                            d._isPhnCol('PANUM'));
  check('so is a column named …PHN',                 d._isPhnCol('CustomerPHN'));
  check('an ordinary column is not',                 !d._isPhnCol('DTDATE'));

  const { tableInfo, candidates } = await d._discoverDocTable(null);
  eq('DOCUMENTS is found',              tableInfo && tableInfo.tbl, 'DOCUMENTS');
  eq('…keyed by DTNUM',                 tableInfo.phnCol,  'DTNUM');
  eq('…the FILENAME column is DTNAME',  tableInfo.nameCol, 'DTNAME');
  eq('…type and date map too',
     [tableInfo.typeCol, tableInfo.dateCol], ['DTTYPE', 'DTDATE']);
  eq('…and a note column is found',     tableInfo.noteCol, 'DTNOTE');
  check('DOCUMENTS is listed for the Settings picker', candidates.includes('DOCUMENTS'));
  check('BRANCH is not a candidate', !candidates.includes('BRANCH'));
}

{
  // DOCUMENTS wins even when another table also qualifies and sorts first.
  const { pool } = fakePool({
    ARCHIVEDOCLOG: [{ col: 'PANUM', type: 'varchar', max: 20 },
                    { col: 'DOCNAME', type: 'varchar', max: 120 },
                    { col: 'DOCDATE', type: 'datetime' }],
    DOCUMENTS:     DOCUMENTS_COLS,
  });
  const { tableInfo, candidates } = await loadDoc(pool)._discoverDocTable(null);
  eq('DOCUMENTS is preferred by name', tableInfo.tbl, 'DOCUMENTS');
  eq('the other table is still offered', candidates, ['DOCUMENTS', 'ARCHIVEDOCLOG']);
}

{
  // A pharmacy whose install has a differently-named table still works.
  const { pool } = fakePool({
    PATDOCS: [{ col: 'PATPHN', type: 'varchar', max: 20 },
              { col: 'FILEPATH', type: 'varchar', max: 255 },
              { col: 'DOCTYPE', type: 'varchar', max: 4 }],
  });
  const { tableInfo } = await loadDoc(pool)._discoverDocTable(null);
  eq('a non-WinRx-named document table is still found', tableInfo.tbl, 'PATDOCS');
  eq('…with its own columns', [tableInfo.phnCol, tableInfo.nameCol], ['PATPHN', 'FILEPATH']);
}

console.log('\nthe filename column');
{
  const d = loadDoc(fakePool(WINRX).pool);
  check('DTNAME is a filename column', d._isNameCol('DTNAME'));
  check('so is FILEPATH',              d._isNameCol('FILEPATH'));
  check('so is DOCUMENTDESC',          d._isNameCol('DOCUMENTDESC'));
  check('DTNUM is not',                !d._isNameCol('DTNUM'));
  check('DTDATE is not',               !d._isNameCol('DTDATE'));
  // A patient number beside a name, with nothing document-like, is not one.
  const { pool } = fakePool({
    PATIENTALIAS: [{ col: 'PANUM', type: 'varchar', max: 20 },
                   { col: 'ALIASNAME', type: 'varchar', max: 60 }],
  });
  const r = await loadDoc(pool)._discoverDocTable(null);
  eq('a name beside a patient number is not a document table', r.tableInfo, null);
}

console.log('\nnaming a table by hand');
{
  const { pool } = fakePool(WINRX);
  const d = loadDoc(pool);
  const named = await d._discoverDocTable('DOCUMENTS');
  eq('the named table is used', named.tableInfo.tbl, 'DOCUMENTS');
  eq('…and resolves its columns', named.tableInfo.phnCol, 'DTNUM');

  const missing = await d._discoverDocTable('NOSUCHTABLE');
  eq('a table that does not exist gives no tableInfo', missing.tableInfo, null);
  eq('…and no columns to report',                      missing.cols, []);

  const wrong = await d._discoverDocTable('BRANCH');
  eq('a real table with no patient column is rejected', wrong.tableInfo.phnCol, null);
  check('…so the route refuses it', !(wrong.tableInfo.phnCol && wrong.tableInfo.nameCol));
  check('…and its columns come back for the message', wrong.cols.map(c => c.col).includes('BRDESC'));
}

console.log('\nthe table name is not pasted into SQL');
{
  const { pool, calls } = fakePool(WINRX);
  await loadDoc(pool)._discoverDocTable("x'; DROP TABLE PATIENT--");
  const q = calls.sql.join('\n');
  check('the name is passed as a parameter', /TABLE_NAME = @tbl/.test(q));
  check('…not interpolated',                 !/DROP TABLE PATIENT/.test(q));
}

console.log('\nREFILL → RX: which column');
{
  const { pool, calls } = fakePool(WINRX);
  const m = loadFk(pool);
  eq('this pharmacy joins on RERXNUM', await m.refillRxColumn(), 'RERXNUM');
  await m.refillRxColumn();
  await m.refillRxColumn();
  eq('the answer is cached, not re-queried per lookup', calls.schemaQueries, 1);
}
{
  const { pool } = fakePool({ REFILL: [{ col: 'REFILLID', type: 'int' }, { col: 'REFILLRXNUM', type: 'float' }] });
  eq('an install using REFILLRXNUM is detected', await loadFk(pool).refillRxColumn(), 'REFILLRXNUM');
}
{
  const { pool } = fakePool({ REFILL: [{ col: 'RERXNUM', type: 'float' }, { col: 'REFILLRXNUM', type: 'float' }] });
  eq('with both present, the documented name wins', await loadFk(pool).refillRxColumn(), 'RERXNUM');
}
{
  const { pool } = fakePool({ REFILL: [{ col: 'REFILLID', type: 'int' }, { col: 'REFRXNUM', type: 'float' }] });
  eq('a third spelling is still found', await loadFk(pool).refillRxColumn(), 'REFRXNUM');
}
{
  const { pool } = fakePool({ REFILL: [{ col: 'REFILLID', type: 'int' }, { col: 'RXNUM', type: 'float' }] });
  eq("REFILL's own RXNUM is not mistaken for the FK", await loadFk(pool).refillRxColumn(), 'RERXNUM');
}
{
  const { pool } = fakePool(WINRX, { schemaThrows: true });
  eq('a login that cannot read the schema falls back, it does not throw',
     await loadFk(pool).refillRxColumn(), 'RERXNUM');
}
{
  // Six concurrent lookups (the AR dashboard) must not each read the schema.
  const { pool, calls } = fakePool(WINRX);
  const m = loadFk(pool);
  const all = await Promise.all([1,2,3,4,5,6].map(() => m.refillRxColumn()));
  eq('all six agree', [...new Set(all)], ['RERXNUM']);
  eq('…on one schema query', calls.schemaQueries, 1);
}
{
  const m = loadFk(fakePool(WINRX).pool);
  eq('a sane column name passes the SQL check', m.safeSqlName('REFILLRXNUM'), 'REFILLRXNUM');
  eq('an injection attempt does not', m.safeSqlName('A; DROP TABLE RX--'), null);
  eq('nor does a blank',              m.safeSqlName(''), null);
}

console.log('\nfiling a document: file first, then the row');
{
  const pd = fs.readFileSync(path.join(ROOT, 'js/api/pharmacy-dashboard.js'), 'utf8');
  const fn = pd.slice(pd.indexOf('async function saveDocument'),
                      pd.indexOf('/* ── getDrug'));
  check('a filename is required', /!phn \|\| !base64 \|\| !filename/.test(fn));
  check('no folder set → no row at all',
        /winrx_pdf_folder[\s\S]{0,200}if \(!pdfFolder\)[\s\S]{0,200}no\('no-folder'/.test(fn));
  check('it never throws — the caller must be able to say why',
        !/\bthrow\b/.test(fn));
  check('every refusal carries a reason and a message',
        ['no-input','no-folder','no-desktop','no-local-api','write-failed','insert-failed']
          .every(r => fn.includes(`'${r}'`)));
  check('success reports the table it used', /ok: true, filename: name, table/.test(fn));
  check('the PDF is written BEFORE the row is inserted',
        fn.indexOf('savePdfFile(') !== -1 &&
        fn.indexOf('savePdfFile(') < fn.indexOf('/saveDocument'));
  check('a failed write stops the insert',
        /if \(!wrote\?\.ok\)[\s\S]{0,160}no\('write-failed'/.test(fn));
  check('the filename is sent, not the document',
        /DocumentName:\s*name/.test(fn) && !/DocumentImage/.test(fn));

  // The route itself
  const route = mainSrc.slice(mainSrc.indexOf("expressApp.post('/saveDocument'"),
                              mainSrc.indexOf('/* /list-document-tables'));
  check('the route requires a name, not a blob', /!PHN \|\| !DocumentName/.test(route));
  check('the row stores the filename',           /@docName/.test(route));
  check('a path outside the folder is refused',  /DocumentName must be relative/.test(route));
  check('base64 is gone from the route',         !/DocumentImage|sql\.MAX/.test(route));

  // One PDF per pickup — not a second, differently laid out one.
  const pos = fs.readFileSync(path.join(ROOT, 'js/screens/pos.js'), 'utf8');
  const signoffStart = pos.indexOf('const sqlDoc = await Print.generateReceiptBase64');
  const signoffEnd   = pos.indexOf('      if (sqlOk) {');
  check('the sign-off block was found in pos.js', signoffStart > 0 && signoffEnd > signoffStart);
  const signoff = pos.slice(signoffStart, signoffEnd);
  check('the attached document is the receipt as printed, as a PDF',
        /saveDocument\([\s\S]{0,140}sqlDoc\.base64/.test(signoff));
  check('…built by the thermal-receipt builder',
        /generateReceiptBase64\(txn, items, payments, patient, rphInfo\)/.test(signoff));
  check('…with real drug names (revealRx) as on every internal document',
        /generateReceiptHTML\([^)]*rphInfo \|\| null, true\)/.test(
          fs.readFileSync(path.join(ROOT, 'js/utils/print.js'), 'utf8')));
  check('the filename carries the transaction number',
        /POS\$\{txn\.transaction_id\}_\$\{sqlDoc\.filename\}/.test(signoff));
  /* 2.1.21: the watched-folder drop is gone. Two routes to one document let a
     pickup report success while the patient's record was untouched. */
  check('there is ONE route — no second drop into a watched folder',
        !/generateFolderDocBase64/.test(signoff) && !/savePdfToFolder/.test(signoff));
}

console.log('\nthe till says whether the PATIENT RECORD was updated');
{
  const pos = fs.readFileSync(path.join(ROOT, 'js/screens/pos.js'), 'utf8');
  const a = pos.indexOf('let sqlOk'), b = pos.indexOf('setTimeout(() => overlay.querySelector(\'#rph-name\')');
  check('the sign-off reporting block was found', a > 0 && b > a);
  const signoff = pos.slice(a, b);
  check('success means the patient record was updated, nothing less',
        /btn\.textContent = '✓ Attached to the patient in WinRx'/.test(signoff) &&
        !/Saved to folder/.test(signoff));
  check('a failure says so and offers a retry',
        /Pick Up Confirmation upload failed/.test(signoff) && /Retry Upload/.test(signoff));
  check('…and links to the folder that fixes it, at its current id',
        /SettingsLink\.linkify\([\s\S]{0,200}#fd-doc-pdf/.test(signoff) &&
        !/#sql-pdf-folder|#fd-doc'/.test(signoff));
  check('"not set up" is still told apart from a real fault',
        /\['no-folder', 'no-desktop', 'no-input'\]\.includes/.test(signoff));

  const settings = fs.readFileSync(path.join(ROOT, 'js/screens/settings.js'), 'utf8');
  check('Settings can check filing without filing anything',
        /id="btn-doc-check"/.test(settings) && /checkDocumentFiling\(\)/.test(settings));
  const pd = fs.readFileSync(path.join(ROOT, 'js/api/pharmacy-dashboard.js'), 'utf8');
  const chk = pd.slice(pd.indexOf('async function checkDocumentFiling'),
                       pd.indexOf('/* ── getDrug'));
  check('…the check writes nothing',
        !/savePdfFile|\/saveDocument/.test(chk));
  check('…and reports the folder and the table separately',
        /folderOk/.test(chk) && /tableOk/.test(chk));
  check('checkDocumentFiling is exported', /saveDocument, checkDocumentFiling/.test(pd));
  check('the route reports the column mapping',
        /nameCol:\s*tableInfo\?\.nameCol/.test(mainSrc));
}

console.log('\nmain.js wiring');
{
  // No AR query may still hard-code the column.
  const sqlText = mainSrc.split('/* REFILL-FK-BEGIN')[0] + mainSrc.split('/* REFILL-FK-END */')[1];
  const hard = sqlText.split('\n').filter(l => /\bRERXNUM\b/.test(l));
  eq('no query hard-codes RERXNUM any more', hard, []);

  // Every route that reads REFILL must resolve the column first.
  const routeRe = /expressApp\.(?:post|get|all)\('([^']+)'/g;
  const missing = [];
  let mm;
  while ((mm = routeRe.exec(mainSrc))) {
    const start = mm.index;
    const next  = mainSrc.indexOf('expressApp.', start + 10);
    const body  = mainSrc.slice(start, next === -1 ? undefined : next);
    if (/FROM REFILL/.test(body) && !/await refillRxColumn\(\)/.test(body)) missing.push(mm[1]);
  }
  eq('every route reading REFILL resolves the column', missing, []);

  check('a new connection forgets the old column name',
        /refillRxCol = null;\s*\/\/ another server/.test(mainSrc));
  check('the same column is used on both sides of the join',
        (mainSrc.match(/JOIN RX r ON r\.RXNUM = rf\.\$\{rfRx\}/g) || []).length >= 4);

  // The error must name a setting that exists, and one SettingsLink can link.
  check('the dead "Settings → Document Table" message is gone',
        !/Settings → Document Table/.test(mainSrc));
  const settings = fs.readFileSync(path.join(ROOT, 'js/screens/settings.js'), 'utf8');
  check('the document table now has a field', /id="sql-doc-table"/.test(settings));
  /* The folder moved to Folders & Backup → Save Folders in 2.1.18, where every
     other folder the POS writes to already lives (the 1.4.8 one-place rule).
     A second input for one setting is what that rule exists to prevent. */
  check('the WinRx PDF folder is a Save Folders row',
        /key: 'winrx_pdf_folder', id: 'fd-doc-pdf'/.test(settings));
  check('…and the WinRx page no longer owns an input for it',
        !/id="sql-pdf-folder"/.test(settings) && !/pdfDirEl/.test(settings));
  check('…but still shows it and links to where it is changed',
        /id="sql-pdf-folder-show"/.test(settings) &&
        /data-goto="folders" data-goto-field="#fd-doc-pdf"/.test(settings));
  check('…and is findable by search, at its new home',
        /tab: 'folders', sel: '#fd-doc-pdf'/.test(settings));
  check('…it is write-checked, because the POS writes PDFs there',
        !/id: 'fd-doc-pdf', readOnly/.test(settings));
  check('…and a blank folder is called out rather than left looking fine',
        /not set — nothing is attached/.test(settings));
  check('the no-folder error names the new place',
        /PDF folder is not set — Settings → Folders & Backup → Save Folders/.test(
          fs.readFileSync(path.join(ROOT, 'js/api/pharmacy-dashboard.js'), 'utf8')));
  /* The placeholder was written as "D:\WinRX\pdf" inside a template literal,
     so JavaScript ate \W and \p and the page suggested "D:WinRXpdf". */
  check('no single-backslash path is left in a template literal',
        !/placeholder="[^"]*[^\\]\\[A-Za-z]/.test(settings));
  check('…which saves to the config key the uploader reads',
        /Config\.set\('doc_table_name'/.test(settings));
  check('…and can be found by search (gotcha 11)',
        /sel: '#sql-doc-table'/.test(settings));
  const health = fs.readFileSync(path.join(ROOT, 'js/utils/settings-health.js'), 'utf8');
  check('the phrase in the error is one SettingsLink turns into a link',
        health.includes("'Settings → WinRx & McKesson → WinRx Connection'"));
  check('the uploader still reads doc_table_name',
        /Config\.get\('doc_table_name'\)/.test(
          fs.readFileSync(path.join(ROOT, 'js/api/pharmacy-dashboard.js'), 'utf8')));
}

/* ── A document row must never leave a text column NULL (2.1.15) ──────────
   WinRx's own screens are VB/WinForms and read columns with
   Conversions.ToString(), which throws 'DBNull' to 'String' on the first null
   and kills the screen before it paints. One partial POS row took WinMail's
   Fax Inbox tab down in 2.1.10. The fax writer that did it was fixed in
   2.1.11 and deleted in 2.1.24; /saveDocument inserts the same shape of
   partial row into DOCUMENTS and keeps the rule. */
console.log('\na document row leaves no text column NULL');
{
  const route = mainSrc.slice(mainSrc.indexOf("expressApp.post('/saveDocument'"),
                              mainSrc.indexOf('/* /list-document-tables'));

  check('every writable text column is given at least a blank',
        /for \(const c of await _tableColumns\(tbl\)\)[\s\S]{0,200}_isWritableText\(c\)/.test(route));
  check('it runs after the mapped values, so it cannot overwrite one',
        route.indexOf("add(userCol, '@userId')") < route.indexOf('_tableColumns(tbl)'));
  check('and before the insert, so the blanks are in it',
        route.indexOf('_tableColumns(tbl)') < route.indexOf('INSERT INTO'));
  check('a column already given a value is skipped',
        /insertCols\.some\(x => x\.toUpperCase\(\) === c\.col\.toUpperCase\(\)\)[\s\S]{0,40}continue/.test(route));
  check('each blank gets its own parameter, not one shared name',
        /const p = `blank\$\{blanks\+\+\}`/.test(route) && /request\.input\(p,/.test(route));
  check('the blanks are parameters, never pasted into the SQL',
        /insertVals\.push\(`@\$\{p\}`\)/.test(route) && !/VALUES[\s\S]{0,80}''/.test(route));
  check('the route says how many it filled',  /filename: docName, blanks/.test(route));
  check('it uses the ONE shared rule, not a second copy of the type list',
        !/char\|nchar\|varchar/.test(route));
  check('and the reason is written where the next person will read it',
        /DBNull/.test(route) && /2\.1\.10/.test(route));

  // The rule itself, run against a document table rather than the fax one.
  const type = (name) => Object.assign((n) => `${name}(${n})`, { toString: () => name });
  // Lifted from where it really lives, so this tests main.js's rule, not a copy.
  const m = new Function('sqlPool', 'sql',
    cut('  /* A column an empty string', '  /* /save-pdf-file — write a base64 PDF') +
    '\nreturn { _isWritableText };'
  )(null, { VarChar: type('varchar') });

  const DOCUMENTS = [
    { col: 'DTID',   type: 'int',      identity: true },
    { col: 'DTNUM',  type: 'varchar',  max: 20  },
    { col: 'DTNAME', type: 'varchar',  max: 255 },
    { col: 'DTTYPE', type: 'varchar',  max: 4   },
    { col: 'DTDATE', type: 'datetime'           },
    { col: 'DTNOTE', type: 'varchar',  max: 255 },
    { col: 'DTUSER', type: 'varchar',  max: 20  },
    { col: 'DTDESC', type: 'text',     max: -1  },
    { col: 'DTPAGES',type: 'int'                },
    { col: 'DTCALC', type: 'varchar',  max: 50, computed: true },
  ];
  const filled = DOCUMENTS.filter(c => m._isWritableText(c)).map(c => c.col);
  eq('on a DOCUMENTS table only the text columns are filled', filled,
     ['DTNUM', 'DTNAME', 'DTTYPE', 'DTNOTE', 'DTUSER', 'DTDESC']);
  check('the identity key is never written',  !filled.includes('DTID'));
  check('a computed column is never written', !filled.includes('DTCALC'));
  check('a date column is left alone — an epoch is a worse lie than a blank',
        !filled.includes('DTDATE'));
  check('a numeric column is left alone too', !filled.includes('DTPAGES'));
}

/* ── The attached PDF's page size (2.1.19) ────────────────────────────────
   The receipt filed against a patient came out as a page 80,000 INCHES wide:
   printToPDF's custom pageSize moved from microns to inches in Electron 21
   and the old numbers were never converted. webContents.print() is still
   microns, which is why printing looked right and only the saved file was
   wrong — so the two must not be "made consistent". */
console.log('\nthe saved receipt PDF is receipt-sized');
{
  const pdf = mainSrc.slice(mainSrc.indexOf("ipcMain.handle('generate-receipt-pdf'"),
                            mainSrc.indexOf("ipcMain.handle('generate-a5-pdf'"));
  check('the roll width is given in inches',      /width: 80 \/ 25\.4/.test(pdf));
  check('and no micron number is passed as a page size',
        !/pageSize:[^\n]*(80000|2000000)/.test(pdf));
  check('the height follows the rendered content',
        /scrollHeight/.test(pdf) && /heightIn = \(px \+ 8\) \/ 96/.test(pdf));
  check('a page that cannot be measured still has a sane size',
        /let heightIn = 8;/.test(pdf) &&
        /heightIn = Math\.min\(Math\.max\(heightIn, 2\), 200\)/.test(pdf));
  check('a failed measurement does not lose the PDF',
        /executeJavaScript\([\s\S]{0,260}catch \(_\) \{\}/.test(pdf));
  check('margins use the option this Electron has',
        /margins:\s+\{ top: 0, bottom: 0, left: 0, right: 0 \}/.test(pdf));
  check('marginsType is gone from every printToPDF call',
        !/marginsType/.test(mainSrc));
  // The silent-print path is a different API and was never broken.
  const printer = mainSrc.slice(mainSrc.indexOf("ipcMain.handle('print-receipt-html'"));
  check('webContents.print keeps its microns',
        /pageSize:\s+\{ width: widthMm \* 1000, height: Math\.round\(contentMm \* 1000\) \}/.test(printer));
  check('the reason the two differ is written down',
        /Electron 21 changed it[\s\S]{0,120}still microns/.test(pdf));
}

/* ── The watched-folder route is gone (2.1.21) ───────────────────────────── */
console.log('\nthe watched-folder drop is gone, not just unused');
{
  const settings = fs.readFileSync(path.join(ROOT, 'js/screens/settings.js'), 'utf8');
  const health   = fs.readFileSync(path.join(ROOT, 'js/utils/settings-health.js'), 'utf8');
  const pd       = fs.readFileSync(path.join(ROOT, 'js/api/pharmacy-dashboard.js'), 'utf8');
  const pos      = fs.readFileSync(path.join(ROOT, 'js/screens/pos.js'), 'utf8');

  // A live use is always a quoted key; the prose explaining the removal is not.
  check('the setting is deleted everywhere, not just hidden',
        !/['"]doc_folder_path['"]/.test(settings + health + pd + pos) &&
        !/c\.doc_folder_path/.test(health));
  check('…including its Save Folders row and its search entry',
        !/id: 'fd-doc'/.test(settings) && !/sel: '#fd-doc'/.test(settings));
  check('…and its health check now names the folder that is still used',
        /winrx_pdf_folder[\s\S]{0,120}#fd-doc-pdf/.test(health));
  check('savePdfToFolder is gone from the API and its exports',
        !/function savePdfToFolder/.test(pd) && !/savePdfToFolder,/.test(pd));
  check('the surviving folder is named PDF Receipt',
        /id: 'fd-doc-pdf',\s*\n\s*title: 'PDF Receipt'/.test(settings));
  check('…and it is write-probed, since a read-only folder files nothing',
        /key: 'winrx_pdf_folder',\s+field: '#fd-doc-pdf'/.test(health));
  /* The A5 is the only POS document with a scannable RCPT barcode (1.4.24),
     so it is kept deliberately — but it must say so, or it reads as a live
     path the way _saveTransaction did for three releases. */
  const print = fs.readFileSync(path.join(ROOT, 'js/utils/print.js'), 'utf8');
  check('the now-uncalled A5 builder says it has no caller and why it stays',
        /NOTHING CALLS THIS since 2\.1\.21[\s\S]{0,320}scannable RCPT barcode/.test(print));
  check('…and really has no caller left',
        !/generateFolderDocBase64\(/.test(settings + pos + pd));
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
})();
