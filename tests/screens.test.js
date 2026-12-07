/* tests/screens.test.js — how the till opens (2.1.58).
 *
 * Window behaviour cannot be driven without Electron, so the rules that
 * matter are pinned two ways: the preference reader is lifted out of main.js
 * and run against real files, and the window decisions are asserted against
 * the source that makes them.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const MAIN = read('electron-app/main.js');
const PRELOAD = read('electron-app/preload.js');
const SETTINGS = read('js/screens/settings.js');

const stripComments = (text) => text
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/(^|[^:])\/\/.*$/gm, '$1');

/* The real reader, lifted by text and given a throwaway userData folder. */
function loadPrefsReader(dir) {
  const start = MAIN.indexOf('const DISPLAY_PREFS_DEFAULT');
  assert.ok(start > 0, 'the display preferences block moved — this test is pinned to it');
  const end = MAIN.indexOf('function secondaryDisplay()', start);
  assert.ok(end > start, 'could not find the end of the block');
  const block = MAIN.slice(start, end);
  assert.ok(/readDisplayPrefs/.test(block) && /display-prefs\.json/.test(block),
    'the lifted text is the preference reader');
  const lifted = vm.runInNewContext(block + '\n({ readDisplayPrefs, displayPrefsPath });', {
    fs, path, app: { getPath: () => dir },
  });
  /* The object comes back built with the other realm's Object.prototype, so a
     strict deepEqual on it fails on the prototype rather than the data — the
     2.1.46 trap, and the third time it has cost a run here. Copy it out. */
  return {
    readDisplayPrefs: () => ({ ...lifted.readDisplayPrefs() }),
    displayPrefsPath: lifted.displayPrefsPath,
  };
}

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'pos-screens-'));
}

test('both switches default ON, which is what a till with two monitors wants', () => {
  const dir = tempDir();
  const { readDisplayPrefs } = loadPrefsReader(dir);
  assert.deepEqual(readDisplayPrefs(), { fullScreen: true, customerOnSecondScreen: true });
});

test('a saved preference is honoured, and only an explicit false turns one off', () => {
  const dir = tempDir();
  const { readDisplayPrefs, displayPrefsPath } = loadPrefsReader(dir);
  const write = (value) => fs.writeFileSync(displayPrefsPath(), JSON.stringify(value));

  write({ fullScreen: false, customerOnSecondScreen: false });
  assert.deepEqual(readDisplayPrefs(), { fullScreen: false, customerOnSecondScreen: false });

  write({ fullScreen: false });
  assert.deepEqual(readDisplayPrefs(), { fullScreen: false, customerOnSecondScreen: true },
    'a key that is absent keeps its default rather than reading as off');

  /* A file that cannot be read must not stop the app opening at all — the
     worst outcome here is a window, not a crash before one exists. */
  fs.writeFileSync(displayPrefsPath(), '{ not json');
  assert.deepEqual(readDisplayPrefs(), { fullScreen: true, customerOnSecondScreen: true });
});

test('the preferences live in a plain file, not the encrypted config', () => {
  const code = stripComments(MAIN);
  assert.ok(/display-prefs\.json/.test(code));
  assert.ok(/const prefs = readDisplayPrefs\(\);/.test(code) &&
    code.indexOf('readDisplayPrefs()') < code.indexOf('new BrowserWindow'),
    'they are read before the window is made — the renderer’s config store does not exist yet');
  assert.ok(/if \(prefs\.fullScreen\) mainWindow\.setFullScreen\(true\);/.test(code),
    'and decide how the POS window opens');
});

test('the POS window fits the screen it opens on (2.1.60)', () => {
  const code = stripComments(MAIN);
  const start = code.indexOf('function createWindow');
  assert.ok(start > 0, 'createWindow moved');
  const block = code.slice(start, code.indexOf('mainWindow.loadFile', start));
  assert.ok(block.length > 200, 'the lifted block is the window construction');

  assert.ok(/getPrimaryDisplay\(\)\.workAreaSize/.test(block),
    'the size comes from the display, not from a number typed into main.js');
  assert.ok(/Math\.min\(1440, area\.width\)/.test(block) && /Math\.min\(900, area\.height\)/.test(block),
    'a 1366x768 till never gets a window larger than its own screen');
  assert.ok(/minWidth:\s+Math\.min\(1100, area\.width\)/.test(block) &&
            /minHeight:\s+Math\.min\(680, area\.height\)/.test(block),
    'and a minimum the display cannot satisfy is a window that can never fit');

  /* The 2.1.59 fault: a window constructed already full screen is shown full
     screen while its bounds are still the constructor's, so the page lays out
     at 1440x900 inside a screen-sized frame. */
  assert.ok(!/fullscreen:\s*prefs\.fullScreen/.test(block),
    'the window is NOT constructed full screen');
  assert.ok(/show:\s+false/.test(block), 'it is built hidden');
  assert.ok(/ready-to-show/.test(code.slice(start)),
    'and goes full screen once it is ready, so Chromium has one resize to react to');
  const ready = code.slice(code.indexOf("mainWindow.once('ready-to-show'", start));
  assert.ok(ready.indexOf('setFullScreen(true)') < ready.indexOf('mainWindow.show()'),
    'full screen is applied before the window is shown, so nothing is drawn at the wrong size');
  assert.ok(/!mainWindow\.isVisible\(\)[\s\S]{0,160}mainWindow\.show\(\)/.test(code),
    'a window that never becomes ready is still shown — never shown at all is worse than late');
});

