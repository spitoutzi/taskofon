const { app, BrowserWindow, ipcMain, Tray, Menu, nativeImage, screen, globalShortcut, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { randomUUID } = require('node:crypto');
const { migrateData, validateData } = require('./src/comments-data.cjs');
const { windowShape } = require('./src/window-shape.cjs');

// Keep the personal fork separate from the upstream app before any I/O.
const APP_NAME = 'Taskofon';
// Use only the Taskofon profile; never probe or import the legacy profile.
const PROFILE_NAME = 'Taskofon';
const APP_ID = 'com.spitoutzi.tasknestzi';
app.setName(APP_NAME);
const profileDir = path.join(app.getPath('appData'), PROFILE_NAME);
fs.mkdirSync(profileDir, { recursive: true });
app.setPath('userData', profileDir);

const COLLAPSED_W = 400;   // list only (includes 10px shadow gutter each side)
const EXPANDED_W = 780;    // list + detail
const MINI_H = 146;        // header, quick composer and disclosure strip
const MARGIN = 16;

let win = null;
let tray = null;
let mini = false;
let fullHeight = 680;

// ---------- persistence ----------
const userFile = (name) => path.join(app.getPath('userData'), name);
const DATA = 'tasknest.json';
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function log(...args) {
  const line = `[${new Date().toISOString()}] ${args.join(' ')}\n`;
  try {
    const f = userFile('nest.log');
    if (fs.existsSync(f) && fs.statSync(f).size > 256 * 1024) fs.renameSync(f, f + '.old');
    fs.appendFileSync(f, line);
  } catch { /* logging must never break the app */ }
}

// Retry file operations: right after Windows sign-in, antivirus / indexing can briefly lock files.
function retry(fn, label, tries = 8) {
  for (let i = 1; ; i++) {
    try { return fn(); } catch (err) {
      if (i >= tries) { log(label, 'FAILED:', err.code || '', err.message); throw err; }
      sleep(120 * i);
    }
  }
}

function readJSON(name, fallback) {
  try { return JSON.parse(fs.readFileSync(userFile(name), 'utf8')); } catch { return fallback; }
}

function writeFileSafe(file, text) {
  retry(() => fs.writeFileSync(file + '.tmp', text), 'write tmp ' + path.basename(file));
  try {
    retry(() => fs.renameSync(file + '.tmp', file), 'rename ' + path.basename(file), 5);
  } catch {
    // rename blocked (file locked): fall back to writing in place
    retry(() => fs.writeFileSync(file, text), 'direct write ' + path.basename(file));
    try { fs.unlinkSync(file + '.tmp'); } catch {}
  }
}
function writeJSON(name, data) {
  writeFileSafe(userFile(name), JSON.stringify(data, null, 2));
}

// Task data never uses the generic preferences writer's in-place fallback.
let dataWritable = false;
let lastData = null;
function writeTaskData(text) {
  const file = userFile(DATA);
  const temporary = file + '.tmp';
  try {
    retry(() => fs.writeFileSync(temporary, text), 'write task tmp');
    retry(() => fs.renameSync(temporary, file), 'rename task data', 5);
  } catch (err) {
    // A rejected publication must not become a recovery candidate on restart.
    try {
      if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
    } catch (cleanupError) {
      dataWritable = false;
      log('task tmp cleanup failed; writes disabled:', cleanupError.message);
    }
    throw err;
  }
}

function preserveSource(bytes, kind) {
  const archive = userFile(DATA + '.' + kind + '-' + Date.now() + '-' + randomUUID() + '.json');
  // Exact source bytes, exclusive creation, never part of backup rotation.
  fs.writeFileSync(archive, bytes, { flag: 'wx' });
}

// Invalid JSON/read failures retain recovery; valid but unsupported or invalid
// primary schemas are authoritative errors, never silently replaced by backup.
function loadData() {
  dataWritable = false;
  lastData = null;
  const file = userFile(DATA);
  const candidates = [file, file + '.tmp', userFile('tasknest.bak.json')];
  if (!candidates.some(f => fs.existsSync(f))) {
    dataWritable = true;
    log('load: no data yet (first run)');
    return { status: 'empty' };
  }
  for (const candidate of candidates) {
    if (!fs.existsSync(candidate)) continue;
    let source;
    let parsed;
    try {
      source = retry(() => fs.readFileSync(candidate), 'read ' + path.basename(candidate), 6);
      parsed = JSON.parse(source.toString('utf8'));
    } catch (err) {
      log('load: unreadable candidate', path.basename(candidate), err.message);
      continue;
    }
    let result;
    try {
      result = migrateData(parsed);
    } catch (err) {
      log('load: invalid schema', path.basename(candidate), err.message);
      if (candidate === file) return { status: 'error' };
      continue;
    }
    try {
      const recovering = candidate !== file;
      if (recovering && fs.existsSync(file)) {
        // Archive corrupt primary before any recovery or migration write.
        preserveSource(retry(() => fs.readFileSync(file), 'preserve unreadable primary', 3), 'corrupt');
      }
      if (result.migrated) preserveSource(source, 'pre-comments');
      const text = JSON.stringify(result.data, null, 2);
      if (recovering || result.migrated) writeTaskData(text);
      lastData = JSON.parse(text);
      dataWritable = true;
      backupOnce(result.data);
      if (recovering) log('load: recovered from', path.basename(candidate));
      return { status: 'ok', data: result.data };
    } catch (err) {
      log('load: preservation/publication failed; writes disabled:', err.message);
      return { status: 'error' };
    }
  }
  log('load: data file exists but could not be read');
  return { status: 'error' };
}

// One rolling backup per app start, plus one per day kept for a week.
let backedUp = false;
function backupOnce(data) {
  if (backedUp) return;
  backedUp = true;
  try {
    const text = JSON.stringify(data, null, 2);
    writeFileSafe(userFile('tasknest.bak.json'), text);
    const dir = userFile('backups');
    fs.mkdirSync(dir, { recursive: true });
    const day = new Date().toISOString().slice(0, 10);
    fs.writeFileSync(path.join(dir, `tasknest-${day}.json`), text);
    fs.readdirSync(dir).filter((n) => n.startsWith('tasknest-')).sort().slice(0, -7)
      .forEach((n) => fs.unlinkSync(path.join(dir, n)));
  } catch (err) { log('backup failed:', err.message); }
}

function saveData(data) {
  if (!dataWritable) { log('save: disabled until a successful load'); return false; }
  try {
    validateData(data);
    const text = JSON.stringify(data, null, 2);
    // Snapshot before I/O, but only publish it as lastData AFTER atomic success.
    const saved = JSON.parse(text);
    validateData(saved);
    writeTaskData(text);
    lastData = saved;
    return true;
  } catch (err) {
    log('save: rejected or failed:', err.message);
    return false;
  }
}

let prefs = readJSON('window.json', {});
// v2: widgets sit behind other apps by default (the pin opts back into always-on-top)
const savePrefs = () => writeJSON('window.json', prefs);
if (!prefs.v2) { prefs.pinned = false; prefs.v2 = true; app.whenReady().then(savePrefs); }

// ---------- auto start ----------
function loginOpts() {
  // In dev (npm start) Windows must launch electron.exe with this folder as the argument.
  return app.isPackaged ? { name: APP_ID } : { name: APP_ID, path: process.execPath, args: [path.resolve(__dirname)] };
}
function getAutoStart() {
  return app.getLoginItemSettings(loginOpts()).openAtLogin;
}
function setAutoStart(on) {
  app.setLoginItemSettings({ ...loginOpts(), openAtLogin: on });
  prefs.autoStart = on;
  prefs.autoStartExe = process.execPath;
  savePrefs();
  buildTrayMenu();
}

// ---------- supplied application icon ----------
function appIcon(size) {
  const img = nativeImage.createFromPath(path.join(__dirname, 'build', 'Taskofon.png'));
  if (img.isEmpty()) throw new Error('Taskofon icon is missing or unreadable');
  return img.resize({ width: size, height: size, quality: 'best' });
}

// ---------- window ----------
function workAreaFor(bounds) {
  return screen.getDisplayMatching(bounds).workArea;
}

// Record only our own state flags, never task text or other windows' titles.
let lastWindowState = '';
function traceWindowState(reason) {
  if (!win || win.isDestroyed()) return;
  const state = JSON.stringify({ reason, pinned: !!prefs.pinned,
    topmost: win.isAlwaysOnTop(), visible: win.isVisible(),
    minimized: win.isMinimized(), focused: win.isFocused() });
  if (state === lastWindowState) return;
  lastWindowState = state;
  log('window-state', state);
}

function reconcilePinned(reason) {
  if (!win || win.isDestroyed()) return;
  const requested = !!prefs.pinned;
  const actual = win.isAlwaysOnTop();
  if (actual !== requested) {
    log('window-pin-repair', JSON.stringify({ reason, requested, actual }));
    win.setAlwaysOnTop(requested);
  }
  traceWindowState(reason);
}

function showWindow(reason, activate = true) {
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  win.show();
  reconcilePinned(reason);
  // Only an explicit user request raises/focuses; startup adds neither.
  if (activate) { win.moveTop(); win.focus(); }
  traceWindowState(reason);
}

function createWindow() {
  const wa = screen.getPrimaryDisplay().workArea;
  fullHeight = Math.min(860, wa.height - MARGIN * 2);

  let x = wa.x + wa.width - COLLAPSED_W - MARGIN + 10;
  let y = wa.y + MARGIN;
  if (prefs.bounds) {
    // only restore if still on a connected screen
    const onScreen = screen.getAllDisplays().some((d) => {
      const a = d.workArea;
      return prefs.bounds.x >= a.x - 50 && prefs.bounds.x < a.x + a.width - 50 &&
             prefs.bounds.y >= a.y - 50 && prefs.bounds.y < a.y + a.height - 50;
    });
    if (onScreen) ({ x, y } = prefs.bounds);
    const a = screen.getDisplayMatching({ x, y, width: COLLAPSED_W, height: fullHeight }).workArea;
    y = Math.max(a.y, Math.min(y, a.y + a.height - fullHeight));
  }

  win = new BrowserWindow({
    x: x - (EXPANDED_W - COLLAPSED_W), y,
    width: EXPANDED_W,
    height: fullHeight,
    frame: false,
    transparent: true,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: false,
    hasShadow: false,
    alwaysOnTop: !!prefs.pinned,
    show: false,
    icon: appIcon(256),
    title: APP_NAME,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  // Exclude the reserved left surface even before the first renderer frame.
  if (process.platform === 'win32' || process.platform === 'linux') {
    win.setShape(windowShape([{ x: EXPANDED_W - COLLAPSED_W + 10, y: 10, width: COLLAPSED_W - 20, height: fullHeight - 20, radius: 18 }], win.getContentBounds()));
  }
  win.loadFile(path.join(__dirname, 'src', 'index.html'));
  win.once('ready-to-show', () => showWindow('startup', false));

  // Shell restore/focus can happen without the tray or shortcut reveal path.
  // Never fight blur, minimization, Show Desktop, or topmost-change events.
  for (const event of ['show', 'restore', 'focus']) {
    win.on(event, () => reconcilePinned(event));
  }
  for (const event of ['blur', 'hide', 'minimize', 'always-on-top-changed']) {
    win.on(event, () => traceWindowState(event));
  }

  // If the bridge to the main process failed to load, reload instead of running without saving.
  let reloads = 0;
  win.webContents.on('preload-error', (_e, p, err) => log('preload error:', p, err && err.message));
  win.webContents.on('render-process-gone', (_e, d) => { log('renderer gone:', d.reason); if (!app.isQuitting) win.reload(); });
  win.webContents.on('did-finish-load', async () => {
    const ok = await win.webContents.executeJavaScript('!!window.nest').catch(() => false);
    if (!ok) {
      log('bridge missing after load, reload #' + (reloads + 1));
      if (reloads++ < 5) setTimeout(() => win.reload(), 400 * reloads);
    }
  });
  win.on('session-end', () => { log('windows session ending'); if (lastData) saveData(lastData); });

  win.on('moved', () => {
    const b = win.getBounds();
    // always remember the position of the *collapsed* window
    const cx = b.x + (EXPANDED_W - COLLAPSED_W);
    prefs.bounds = { x: cx, y: b.y };
    savePrefs();
  });

  win.on('close', (e) => {
    if (!app.isQuitting) { e.preventDefault(); win.hide(); }
  });
}

function setBounds(b) {
  // Programmatic bounds work for a non-resizable window on both targets.
  // Toggling resizable changes native frame styles and can flash the surface.
  win.setBounds(b);
}

// ---------- tray ----------
function buildTrayMenu() {
  if (!tray) return;
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: `Show ${APP_NAME}`, click: () => showWindow('tray-show') },

    { type: 'separator' },
    { label: 'Start with Windows', type: 'checkbox', checked: getAutoStart(), click: (m) => setAutoStart(m.checked) },
    { label: 'Always on top', type: 'checkbox', checked: !!prefs.pinned, click: (m) => setPinned(m.checked) },
    { label: 'Reset position', click: resetPosition },
    { type: 'separator' },
    { label: 'Quit', click: () => { app.isQuitting = true; app.quit(); } },
  ]));
}

