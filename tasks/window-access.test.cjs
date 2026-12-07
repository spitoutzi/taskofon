// Main-process window policy, not proof of Windows shell/Z-order behavior.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const repo = path.resolve(__dirname, '..');
const runtime = path.join(__dirname, '.runtime');
fs.mkdirSync(runtime, { recursive: true });
const source = fs.readFileSync(path.join(repo, 'main.js'), 'utf8');
const requireRepo = createRequire(path.join(repo, 'main.js'));

function harness(t, pinned = true) {
  const dir = fs.mkdtempSync(path.join(runtime, 'window-access-unit-'));
  const profile = path.join(dir, 'Taskofon');
  fs.mkdirSync(profile);
  const taskBytes = JSON.stringify({ fixture: 'private-task-content', preserved: [1, 2, 3] });
  const prefsBytes = JSON.stringify({ v2: true, pinned, autoStartInit: true, autoStart: false });
  fs.writeFileSync(path.join(profile, 'tasknest.json'), taskBytes);
  fs.writeFileSync(path.join(profile, 'window.json'), prefsBytes);
  const calls = [], timers = [], shortcuts = new Map(), ready = [], handlers = new Map();
  let window, tray;
  class Window extends EventEmitter {
    constructor(options) {
      super(); window = this; this.options = options;
      this.bounds = { x: options.x, y: options.y, width: options.width, height: options.height };
      this.visible = false; this.focused = false; this.minimized = false;
      this.topmost = options.alwaysOnTop; this.destroyed = false;
      this.webContents = new EventEmitter();
      this.webContents.mainFrame = {};
      this.webContents.executeJavaScript = async () => true;
      this.webContents.send = () => {};
      this.webContents.getZoomFactor = () => 1;
    }
    live() { assert.equal(this.destroyed, false, 'No native access after destruction'); }
    isDestroyed() { return this.destroyed; }
    isVisible() { this.live(); return this.visible; }
    isFocused() { this.live(); return this.focused; }
    isMinimized() { this.live(); return this.minimized; }
    isAlwaysOnTop() { this.live(); return this.topmost; }
    getBounds() { this.live(); return { ...this.bounds }; }
    getContentBounds() { return this.getBounds(); }
    setShape() { this.live(); }
    loadFile() { this.live(); }
    setBounds(bounds) { this.live(); this.bounds = { ...bounds }; calls.push(['bounds']); }
    show() {
      this.live(); calls.push(['show']);
      const changed = !this.visible; this.visible = true;
      if (changed) this.emit('show'); // Does not restore, focus, or fix topmost in this double.
    }
    hide() { this.live(); calls.push(['hide']); this.visible = false; this.focused = false; this.emit('hide'); }
    minimize() { this.live(); calls.push(['minimize']); this.minimized = true; this.focused = false; this.emit('minimize'); }
    focus() { this.live(); calls.push(['focus']); this.focused = true; this.emit('focus'); }
    moveTop() { this.live(); calls.push(['moveTop']); }
    restore() { this.live(); calls.push(['restore']); this.minimized = false; this.emit('restore'); }
    setAlwaysOnTop(value) {
      this.live(); calls.push(['topmost', value]); this.topmost = value;
      this.emit('always-on-top-changed', {}, value);
    }
  }
  class Tray extends EventEmitter {
    constructor() { super(); tray = this; }
    setToolTip() {}
    setContextMenu(menu) { this.menu = menu; }
  }
  const app = new EventEmitter();
  const paths = { appData: dir, userData: path.join(dir, 'unused') };
  Object.assign(app, {
    isPackaged: false, setName() {}, setAppUserModelId() {}, getVersion: () => '1.0.2',
    getPath: key => paths[key], setPath: (key, value) => { paths[key] = value; },
    whenReady: () => ({ then: fn => ready.push(fn) }), requestSingleInstanceLock: () => true,
    getLoginItemSettings: () => ({ openAtLogin: false }),
    setLoginItemSettings: () => assert.fail('No OS startup mutation'), quit() {},
  });
  const image = { isEmpty: () => false, resize() { return this; } };
  const workArea = { x: 0, y: 0, width: 1440, height: 1000 };
  const electron = { app, BrowserWindow: Window, Tray,
    ipcMain: { handle: (name, fn) => handlers.set(name, fn), on() {} }, nativeImage: { createFromPath: () => image },
    Menu: { buildFromTemplate: template => template },
    screen: { getPrimaryDisplay: () => ({ workArea }), getAllDisplays: () => [{ workArea }],
      getDisplayMatching: () => ({ workArea }) },
    globalShortcut: { register: (key, callback) => shortcuts.set(key, callback), unregisterAll() {} },
    shell: { openPath: () => assert.fail('No real profile opening') },
  };
  const sandbox = { console, Buffer, __dirname: repo,
    process: { platform: 'win32', execPath: 'synthetic-electron.exe' },
    setTimeout: (...args) => { timers.push(args); return timers.length; }, clearTimeout() {},
    setInterval: () => assert.fail('Window management must not poll'), clearInterval() {},
    Int32Array, SharedArrayBuffer, Atomics: { wait() {} },
    require: name => name === 'electron' ? electron : requireRepo(name) };
  vm.runInNewContext(source, sandbox, { filename: 'main.js' });
  assert.equal(ready.length, 1, 'Valid v2 fixture must bypass migration');
  ready[0]();
  calls.length = 0;
  const actions = {
    trayShow: () => tray.menu.find(item => item.label === 'Show Taskofon').click(),
    trayClick: () => tray.emit('click'),
    shortcut: () => shortcuts.get('Alt+Shift+T')(),
    secondInstance: () => app.emit('second-instance'),
    reset: () => tray.menu.find(item => item.label === 'Reset position').click(),
  };
  t.after(() => {
    try {
      assert.equal(fs.readFileSync(path.join(profile, 'tasknest.json'), 'utf8'), taskBytes, 'Tasks unchanged');
      const storedPrefs = JSON.parse(fs.readFileSync(path.join(profile, 'window.json'), 'utf8'));
      assert.equal(storedPrefs.pinned, pinned, 'Pin intent unchanged');
      assert.equal(timers.length, 0, 'No background window timer');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
  return { window, calls, actions, handlers, tray,
    sender: { sender: window.webContents, senderFrame: window.webContents.mainFrame },
    log: () => fs.readFileSync(path.join(profile, 'nest.log'), 'utf8') };
}

test('window is represented in the taskbar without changing identity or pin choice', t => {
  const h = harness(t);
  assert.equal(h.window.options.skipTaskbar, false);
  assert.equal(h.window.options.title, 'Taskofon');
  assert.equal(h.window.options.alwaysOnTop, true);
});

for (const entry of ['trayShow', 'trayClick', 'shortcut', 'secondInstance', 'reset']) {
  test(entry + ' restores a minimized window and reconciles the requested pin', t => {
    const h = harness(t), w = h.window;
    w.minimized = true; w.visible = true; w.focused = false; w.topmost = false;
    h.actions[entry]();
    assert.equal(w.minimized, false, 'Must restore, not merely show');
    assert.equal(w.visible, true); assert.equal(w.focused, true); assert.equal(w.topmost, true);
    for (const op of ['restore', 'moveTop', 'focus']) assert.equal(h.calls.filter(c => c[0] === op).length, 1, op);
    assert.deepEqual(h.calls.filter(c => c[0] === 'topmost'), [['topmost', true]], 'No reentrant pin loop');
    assert.ok(h.calls.findIndex(c => c[0] === 'restore') < h.calls.findIndex(c => c[0] === 'show'));
  });
}

for (const event of ['show', 'restore', 'focus']) {
  test(event + ' passively repairs a lost native flag without invoking reveal', t => {
    const h = harness(t), w = h.window;
    w.topmost = false; w.visible = true; w.focused = event === 'focus';
    w.emit(event);
    assert.equal(w.topmost, true);
    assert.deepEqual(h.calls, [['topmost', true]], 'Reconcile is not show/raise/focus');
  });
}

for (const actual of [false, true]) test('unpin intent is respected when native topmost is ' + actual, t => {
  const h = harness(t, false), w = h.window;
  w.topmost = actual;
  h.actions.trayShow();
  assert.equal(w.topmost, false); assert.equal(w.visible, true); assert.equal(w.focused, true);
  assert.deepEqual(h.calls.filter(c => c[0] === 'topmost'), actual ? [['topmost', false]] : []);
  assert.equal(h.calls.filter(c => c[0] === 'moveTop').length, 1, 'Explicit reveal can raise an unpinned window once');
});

test('healthy pin is not reapplied during nested show and focus events', t => {
  const h = harness(t);
  h.actions.trayShow();
  assert.deepEqual(h.calls.filter(c => c[0] === 'topmost'), []);
  assert.equal(h.calls.filter(c => c[0] === 'moveTop').length, 1);
  assert.equal(h.calls.filter(c => c[0] === 'focus').length, 1);
});

test('blur, minimize, hide and topmost-change only diagnose; they never steal focus or repair', t => {
  const h = harness(t), w = h.window;
  w.topmost = false; w.visible = false; w.focused = false; w.minimized = true;
  for (const event of ['blur', 'minimize', 'hide']) w.emit(event);
  w.emit('always-on-top-changed', {}, false);
  assert.equal(w.topmost, false); assert.equal(w.minimized, true); assert.equal(w.focused, false);
  assert.deepEqual(h.calls, []);
  const lines = h.log().split('\n').filter(line => line.includes('window-state'));
  assert.equal(lines.length, 4, 'One observation per distinct passive event');
  for (const line of lines) {
    const state = JSON.parse(line.slice(line.indexOf('window-state ') + 'window-state '.length));
    assert.deepEqual(Object.keys(state).sort(), ['focused', 'minimized', 'pinned', 'reason', 'topmost', 'visible']);
    assert.equal(typeof state.reason, 'string');
    for (const key of ['pinned', 'topmost', 'visible', 'minimized', 'focused']) assert.equal(typeof state[key], 'boolean');
    assert.equal(state.pinned, true); assert.equal(state.topmost, false);
  }
  assert.equal(lines.join('\n').includes('private-task-content'), false);
  const before = lines.length;
  w.emit('always-on-top-changed', {}, false);
  assert.equal(h.log().split('\n').filter(line => line.includes('window-state')).length, before, 'Deduplicate identical consecutive observations');
});

test('startup shows without a new explicit raise/focus operation', t => {
  const h = harness(t);
  h.window.emit('ready-to-show');
  assert.equal(h.window.visible, true);
  assert.equal(h.calls.some(c => c[0] === 'moveTop' || c[0] === 'focus'), false);
});

for (const entry of ['trayClick', 'shortcut']) test(entry + ' only reveals, even when the window is already focused', t => {
  const h = harness(t), w = h.window;
  w.visible = true; w.focused = true;
  h.actions[entry]();
  assert.equal(w.visible, true, 'Only the close action hides to tray');
  assert.equal(w.focused, true); assert.equal(w.topmost, true);
  assert.equal(h.calls.some(c => c[0] === 'hide' || c[0] === 'minimize'), false);
});

test('tray menu has no alternative Hide action', t => {
  const h = harness(t);
  assert.equal(h.tray.menu.some(item => item.label === 'Hide'), false);
});

for (const compact of [false, true]) test('native Minimize preserves ' + (compact ? 'compact' : 'full') + ' bounds and intent', t => {
  const h = harness(t), w = h.window, fullHeight = w.getBounds().height;
  if (compact) h.handlers.get('win:set-mini')(h.sender, true);
  const before = w.getBounds(); w.visible = true; w.focused = true; h.calls.length = 0;
  const minimize = h.handlers.get('win:minimize');
  assert.equal(typeof minimize, 'function', 'Explicit Minimize IPC must be registered');
  minimize(h.sender);
  assert.equal(w.minimized, true); assert.equal(w.visible, true); assert.equal(w.topmost, true);
  assert.deepEqual(w.getBounds(), before);
  assert.deepEqual(h.calls, [['minimize']], 'Minimize does not hide or resize');
  h.actions.secondInstance();
  assert.equal(w.minimized, false); assert.deepEqual(w.getBounds(), before);
  if (compact) {
    assert.equal(before.height, 146, 'Compact window fits header, composer and disclosure');
    h.handlers.get('win:set-mini')(h.sender, false);
    assert.equal(w.getBounds().height, fullHeight);
  }
});

for (const bad of ['sender', 'senderFrame']) test('Minimize rejects a foreign ' + bad + ' with no native effects', t => {
  const h = harness(t), minimize = h.handlers.get('win:minimize');
  assert.equal(typeof minimize, 'function', 'Explicit Minimize IPC must be registered');
  assert.throws(() => minimize({ ...h.sender, [bad]: {} }), /Invalid minimize sender/);
  assert.deepEqual(h.calls, []); assert.equal(h.window.minimized, false);
});

test('Minimize ignores a destroyed window before native access', t => {
  const h = harness(t), minimize = h.handlers.get('win:minimize');
  assert.equal(typeof minimize, 'function', 'Explicit Minimize IPC must be registered');
  h.window.destroyed = true;
  assert.doesNotThrow(() => minimize(h.sender));
  assert.deepEqual(h.calls, []);
});

for (const entry of ['trayShow', 'trayClick', 'shortcut', 'secondInstance', 'reset']) {
  test(entry + ' ignores a destroyed window before using native getters', t => {
    const h = harness(t); h.window.destroyed = true;
    assert.doesNotThrow(h.actions[entry]);
    assert.deepEqual(h.calls, []);
  });
}
