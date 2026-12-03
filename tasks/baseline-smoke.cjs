// Integration check against the real Electron main/preload/renderer.
// Uses disposable, synthetic data only. No Windows autostart changes.
const { app } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const runtime = path.join(__dirname, '.runtime');
fs.mkdirSync(runtime, { recursive: true });
const appData = fs.mkdtempSync(path.join(runtime, 'baseline-'));
const profile = path.join(appData, 'Task Nest ZI');
fs.mkdirSync(profile);
app.setPath('appData', appData);
app.setPath('userData', profile);
const fixture = {
  version: 2, activeCat: 'smoke-category',
  categories: [{ id: 'smoke-category', name: 'Проверка', icon: '📝' }],
  tasks: [{ id: 'smoke-task', catId: 'smoke-category', title: 'Проверка исходной версии',
    status: 'todo', done: false, date: '', time: '', desc: '', priority: 'none',
    tags: [], subtasks: [], comments: [], commentDraft: null, commentEditDraft: null, createdAt: 1700000000000 }],
};
const dataFile = path.join(profile, 'tasknest.json');
fs.writeFileSync(dataFile, JSON.stringify(fixture, null, 2));
fs.writeFileSync(path.join(profile, 'window.json'), JSON.stringify({ autoStartInit: true, autoStart: false }));
const errors = [];
let finished = false;
const timeout = setTimeout(() => finish(new Error('Electron smoke timed out')), 20000);
function finish(error, evidence) {
  if (finished) return;
  finished = true;
  clearTimeout(timeout);
  console.log(JSON.stringify({ status: error ? 'FAIL' : 'PASS', evidence, errors,
    error: error?.stack, profile: path.relative(root, profile) }, null, 2));
  app.exit(error ? 1 : 0);
}
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
app.on('browser-window-created', (_event, win) => {
  win.webContents.on('preload-error', (_e, _p, error) => errors.push(String(error)));
  win.webContents.on('render-process-gone', (_e, details) => errors.push(details.reason));
  win.webContents.once('did-finish-load', async () => {
    try {
      assert.equal(app.getPath('userData'), profile);
      let rendered;
      for (let i = 0; i < 100; i++) {
        rendered = await win.webContents.executeJavaScript(`({ bridge: !!window.nest,
          text: document.querySelector('#tasks')?.textContent,
          rows: document.querySelectorAll('#tasks > li').length })`);
        if (rendered.text?.includes('Проверка исходной версии')) break;
        await delay(50);
      }
      assert.equal(rendered.bridge, true, 'Electron preload bridge must be present');
      assert.equal(rendered.rows, 1, 'Exactly one seeded task must render');
      assert.ok(rendered.text.includes('Проверка исходной версии'), 'Seeded title must be visible');
      const changed = structuredClone(fixture);
      changed.tasks[0].desc = 'Сохранено через настоящий IPC';
      // Edit live state too so the normal debounce cannot overwrite this change.
      await win.webContents.executeJavaScript(`document.querySelector('#tasks > li').click();
        const desc = document.querySelector('#dDesc');
        desc.value = ${JSON.stringify(changed.tasks[0].desc)};
        desc.dispatchEvent(new Event('input', { bubbles: true }));`);
      const saved = await win.webContents.executeJavaScript(`window.nest.save(${JSON.stringify(changed)})`);
      assert.equal(saved, true, 'Valid save must report success');
      assert.deepEqual(JSON.parse(fs.readFileSync(dataFile, 'utf8')), changed, 'Valid save must reach JSON on disk');
      const invalid = await win.webContents.executeJavaScript('window.nest.saveSync({categories: [], tasks: null})');
      assert.equal(invalid, false, 'Invalid envelope must be rejected');
      assert.deepEqual(JSON.parse(fs.readFileSync(dataFile, 'utf8')), changed, 'Rejected save must preserve the previous JSON');
      const loaded = await win.webContents.executeJavaScript('window.nest.load()');
      assert.equal(loaded.status, 'ok');
      assert.deepEqual(loaded.data, changed, 'IPC reload must return the saved data');
      assert.deepEqual(errors, []);
      finish(null, ['isolated-profile', 'real-preload', 'seeded-task-rendered', 'IPC-save-to-disk', 'invalid-save-preserves-data', 'IPC-reload']);
    } catch (error) { finish(error); }
  });
});
require(path.join(root, 'main.js'));
