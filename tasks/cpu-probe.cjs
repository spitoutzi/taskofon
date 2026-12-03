// A/B/A CPU experiment in a real Electron instance. No production CSS edits.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const runtime = path.join(__dirname, '.runtime');
fs.mkdirSync(runtime, { recursive: true });
const appData = fs.mkdtempSync(path.join(runtime, 'cpu-'));
const profile = path.join(appData, 'Task Nest ZI');
fs.mkdirSync(profile);
app.setPath('appData', appData);
app.setPath('userData', profile);
fs.writeFileSync(path.join(profile, 'window.json'), JSON.stringify({ v2: true, autoStartInit: true, autoStart: false, pinned: true }));
const categories = [{ id: 'c0', name: 'CPU experiment', icon: '📝' }];
const tasks = Array.from({ length: 6 }, (_, i) => ({ id: 't' + i, catId: 'c0', title: 'Synthetic task ' + i,
  status: i < 3 ? 'done' : 'todo', done: i < 3, date: '', time: '', desc: '', priority: 'none',
  tags: [], subtasks: [], notes: '', createdAt: 1700000000000 + i }));
fs.writeFileSync(path.join(profile, 'tasknest.json'), JSON.stringify({ version: 1, activeCat: 'c0', categories, tasks }));
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const results = [];
const logicalCPUs = os.cpus().length;
let finished = false;
const deadline = setTimeout(() => finish(new Error('CPU experiment exceeded 150 seconds')), 150000);
function finish(error) {
  if (finished) return;
  finished = true;
  clearTimeout(deadline);
  const report = { status: error ? 'FAIL' : 'PASS', platform: process.platform, electron: process.versions.electron,
    logicalCPUs, secondsPerPhase: 8, method: 'Sum cumulative process CPU seconds, divided by elapsed wall seconds and logical CPU count',
    results, error: error?.stack };
  fs.writeFileSync(path.join(runtime, 'cpu-probe-results.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  app.exit(error ? 1 : 0);
}
function snapshot() {
  return new Map(app.getAppMetrics().map((m) => {
    assert.equal(typeof m.cpu.cumulativeCPUUsage, 'number', 'Cumulative CPU time must be available');
    return [m.pid, { type: m.type, cpu: m.cpu.cumulativeCPUUsage }];
  }));
}
async function measure(label, win, pause) {
  const infiniteAnimations = await win.webContents.executeJavaScript(`(() => {
    const animations = document.getAnimations().filter(a => a.effect.getTiming().iterations === Infinity);
    animations.forEach(a => a.${pause ? 'pause' : 'play'}()); return animations.length;
  })()`);
  await delay(2000);
  let previous = snapshot();
  const started = process.hrtime.bigint();
  let cpuSeconds = 0;
  const byType = {};
  for (let i = 0; i < 8; i++) {
    await delay(1000);
    const current = snapshot();
    assert.deepEqual([...current.keys()].sort(), [...previous.keys()].sort(), 'Process churn invalidates this CPU sample');
    for (const [pid, m] of current) {
      const delta = m.cpu - previous.get(pid).cpu;
      assert.ok(delta >= 0, 'CPU counters must be monotonic');
      cpuSeconds += delta;
      byType[m.type] = (byType[m.type] || 0) + delta;
    }
    previous = current;
  }
  const wallSeconds = Number(process.hrtime.bigint() - started) / 1e9;
  results.push({ label, infiniteAnimations, cpuSeconds, wallSeconds,
    totalCPUPercent: 100 * cpuSeconds / wallSeconds / logicalCPUs, byType });
}
app.on('browser-window-created', (_event, win) => {
  win.webContents.once('did-finish-load', async () => {
    try {
      await delay(3000);
      const view = await win.webContents.executeJavaScript(`({
        tasks: document.querySelectorAll('#tasks .task').length,
        progress: document.querySelector('#progressPct').textContent.trim()
      })`);
      assert.equal(view.tasks, 3, 'Three active tasks; completed tasks are collapsed by default');
      assert.equal(view.progress, '50%', 'Fixture must exercise the animated progress bar');
      const infinite = await win.webContents.executeJavaScript('document.getAnimations().filter(a => a.effect.getTiming().iterations === Infinity).length');
      if (infinite) {
        await measure('list-animated-A1', win, false);
        await measure('list-static-B', win, true);
        await measure('list-animated-A2', win, false);
        await win.webContents.executeJavaScript('document.querySelector("#btnMini").click()');
        await measure('mini-animated', win, false);
        await measure('mini-static', win, true);
        win.hide();
        await measure('hidden-animated', win, false);
        await measure('hidden-static', win, true);
      } else {
        await measure('list-default-static', win, true);
        await win.webContents.executeJavaScript('document.querySelector("#btnMini").click()');
        await measure('mini-default-static', win, true);
        win.hide();
        await measure('hidden-default-static', win, true);
      }
      finish();
    } catch (error) { finish(error); }
  });
});
require(path.join(__dirname, '..', 'main.js'));
