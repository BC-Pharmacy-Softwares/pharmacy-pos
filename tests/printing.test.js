/* tests/printing.test.js — reports reach a printer, and a tag sheet is pages
 * (2.1.60).
 *
 * Two faults shipped together and both were silent in their own way:
 * 2.1.58's window-open handler denied EVERY pop-up, so every report print in
 * the app answered "Pop-up blocked"; and a shelf-tag page box with no height
 * collapsed, so a whole sheet printed on top of page 1.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const MAIN = read('electron-app/main.js');
const REPORT_PRINT = read('js/utils/report-print.js');
const SHELF = read('js/utils/shelf-tags.js');
const SETTINGS = read('js/screens/settings.js');

const stripComments = (text) => text
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/(^|[^:])\/\/.*$/gm, '$1');

/* ───────────────────────── the shell lets a print window open ───────── */

test('the window-open handler no longer denies the app its own print window', () => {
  const code = stripComments(MAIN);
  const start = code.indexOf('setWindowOpenHandler');
  assert.ok(start > 0, 'the handler moved');
  const block = code.slice(start, code.indexOf('mainWindow.on(\'closed\'', start));
  assert.ok(block.length > 200, 'the lifted block is the handler');

  assert.ok(/action: 'allow'/.test(block),
    'a plain window.open — which is how every report is printed — is allowed');
  assert.ok(block.indexOf("customer-display") < block.indexOf("action: 'allow'"),
    'the customer display is still routed through the one opener, before anything is allowed');
  assert.ok(/openCustomerDisplay\(\)[\s\S]{0,80}action: 'deny'/.test(block),
    'and denied to Electron, so the eye button cannot stack a second copy');
  assert.ok(/\^https\?:/.test(block) && /shell\.openExternal/.test(block),
    'a real web address goes to the real browser, not a POS window with no address bar');
  assert.ok(/nodeIntegration: false/.test(block) && /contextIsolation: true/.test(block),
    'the allowed window gets no node access');
});

/* ───────────────────────── and the report prints even if it does not ── */

/* The real printReport, run against a fake DOM. */
function loadReportPrint() {
  const frames = [];
  const doc = {
    createElement: () => {
      const written = [];
      const frame = {
        tagName: 'IFRAME', style: {}, attrs: {}, written,
        printed: 0, focused: 0, removed: 0,
        setAttribute(k, v) { this.attrs[k] = v; },
        remove() { this.removed++; },
        contentDocument: { open() {}, write(h) { written.push(h); }, close() {} },
        contentWindow: {
          focus() { frame.focused++; },
          print() { frame.printed++; },
        },
      };
      Object.defineProperty(frame, 'style', {
        value: {}, writable: true,
      });
      frames.push(frame);
      return frame;
    },
    body: { appendChild() {} },
  };
  const ctx = {
    window: {}, document: doc, console,
    setTimeout: (fn) => { fn(); return 0; },
    alert: () => { throw new Error('printReport must not give up with an alert'); },
    Config: { get: async () => '' },
    navigator: { language: 'en-CA' },
  };
  ctx.window.document = doc;
  vm.createContext(ctx);
  vm.runInContext(REPORT_PRINT + '\n;globalThis.__RP = ReportPrint;', ctx);
  return { RP: ctx.__RP, ctx, frames };
}

const SECTIONS = [{ type: 'table', title: 'Balances', headers: ['Drug', 'On hand'],
                    rows: [['Morphine 10mg', '42']] }];

test('a blocked pop-up prints from an iframe instead of refusing', async () => {
  const { RP, ctx, frames } = loadReportPrint();
  ctx.window.open = () => null;          // exactly what 2.1.58 produced
  await RP.printReport(SECTIONS, { title: 'Narcotic register' });

  assert.equal(frames.length, 1, 'one iframe, not none and not two');
  const frame = frames[0];
  assert.equal(frame.written.length, 1, 'the document is written into it');
  assert.ok(/Narcotic register/.test(frame.written[0]), 'and it is the report, not a stub');
  assert.equal(frame.printed, 1, 'printed exactly once — one dialog, never two');
  assert.ok(frame.removed > 0, 'and the frame is cleaned up afterwards');
});