function setPinned(on) {
  prefs.pinned = on;
  savePrefs();
  win.setAlwaysOnTop(on);
  win.webContents.send('pinned-changed', on);
  buildTrayMenu();
}

function resetPosition() {
  if (!win || win.isDestroyed()) return;
  const wa = screen.getPrimaryDisplay().workArea;
  const w = win.getBounds().width;
  setBounds({ x: wa.x + wa.width - w - MARGIN + 10, y: wa.y + MARGIN, width: w, height: win.getBounds().height });
  win.emit('moved');
  showWindow('reset-position');
}

// ---------- IPC ----------
ipcMain.handle('data:load', () => loadData());
ipcMain.handle('data:save-confirmed', (_e, data) => saveData(data));
ipcMain.on('data:save', (_e, data) => saveData(data));
ipcMain.on('data:save-sync', (e, data) => { e.returnValue = saveData(data); });
ipcMain.on('app:open-data', () => shell.openPath(app.getPath('userData')));

ipcMain.handle('win:expand-side', () => 'left');

ipcMain.handle('win:set-expanded', () => {
  // The left-hand surface exists from construction. Only renderer clipping moves.
  return 'left';
});

let lastShape = '';
ipcMain.handle('win:set-surface', (event, regions) => {
  if (!win || win.isDestroyed() || event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame) throw new Error('Invalid surface sender');
  if (process.platform !== 'win32' && process.platform !== 'linux') return false;
  const shape = windowShape(regions, win.getContentBounds(), win.webContents.getZoomFactor());
  const key = JSON.stringify(shape);
  if (key !== lastShape) { win.setShape(shape); lastShape = key; }
  return true;
});

