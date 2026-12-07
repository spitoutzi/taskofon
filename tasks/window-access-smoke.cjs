// Real Electron/main/preload/renderer integration. Windows shell remains manual acceptance.
const { app, globalShortcut } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
if (process.argv.slice(2).length) {
  console.error('window-access-smoke accepts no arguments');
  app.exit(1);
} else {
  const runtime = path.join(__dirname, '.runtime');
  fs.mkdirSync(runtime, { recursive: true });
  const root = fs.mkdtempSync(path.join(runtime, 'window-access-profile-'));
  const profile = path.join(root, 'Taskofon');
  fs.mkdirSync(profile);
  app.setPath('appData', root);
  app.setPath('userData', profile);
  app.getLoginItemSettings = () => ({ openAtLogin: false });
  app.setLoginItemSettings = () => { throw Error('OS startup writes forbidden'); };
  const shortcuts = new Map();
  globalShortcut.register = (key, fn) => { shortcuts.set(key, fn); return false; };
  const seed = { version: 2, activeCat: 'access',
    categories: [{ id: 'access', name: 'Window access fixture', icon: '🧪' }],
    tasks: [{ id: 'access-fixture', catId: 'access', title: 'Window access fixture',
      done: false, status: 'todo', date: '', time: '', priority: 'none', desc: 'Synthetic data only',
      tags: [], subtasks: [], comments: [], commentDraft: null, commentEditDraft: null, createdAt: 1700000000000 }] };
  fs.writeFileSync(path.join(profile, 'tasknest.json'), JSON.stringify(seed));
  fs.writeFileSync(path.join(profile, 'window.json'), JSON.stringify({
    v2: true, autoStartInit: true, autoStart: false, pinned: true }));
  const errors = [], results = [], expected = ['startup-pinned', 'reveal-after-native-drift', 'unpin-intent', 'shortcut-reveal', 'mini-not-minimize'];
  let finished = false;
  const deadline = setTimeout(() => finish(Error('Bounded window access smoke timeout')), 25000);
  function finish(error) {
    if (finished) return;
    finished = true; clearTimeout(deadline);
    if (error) errors.push(error.stack || String(error));
    if (JSON.stringify(results) !== JSON.stringify(expected)) errors.push('Missing or unexpected scenario results');
    const report = { status: errors.length ? 'FAIL' : 'PASS', electronVersion: process.versions.electron,
      platform: process.platform, results, errors, profile,
      boundary: 'Electron API and real IPC; not Windows shell, taskbar UI, native minimize or root-cause reproduction' };
    fs.writeFileSync(path.join(root, 'results.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report));
    app.isQuitting = true;
    if (errors.length) app.once('will-quit', () => app.exit(1));
    app.quit();
  }
  app.on('browser-window-created', (_event, w) => {
    w.webContents.on('preload-error', (_e, _p, error) => errors.push(String(error)));
    w.webContents.on('render-process-gone', (_e, detail) => finish(Error(detail.reason)));
    w.webContents.on('console-message', detail => { if (detail.level === 'error') errors.push(detail.message); });
    w.webContents.once('did-finish-load', async () => {
      const js = code => w.webContents.executeJavaScript(code);
      async function until(fn, label) {
        for (let n = 0; n < 120; n++) {
          if (await fn()) return;
          await new Promise(resolve => setTimeout(resolve, 25));
        }
        assert.fail(label);
      }
      try {
        await until(() => js("document.querySelector('.task[data-id=access-fixture] .t-title')?.textContent === 'Window access fixture'"), 'Exact synthetic task loaded');
        await until(() => w.isVisible(), 'Startup window shown');
        assert.equal(app.getPath('userData'), profile);
        assert.equal(await js('window.nest.getPin()'), true);
        assert.equal(await js("document.querySelector('#btnPin').classList.contains('on')"), true);
        assert.equal(w.isAlwaysOnTop(), true);
        results.push('startup-pinned');

        w.hide();
        assert.equal(w.isVisible(), false);
        // Deliberately inject drift through the real native API, not an alleged reproduction.
        w.setAlwaysOnTop(false);
        assert.equal(w.isAlwaysOnTop(), false, 'Topmost-change handler must not fight native changes');
        app.emit('second-instance');
        await until(() => w.isVisible() && w.isFocused(), 'Explicit reveal shows/focuses');
        assert.equal(w.isAlwaysOnTop(), true);
        assert.equal(JSON.parse(fs.readFileSync(path.join(profile, 'window.json'))).pinned, true);
        assert.ok(fs.readFileSync(path.join(profile, 'nest.log'), 'utf8').includes('window-pin-repair'));
        results.push('reveal-after-native-drift');

        await js("document.querySelector('#btnPin').click(); void 0");
        await until(async () => (await js('window.nest.getPin()')) === false, 'User unpin persisted');
        await until(() => js("!document.querySelector('#btnPin').classList.contains('on')"), 'Pin UI follows intent');
        assert.equal(w.isAlwaysOnTop(), false);
        results.push('unpin-intent');

        await js('window.nest.hide(); void 0');
        await until(() => !w.isVisible(), 'IPC hide');
        shortcuts.get('Alt+Shift+T')();
        await until(() => w.isVisible() && w.isFocused(), 'Shortcut callback reveals');
        assert.equal(w.isAlwaysOnTop(), false, 'Do not repin an unpinned window');
        results.push('shortcut-reveal');

        await js("document.querySelector('#btnMini').click(); void 0");
        await until(() => w.getBounds().height === 78, 'Mini uses actual native bounds');
        assert.equal(w.isMinimized(), false, 'Mini is not system minimize');
        assert.equal(w.getBounds().width, 780);
        assert.deepEqual(JSON.parse(fs.readFileSync(path.join(profile, 'tasknest.json'))), seed);
        results.push('mini-not-minimize');
        finish();
      } catch (error) { finish(error); }
    });
  });
  require(path.join(__dirname, '..', 'main.js'));
}