test('the iframe copy does not print itself as well', async () => {
  const { RP, ctx, frames } = loadReportPrint();
  ctx.window.open = () => null;
  await RP.printReport(SECTIONS, { title: 'Count sheet' });
  const html = frames[0].written[0];
  assert.ok(!/window\.print\(\)/.test(html),
    'the auto-print script is stripped — the host triggers the one print');
  assert.ok(!/addEventListener\("load"/.test(html), 'and nothing is left listening for load');
});

test('a pop-up that DOES open is still used, and no iframe is made', async () => {
  const { RP, ctx, frames } = loadReportPrint();
  const win = { written: [], closed: 0,
    document: { write(h) { win.written.push(h); }, close() { win.closed++; } } };
  ctx.window.open = () => win;
  await RP.printReport(SECTIONS, { title: 'Sales' });

  assert.equal(frames.length, 0, 'the window path is unchanged');
  assert.equal(win.written.length, 1);
  assert.equal(win.closed, 1);
  assert.ok(/window\.print\(\)/.test(win.written[0]),
    'and that copy keeps the script that prints it');
});

test('a window.open that THROWS is handled like one that is blocked', async () => {
  const { RP, ctx, frames } = loadReportPrint();
  ctx.window.open = () => { throw new Error('blocked by policy'); };
  await RP.printReport(SECTIONS, { title: 'Shift' });
  assert.equal(frames.length, 1, 'still printed');
});

test('nothing in the printer gives up with an alert any more', () => {
  const code = stripComments(REPORT_PRINT);
  assert.ok(!/Pop-up blocked/.test(code),
    'a report that cannot find a window prints another way instead of telling staff off');
  assert.ok(/_printInFrame/.test(code), 'and that other way exists');
});

/* ───────────────────────── a tag sheet is pages ─────────────────────── */

function loadShelfTags() {
  const ctx = { window: {}, console };
  vm.createContext(ctx);
  vm.runInContext(SHELF + '\n;globalThis.__ST = ShelfTags;', ctx);
  return ctx.__ST;
}

const FIELDS = { name: true, price: true, sku: true, barcode: false, border: true };
const tagsFor = (n) => Array.from({ length: n }, (_, i) =>
  ({ description: 'Product ' + (i + 1), price: i + 1.5, sku: 'SKU' + (i + 1) }));

/* The page boxes, in order, as buildSheet emits them. */
function pagesOf(html) {
  return html.split('<div style="position:relative;').slice(1);
}

test('a sheet longer than one page IS more than one page', () => {
  const ST = loadShelfTags();
  const html = ST.buildSheet(tagsFor(25), FIELDS, 'avery5163');   // 10 per sheet
  const pages = pagesOf(html);
  assert.equal(pages.length, 3, '25 tags at 10 a sheet is three pages');

  /* The 2.1.59 fault exactly: `height:100%` against a body with no height of
     its own computed to auto, and because every label inside is absolutely
     positioned the page box collapsed to nothing. A zero-height box gets no
     page break, so all 25 landed on page 1 on top of each other. */
  assert.ok(!/position:relative;width:100%;height:100%/.test(html),
    'the page box no longer asks for a height its parent cannot give');
  for (const page of pages) {
    assert.ok(/height:279\.4mm/.test(page.slice(0, 120)),
      'each page box is a real Letter page high, so the break has something to break after');
  }
});

test('each page carries its own labels', () => {
  const ST = loadShelfTags();
  const pages = pagesOf(ST.buildSheet(tagsFor(25), FIELDS, 'avery5163'));
  const on = (i) => (pages[i].match(/Product (\d+)/g) || []).map(m => Number(m.slice(8)));
  assert.deepEqual(on(0), [1,2,3,4,5,6,7,8,9,10]);
  assert.deepEqual(on(1), [11,12,13,14,15,16,17,18,19,20]);
  assert.deepEqual(on(2), [21,22,23,24,25]);
});

test('no break after the last page — a trailing break is a blank sheet', () => {
  const ST = loadShelfTags();
  const pages = pagesOf(ST.buildSheet(tagsFor(25), FIELDS, 'avery5163'));
  assert.ok(/page-break-after:always/.test(pages[0]));
  assert.ok(/page-break-after:always/.test(pages[1]));
  assert.ok(!/page-break-after:always/.test(pages[2]),
    'and on a thermal roll that blank sheet is a wasted label every time');
});

test('an exactly-full sheet is one page, not one and a blank', () => {
  const ST = loadShelfTags();
  for (const [preset, n] of [['avery5163', 10], ['avery5160', 30], ['avery5167', 80]]) {
    const pages = pagesOf(ST.buildSheet(tagsFor(n), FIELDS, preset));
    assert.equal(pages.length, 1, `${preset} holds exactly ${n}`);
    assert.ok(!/page-break-after:always/.test(pages[0]), `${preset} adds no blank sheet`);
  }
  assert.equal(pagesOf(ST.buildSheet(tagsFor(31), FIELDS, 'avery5160')).length, 2,
    'one more than a sheet starts a second one');
});

test('a thermal roll is one label per page, at the roll’s own height', () => {
  const ST = loadShelfTags();
  const html = ST.buildSheet(tagsFor(3), FIELDS, 'thermal_small');
  const pages = pagesOf(html);
  assert.equal(pages.length, 3, 'one label per page');
  assert.ok(/@page\{size:40mm 27mm;margin:0;\}/.test(html));
  for (const page of pages) {
    assert.ok(/height:27mm/.test(page.slice(0, 120)),
      'the page box is the roll’s height, not Letter');
  }
});

test('one tag prints one page with no break at all', () => {
  const ST = loadShelfTags();
  const pages = pagesOf(ST.buildSheet(tagsFor(1), FIELDS, 'avery5163'));
  assert.equal(pages.length, 1);
  assert.ok(!/page-break-after/.test(pages[0]));
});

test('name tags do not feed a blank label either', () => {
  const start = SETTINGS.indexOf("content.querySelector('#nt-print')");
  assert.ok(start > 0, 'the name-tag print handler moved');
  const block = SETTINGS.slice(start, SETTINGS.indexOf('const doc =', start));
  assert.ok(/badgeHtml/.test(block), 'the lifted block builds the badges');
  assert.ok(/i === chosen\.length - 1 \? '' : 'page-break-after:always;'/.test(block),
    'the last badge gets no break — one blank label per run, every run, otherwise');
  assert.ok(/height:\$\{p\.h\}mm/.test(block),
    'and the page box has a real height, unlike the shelf sheet before 2.1.60');
});

/* ───────────────────────── long tables and the count sheet (2.1.72) ──── */

test('a long table starts on page 1, and the count sheet has boxes to write in', async () => {
  let doc = '';
  const RP = new Function('window', 'navigator', 'Config', REPORT_PRINT + '; return ReportPrint;')(
    { open: () => ({ document: { write: d => { doc = d; }, close() {} } }) },
    { language: 'en-CA' }, { get: async () => '' });

  await RP.printReport([
    { type: 'table', title: 'T', headers: ['A', 'B'], widths: ['60%', '40%'], rows: [['1', '2']] },
    { type: 'html', html: 'sign here' }], {}, {});
  // "avoid" on a table's section pushes the whole list to page 2.
  assert.doesNotMatch(doc, /\.rpt-section\s*\{\s*page-break-inside/);
  assert.match(doc, /\.rpt-section:not\(\.rpt-section-table\) \{ page-break-inside: avoid/);
  assert.match(doc, /class="rpt-section rpt-section-table"/);
  assert.match(doc, /<table class="rpt-form"><colgroup><col style="width:60%">/);
  assert.match(doc, /\.rpt-form td \{ border: 1px solid/);

  await RP.printReport([{ type: 'table', headers: ['A'], rows: [['1']] }], {}, {});
  assert.match(doc, /<table><thead>/, 'an ordinary report table is unchanged');

  const sheet = read('js/screens/narcotics.js');
  const at = sheet.indexOf("headers: ['Drug', 'DIN', 'Unit', 'Counted', 'Initials', 'Notes']");
  assert.ok(at > 0, 'the count sheet was found');
  const widths = sheet.slice(at, at + 250).match(/widths:\s*\[([^\]]+)\]/)[1].match(/\d+/g).map(Number);
  assert.equal(widths.length, 6);
  assert.equal(widths.reduce((a, b) => a + b), 100);
});
