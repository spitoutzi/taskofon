// Real Electron startup with disposable appData. OS login-item calls are recorded,
// never applied: this test must not edit the host's startup settings.
const { app } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const runtime = path.join(__dirname, '.runtime');
fs.mkdirSync(runtime, { recursive: true });
const root = fs.mkdtempSync(path.join(runtime, 'isolation-'));
const original = path.join(root, 'Task Nest');
const legacy = path.join(root, 'Task Nest ZI');
const own = path.join(root, 'Taskofon');
fs.mkdirSync(original);
fs.mkdirSync(legacy);
fs.mkdirSync(own);
const sentinel = '{"original":"must remain untouched"}';
fs.writeFileSync(path.join(original, 'tasknest.json'), sentinel);
fs.writeFileSync(path.join(legacy, 'tasknest.json'), sentinel);
const fixture = { version: 2, activeCat: 'own', categories: [{ id: 'own', name: 'Own', icon: '📝' }], tasks: [] };
fs.writeFileSync(path.join(own, 'tasknest.json'), JSON.stringify(fixture));
app.setPath('appData', root);
app.setPath('userData', original);
const loginWrites = [];
app.setLoginItemSettings = (settings) => loginWrites.push(settings);
app.getLoginItemSettings = () => ({ openAtLogin: false });
let done = false;
const timer = setTimeout(() => finish(new Error('Startup timed out')), 20000);
function finish(error) {
  if (done) return;
  done = true;
  clearTimeout(timer);
  console.log(JSON.stringify({ status: error ? 'FAIL' : 'PASS', error: error?.stack,
    checks: error ? undefined : ['own-profile', 'own-identity', 'startup-opt-in', 'own-login-item', 'original-preserved'] }, null, 2));
  // Let the app's other did-finish-load listeners finish before destroying it.
  setTimeout(() => app.exit(error ? 1 : 0), 50);
}
app.on('browser-window-created', (_e, win) => {
  win.webContents.once('did-finish-load', async () => {
    try {
      assert.equal(app.getPath('userData'), own, 'Taskofon must select its data directory before reading preferences or tasks');
      assert.equal(app.getName(), 'Taskofon');
      assert.equal(win.getTitle(), 'Taskofon');
      assert.equal(await win.webContents.executeJavaScript('document.title'), 'Taskofon');
      assert.equal(await win.webContents.executeJavaScript("document.querySelector('.brand').innerText.trim()"), 'Taskofon');
      assert.equal(await win.webContents.executeJavaScript("document.querySelector('.brand img').naturalWidth"), 1024);
      assert.deepEqual(loginWrites, [], 'First launch must not enable or disable any OS startup item');
      const loaded = await win.webContents.executeJavaScript('window.nest.load()');
      assert.equal(loaded.status, 'ok');
      assert.deepEqual(loaded.data, fixture, 'Loading must use Taskofon, not either old profile');
      await win.webContents.executeJavaScript('window.nest.setAutoStart(true)');
      assert.equal(loginWrites.length, 1, 'Explicit opt-in must reach OS adapter once');
      assert.equal(loginWrites[0].name, 'com.spitoutzi.tasknestzi', 'Autostart registry identity must be distinct');
      assert.equal(loginWrites[0].openAtLogin, true);
      assert.equal(fs.readFileSync(path.join(original, 'tasknest.json'), 'utf8'), sentinel);
      assert.deepEqual(fs.readdirSync(original), ['tasknest.json'], 'No settings, logs or backups may be written to original profile');
      assert.equal(fs.readFileSync(path.join(legacy, 'tasknest.json'), 'utf8'), sentinel);
      assert.deepEqual(fs.readdirSync(legacy), ['tasknest.json'], 'The previous Task Nest ZI profile must remain untouched');
      finish();
    } catch (error) { finish(error); }
  });
});
require(path.join(__dirname, '..', 'main.js'));
