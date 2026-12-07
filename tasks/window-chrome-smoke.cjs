// Real UI pixels and geometry; no installed profile or OS startup changes.
const { app, globalShortcut } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

if (process.argv.slice(2).length) {
  console.error('window-chrome-smoke accepts no arguments');
  app.exit(1);
}
const runtime = path.join(__dirname, '.runtime');
fs.mkdirSync(runtime, { recursive: true });
const root = fs.mkdtempSync(path.join(runtime, 'window-chrome-profile-'));
const profile = path.join(root, 'Taskofon');
const evidence = fs.mkdtempSync(path.join(runtime, 'window-chrome-evidence-'));
fs.mkdirSync(profile);
fs.mkdirSync(evidence, { recursive: true });
app.setPath('appData', root);
app.setPath('userData', profile);
app.getLoginItemSettings = () => ({ openAtLogin: false });
app.setLoginItemSettings = () => { throw Error('OS startup writes forbidden'); };
globalShortcut.register = () => false;
const seed = {
  version: 2, activeCat: 'chrome',
  categories: [{ id: 'chrome', name: 'Window chrome fixture', icon: '🧪' }],
  tasks: [{ id: 'chrome-fixture', catId: 'chrome', title: 'Window outline fixture',
    done: false, status: 'todo', date: '', time: '', priority: 'none',
    desc: 'Synthetic data only', tags: [], subtasks: [], comments: [],
    commentDraft: null, commentEditDraft: null, createdAt: 1700000000000 }],
};
fs.writeFileSync(path.join(profile, 'window.json'), JSON.stringify({
  v2: true, autoStartInit: true, autoStart: false, pinned: false,
}));
fs.writeFileSync(path.join(profile, 'tasknest.json'), JSON.stringify(seed));
const errors = [], results = [], failures = [];
let win, finished = false, lastShape = [];
const deadline = setTimeout(() => finish(Error('Bounded window chrome smoke timeout')), 30000);

