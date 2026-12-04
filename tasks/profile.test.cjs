// Real main-process profile selection + real disposable files, without Electron lifecycle.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const root = path.resolve(__dirname, '..');
const runtime = path.join(__dirname, '.runtime');
fs.mkdirSync(runtime, { recursive: true });
const source = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
const nativeRequire = createRequire(path.join(root, 'main.js'));
const fixture = () => ({
  version: 2, activeCat: 'manual', categories: [{ id: 'manual', name: 'Manual copy', icon: '📝' }],
  tasks: [{ id: 'retained', catId: 'manual', title: 'Retained task', status: 'todo', done: false,
    date: '', time: '', desc: 'Description', priority: 'high', tags: ['Manual'], subtasks: [],
    comments: [{ id: 'history', text: 'Preserved history', createdAt: 1700000000000, updatedAt: null, source: 'user' }],
    commentDraft: { id: 'draft', text: '  Draft\n' },
    commentEditDraft: { commentId: 'history', text: 'Edit draft' }, createdAt: 1700000000000 }],
  extra: { retained: true },
});
function harness(t, prepare = () => {}) {
  const dir = fs.mkdtempSync(path.join(runtime, 'profile-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const old = path.join(dir, 'Task Nest ZI');
  const profile = path.join(dir, 'Taskofon');
  prepare({ dir, old, profile });
  const paths = { appData: dir, userData: path.join(dir, 'unused-default') };
  const denied = [];
  const inside = value => {
    if (typeof value !== 'string' && !Buffer.isBuffer(value)) return false;
    const relative = path.relative(old, path.resolve(String(value)));
    return relative === '' || (!relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative));
  };
  const guardedFs = new Proxy(fs, { get(target, key) {
    const value = target[key];
    if (typeof value !== 'function') return value;
    return (...args) => {
      const fileArgs = ['renameSync', 'copyFileSync', 'linkSync', 'symlinkSync'].includes(key) ? args.slice(0, 2) : args.slice(0, 1);
      if (fileArgs.some(inside)) {
        denied.push({ operation: key, paths: fileArgs.map(String) });
        throw Object.assign(new Error('Old profile access forbidden'), { code: 'EACCES' });
      }
      return value(...args);
    };
  } });
  const app = { setName() {}, getPath: key => paths[key], setPath: (key, value) => { paths[key] = value; },
    whenReady: () => ({ then() {} }), requestSingleInstanceLock: () => true, on() {} };
  const sandbox = { console, process, Buffer, __dirname: root, setTimeout, clearTimeout,
    Int32Array, SharedArrayBuffer, Atomics: { wait() {} },
    require: name => name === 'electron' ? { app, ipcMain: { handle() {}, on() {} } }
      : name === 'fs' ? guardedFs : nativeRequire(name) };
  let startupError;
  try { vm.runInNewContext(source + '\n;globalThis.subject = { loadData, saveData, prefs };', sandbox, { filename: 'main.js' }); }
  catch (error) { startupError = error; }
  // Assert outside main's catch blocks so a swallowed denial cannot turn into PASS.
  assert.deepEqual(denied, [], 'Startup must not even probe or create the old profile');
  assert.ifError(startupError);
  assert.equal(paths.userData, profile, 'Select Taskofon before settings or task I/O');
  const clean = value => JSON.parse(JSON.stringify(value));
  return { dir, old, profile, paths, denied, prefs: clean(sandbox.subject.prefs),
    load: () => clean(sandbox.subject.loadData()), save: data => sandbox.subject.saveData(data) };
}
function writeProfile(dir, data) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'tasknest.json'), JSON.stringify(data, null, 3) + '\n');
}
function snapshot(dir) {
  if (!fs.existsSync(dir)) return null;
  return fs.readdirSync(dir).sort().map(name => {
    const file = path.join(dir, name);
    return [name, fs.statSync(file).isDirectory() ? snapshot(file) : fs.readFileSync(file).toString('base64')];
  });
}
test('fresh profile selects Taskofon without creating the old directory', t => {
  const h = harness(t);
  assert.deepEqual(h.load(), { status: 'empty' });
  assert.equal(fs.existsSync(h.old), false);
  assert.deepEqual(h.denied, []);
});
test('old-only profile is neither read nor imported nor changed', t => {
  let before;
  const h = harness(t, ({ old }) => {
    writeProfile(old, fixture());
    fs.writeFileSync(path.join(old, 'window.json'), '{"pinned":true,"v2":true}');
    fs.mkdirSync(path.join(old, 'backups'));
    fs.writeFileSync(path.join(old, 'backups', 'tasknest-synthetic.json'), 'old backup');
    before = snapshot(old);
  });
  assert.deepEqual(h.load(), { status: 'empty' }, 'An old database must not populate the new profile');
  assert.notEqual(h.prefs.pinned, true, 'Old preferences must not be imported');
  assert.equal(fs.existsSync(path.join(h.profile, 'tasknest.json')), false);
  assert.deepEqual(snapshot(h.old), before);
  assert.deepEqual(h.denied, []);
});
for (const both of [false, true]) test((both ? 'both profiles' : 'new-only profile') + ' retains complete new data and settings', t => {
  const data = fixture();
  let oldBefore;
  let primaryBefore;
  const h = harness(t, ({ old, profile }) => {
    if (both) { writeProfile(old, { ...fixture(), extra: { old: true } }); oldBefore = snapshot(old); }
    writeProfile(profile, data);
    fs.writeFileSync(path.join(profile, 'window.json'), '{"v2":true,"pinned":true,"autoStartInit":true,"autoStart":false}');
    primaryBefore = fs.readFileSync(path.join(profile, 'tasknest.json'));
  });
  assert.equal(h.prefs.pinned, true);
  assert.deepEqual(h.load(), { status: 'ok', data });
  assert.deepEqual(fs.readFileSync(path.join(h.profile, 'tasknest.json')), primaryBefore);
  const changed = structuredClone(data);
  changed.tasks[0].desc = 'New profile edit';
  assert.equal(h.save(changed), true);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(h.profile, 'tasknest.json'), 'utf8')), changed);
  assert.deepEqual(h.load(), { status: 'ok', data: changed });
  assert.deepEqual(snapshot(h.old), both ? oldBefore : null);
  assert.deepEqual(h.denied, []);
});
test('damaged new primary fails closed rather than importing old data or starting examples', t => {
  let before;
  const damaged = '{"tasks": [';
  const h = harness(t, ({ old, profile }) => {
    writeProfile(old, fixture()); before = snapshot(old);
    fs.mkdirSync(profile); fs.writeFileSync(path.join(profile, 'tasknest.json'), damaged);
  });
  assert.deepEqual(h.load(), { status: 'error' });
  assert.equal(h.save(fixture()), false);
  assert.equal(fs.readFileSync(path.join(h.profile, 'tasknest.json'), 'utf8'), damaged);
  assert.deepEqual(snapshot(h.old), before);
  assert.deepEqual(h.denied, []);
});
