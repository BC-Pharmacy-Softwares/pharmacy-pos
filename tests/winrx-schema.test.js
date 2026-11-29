/* WinRx schema handling in electron-app/main.js.
   Run:  node tests/winrx-schema.test.js

   Two faults found by cross-checking a WinRx table reference (the owner's
   notes, docs/winrx-schema.md) against the queries in main.js:

   1. /saveDocument could never find WinRx's own DOCUMENTS table. The patient
      column there is DTNUM, and the rule only accepted PANUM / PHN / PATPHN —
      so DOCUMENTS was not even a candidate, and naming it by hand failed the
      same way, with an error pointing at a setting that did not exist.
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
    docBlock + '\nreturn { _discoverDocTable, _mapCols, _isPhnCol, _docColScore };'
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
  eq('DOCUMENTS is found',            tableInfo && tableInfo.tbl, 'DOCUMENTS');
  eq('…keyed by DTNUM',               tableInfo.phnCol,  'DTNUM');
  eq('…the document goes in DTNOTE',  tableInfo.imageCol,'DTNOTE');
  eq('…type, date and name map too',
     [tableInfo.typeCol, tableInfo.dateCol, tableInfo.descCol], ['DTTYPE', 'DTDATE', 'DTNAME']);
  check('DOCUMENTS is listed for the Settings picker', candidates.includes('DOCUMENTS'));
  check('BRANCH is not a candidate', !candidates.includes('BRANCH'));
}

{
  // DOCUMENTS wins even when another table also qualifies and sorts first.
  const { pool } = fakePool({
    ARCHIVEDOCLOG: [{ col: 'PANUM', type: 'varchar', max: 20 }, { col: 'DOCIMAGE', type: 'image' }],
    DOCUMENTS:     DOCUMENTS_COLS,
  });
  const { tableInfo, candidates } = await loadDoc(pool)._discoverDocTable(null);
  eq('DOCUMENTS is preferred by name', tableInfo.tbl, 'DOCUMENTS');
  eq('the other table is still offered', candidates, ['DOCUMENTS', 'ARCHIVEDOCLOG']);
}

{
  // A pharmacy whose install has a differently-named table still works.
  const { pool } = fakePool({
    PATDOCS: [{ col: 'PATPHN', type: 'varchar', max: 20 }, { col: 'CONTENT', type: 'varbinary', max: -1 }],
  });
  const { tableInfo } = await loadDoc(pool)._discoverDocTable(null);
  eq('a non-WinRx-named document table is still found', tableInfo.tbl, 'PATDOCS');
  eq('…with its own columns', [tableInfo.phnCol, tableInfo.imageCol], ['PATPHN', 'CONTENT']);
}

console.log('\nthe document column is judged by type, not name');
{
  const d = loadDoc(fakePool(WINRX).pool);
  check('text holds a document',               d._docColScore({ col: 'DTNOTE', type: 'text' }) > 0);
  check('image holds a document',              d._docColScore({ col: 'X',      type: 'image' }) > 0);
  check('varchar(MAX) holds a document',       d._docColScore({ col: 'X', type: 'varchar', max: -1 }) > 0);
  check('varchar(20) does NOT',                d._docColScore({ col: 'DTNUM', type: 'varchar', max: 20 }) === 0);
  check('a date does NOT',                     d._docColScore({ col: 'DTDATE', type: 'datetime' }) === 0);
  check('a name hint breaks the tie',
        d._docColScore({ col: 'DOCIMAGE', type: 'text' }) > d._docColScore({ col: 'XX', type: 'text' }));
  // The biggest/best column wins, not merely the first one with a matching name.
  const info = d._mapCols('T', [
    { col: 'PANUM',    type: 'varchar', max: 20 },
    { col: 'DATAFLAG', type: 'varchar', max: 2  },       // name matches, far too small
    { col: 'BLOBDATA', type: 'image'           },
  ]);
  eq('a tiny column whose name matched is not chosen', info.imageCol, 'BLOBDATA');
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

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
})();
