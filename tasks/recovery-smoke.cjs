// Startup recovery against real Electron + filesystem, using disposable files.
const { app } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const mode = process.argv.find(arg => arg.startsWith('--mode='))?.slice(7) || 'backup';
assert.ok(['backup', 'temporary', 'no-backup', 'archive-denied'].includes(mode));
const runtime = path.join(__dirname, '.runtime');
fs.mkdirSync(runtime, { recursive: true });
const appData = fs.mkdtempSync(path.join(runtime, 'recovery-'));
const profile = path.join(appData, 'Task Nest ZI');
fs.mkdirSync(profile);
app.setPath('appData', appData);
app.setPath('userData', profile);
app.getLoginItemSettings = () => ({ openAtLogin: false });
app.setLoginItemSettings = () => { throw new Error('Recovery test must not change autostart'); };
fs.writeFileSync(path.join(profile, 'window.json'), JSON.stringify({ v2: true, autoStartInit: true, autoStart: false }));
const raw = Buffer.from('{"damaged": true,\n"tasks": [');
const mainFile = path.join(profile, 'tasknest.json');
fs.writeFileSync(mainFile, raw);
const fixture = { version: 1, activeCat: 'recovery', categories: [{ id: 'recovery', name: 'Recovery', icon: '📝' }],
  tasks: [{ id: 'recovered-task', catId: 'recovery', title: 'Recovered task', status: 'todo', done: false,
    date: '', time: '', desc: '', priority: 'none', tags: [], subtasks: [], notes: 'From backup', createdAt: 1700000000000 }] };
if (mode !== 'no-backup') {
  const candidate = mode === 'temporary' ? 'tasknest.json.tmp' : 'tasknest.bak.json';
  fs.writeFileSync(path.join(profile, candidate), JSON.stringify(fixture));
}
if (mode === 'archive-denied') {
  const write = fs.writeFileSync;
  fs.writeFileSync = (file, ...args) => {
    if (String(file).startsWith(mainFile + '.corrupt-')) throw Object.assign(new Error('Synthetic archive denial'), { code: 'EACCES' });
    return write(file, ...args);
  };
}
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
let done = false;
const timeout = setTimeout(() => finish(new Error('Recovery timed out')), 40000);
function finish(error) {
  if (done) return;
  done = true;
  clearTimeout(timeout);
  console.log(JSON.stringify({ status: error ? 'FAIL' : 'PASS', mode, error: error?.stack }));
  setTimeout(() => app.exit(error ? 1 : 0), 50);
}
app.on('browser-window-created', (_e, win) => {
  win.webContents.once('did-finish-load', async () => {
    try {
      const loaded = await win.webContents.executeJavaScript('window.nest.load()');
      if (mode === 'no-backup' || mode === 'archive-denied') {
        assert.equal(loaded.status, 'error', 'Without a safe recovery path loading must fail closed');
        let terminalFailure = false;
        const deadline = Date.now() + 30000;
        while (Date.now() < deadline) {
          terminalFailure = await win.webContents.executeJavaScript(
            `document.querySelector('#tasks').textContent.includes("Couldn't open your tasks.")`);
          if (terminalFailure) break;
          await delay(100);
        }
        assert.equal(terminalFailure, true, 'Renderer must exhaust retries and display its final load error');
        // Observe beyond the normal 250 ms autosave debounce, after all retries.
        await delay(400);
        assert.deepEqual(fs.readFileSync(mainFile), raw, 'Final load failure must preserve exact damaged bytes');
        assert.equal(fs.existsSync(mainFile + '.tmp'), false, 'Failed startup must not start an autosave');
      } else {
        assert.equal(loaded.status, 'ok');
      const expected = { ...fixture, version: 2, tasks: fixture.tasks.map(({ notes, ...task }) => ({ ...task,
          comments: [{ id: loaded.data.tasks[0].comments[0].id, text: 'From backup', createdAt: null, updatedAt: null, source: 'legacy-notes' }], commentDraft: null, commentEditDraft: null })) };
        assert.equal(typeof expected.tasks[0].comments[0].id, 'string');
        assert.deepEqual(loaded.data, expected, 'Recovery must return the actual backup content with lossless migrated notes');
        const archives = fs.readdirSync(profile).filter(name => name.startsWith('tasknest.json.corrupt-'));
        assert.ok(archives.length > 0, 'Damaged primary must be archived before recovery can overwrite it');
        for (const archive of archives) assert.deepEqual(fs.readFileSync(path.join(profile, archive)), raw);
        let persisted;
        for (let i = 0; i < 100; i++) {
          try { persisted = JSON.parse(fs.readFileSync(mainFile, 'utf8')); } catch {}
          if (persisted?.tasks?.[0]?.id === 'recovered-task') break;
          await delay(50);
        }
        assert.deepEqual(persisted, expected, 'Renderer must persist the recovered tasks back to the primary file');
      }
      finish();
    } catch (error) { finish(error); }
  });
});
require(path.join(__dirname, '..', 'main.js'));
