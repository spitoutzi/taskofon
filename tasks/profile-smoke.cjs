// Real Electron child; only a caller-created disposable profile is accepted.
const { app, globalShortcut } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const runtime = path.join(__dirname, '.runtime');
const args = process.argv.slice(2);
const modes = ['fresh', 'restart', 'manual', 'manual-restart'];
const rootArg = args.filter(value => value.startsWith('--root='));
const modeArg = args.filter(value => value.startsWith('--mode='));
assert.equal(args.length, 2, 'Exactly root and mode are required');
assert.equal(rootArg.length, 1);
assert.equal(modeArg.length, 1);
const root = path.resolve(rootArg[0].slice(7));
const mode = modeArg[0].slice(7);
assert.ok(modes.includes(mode), 'Unknown profile scenario');
assert.equal(path.dirname(root), runtime, 'Profile must belong to this harness');
assert.ok(path.basename(root).startsWith('profile-electron-'));
assert.equal(fs.realpathSync(root), root, 'Do not follow an external profile symlink');
const profile = path.join(root, 'Taskofon');
const old = path.join(root, 'Task Nest ZI');
for (const name of ['Taskofon', 'session', 'crashes']) fs.mkdirSync(path.join(root, name), { recursive: true });
app.setPath('appData', root);
app.setPath('userData', profile);
app.setPath('sessionData', path.join(root, 'session'));
app.setPath('crashDumps', path.join(root, 'crashes'));
globalShortcut.register = () => false;
const loginWrites = [];
app.getLoginItemSettings = () => ({ openAtLogin: false });
app.setLoginItemSettings = settings => { loginWrites.push(settings); throw new Error('OS startup writes forbidden'); };
function snapshot(dir) {
  return fs.readdirSync(dir).sort().map(name => {
    const file = path.join(dir, name);
    return [name, fs.statSync(file).isDirectory() ? snapshot(file) : fs.readFileSync(file).toString('base64')];
  });
}
const oldBefore = snapshot(old);
const file = path.join(profile, 'tasknest.json');
const disk = () => JSON.parse(fs.readFileSync(file, 'utf8'));
const errors = [];
let done = false;
const timer = setTimeout(() => finish(new Error('Profile smoke timed out')), 30000);
function finish(error) {
  if (done) return;
  done = true;
  clearTimeout(timer);
  console.log('TASKOFON_PROFILE_RESULT ' + JSON.stringify({ mode, platform: process.platform,
    status: error ? 'FAIL' : 'PASS', error: error?.stack, errors }));
  app.exit(error ? 1 : 0);
}
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function eventually(fn, label) {
  let value;
  for (let i = 0; i < 120; i++) {
    value = await fn();
    if (value) return value;
    await delay(50);
  }
  assert.fail(label + '; last=' + JSON.stringify(value));
}
app.on('browser-window-created', (_event, win) => {
  win.webContents.on('preload-error', (_e, _p, error) => errors.push(String(error)));
  win.webContents.on('render-process-gone', (_e, details) => errors.push(details.reason));
  win.webContents.on('console-message', details => { if (details.level === 'error') errors.push(details.message); });
  win.webContents.once('did-finish-load', async () => {
    try {
      const js = code => win.webContents.executeJavaScript(code);
      assert.equal(app.getPath('userData'), profile);
      assert.equal(await js('document.title'), 'Taskofon');
      const manual = mode.startsWith('manual');
      const restart = mode.endsWith('restart');
      const title = manual ? 'Copied task A' : 'Finish project proposal';
      await eventually(() => js(`document.querySelector('#tasks').innerText.includes(${JSON.stringify(title)})`), 'Expected task must render');
      await eventually(() => fs.existsSync(file), 'Renderer must save the new profile');
      const loaded = await js('window.nest.load()');
      assert.equal(loaded.status, 'ok');
      assert.deepEqual(loaded.data, disk());
      if (restart) {
        const expected = JSON.parse(fs.readFileSync(path.join(root, 'expected-after-edit.json'), 'utf8'));
        assert.deepEqual(loaded.data, expected, 'Second process must restore the exact edited data without reseeding');
      } else {
        if (manual) {
          const expected = JSON.parse(fs.readFileSync(path.join(root, 'manual-expected.json'), 'utf8'));
          assert.deepEqual(loaded.data, expected, 'Manual copy must retain categories, histories, drafts and extra fields');
          assert.equal(await js('window.nest.getPin()'), true, 'Copied settings must be active');
          for (const name of ['tasknest.json.pre-comments-synthetic.json', 'tasknest.json.corrupt-synthetic.json', 'backups/tasknest-2099-01-01.json']) {
            assert.deepEqual(fs.readFileSync(path.join(profile, name)), fs.readFileSync(path.join(old, name)), 'Manual backup/archive bytes must survive: ' + name);
          }
        } else {
          assert.deepEqual(loaded.data.categories.map(category => category.name), ['Work', 'Personal', 'Study', 'Home']);
          assert.deepEqual(loaded.data.tasks.map(task => task.title), ['Reply to client emails', 'Finish project proposal', 'Team sync meeting', 'Update roadmap', 'Call mom', 'Read one chapter', 'Water the plants 🌿']);
          assert.equal(loaded.data.tasks.some(task => task.id === 'copied-a'), false, 'Old data must not be auto-imported');
        }
        const target = loaded.data.tasks.find(task => task.title === title);
        assert.ok(target);
        const expected = structuredClone(loaded.data);
        const edited = manual ? 'Edited copied profile through DOM' : 'Edited starter profile through DOM';
        expected.tasks.find(task => task.id === target.id).desc = edited;
        await js(`document.querySelector('.task[data-id="${target.id}"]').click();
          const input = document.querySelector('#dDesc');
          input.value = ${JSON.stringify(edited)};
          input.dispatchEvent(new Event('input', { bubbles: true }));`);
        await eventually(() => disk().tasks.find(task => task.id === target.id)?.desc === edited, 'DOM edit must reach JSON in the new directory');
        assert.deepEqual(disk(), expected, 'Only the edited description may change');
        fs.writeFileSync(path.join(root, 'expected-after-edit.json'), JSON.stringify(expected));
      }
      assert.deepEqual(snapshot(old), oldBefore, 'The entire old profile tree must remain byte-identical');
      assert.deepEqual(loginWrites, [], 'Profile startup must not change OS autostart');
      assert.deepEqual(errors, [], 'No renderer, preload or process errors');
      finish();
    } catch (error) { finish(error); }
  });
});
require(path.join(__dirname, '..', 'main.js'));