ipcMain.handle('win:set-mini', (_e, on) => {
  mini = on;
  const b = win.getBounds();
  let y = b.y;
  if (!on) {
    // growing back to full height: keep it on screen
    const wa = workAreaFor(b);
    y = Math.max(wa.y, Math.min(y, wa.y + wa.height - fullHeight));
  }
  setBounds({ x: b.x, y, width: b.width, height: on ? MINI_H : fullHeight });
  return mini;
});

ipcMain.handle('win:minimize', (event) => {
  if (!win || win.isDestroyed()) return false;
  if (event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame) throw new Error('Invalid minimize sender');
  win.minimize();
  return true;
});
ipcMain.on('win:hide', () => win.hide());
ipcMain.handle('win:toggle-pin', () => { setPinned(!prefs.pinned); return prefs.pinned; });
ipcMain.handle('win:get-pin', () => !!prefs.pinned);
ipcMain.handle('app:get-autostart', () => getAutoStart());
ipcMain.handle('app:set-autostart', (_e, on) => { setAutoStart(on); return getAutoStart(); });
ipcMain.on('app:quit', () => { app.isQuitting = true; app.quit(); });

// ---------- lifecycle ----------
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => showWindow('second-instance'));

  app.whenReady().then(() => {
    app.setAppUserModelId(APP_ID);

    log('start', app.getVersion(), app.isPackaged ? 'installed' : 'dev', process.execPath);

    // Autostart is opt-in; first launch must not change OS startup entries.
    if (!prefs.autoStartInit) {
      prefs.autoStartInit = true;
      prefs.autoStart = false;
      savePrefs();
    } else if (prefs.autoStart === true && prefs.autoStartExe !== process.execPath && app.isPackaged) {
      // moved from the dev copy to the installed app: point start-up at this exe
      setAutoStart(true);
    }

    createWindow();

    tray = new Tray(appIcon(32));
    tray.setToolTip(APP_NAME);
    tray.on('click', () => showWindow('tray-click'));
    buildTrayMenu();

    globalShortcut.register('Alt+Shift+T', () => showWindow('shortcut'));
  });

  app.on('before-quit', () => { app.isQuitting = true; if (lastData) saveData(lastData); });
  app.on('will-quit', () => globalShortcut.unregisterAll());
  app.on('window-all-closed', (e) => e.preventDefault());
}