test('the customer display is full screen only on a monitor of its own', () => {
  const code = stripComments(MAIN);
  const start = code.indexOf('function openCustomerDisplay()');
  assert.ok(start > 0, 'openCustomerDisplay moved');
  const block = code.slice(start, code.indexOf('\n}', code.indexOf('customerWindow.on(\'closed\'', start)));

  assert.ok(/if \(external\) customerWindow\.setFullScreen\(true\);/.test(block),
    'a single-monitor till would otherwise have the customer screen cover the POS');
  assert.ok(!/fullscreen:\s*Boolean\(external\)/.test(block),
    'and it is not constructed full screen either — the 2.1.59 sizing fault');
  assert.ok(/width: external \? area\.width : 800/.test(block),
    'and falls back to the window size it has always used');
  assert.ok(/if \(customerWindow && !customerWindow\.isDestroyed\(\)\)/.test(block),
    'a second call focuses the window that is already open');
});

test('nothing opens by itself on a single-monitor till', () => {
  const code = stripComments(MAIN);
  assert.ok(/if \(prefs\.customerOnSecondScreen && secondaryDisplay\(\)\)/.test(code),
    'the automatic open is gated on there being a second screen');
  assert.ok(/secondaryDisplay\(\)[\s\S]{0,200}getAllDisplays\(\)\.find\(d => d\.id !== primary\.id\)/.test(code),
    'which is decided by a display that is not the primary one');
});

test('the eye button and the second screen open the SAME window', () => {
  const code = stripComments(MAIN);
  assert.ok(/setWindowOpenHandler/.test(code), 'the renderer’s window.open is intercepted');
  const start = code.indexOf('setWindowOpenHandler');
  const block = code.slice(start, start + 400);
  assert.ok(/customer-display\\?\.html/.test(block) && /openCustomerDisplay\(\)/.test(block),
    'and routed through the one opener');
  assert.ok(/action: 'deny'/.test(block),
    'so Electron never makes a second window of its own');
});

test('full screen can always be left', () => {
  const code = stripComments(MAIN);
  const toggles = code.match(/input\.key === 'F11'/g) || [];
  assert.equal(toggles.length, 2, 'F11 works on the POS window and on the customer display');
  assert.ok(/setFullScreen\(!mainWindow\.isFullScreen\(\)\)/.test(code));
  assert.ok(/setFullScreen\(!customerWindow\.isFullScreen\(\)\)/.test(code));
  assert.ok(/F11/.test(SETTINGS), 'and the Screens page says so, since the menu bar is hidden');
});

test('saving a preference changes the window that is already open', () => {
  const code = stripComments(MAIN);
  const start = code.indexOf("ipcMain.handle('set-display-prefs'");
  assert.ok(start > 0, 'the save handler moved');
  const block = code.slice(start, start + 900);
  assert.ok(/writeFileSync/.test(block), 'it is written down for next launch');
  assert.ok(/mainWindow\.setFullScreen\(prefs\.fullScreen\)/.test(block),
    'and applied now, so the switch is not a promise nobody can see working');
  assert.ok(/value\?\.fullScreen !== false/.test(block),
    'a missing key is read as on, the same rule as the file reader');
});

test('the IPC is exposed and the page is wired the house way', () => {
  for (const channel of ['get-display-prefs', 'set-display-prefs', 'open-customer-display']) {
    assert.ok(MAIN.includes(`'${channel}'`), `${channel} is handled in main.js`);
    assert.ok(PRELOAD.includes(`'${channel}'`), `${channel} is exposed in preload.js`);
  }
  for (const api of ['getDisplayPrefs', 'setDisplayPrefs', 'openCustomerDisplay']) {
    assert.ok(PRELOAD.includes(api) && SETTINGS.includes(api), `${api} reaches the renderer`);
  }
  /* Gotcha 11: a settings page is three things, and a setting missing from
     SETTINGS_SEARCH works but cannot be found. */
  assert.ok(/\{ id: 'screens', label: 'Screens', desktop: true,/.test(SETTINGS), 'SETTINGS_NAV');
  assert.ok(/case 'screens':\s+this\._renderScreens\(content\);/.test(SETTINGS), '_renderTab');
  assert.ok(/_renderScreens\(content\) \{/.test(SETTINGS), 'the renderer exists');
  for (const sel of ['#sc-fullscreen', '#sc-second']) {
    assert.ok(new RegExp(`sel: '${sel}'`).test(SETTINGS), `${sel} is findable by search`);
    assert.ok(SETTINGS.includes(`id="${sel.slice(1)}"`), `${sel} exists on the page`);
  }
  assert.ok(/This page needs the desktop app/.test(SETTINGS),
    'and the browser build says so rather than throwing');
});