function finish(error) {
  if (finished) return;
  finished = true;
  clearTimeout(deadline);
  if (error) failures.push(error.stack || String(error));
  const expected = ['list', 'detail', 'mini'];
  if (JSON.stringify(results.map(r => r.name)) !== JSON.stringify(expected)) {
    failures.push('Missing or unexpected state results');
  }
  failures.push(...errors);
  const report = { status: failures.length ? 'FAIL' : 'PASS', platform: process.platform,
    electronVersion: process.versions.electron, evidenceDirectory: evidence, results, failures };
  fs.writeFileSync(path.join(evidence, 'results.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
  app.isQuitting = true;
  // Close the live renderer before requesting a nonzero process exit.
  if (failures.length) app.once('will-quit', () => app.exit(1));
  app.quit();
}

app.on('browser-window-created', (_event, w) => {
  win = w;
  const nativeShape = w.setShape;
  w.setShape = function (rects) {
    const result = nativeShape.call(this, rects);
    lastShape = structuredClone(rects);
    return result;
  };
  w.webContents.on('preload-error', (_e, _p, error) => errors.push(String(error)));
  w.webContents.on('render-process-gone', (_e, detail) => finish(Error(detail.reason)));
  w.webContents.on('console-message', detail => {
    if (detail.level === 'error') errors.push(detail.message);
  });
  w.webContents.once('did-finish-load', async () => {
    const js = code => w.webContents.executeJavaScript(code);
    const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
    async function until(fn, label) {
      for (let i = 0; i < 120; i++) {
        if (await fn()) return;
        await delay(25);
      }
      assert.fail(label);
    }
    async function click(selector) {
      const p = await js(`(() => {
        const e = document.querySelector(${JSON.stringify(selector)});
        if (!e) return null;
        const r = e.getBoundingClientRect();
        const x = Math.round(r.x + r.width / 2), y = Math.round(r.y + r.height / 2);
        const hit = document.elementFromPoint(x, y);
        return { x, y, hit: !!hit && (hit === e || e.contains(hit)),
          within: x >= 0 && y >= 0 && x < innerWidth && y < innerHeight };
      })()`);
      assert.ok(p?.hit && p.within, 'Visible control ' + selector);
      w.webContents.sendInputEvent({ type: 'mouseMove', x: p.x, y: p.y });
      for (const type of ['mouseDown', 'mouseUp']) {
        w.webContents.sendInputEvent({ type, x: p.x, y: p.y, button: 'left', clickCount: 1 });
      }
    }
    async function capture(name) {
      // The CSS endpoint can precede its real main-process mask/compositor frame.
      await until(async () => {
        const p = await js(`(() => {
          const c = document.querySelector('#card'), r = c.getBoundingClientRect();
          const reveal = parseFloat(getComputedStyle(c).getPropertyValue('--detail-reveal')) || 0;
          return { x: r.x + Math.max(0, c.offsetWidth - 380) * (1 - reveal) + 2,
            y: r.y + r.height / 2 };
        })()`);
        return lastShape.some(r => p.x >= r.x && p.x < r.x + r.width && p.y >= r.y && p.y < r.y + r.height);
      }, 'Native mask must reach the visible card before capture');
      await js('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
      await delay(60);
      const geometry = await js(`(() => {
        const c = document.querySelector('#card'), r = c.getBoundingClientRect(), s = getComputedStyle(c);
        const reveal = Math.max(0, Math.min(1, parseFloat(s.getPropertyValue('--detail-reveal')) || 0));
        const left = r.x + Math.max(0, c.offsetWidth - 380) * (1 - reveal) * r.width / c.offsetWidth;
        const list = document.querySelector('.list-col').getBoundingClientRect();
        return { viewport: { width: innerWidth, height: innerHeight },
          card: { x: r.x, y: r.y, width: r.width, height: r.height, right: r.right, bottom: r.bottom },
          visibleLeft: left, reveal, radius: s.borderRadius, borderWidth: s.borderTopWidth,
          borderColor: s.borderTopColor, background: s.backgroundColor,
          list: { x: list.x, width: list.width }, title: document.querySelector('.brand')?.textContent?.trim() };
      })()`);
      const image = await w.webContents.capturePage();
      fs.writeFileSync(path.join(evidence, name + '.png'), image.toPNG());
      const size = image.getSize(), bitmap = image.toBitmap();
      const sx = size.width / geometry.viewport.width, sy = size.height / geometry.viewport.height;
      function pixel(x, y) {
        const offset = (Math.floor(y * sy) * size.width + Math.floor(x * sx)) * 4;
        return [bitmap[offset + 2], bitmap[offset + 1], bitmap[offset], bitmap[offset + 3]];
      }
      const c = geometry.card;
      const midX = Math.floor((geometry.visibleLeft + c.right) / 2);
      const midY = Math.floor(c.y + c.height / 2);
      const pixels = {
        left: pixel(Math.round(geometry.visibleLeft), midY),
        right: pixel(Math.round(c.right) - 1, midY),
        top: pixel(midX, Math.round(c.y)),
        bottom: pixel(midX, Math.round(c.bottom) - 1),
      };
      const entry = { name, bounds: w.getBounds(), geometry, pixels, failures: [] };
      results.push(entry);
      function check(fn) {
        try { fn(); } catch (error) {
          entry.failures.push(error.message);
          failures.push(name + ': ' + error.message);
        }
      }
      check(() => assert.equal(geometry.borderColor, 'rgb(209, 206, 199)', 'Accepted warm grey border'));
      check(() => assert.equal(geometry.borderWidth, '1px', 'Keep one-pixel border'));
      check(() => assert.equal(geometry.radius, '18px', 'Keep original corners'));
      check(() => assert.equal(geometry.background, 'rgb(251, 250, 247)', 'Keep original card background'));
      for (const [edge, color] of Object.entries(pixels)) {
        check(() => assert.deepEqual(color, [209, 206, 199, 255], 'Visible ' + edge + ' perimeter pixel'));
      }
      return entry;
    }
    try {
      await until(() => js("document.querySelector('.task[data-id=chrome-fixture] .t-title')?.textContent === 'Window outline fixture'"), 'Exact synthetic fixture');
      assert.equal(app.getPath('userData'), profile);
      w.show(); w.focus();
      await until(() => js("parseFloat(getComputedStyle(document.querySelector('#card')).opacity) >= .999"), 'Startup paint');
      const initial = w.getBounds();
      assert.equal(initial.width, 780);
      const list = await capture('list');
      await click('.task[data-id=chrome-fixture] .t-title');
      await until(() => js("document.body.classList.contains('open') && parseFloat(getComputedStyle(document.querySelector('#card')).getPropertyValue('--detail-reveal')) >= .999"), 'Detail opened');
      const detail = await capture('detail');
      assert.deepEqual(w.getBounds(), initial, 'No native resize for detail');
      assert.deepEqual(detail.geometry.list, list.geometry.list, 'Keep fixed list geometry');
      await click('#dClose');
      await until(() => js("!document.body.classList.contains('expanded') && parseFloat(getComputedStyle(document.querySelector('#card')).getPropertyValue('--detail-reveal')) <= .001"), 'Detail closed');
      await click('#btnMini');
      await until(() => w.getBounds().height === 146, 'Compact composer height');
      const mini = await capture('mini');
      assert.equal(mini.geometry.card.height, 146 - 20, 'Compact card within native gutters');
      assert.equal(mini.bounds.width, initial.width, 'Keep mini width');
      assert.deepEqual(JSON.parse(fs.readFileSync(path.join(profile, 'tasknest.json'), 'utf8')), seed, 'Full fixture unchanged');
      finish();
    } catch (error) { finish(error); }
  });
});
require(path.join(__dirname, '..', 'main.js'));
