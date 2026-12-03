// Real Chromium geometry and DOM-event regressions; no fake DOM.
const { app, globalShortcut } = require('electron');
globalShortcut.register=()=>false; // Synthetic UI checks never claim desktop shortcuts.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const runtime = path.join(__dirname, '.runtime');
fs.mkdirSync(runtime, { recursive: true });
const appData = fs.mkdtempSync(path.join(runtime, 'ui-'));
const profile = path.join(appData, 'Task Nest ZI');
fs.mkdirSync(profile);
app.setPath('appData', appData);
app.setPath('userData', profile);
app.getLoginItemSettings = () => ({ openAtLogin: false });
app.setLoginItemSettings = () => { throw new Error('UI test must not change OS autostart'); };
fs.writeFileSync(path.join(profile, 'window.json'), JSON.stringify({ v2: true, autoStartInit: true, autoStart: false }));
const categories = Array.from({ length: 12 }, (_, i) => ({ id: 'c' + i, name: 'Категория ' + String(i + 1).padStart(2, '0'), icon: '📝' }));
const tasks = categories.slice(1).map((c, i) => ({ id: 't' + c.id, catId: c.id, title: 'Проверка ' + c.name,
  status: 'progress', done: false, date: '', time: '', desc: 'Описание', priority: 'none', tags: [], subtasks: [], notes: '', createdAt: 1700000000000 + i }));
tasks.find(t => t.catId === 'c10').status = 'done';
tasks.find(t => t.catId === 'c10').done = true;
for (let i = 0; i < 3; i++) tasks.push({ ...tasks[0], id: 'stats' + i, catId: 'c9', title: 'Сводка ' + i, status: i < 2 ? 'done' : 'todo', done: i < 2 });
for (let i = 0; i < 24; i++) tasks.push({ ...tasks[0], id: 'long' + i, catId: 'c11', title: 'Длинный список ' + i, status: 'todo' });
const detailTitle = 'Карточка для проверки закрепления параметров и тегов при прокрутке длинного содержимого задачи';
for (const suffix of ['shape', 'tags', 'time', 'checkbox', 'legacy', 'editor']) {
  tasks.push({ ...tasks[0], id: 'detail-' + suffix, catId: 'c11', title: suffix === 'shape' ? detailTitle : 'Проверка карточки ' + suffix,
    status: suffix === 'legacy' ? 'done' : 'todo', done: suffix === 'legacy', date: '2031-02-03', time: '17:30', priority: 'medium',
    tags: ['<b>literal</b>', 'звонки', 'длинная метка для теста', 'ожидание'],
    desc: 'Описание задачи\n'.repeat(12), notes: 'Уточнение задачи\n'.repeat(12),
    subtasks: [{ id:'s1',text:'Первая подзадача',done:false },{id:'s2',text:'Вторая подзадача',done:true}] });
}
for (const suffix of ['priority-none','priority-low','priority-medium','priority-high','inline-date','inline-time','inline-priority','delete','witness','notes','hover','picker','created','completed','subtask']) {
  tasks.push({...tasks.find(t=>t.id==='detail-editor'),id:'polish-'+suffix,title:'Проверка оформления '+suffix,
    status:suffix==='completed'?'done':'todo',done:suffix==='completed',
    createdAt:new Date(2031,1,3,0,0).getTime(),doneAt:suffix==='completed'?new Date(2031,1,3,0,0).getTime():null});
}
for (const suffix of ['catalog','multi','create','keyboard','session','low','witness','switch']) {
  tasks.push({...tasks.find(t=>t.id==='detail-shape'),id:'reuse-'+suffix,title:'Повторное использование тегов '+suffix,
    tags:suffix==='session'?['orphan-x','orphan-back']:[],priority:'none'});
}
for(const [id,catId,done,tags] of [
 ['donor-active','c2',false,['Catalog One','Work','work','<b>tag literal</b>','catalogue legacy name over twenty four characters']],
 ['donor-done','c10',true,['Catalog Two','Catalog One',...Array.from({length:28},(_,i)=>'List option '+String(i).padStart(2,'0'))]]]) {
 tasks.push({...tasks[0],id,catId,done,status:done?'done':'todo',title:'Источник тегов '+id,tags});
}
for(const priority of ['none','low','medium','high'])tasks.push({...tasks[0],id:'position-'+priority,catId:'c11',title:detailTitle,priority,status:'todo',done:false,tags:[],subtasks:[],date:'',time:''});
for (const suffix of ['pills','enter','fold','motion','colors','enter-upper','enter-lower']) tasks.push({...tasks.find(t=>t.id==='detail-shape'),id:'p2-'+suffix,
  title:'Теги '+suffix,tags:suffix==='fold'?Array.from({length:30},(_,i)=>'Assigned '+String(i).padStart(2,'0')):suffix==='motion'||suffix==='enter-upper'?['Work']:suffix==='enter-lower'?['work']:[]});
tasks.push({...tasks.find(t=>t.id==='detail-editor'),id:'visibility-fade',title:'Край строки тегов',tags:['One','Two','Three']});
tasks.push({...tasks.find(t=>t.id==='detail-editor'),id:'visibility-colors',title:'Различимые фоны тегов',tags:['Work','Proposal','Тест2']});
for (const t of tasks) {
  t.comments = t.notes ? [{ id: 'legacy-' + t.id, text: t.notes, createdAt: null, updatedAt: null, source: 'legacy-notes' }] : [];
  t.commentDraft = null; t.commentEditDraft = null; delete t.notes;
}
fs.writeFileSync(path.join(profile, 'tasknest.json'), JSON.stringify({ version: 2, activeCat: 'c11', categories, tasks }));
const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));
const requested = process.argv.find(arg => arg.startsWith('--case='))?.slice(7);
const results = [];
const rendererErrors = [];
let done = false;
const deadline = setTimeout(() => finish(new Error('UI checks timed out')), 105000);
function finish(error) {
  if (done) return;
  done = true;
  clearTimeout(deadline);
  const failed = !!error || results.some(r => r.status === 'FAIL');
  const report = { status: failed ? 'FAIL' : 'PASS', platform: process.platform, results, error: error?.stack };
  fs.writeFileSync(path.join(runtime, 'ui-smoke-results.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  setTimeout(() => app.exit(failed ? 1 : 0), 50);
}
app.on('browser-window-created', (_event, win) => {
  win.webContents.on('console-message', details => { if (details.level === 'error') rendererErrors.push(details.message); });
  win.webContents.on('preload-error', (_event, _path, error) => rendererErrors.push(String(error)));
  win.webContents.once('did-finish-load', async () => {
    const js = code => win.webContents.executeJavaScript(code).catch(error => { throw new Error(error.message + ' | ' + code + ' | renderer: ' + rendererErrors.join('; ')); });
    async function until(predicate, message) {
      for (let i=0;i<75;i++) { if (await predicate()) return; await delay(20); }
      assert.fail(message);
    }
    const collapsed = () => until(async () => win.getBounds().width===780 && await js("innerWidth===780&&!document.body.classList.contains('expanded')&&!document.body.classList.contains('open')"), 'Native and renderer collapse must complete');
    async function openFixture(id) {
      win.show(); win.focus();
      await until(() => win.isFocused(), 'Fixture window must be focused before animated opening');
      await js("document.querySelector('#dClose').click(); document.querySelector('#tabs .tab[data-id=c11]').click()");
      await collapsed();
      await js(`(() => { if (!document.querySelector('.task[data-id="${id}"]')) document.querySelector('#doneToggle')?.click(); document.querySelector('.task[data-id="${id}"]').click(); })()`);
      await until(async () => win.getBounds().width===780 && await js("document.body.classList.contains('open')&&Math.abs(document.querySelector('#detail').getBoundingClientRect().left-document.querySelector('#panes').getBoundingClientRect().left)<=1&&!document.querySelector('#card').getAnimations().some(a=>a.playState==='running')"), 'Fixture detail must finish opening before controls are measured');
      assert.equal(win.getBounds().width, 780);
      assert.equal(await js("document.querySelector('#dTitle').value"), tasks.find(t => t.id === id).title);
    }
    async function chooseStatus(label) {
      await js("document.querySelector('#dStatus').click()");
      await js(`[...document.querySelectorAll('.menu-item')].find(b => b.children[1].textContent.trim()===${JSON.stringify(label)}).click()`);
      await delay(40);
    }
    async function savedTask(id, expected) {
      for (let i=0;i<40;i++) {
        const value = JSON.parse(fs.readFileSync(path.join(profile,'tasknest.json'),'utf8')).tasks.find(t=>t.id===id);
        if (expected(value)) return value;
        await delay(50);
      }
      assert.fail('Expected persisted state not reached: ' + id);
    }
    async function pointer(selector) {
      const p=await js(`(() => {const e=document.querySelector(${JSON.stringify(selector)}); const r=e.getBoundingClientRect();const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2),hit:e.contains(hit),rect:r.toJSON(),hitClass:hit?.className};})()`);
      assert.equal(p.hit,true,'Control must really receive pointer hits: '+selector+' '+JSON.stringify(p));
      win.show(); win.focus();
      win.webContents.sendInputEvent({type:'mouseDown',x:p.x,y:p.y,button:'left',clickCount:1});
      win.webContents.sendInputEvent({type:'mouseUp',x:p.x,y:p.y,button:'left',clickCount:1});
      await delay(100);
    }
    async function tagPicker() {
      // The fallback reaches the old implementation during meaningful pre-change RED.
      const add=await js("!!document.querySelector('#dTagAdd')");
      await pointer(add?'#dTagAdd':'#dTagInput');
      assert.equal(await js("document.querySelector('#dTagInput').getAttribute('aria-expanded')"),'true','Tag input must open real reusable-tag picker');
      assert.ok(await js("!!document.querySelector('#tagOptions[role=listbox]')"));
    }
    async function tagQuery(text) {
      await js(`(() => {const e=document.querySelector('#dTagInput');e.value=${JSON.stringify(text)};e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    }
    async function pickTag(text) {
      const id=await js(`[...document.querySelectorAll('#tagOptions [data-tag]')].find(e=>e.dataset.tag===${JSON.stringify(text)})?.id`);
      assert.ok(id,'Known tag must exist: '+text);
      await js(`document.getElementById(${JSON.stringify(id)}).scrollIntoView({block:'nearest'})`);
      await pointer('#'+id);
    }
    const disk=()=>JSON.parse(fs.readFileSync(path.join(profile,'tasknest.json'),'utf8'));
    async function exactTags(id,expected){
      const saved=await savedTask(id,t=>JSON.stringify(t.tags)===JSON.stringify(expected));assert.deepEqual(saved.tags,expected);
      assert.deepEqual(await js("[...document.querySelectorAll('#dTags .tag')].map(e=>e.firstChild.textContent)"),expected);
      assert.equal(await js(`document.querySelector('.task[data-id="${id}"] .t-tags')?.title||''`),expected.join(' · '));
    }
    async function key(code){const keyCode=({ArrowDown:'Down',ArrowUp:'Up'})[code]||code;win.webContents.sendInputEvent({type:'keyDown',keyCode});if(code==='Enter')win.webContents.sendInputEvent({type:'char',keyCode:'\r'});win.webContents.sendInputEvent({type:'keyUp',keyCode});await delay(60);}
    async function run(name, check) {
      if (requested && !requested.split(',').includes(name)) return;
      try {
        await js('window.__uiErrors = []');
        await check();
        const errors = await js('window.__uiErrors');
        assert.deepEqual(errors, [], 'No renderer errors may be hidden by a UI assertion');
        assert.deepEqual(rendererErrors, [], 'No early renderer/preload errors may be ignored');
        results.push({ name, status: 'PASS' });
      } catch (error) { results.push({ name, status: 'FAIL', error: error.message }); }
      fs.writeFileSync(path.join(runtime, 'ui-' + name + '.png'), (await win.webContents.capturePage()).toPNG());
      if(await js("document.querySelector('#menuLayer').children.length>0"))await key('Escape');
      assert.equal(await js("document.querySelector('#menuLayer').children.length"),0,'Cleanup must follow the real close path');
    }
    try {
      await delay(700);
      assert.equal(await js("document.querySelectorAll('#tabs .tab[data-id]').length"), 12);
      assert.ok(await js("document.querySelector('#tasks').textContent.includes('Проверка Категория 12')"));
      await js(`window.__uiErrors = [];
        window.addEventListener('error', e => window.__uiErrors.push(e.message));
        window.addEventListener('unhandledrejection', e => { window.__uiErrors.push(String(e.reason)); e.preventDefault(); });`);
      await run('menu', async () => {
        await js("document.querySelector('#btnMenu').click()");
        await delay(300);
        const menu = await js(`(() => {
          const m = document.querySelector('#menuLayer .menu'); if (!m) return null;
          const r = m.getBoundingClientRect();
          const item = [...m.querySelectorAll('button')].find(b => b.textContent.includes('Always on top'));
          const b = item.getBoundingClientRect();
          return { positioned: !!m.style.left && !!m.style.top, text: m.textContent,
            fits: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight,
            hit: item.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)) };
        })()`);
        assert.ok(menu?.positioned, 'Settings menu must finish positioning after async autostart lookup');
        assert.ok(menu.text.includes('Open data & backups folder'));
        assert.equal(menu.fits, true, 'Menu must be inside the actual window');
        assert.equal(menu.hit, true, 'A visible menu item must receive pointer hits');
        fs.writeFileSync(path.join(runtime, 'ui-menu-open.png'), (await win.webContents.capturePage()).toPNG());
        const before = win.isAlwaysOnTop();
        await js("[...document.querySelectorAll('.menu-item')].find(b => b.textContent.includes('Always on top')).click()");
        await delay(100);
        assert.equal(win.isAlwaysOnTop(), !before, 'Menu action must reach real window state');
      });
      await run('category-scrollbar', async () => {
        const nav = await js(`(() => {
          const n = document.querySelector('#tabs'); const s = getComputedStyle(n);
          return { overflow: n.scrollWidth > n.clientWidth, width: s.scrollbarWidth, scrollOverflow: s.overflowX,
            display: getComputedStyle(n, '::-webkit-scrollbar').display };
        })()`);
        assert.equal(nav.overflow, true, 'Fixture must actually overflow the category strip');
        assert.ok(['auto', 'scroll'].includes(nav.scrollOverflow), 'Native scrolling must remain enabled');
        assert.ok(nav.width === 'none' || nav.display === 'none', 'Category scrollbar must be invisible');
      });
      await run('category-wheel', async () => {
        const moves = [];
        for (const mode of [0, 1, 2]) {
          moves.push(await js(`(() => {
            const n = document.querySelector('#tabs'); n.scrollLeft = 0;
            const e = new WheelEvent('wheel', { deltaY: 2, deltaMode: ${mode}, bubbles: true, cancelable: true });
            n.dispatchEvent(e); return { moved: n.scrollLeft, prevented: e.defaultPrevented };
          })()`));
        }
        assert.ok(moves[0].moved > 0, 'Vertical mouse wheel must scroll categories horizontally');
        assert.ok(moves[1].moved > moves[0].moved, 'Line deltas must not be interpreted as pixels');
        assert.ok(moves[2].moved > moves[1].moved, 'Page deltas must be larger than line deltas');
        assert.ok(moves.every(m => m.prevented), 'Handled vertical events must not trigger a second default scroll');
        const control = await js(`(() => {
          const n = document.querySelector('#tabs'); n.scrollLeft = 0;
          const e = new WheelEvent('wheel', { deltaY: 80, ctrlKey: true, bubbles: true, cancelable: true });
          n.dispatchEvent(e); return { moved: n.scrollLeft, prevented: e.defaultPrevented };
        })()`);
        assert.deepEqual(control, { moved: 0, prevented: false }, 'Ctrl+wheel must remain untouched');
        const horizontal = await js(`(() => {
          const n = document.querySelector('#tabs'); n.scrollLeft = 0;
          const e = new WheelEvent('wheel', { deltaX: 35, deltaY: 4, bubbles: true, cancelable: true });
          n.dispatchEvent(e); const r = n.getBoundingClientRect();
          return { moved: n.scrollLeft, prevented: e.defaultPrevented, x: r.x + 80, y: r.y + r.height / 2 };
        })()`);
        assert.equal(horizontal.prevented, false, 'A native horizontal/diagonal gesture must not be intercepted');
        assert.equal(horizontal.moved, 0, 'Handler must not add vertical and horizontal deltas');
        win.show(); win.focus();
        await until(() => win.isFocused(), 'Native wheel requires the actual focused window');
        win.webContents.sendInputEvent({ type: 'mouseMove', x: Math.round(horizontal.x), y: Math.round(horizontal.y) });
        win.webContents.sendInputEvent({ type: 'mouseWheel', x: Math.round(horizontal.x), y: Math.round(horizontal.y), deltaX: -80, deltaY: 0 });
        await until(() => js("document.querySelector('#tabs').scrollLeft > 0"), 'Trusted horizontal wheel must really scroll the strip');
        await js("document.querySelector('#tabs .tab[data-id=c11]').click(); document.querySelector('#tabs .tab.active').scrollIntoView({inline:'nearest',block:'nearest'})");
      });
      await run('list-layout', async () => {
        await js("document.querySelector('#dClose').click(); document.querySelector('#tabs .tab[data-id=c11]').click()");
        await delay(500);
        const original = win.getBounds();
        try {
          for (const [expanded, height] of [[false, 620], [false, 360], [true, 360]]) {
            if (expanded) {
              await js("document.querySelector('#tasks .task').click()"); await delay(450);
              assert.equal(win.getBounds().width, 780);
            }
            win.setResizable(true);
            win.setSize(780, height);
            win.setResizable(false);
            await delay(150);
            assert.equal(win.getBounds().height, height, 'Requested native viewport must actually be reached');
            assert.equal(await js('innerHeight'), height, 'Geometry must use the requested client height');
            const layout = await js(`(() => {
              const box = s => { const r = document.querySelector(s).getBoundingClientRect(); return { top:r.top, bottom:r.bottom, left:r.left, right:r.right, height:r.height }; };
              return { tabs:box('#tabs'), form:box('#addForm'), list:box('#tasks'), col:box('.list-col'),
                inputs:document.querySelectorAll('#addInput').length, stale:document.querySelectorAll('#plantCard,#plantArt,#plantText,#greeting,#todayIcon').length,
                title:document.querySelector('#tasks .t-title').textContent, rows:document.querySelectorAll('#tasks .task').length };
            })()`);
            assert.ok(layout.rows > 20); assert.ok(layout.title.length > 0);
            assert.equal(layout.inputs, 1);
            assert.ok(layout.list.bottom <= layout.form.top + 1, 'Quick input must be below the task list');
            assert.ok(layout.list.top >= layout.tabs.bottom && layout.list.top - layout.tabs.bottom <= 16, 'List follows categories without an empty greeting block');
            assert.equal(layout.stale, 0, 'Greeting and motivational DOM must be removed');
            assert.ok(layout.list.height >= 60);
            assert.ok(layout.form.left >= layout.col.left && layout.form.right <= layout.col.right, 'Composer belongs only to the list column');
            assert.ok(layout.form.bottom <= layout.col.bottom && layout.col.bottom - layout.form.bottom <= 20, 'Composer is fully visible at the bottom');
            if (!expanded && height === 620) {
              const wheel = await js(`(() => {const n=document.querySelector('#tasks');n.scrollTop=0;const r=n.getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2),tabs:document.querySelector('#tabs').scrollLeft};})()`);
              win.show(); win.focus(); await delay(50);
              assert.equal(win.isFocused(),true,'Trusted wheel requires a focused test window');
              win.webContents.sendInputEvent({type:'mouseMove',x:wheel.x,y:wheel.y});
              win.webContents.sendInputEvent({type:'mouseWheel',x:wheel.x,y:wheel.y,deltaY:-100,deltaX:0});
              for(let i=0;i<40;i++){if(await js("document.querySelector('#tasks').scrollTop > 0"))break;await delay(25);}
              assert.ok(await js("document.querySelector('#tasks').scrollTop > 0"), 'Wheel over list must still scroll it vertically');
              assert.equal(await js("document.querySelector('#tabs').scrollLeft"),wheel.tabs,'Wheel over list must not move category strip');
            }
            const anchored = await js(`(() => { const n=document.querySelector('#tasks'); n.scrollTop=0; const f=document.querySelector('#addForm').getBoundingClientRect().top; n.scrollTop=n.scrollHeight; return { scroll:n.scrollTop, form:document.querySelector('#addForm').getBoundingClientRect().top-f, last:n.lastElementChild.getBoundingClientRect().bottom, bottom:n.getBoundingClientRect().bottom }; })()`);
            assert.ok(anchored.scroll > 0, 'Fixture must really scroll');
            assert.equal(anchored.form, 0);
            assert.ok(anchored.last <= anchored.bottom + 1, 'Last task remains reachable above the composer');
            for (let i=0;i<40;i++) {
              if (await js("Number(getComputedStyle(document.querySelector('#toast')).opacity) === 0")) break;
              await delay(100);
            }
            fs.writeFileSync(path.join(runtime, `ui-layout-${expanded ? 'expanded' : 'narrow'}-${height}.png`), (await win.webContents.capturePage()).toPNG());
          }
        } finally {
          await js("document.querySelector('#dClose').click()"); await delay(450);
          win.setResizable(true); win.setBounds(original); win.setResizable(false); await delay(100);
        }
      });
      await run('category-counters', async () => {
        const mini = await js("document.querySelector('#miniCount').textContent");
        for (const [id, count] of [['c9','2'], ['c10',''], ['c0','']]) {
          await js(`document.querySelector('#tabs .tab[data-id=${id}]').click()`);
          await delay(350);
          assert.equal(await js(`document.querySelector('#tabs .tab[data-id=${id}] .count').textContent`), count, 'Counter shows active tasks, not a completion percentage');
          assert.equal(await js("document.querySelector('#miniCount').textContent"), mini, 'Global mini counter is independent of category selection');
          if (id === 'c9') {
            const before = await js("document.querySelectorAll('#tasks .task.done').length");
            await js("document.querySelector('.done-toggle button').click()");
            const after = await js("document.querySelectorAll('#tasks .task.done').length");
            assert.notEqual(after, before, 'Completed visibility must actually change');
            assert.equal(await js("document.querySelector('#tabs .tab[data-id=c9] .count').textContent"), '2');
          }
        }
        await js("document.querySelector('#tabs .tab[data-id=c11]').click()");
      });
      await run('quick-add', async () => {
        await js("document.querySelector('#tabs .tab[data-id=c11]').click(); document.querySelector('#dClose').click()");
        await delay(400);
        win.show(); win.focus(); await delay(100);
        const position = await js("(() => {const r=document.querySelector('#addInput').getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)};})()");
        win.webContents.sendInputEvent({type:'mouseDown',...position,button:'left',clickCount:1});
        win.webContents.sendInputEvent({type:'mouseUp',...position,button:'left',clickCount:1});
        await delay(80);
        assert.equal(await js("document.activeElement.id"), 'addInput');
        await win.webContents.insertText('Проверка ввода !high 17:30');
        win.webContents.sendInputEvent({type:'keyDown',keyCode:'Enter'});
        win.webContents.sendInputEvent({type:'char',keyCode:'\r'});
        win.webContents.sendInputEvent({type:'keyUp',keyCode:'Enter'});
        let saved;
        for(let i=0;i<30;i++) { await delay(100); saved=JSON.parse(fs.readFileSync(path.join(profile,'tasknest.json'),'utf8')); if(saved.tasks.some(t=>t.title==='Проверка ввода')) break; }
        const added=saved.tasks.filter(t=>t.title==='Проверка ввода');
        assert.equal(added.length,1);
        assert.ok(await js(`document.querySelector('.task[data-id="${added[0].id}"] .t-meta').textContent.includes('17:30')`),'Quick-add must show its stored time in 24H');
        assert.deepEqual({catId:added[0].catId,time:added[0].time,priority:added[0].priority},{catId:'c11',time:'17:30',priority:'high'});
        assert.equal(await js("document.querySelector('#addInput').value"),'');
        win.webContents.sendInputEvent({type:'keyDown',keyCode:'Enter'});
        win.webContents.sendInputEvent({type:'char',keyCode:'\r'});
        win.webContents.sendInputEvent({type:'keyUp',keyCode:'Enter'});
        await delay(400);
        assert.equal(JSON.parse(fs.readFileSync(path.join(profile,'tasknest.json'),'utf8')).tasks.length,saved.tasks.length,'Empty Enter must not add a duplicate');
      });
      await run('category-resize', async () => {
        await js("document.querySelector('#tasks .task').click()");
        await delay(500);
        assert.equal(win.getBounds().width, 780, 'Details use the preallocated native window');
        await js("document.querySelector('#dClose').click()");
        await delay(500);
        assert.equal(win.getBounds().width, 780);
        const visible = await js(`(() => {
          const n = document.querySelector('#tabs').getBoundingClientRect();
          const t = document.querySelector('#tabs .tab.active').getBoundingClientRect();
          return { name: document.querySelector('#tabs .tab.active .name').textContent,
            contained: t.left >= n.left - 1 && t.right <= n.right + 1 };
        })()`);
        assert.equal(visible.name, 'Категория 12');
        assert.equal(visible.contained, true, 'Active category must stay visible after collapsing details');
      });
      await run('task-menu', async () => {
        await js("document.querySelector('#tasks .task').click()");
        await delay(400);
        await js("document.querySelector('#dMore').click()");
        await delay(250);
        const menu = await js(`(() => {
          const m = document.querySelector('.menu'); const r = m.getBoundingClientRect();
          m.scrollTop = m.scrollHeight;
          const b = [...m.querySelectorAll('button')].find(el => el.textContent.trim().endsWith('Delete'));
          const d = b.getBoundingClientRect();
          return { fits: r.top >= 0 && r.bottom <= innerHeight, deleteVisible: d.top >= r.top && d.bottom <= r.bottom,
            hit: b.contains(document.elementFromPoint(d.x + d.width / 2, d.y + d.height / 2)) };
        })()`);
        assert.equal(menu.fits, true, 'Long task menu must fit the viewport');
        assert.equal(menu.deleteVisible, true, 'Last menu action must be reachable by scrolling');
        assert.equal(menu.hit, true);
        await js("document.querySelector('#menuLayer').innerHTML = ''; document.querySelector('#dClose').click()");
        await delay(400);
      });
      await run('detail-layout', async () => {
        await openFixture('detail-shape');
        assert.equal(await js("document.querySelectorAll('#dProps,#dPropsToggle').length"),0,'Full editor must be removed');
        const original=win.getBounds();
        try {
          for (const height of [620,360]) {
            win.setResizable(true); win.setSize(780,height); win.setResizable(false); await delay(100);
            assert.equal(win.getBounds().height,height); assert.equal(await js('innerHeight'),height); assert.equal(await js('innerWidth'),780);
            for (const expanded of [false,true]) {
              await js(`if(document.querySelector('#dTagExpand').getAttribute('aria-expanded')!==${JSON.stringify(String(expanded))})document.querySelector('#dTagExpand').click()`);
              const layout=await js(`(() => {
                const rect=s=>document.querySelector(s).getBoundingClientRect().toJSON();
                const scroll=document.querySelector('.detail-scroll'); scroll.scrollTop=0;
                const selectors=['#dTitle','#dStatus','#dDateCompact','#dTimeCompact','#dPriorityCompact','#dTags'];
                const before=selectors.map(s=>rect(s).top);scroll.scrollTop=scroll.scrollHeight;
                return {moved:scroll.scrollTop,before,after:selectors.map(s=>rect(s).top),body:rect('.detail-scroll'),summary:rect('.detail-summary'),
                  editorVisible:!!document.querySelector('#dProps'),
                  order:[['.detail-summary','#dDesc'],['#dDesc','#dSubs'],['#dSubs','#dComments'],['#dComments','#dCreated'],['#dCreated','#dCompleted']].every(([a,b])=>!!(document.querySelector(a).compareDocumentPosition(document.querySelector(b))&Node.DOCUMENT_POSITION_FOLLOWING)),
                  last:rect('#dCreated').bottom, nested:document.querySelectorAll('#dStatus button').length,
                  title:rect('#dTitle'),titleScroll:document.querySelector('#dTitle').scrollHeight,viewport:innerHeight,card:rect('.card'),pane:rect('.panes'),detail:rect('#detail'),
                  controls:['#dStatus','#dDateCompact','#dTimeCompact','#dPriorityCompact'].map(s=>{const e=document.querySelector(s),r=rect(s);return{...r,hit:e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))};}),tags:rect('#dTags')};
              })()`);
              fs.writeFileSync(path.join(runtime,`ui-detail-geometry-${height}-${expanded}.json`),JSON.stringify(layout,null,2));
              assert.ok(layout.moved>0); assert.deepEqual(layout.after,layout.before,'Title, compact parameters and tags must stay pinned');
              assert.ok(layout.body.height>=60,'Long title and tags must leave a usable scroll body: '+JSON.stringify(layout));
              assert.ok(layout.summary.bottom<=layout.body.top+1); assert.ok(layout.last<=layout.body.bottom+1);
              for(const c of layout.controls){assert.ok(c.width>0&&c.height>0&&c.left>=layout.summary.left&&c.right<=layout.summary.right);assert.ok(c.top>=layout.summary.top&&c.bottom<=layout.tags.top+1);assert.equal(c.hit,true,'Pinned compact controls must receive pointer hits after scrolling');}
              for(let i=1;i<layout.controls.length;i++)assert.ok(layout.controls[i-1].right<=layout.controls[i].left+1,'Compact controls must not overlap');
              assert.equal(layout.editorVisible,false); assert.equal(layout.order,true); assert.equal(layout.nested,0);
              assert.ok(layout.body.bottom<=height-10+1,'Scroll body must fit inside the viewport');
              assert.equal(await js("document.querySelector('#dTitle').value"),detailTitle,'Title must stay intact');
              if(height===360) {
                assert.ok(layout.title.height<=82.1,'Small viewport must bound title to three lines without shrinking text');
                assert.ok(layout.titleScroll>layout.title.height,'Full long title must remain scrollable');
              }
              if(height===360&&!expanded) {
                await pointer('#dStatus');
                assert.ok(await js("document.querySelector('#menuLayer .menu').textContent.includes('In progress')"));
                await pointer('#menuLayer .menu-item:nth-child(2)');
                assert.ok(await js("document.querySelector('#dStatus').textContent.includes('In progress')"));
                await js("document.querySelector('#dStatus').focus()");
                win.webContents.sendInputEvent({type:'keyDown',keyCode:'Enter'});win.webContents.sendInputEvent({type:'char',keyCode:'\r'});win.webContents.sendInputEvent({type:'keyUp',keyCode:'Enter'});await delay(60);
                assert.ok(await js("!!document.querySelector('#menuLayer .menu')"),'Keyboard Enter must open status menu');
                win.webContents.sendInputEvent({type:'keyDown',keyCode:'Escape'});win.webContents.sendInputEvent({type:'keyUp',keyCode:'Escape'});await delay(60);
                assert.ok(await js("!document.querySelector('#menuLayer .menu')&&document.body.classList.contains('open')"),'Escape closes menu before the card');
              }
              fs.writeFileSync(path.join(runtime,`ui-detail-${height}-${expanded?'expanded':'compact'}.png`),(await win.webContents.capturePage()).toPNG());
            }
          }
          await openFixture('detail-editor');
          await pointer('#dTagExpand');
          await js("document.querySelector('.task[data-id=detail-shape]').click()");
          assert.equal(await js("document.querySelector('#dTagExpand').getAttribute('aria-expanded')"),'false','A→B switch must reset tag disclosure');
        } finally { win.setResizable(true);win.setBounds(original);win.setResizable(false); }
      });
      await run('detail-tags', async () => {
        await openFixture('detail-tags');
        const row=()=>js(`(() => {const e=document.querySelector('.task[data-id=detail-tags] .t-tags'); return e?{text:e.textContent,all:e.title,markup:e.querySelectorAll('b,img').length,more:e.querySelector('.tag-more')?.textContent,color:getComputedStyle(e.querySelector('.chip')).backgroundColor}:null;})()`);
        let current=await row();
        assert.ok(current,'Tags must be visible in the list before opening/closing another task');
        assert.ok(current.text.includes('<b>literal</b>'));assert.equal(current.markup,0);assert.equal(current.more,'+1');
        assert.deepEqual(await js("[...document.querySelectorAll('.task[data-id=detail-tags] .t-tags .chip')].map(e=>e.textContent)"),['<b>literal</b>','звонки','длинная метка для теста']);
        assert.ok(await js("(()=>{const e=document.querySelector('.task[data-id=detail-tags] .t-tags'),r=e.getBoundingClientRect();return [...e.children].every(c=>{const b=c.getBoundingClientRect();return b.width>0&&b.left>=r.left&&b.right<=r.right+1})})()"),'Three chips and +N must actually fit');
        assert.equal(current.color,await js("getComputedStyle(document.querySelector('#dTags .tag')).backgroundColor"));
        await tagPicker();await tagQuery('новая');await pointer('#tagCreate');
        assert.ok((await row()).all.includes('новая'),'New tag must update the list immediately');
        await savedTask('detail-tags',t=>t.tags.includes('новая'));
        await js("document.querySelector('#dTagInput').dispatchEvent(new KeyboardEvent('keydown',{key:'Backspace',bubbles:true,cancelable:true}))");
        assert.ok(!(await row()).all.includes('новая'),'Backspace must update the row immediately');
        await key('Escape');await pointer('#dTags .tag .x');
        assert.ok(!(await row()).all.includes('<b>literal</b>'),'Remove button must update the row immediately');
        const saved=await savedTask('detail-tags',t=>t.tags.length===3);
        assert.deepEqual(saved.tags,['звонки','длинная метка для теста','ожидание']);
      });
      await run('detail-time', async () => {
        await openFixture('detail-time');
        assert.ok(await js("!!document.querySelector('#dCompleted')"),'Completion time must have its own field under Created');
        await js('window.__realNow=Date.now;Date.now=()=>1710000000000;void 0');
        try {
          await chooseStatus('Completed');
          await savedTask('detail-time',t=>t.doneAt===1710000000000);
          assert.equal(await js("document.querySelector('#dCompleted').dateTime"),new Date(1710000000000).toISOString());
          assert.match(await js("document.querySelector('#dCompleted').textContent"),/Completed.*\d.*:\d/);
          await js('Date.now=()=>1710000010000;void 0');await chooseStatus('Completed');
          assert.equal(await js("document.querySelector('#dCompleted').dateTime"),new Date(1710000000000).toISOString());
          await chooseStatus('To do');await savedTask('detail-time',t=>t.doneAt===null);
          assert.equal(await js("document.querySelector('#dCompleted').hidden"),true);
          await js('Date.now=()=>1710000020000;void 0');await chooseStatus('Completed');
          await savedTask('detail-time',t=>t.doneAt===1710000020000);
          assert.equal(await js("document.querySelector('#dCompleted').dateTime"),new Date(1710000020000).toISOString());
        } finally { await js('Date.now=window.__realNow;void 0'); }
      });
      await run('detail-checkbox', async () => {
        await openFixture('detail-checkbox');
        assert.ok(await js("!!document.querySelector('#dCompleted')"),'Checkbox path must also refresh completion time');
        await js('window.__realNow=Date.now;Date.now=()=>1710000030000;document.querySelector(".task[data-id=detail-checkbox]").scrollIntoView({block:"nearest"})');
        try {
          await pointer('.task[data-id=detail-checkbox] .check');
          await savedTask('detail-checkbox',t=>t.doneAt===1710000030000);
          assert.equal(await js("document.querySelector('#dCompleted').dateTime"),new Date(1710000030000).toISOString());
        } finally { await js('Date.now=window.__realNow;void 0'); }
      });
      await run('detail-legacy', async () => {
        await openFixture('detail-legacy');
        const time=await js("(() => {const e=document.querySelector('#dCompleted');return e?{hidden:e.hidden,date:e.dateTime,text:e.textContent}:null;})()");
        assert.ok(time,'Legacy completed tasks must explain missing completion time');
        assert.equal(time.hidden,false);assert.equal(time.date,'');assert.ok(time.text.includes('unavailable'));
      });
      await run('detail-editor', async () => {
        await openFixture('detail-editor');
        assert.equal(await js("document.querySelectorAll('#dProps,#dPropsToggle').length"),0);
        await pointer('#dDateCompact');
        await js("document.querySelector('.cal-quick button:nth-child(2)').click()");
        assert.ok(await js("document.querySelector('#dDueCompact').textContent.includes('Tomorrow')"));
        await pointer('#dTimeCompact');
        await js("[...document.querySelectorAll('.slot')].find(e=>e.dataset.t==='09:00').click()");
        assert.ok(await js("document.querySelector('#dDueCompact').textContent.includes('09:00')"));
        await pointer('#dPriorityCompact');
        await js("[...document.querySelectorAll('.menu-item')].find(e=>e.textContent.trim().endsWith('High')).click()");
        assert.ok(await js("document.querySelector('#dPriorityCompact').textContent.includes('High')"));
        assert.ok(await js("document.querySelector('.task[data-id=detail-editor] .priority-indicator').title.includes('High')"));
        await savedTask('detail-editor',t=>t.priority==='high'&&t.time==='09:00'&&t.date!=='2031-02-03');
        assert.ok(await js("!!(document.querySelector('.task[data-id=detail-editor]').compareDocumentPosition(document.querySelector('.task[data-id=detail-tags]'))&Node.DOCUMENT_POSITION_FOLLOWING)"),'High priority must sort before the independent medium-priority neighbor');
        assert.equal(await js("document.querySelectorAll('#dProps,#dDateBtn').length"),0);
      });
      for (const [level,label,active] of [['none','Не задан',0],['low','Low',1],['medium','Medium',2],['high','High',3]]) {
        await run('priority-'+level,async()=>{
          const id='polish-priority-'+level;await openFixture(id);
          await pointer('#dPriorityCompact');
          // Existing None label is selected only for the pre-implementation run; display must still meet the new contract.
          await js(`[...document.querySelectorAll('.menu-item')].find(e=>[${JSON.stringify(label)},${JSON.stringify(level==='none'?'None':label)}].includes(e.children[1].textContent.trim())).click()`);
          await savedTask(id,t=>t.priority===level);
          const scales=await js(`(()=>{const read=s=>{const e=document.querySelector(s);const b=[...(e?.querySelectorAll('.priority-bar')||[])];return {bars:b.length,active:b.filter(x=>x.classList.contains('active')).length,colors:b.map(x=>getComputedStyle(x).backgroundColor)};};return{row:read('.task[data-id="${id}"] .priority-scale'),card:read('#dPriorityCompact .priority-scale')};})()`);
          for(const [surface,s] of Object.entries(scales)){assert.equal(s.bars,3,surface+' needs three visible steps');assert.equal(s.active,active,surface+' has exact active count');assert.ok(s.colors.every(c=>c!=='rgba(0, 0, 0, 0)'));if(active>0&&active<3)assert.notEqual(s.colors[active-1],s.colors[active]);if(active===0)assert.equal(new Set(s.colors).size,1);}
          assert.equal(await js("document.querySelector('#dPriorityCompact').textContent.trim()"),label);
          await js(`document.querySelector('.task[data-id="${id}"]').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:200,clientY:200}))`);
          assert.deepEqual(await js("[...document.querySelectorAll('#menuLayer .priority-scale')].map(e=>e.querySelectorAll('.priority-bar.active').length)"),[3,2,1,0]);
        });
      }
      await run('list-remove-button',async()=>{
        await openFixture('polish-delete');
        assert.equal(await js("document.querySelectorAll('#tasks .task .t-del').length"),0,'Main-list remove control must be absent, not merely hidden');
        assert.equal(await js("document.querySelectorAll('#dSubs .t-del').length"),2,'Subtask removal is preserved');
      });
      await run('list-notes-icon',async()=>{
        await openFixture('polish-notes');
        const icons=await js("[...document.querySelectorAll('.task[data-id=polish-notes] .t-meta svg path')].map(p=>p.getAttribute('d'))");
        assert.ok(!icons.some(d=>d.includes('M6 3h9l4 4v14H6z')),'Old note icon must disappear even with populated description/notes');
        assert.ok(await js("document.querySelector('.task[data-id=polish-notes] .t-meta').textContent.includes('1/2')"),'Subtask count remains useful');
      });
      await run('list-hover-stability',async()=>{
        await openFixture('polish-hover');await js("document.querySelector('.task[data-id=polish-hover]').scrollIntoView({block:'nearest'})");
        win.show();win.focus();win.webContents.sendInputEvent({type:'mouseMove',x:2,y:2});await delay(250);
        const geometry=()=>js("(()=>{const e=document.querySelector('.task[data-id=polish-hover]');const r=e.getBoundingClientRect();return{color:getComputedStyle(e).backgroundColor,rect:[r.x,r.y,r.width,r.height],children:['.t-title','.status-pill'].map(s=>{const b=e.querySelector(s).getBoundingClientRect();return[b.x,b.y,b.width,b.height]}),point:{x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)},hover:e.matches(':hover')};})()");
        const before=await geometry();assert.equal(before.color,'rgb(234, 241, 252)');
        win.webContents.sendInputEvent({type:'mouseMove',...before.point});await delay(300);const after=await geometry();
        assert.equal(after.hover,true);assert.equal(after.color,before.color);assert.deepEqual(after.children,before.children);assert.deepEqual(after.rect,before.rect);
      });
      await run('context-delete-undo',async()=>{
        const id='polish-delete';await openFixture(id);
        const read=()=>JSON.parse(fs.readFileSync(path.join(profile,'tasknest.json'),'utf8')).tasks;
        await savedTask(id,()=>true);await delay(300);const original=read().find(t=>t.id===id);const witness=read().find(t=>t.id==='polish-witness');
        await js("document.querySelector('.task[data-id=polish-delete]').scrollIntoView({block:'nearest'})");
        const point=await js("(()=>{const r=document.querySelector('.task[data-id=polish-delete]').getBoundingClientRect();return{x:Math.round(r.x+50),y:Math.round(r.y+r.height/2)}})()");
        win.show();win.focus();win.webContents.sendInputEvent({type:'mouseDown',...point,button:'right',clickCount:1});win.webContents.sendInputEvent({type:'mouseUp',...point,button:'right',clickCount:1});await delay(100);
        await js("const b=[...document.querySelectorAll('.menu-item')].find(b=>b.children[1].textContent.trim()==='Delete');b.id='deleteUnderTest';b.scrollIntoView({block:'nearest'})");
        await pointer('#deleteUnderTest');
        for(let i=0;i<30&&read().some(t=>t.id===id);i++)await delay(30);
        assert.equal(read().some(t=>t.id===id),false);await delay(300);assert.equal(await js("!!document.querySelector('.task[data-id=polish-delete]')"),false);assert.deepEqual(read().find(t=>t.id==='polish-witness'),witness);
        assert.equal(await js("document.querySelector('#toast button').textContent.trim()"),'Undo');await pointer('#toast button');
        const restored=await savedTask(id,t=>!!t);assert.deepEqual(restored,original);assert.deepEqual(read().find(t=>t.id==='polish-witness'),witness);
      });
      await run('subtask-remove-preserved',async()=>{
        await openFixture('polish-subtask');await js("document.querySelector('#dSubs .sub .t-del').click()");
        const t=await savedTask('polish-subtask',t=>t.subtasks.length===1);assert.equal(t.subtasks[0].id,'s2');assert.equal(await js("document.querySelector('#dSubCount').textContent"),'1 / 1');
      });
      await run('inline-date',async()=>{
        await openFixture('polish-inline-date');assert.equal(await js("document.querySelector('#dDateCompact')?.tagName"),'BUTTON','Date needs its own real control');await pointer('#dDateCompact');
        assert.ok(await js("!!document.querySelector('#menuLayer .cal')&&!document.querySelector('#menuLayer .tp')"));
        await js("document.querySelector('.cal-quick button:nth-child(2)').click()");const t=await savedTask('polish-inline-date',t=>t.date!=='2031-02-03');assert.equal(t.time,'17:30');
        assert.ok(await js("document.querySelector('#dDueCompact').textContent.includes('Tomorrow')"));assert.equal(await js("!!document.querySelector('#dProps')"),false);
      });
      await run('inline-time',async()=>{
        await openFixture('polish-inline-time');assert.equal(await js("document.querySelector('#dTimeCompact')?.tagName"),'BUTTON','Time needs its own real control');await pointer('#dTimeCompact');
        assert.ok(await js("!!document.querySelector('#menuLayer .tp')&&!document.querySelector('#menuLayer .cal')"));
        await js("document.querySelector('.slot[data-t=\"23:45\"]').click()");const t=await savedTask('polish-inline-time',t=>t.time==='23:45');assert.equal(t.date,'2031-02-03');
        for(const s of ['#dDueCompact','#dTimeCompactLabel','.task[data-id=polish-inline-time] .t-meta'])assert.ok(await js(`document.querySelector(${JSON.stringify(s)}).textContent.includes('23:45')`),s+' shows 24H');
        assert.equal(await js("!!document.querySelector('#dProps')"),false);
      });
      await run('inline-priority',async()=>{
        await openFixture('polish-inline-priority');assert.equal(await js("document.querySelector('#dPriorityCompact').tagName"),'BUTTON','Priority must be editable without disclosure');await pointer('#dPriorityCompact');
        await js("[...document.querySelectorAll('.menu-item')].find(e=>e.children[1].textContent.trim()==='High').click()");await savedTask('polish-inline-priority',t=>t.priority==='high');assert.equal(await js("!!document.querySelector('#dProps')"),false);
      });
      await run('clock-picker-24h',async()=>{
        await openFixture('polish-picker');await pointer('#dTimeCompact');
        assert.deepEqual(await js("[...document.querySelectorAll('.tp .cal-quick [data-t]')].map(b=>b.textContent.trim())"),['09:00','12:00','15:00','18:00']);
        for(const literal of ['00:00','12:00','23:45'])assert.equal(await js(`document.querySelector('.slot[data-t="${literal}"]').textContent.trim()`),literal);
        await js("document.querySelector('.slot[data-t=\"00:00\"]').click()");await savedTask('polish-picker',t=>t.time==='00:00');assert.equal(await js("document.querySelector('#dTimeCompactLabel').textContent"),'00:00');
      });
      for(const field of ['created','completed'])await run('clock-'+field+'-24h',async()=>{
        await js("window.__realLocale=Date.prototype.toLocaleString;Date.prototype.toLocaleString=function(_locale,options){return window.__realLocale.call(this,'en-US',options)};void 0");
        try{await openFixture('polish-'+field);const text=await js(`document.querySelector('${field==='created'?'#dCreated':'#dCompleted'}').textContent`);assert.match(text,/\b00:00\b/);assert.doesNotMatch(text,/AM|PM|24:00/);}
        finally{await js('Date.prototype.toLocaleString=window.__realLocale;void 0');}
      });
      await run('row-priority-position',async()=>{
        await js("document.querySelector('#dClose').click();document.querySelector('#tabs .tab[data-id=c11]').click()");await collapsed();
        assert.equal(win.getBounds().width,780);assert.equal(await js('innerWidth'),780);assert.equal(await js("document.querySelector('.list-col').getBoundingClientRect().width"),378);
        for(const [level,count] of [['none',0],['low',1],['medium',2],['high',3]]){
          const box=await js(`(()=>{const row=document.querySelector('.task[data-id=position-${level}]');row.scrollIntoView({block:'nearest'});const r=e=>e.getBoundingClientRect().toJSON();return{row:r(row),status:r(row.querySelector('.status-pill')),priority:r(row.querySelector('.priority-indicator')),inMeta:!!row.querySelector('.t-meta .priority-indicator'),bars:row.querySelectorAll('.priority-bar').length,active:row.querySelectorAll('.priority-bar.active').length};})()`);
          assert.equal(box.inMeta,false,'Priority belongs under the right-hand status, not in date metadata');
          assert.equal(box.bars,3);assert.equal(box.active,count);assert.ok(box.priority.width>0);assert.ok(box.priority.top>=box.status.bottom);
          assert.ok(Math.abs(box.priority.right-box.status.right)<=1);assert.ok(box.priority.bottom<=box.row.bottom);
        }
        await openFixture('position-none');assert.equal(await js('innerWidth'),780);
        assert.equal(await js("document.querySelector('.task[data-id=position-none] .t-meta').textContent.trim()"),'');
      });
      await run('row-status-delegation',async()=>{
        await js("document.querySelector('#dClose').click();document.querySelector('#tabs .tab[data-id=c11]').click()");await delay(350);
        await js("document.querySelector('.task[data-id=position-medium]').scrollIntoView({block:'nearest'})");
        await pointer('.task[data-id=position-medium] .sdot');
        await js("[...document.querySelectorAll('.menu-item')].find(e=>e.children[1].textContent==='In progress').click()");await savedTask('position-medium',t=>t.status==='progress');
        assert.equal(await js("document.body.classList.contains('open')"),false);
        await openFixture('position-medium');await pointer('#dPriorityCompact');await js("[...document.querySelectorAll('.menu-item')].find(e=>e.children[1].textContent==='High').click()");await savedTask('position-medium',t=>t.priority==='high');
        await js("document.querySelector('#dClose').click()");await delay(350);await js("document.querySelector('.task[data-id=position-medium]').scrollIntoView({block:'nearest'})");
        await pointer('.task[data-id=position-medium] .sdot');await js("[...document.querySelectorAll('.menu-item')].find(e=>e.children[1].textContent==='To do').click()");await savedTask('position-medium',t=>t.status==='todo');
        assert.equal(await js("document.body.classList.contains('open')"),false);
      });
      await run('tag-picker-catalog-search',async()=>{
        await openFixture('reuse-catalog');await tagPicker();
        const labels=()=>js("[...document.querySelectorAll('#tagOptions [data-tag]')].map(e=>e.dataset.tag)");
        const all=await labels();assert.equal(all.length,new Set(all).size);for(const name of ['Catalog One','Catalog Two','Work','work','<b>tag literal</b>','catalogue legacy name over twenty four characters'])assert.ok(all.includes(name),name);
        await pointer('#dTagInput');assert.equal(await js("document.querySelector('#dTagInput').getAttribute('aria-expanded')"),'true','A second click must not close a focused combobox');
        await tagQuery('cAtAlOg ');assert.deepEqual((await labels()).sort(),['Catalog One','Catalog Two','catalogue legacy name over twenty four characters']);await pickTag('Catalog One');await exactTags('reuse-catalog',['Catalog One']);
        await tagQuery('<b>');assert.deepEqual(await labels(),['<b>literal</b>','<b>tag literal</b>']);assert.equal(await js("document.querySelectorAll('#tagOptions b').length"),0);
        await tagQuery('legacy');await pickTag('catalogue legacy name over twenty four characters');await exactTags('reuse-catalog',['Catalog One','catalogue legacy name over twenty four characters']);
      });
      await run('tag-picker-multi-persist',async()=>{
        await openFixture('reuse-multi');const before=disk();const ids=['donor-active','donor-done','reuse-witness'];const expected=ids.map(id=>before.tasks.find(t=>t.id===id));await tagPicker();await tagQuery('Catalog ');
        for(const [name,tags] of [['Catalog One',['Catalog One']],['Catalog Two',['Catalog One','Catalog Two']]]){
          await pickTag(name);await exactTags('reuse-multi',tags);assert.equal(await js("document.querySelector('#dTagInput').getAttribute('aria-expanded')"),'true');
          assert.deepEqual(await js("[...document.querySelectorAll('#tagOptions [aria-selected=true]')].map(e=>e.dataset.tag)"),[]);
          assert.equal(await js(`[...document.querySelectorAll('#tagOptions [data-tag]')].some(e=>${JSON.stringify(tags)}.includes(e.dataset.tag))`),false);
          assert.deepEqual(ids.map(id=>disk().tasks.find(t=>t.id===id)),expected);
        }
        await js('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');await delay(120);fs.writeFileSync(path.join(runtime,'ui-tag-picker.png'),(await win.webContents.capturePage()).toPNG());
      });
      await run('tag-picker-create-boundary',async()=>{
        await openFixture('reuse-create');await tagPicker();await tagQuery(' Mouse fresh ');
        await js("document.querySelector('#dTagInput').dispatchEvent(new KeyboardEvent('keydown',{key:',',bubbles:true,cancelable:true}))");await delay(280);assert.deepEqual(disk().tasks.find(t=>t.id==='reuse-create').tags,[],'Comma must not bypass explicit creation');
        await pointer('#tagCreate');await exactTags('reuse-create',['Mouse fresh']);
        await tagQuery('CATALOG ONE');assert.equal(await js("!!document.querySelector('#tagCreate')"),false,'Global donor case variant must not create a new tag');await pickTag('Catalog One');await exactTags('reuse-create',['Mouse fresh','Catalog One']);
        await tagQuery('abcdefghijklmnopqrstuvwx');assert.equal('abcdefghijklmnopqrstuvwx'.length,24);await pointer('#tagCreate');await exactTags('reuse-create',['Mouse fresh','Catalog One','abcdefghijklmnopqrstuvwx']);
        await tagQuery('abcdefghijklmnopqrstuvwxy');assert.equal(await js("!!document.querySelector('#tagCreate')"),false,'Overlength programmatic value must be rejected, not silently truncated');
        await tagQuery('  ');assert.equal(await js("!!document.querySelector('#tagCreate')"),false);
      });
      await run('tag-picker-keyboard',async()=>{
        await openFixture('reuse-keyboard');await tagPicker();await tagQuery('Catalog ');await js("window.__tagKey=null;document.querySelector('#dTagInput').addEventListener('keydown',e=>{window.__tagKey={key:e.key,code:e.code,active:document.activeElement.id};},{once:true});void 0");await key('ArrowDown');
        assert.equal(await js("document.getElementById(document.querySelector('#dTagInput').getAttribute('aria-activedescendant'))?.dataset.tag"),'Catalog One',JSON.stringify(await js('window.__tagKey')));
        await key('ArrowDown');await key('ArrowUp');await key('Enter');await exactTags('reuse-keyboard',['Catalog One']);
        await tagQuery('unmatched');assert.equal(await js("document.querySelector('#dTagInput').hasAttribute('aria-activedescendant')"),false,'Filtering must clear stale active ID');
        await key('Escape');assert.equal(await js("document.querySelector('#dTagInput').getAttribute('aria-expanded')"),'false');assert.equal(await js("document.querySelector('#dTagInput').hasAttribute('aria-activedescendant')"),false);assert.equal(await js("document.body.classList.contains('open')"),true);
        await tagPicker();await key('Tab');assert.equal(await js("document.querySelector('#dTagInput').getAttribute('aria-expanded')"),'false');
      });
      await run('tag-picker-session-removal',async()=>{
        await openFixture('reuse-session');await tagPicker();
        const x=await js("(()=>{const r=document.querySelector('#dTags .tag').getBoundingClientRect();return{x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()");win.webContents.sendInputEvent({type:'mouseMove',x:x.x,y:x.y});await delay(200);await pointer('#dTags .tag .x');await exactTags('reuse-session',['orphan-back']);
        assert.equal(await js("[...document.querySelectorAll('#tagOptions [data-tag]')].find(e=>e.dataset.tag==='orphan-x')?.getAttribute('aria-selected')"),'false');
        await js("document.querySelector('#dTagInput').focus()");await key('Backspace');await exactTags('reuse-session',[]);
        assert.equal(await js("[...document.querySelectorAll('#tagOptions [data-tag]')].find(e=>e.dataset.tag==='orphan-back')?.getAttribute('aria-selected')"),'false');
        await key('Escape');await tagPicker();assert.equal(await js("[...document.querySelectorAll('#tagOptions [data-tag]')].some(e=>e.dataset.tag.startsWith('orphan-'))"),false);
        await js("document.querySelector('.task[data-id=reuse-switch]').click()");await delay(80);
        assert.equal(await js("!!document.querySelector('#tagOptions')"),false,'Switch A→B must invalidate the old picker');
        assert.equal(await js("document.querySelector('#dTagInput').getAttribute('aria-expanded')"),'false');await tagPicker();await tagQuery('Catalog Two');await pickTag('Catalog Two');await exactTags('reuse-switch',['Catalog Two']);assert.deepEqual(disk().tasks.find(t=>t.id==='reuse-session').tags,[]);
      });
      await run('tag-picker-low-window',async()=>{
        await openFixture('reuse-low');const original=win.getBounds();try{
          win.setResizable(true);win.setSize(780,360);win.setResizable(false);await delay(120);assert.equal(win.getBounds().height,360);assert.equal(await js('innerHeight'),360);assert.equal(await js('innerWidth'),780);
          await tagPicker();await tagQuery('List option');
          let list=await js("(()=>{const e=document.querySelector('#tagOptions');const r=e.getBoundingClientRect();return{left:r.left,top:r.top,right:r.right,bottom:r.bottom,width:r.width,height:r.height,scrollHeight:e.scrollHeight,clientHeight:e.clientHeight,x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}})()");
          assert.ok(list.top>=0&&list.bottom<=360&&list.left>=0&&list.right<=780);assert.ok(list.scrollHeight>list.clientHeight);
          win.webContents.sendInputEvent({type:'mouseMove',x:list.x,y:list.y});
          const scrollSamples=[];let reached=false;
          for(let i=0;i<20;i++){
            win.webContents.sendInputEvent({type:'mouseWheel',x:list.x,y:list.y,deltaY:-180,deltaX:0});await delay(80);
            const sample=await js("(()=>{const l=document.querySelector('#tagOptions'),e=[...l.querySelectorAll('[data-tag]')].find(e=>e.dataset.tag==='List option 27'),a=l.getBoundingClientRect(),b=e.getBoundingClientRect();return{scrollTop:l.scrollTop,reached:b.top>=a.top&&b.bottom<=a.bottom}})()");scrollSamples.push(sample);if(sample.reached){reached=true;break;}
          }
          assert.ok(reached,'Native wheel must reveal the lower option: '+JSON.stringify(scrollSamples));assert.ok(await js("document.querySelector('#tagOptions').scrollTop>0"));
          const id=await js("[...document.querySelectorAll('#tagOptions [data-tag]')].find(e=>e.dataset.tag==='List option 27').id");await pointer('#'+id);await exactTags('reuse-low',['List option 27']);
          await tagQuery('Catalog Two');await pickTag('Catalog Two');await exactTags('reuse-low',['List option 27','Catalog Two']);
          await js('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');await delay(120);fs.writeFileSync(path.join(runtime,'ui-tag-picker-low.png'),(await win.webContents.capturePage()).toPNG());
        }finally{win.setResizable(true);win.setBounds(original);win.setResizable(false);}
      });
      await run('tag-unassigned-pills',async()=>{
        await openFixture('p2-pills');const before=disk();const ids=['donor-active','donor-done','reuse-witness'];const expected=ids.map(id=>before.tasks.find(t=>t.id===id));
        await tagPicker();await tagQuery('Catalog One');await pickTag('Catalog One');await exactTags('p2-pills',['Catalog One']);
        assert.equal(await js("[...document.querySelectorAll('#tagOptions [data-tag]')].some(e=>e.dataset.tag==='Catalog One')"),false,'Assigned tag must disappear from suggestions');
        assert.equal(await js("document.querySelectorAll('#tagOptions input[type=checkbox],#tagOptions .tag-option-mark').length"),0);
        assert.equal(await js("document.querySelector('#tagOptions').textContent.includes('✓')"),false);
        await tagQuery('Catalog Two');await pickTag('Catalog Two');await exactTags('p2-pills',['Catalog One','Catalog Two']);
        assert.equal(await js("!!document.querySelector('#tagOptions')"),true);assert.deepEqual(ids.map(id=>disk().tasks.find(t=>t.id===id)),expected);
      });
      await run('tag-enter-create',async()=>{
        await openFixture('p2-enter');await tagPicker();await tagQuery(' Fresh tag ');await key('Enter');await exactTags('p2-enter',['Fresh tag']);
        await tagQuery(' cAtAlOg OnE ');await key('Enter');await exactTags('p2-enter',['Fresh tag','Catalog One']);
        await tagQuery('CATALOG ONE');await key('Enter');await exactTags('p2-enter',['Fresh tag','Catalog One']);
        await tagQuery('Catalog');await key('Enter');await exactTags('p2-enter',['Fresh tag','Catalog One','Catalog']);
        const expected=['Fresh tag','Catalog One','Catalog'];
        for(const query of ['  ','abcdefghijklmnopqrstuvwxy']){await tagQuery(query);await key('Enter');await delay(280);assert.deepEqual(disk().tasks.find(t=>t.id==='p2-enter').tags,expected);}
        await tagQuery('abcdefghijklmnopqrstuvwx');await key('Enter');expected.push('abcdefghijklmnopqrstuvwx');await exactTags('p2-enter',expected);
        await tagQuery('IME tag');await js("document.querySelector('#dTagInput').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',isComposing:true,bubbles:true,cancelable:true}))");await delay(280);assert.deepEqual(disk().tasks.find(t=>t.id==='p2-enter').tags,expected,'Composition guard, not OS IME acceptance');
        await key('Enter');expected.push('IME tag');await exactTags('p2-enter',expected);
        await tagQuery('Mouse tag');await pointer('#tagCreate');expected.push('Mouse tag');await exactTags('p2-enter',expected);
      });
      await run('tag-disclosure-add',async()=>{
        await openFixture('p2-fold');const original=win.getBounds();try{
          for(const height of [620,360]){
            win.setResizable(true);win.setSize(780,height);win.setResizable(false);await delay(180);assert.equal(await js('innerHeight'),height);
            assert.notEqual(await js("getComputedStyle(document.querySelector('#dTags')).overflowX"),'auto','Assigned tags must not be a Shift-wheel horizontal ribbon');
            assert.equal(await js("document.querySelectorAll('#dProps,#dPropsToggle,#dStatusEdit,#dDateBtn,#dTimeBtn,#dPriority').length"),0,'Remove full editor from DOM');
            assert.equal(await js("document.querySelector('#dTagExpand')?.getAttribute('aria-expanded')"),'false');
            const addRect=()=>js("(()=>{const e=document.querySelector('#dTagAdd'),r=e.getBoundingClientRect(),s=document.querySelector('.detail-summary').getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height,inside:r.left>=s.left&&r.right<=s.right&&r.top>=s.top&&r.bottom<=s.bottom,hit:e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))}})()");
            const before=await addRect();assert.ok(before.width>0&&before.height>0&&before.inside&&before.hit);
            await pointer('#dTagExpand');assert.equal(await js("document.querySelector('#dTagExpand').getAttribute('aria-expanded')"),'true');
            const expanded=await js("(()=>{const e=document.querySelector('#dTags');return{height:e.clientHeight,width:e.clientWidth,scrollWidth:e.scrollWidth,rows:new Set([...e.querySelectorAll('.tag')].map(t=>t.offsetTop)).size,body:document.querySelector('.detail-scroll').getBoundingClientRect().height}})()");
            assert.ok(expanded.rows>=2&&expanded.height>26);assert.ok(expanded.scrollWidth<=expanded.width+1);assert.ok(expanded.body>=60);
            await js("document.querySelector('.detail-scroll').scrollTop=99999");const after=await addRect();assert.equal(after.x,before.x);assert.equal(after.y,before.y);assert.equal(after.hit,true);
            // Same expanded group, native vertical wheel, no Shift and no scrollIntoView.
            const point=await js("(()=>{const r=document.querySelector('#dTags').getBoundingClientRect();return{x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()");
            win.show();win.focus();win.webContents.sendInputEvent({type:'mouseMove',...point});let reached=false;
            for(let i=0;i<20;i++){win.webContents.sendInputEvent({type:'mouseWheel',...point,deltaY:-180,deltaX:0});await delay(80);reached=await js("(()=>{const e=document.querySelector('#dTags'),a=e.getBoundingClientRect(),b=e.lastElementChild.getBoundingClientRect();return b.top>=a.top&&b.bottom<=a.bottom})()");if(reached)break;}
            assert.equal(reached,true,'Last assigned tag must be accessible without Shift');
            assert.equal((await addRect()).y,before.y);await pointer('#dTagAdd');assert.equal(await js("document.activeElement.id"),'dTagInput');await key('Escape');
            await pointer('#dTagExpand');assert.equal(await js("document.querySelector('#dTagExpand').getAttribute('aria-expanded')"),'false');
            await js('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');fs.writeFileSync(path.join(runtime,'ui-tag-disclosure-'+height+'.png'),(await win.webContents.capturePage()).toPNG());
          }
        }finally{win.setResizable(true);win.setBounds(original);win.setResizable(false);}
      });
      await run('tag-no-group-animation',async()=>{
        await openFixture('p2-motion');await delay(400);await tagPicker();await tagQuery('Motion new');
        await js("window.__tagMotion=[];let f=0;function sampleTagMotion(){const e=[...document.querySelectorAll('#dTags .tag')].find(e=>e.firstChild.textContent==='Work');window.__tagMotion.push(e?.getAnimations({subtree:true}).filter(a=>a.playState==='running'||a.pending).length??-1);if(++f<20)requestAnimationFrame(sampleTagMotion)}requestAnimationFrame(sampleTagMotion);void 0");
        await pointer('#tagCreate');await delay(350);assert.ok((await js('window.__tagMotion')).every(n=>n===0),'Unchanged live tags must not reanimate during add');await exactTags('p2-motion',['Work','Motion new']);
        await tagQuery('');await key('Backspace');await exactTags('p2-motion',['Work']);
        assert.equal(await js("document.querySelector('#dTags .tag').getAnimations({subtree:true}).filter(a=>a.playState==='running'||a.pending).length"),0);
      });
      await run('tag-overflow-fade',async()=>{
        await openFixture('visibility-fade');
        const before=disk(), witness=before.tasks.find(t=>t.id==='reuse-witness'), original=win.getBounds();
        const geometry=()=>js(`(()=>{
          const box=document.querySelector('#dTags'),toggle=document.querySelector('#dTagExpand'),r=box.getBoundingClientRect();
          return {box:r.toJSON(),mask:getComputedStyle(box).maskImage,scrollLeft:box.scrollLeft,hidden:toggle.hidden,
            expanded:toggle.getAttribute('aria-expanded'),tags:[...box.children].map(e=>({name:e.dataset.tag,...e.getBoundingClientRect().toJSON()}))};
        })()`);
        try{
          assert.equal((await geometry()).hidden,true,'Three short tags must initially fit');
          await tagPicker();await tagQuery('Overflow test');await key('Enter');
          await exactTags('visibility-fade',['One','Two','Three','Overflow test']);await key('Escape');
          const folded=await geometry();
          assert.equal(new Set(folded.tags.map(t=>t.top)).size,1,'Collapsed overflow must stay on one physical line, not wrap into clipped rows');
          assert.equal(folded.hidden,false,'Overflow must expose the disclosure');
          assert.ok(folded.tags.some(t=>t.left<folded.box.right-8&&t.right>folded.box.right),'Show a real part of the next tag before clipping');
          assert.ok(folded.mask.includes('linear-gradient')&&/rgba\(0, 0, 0, 0\)|transparent/.test(folded.mask),'Collapsed overflow must fade to transparency');
          assert.equal(folded.scrollLeft,0);
          await js('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');await delay(120);
          fs.writeFileSync(path.join(runtime,'ui-tag-fade-collapsed.png'),(await win.webContents.capturePage()).toPNG());
          await pointer('#dTagExpand');const expanded=await geometry();
          assert.equal(expanded.expanded,'true');assert.equal(expanded.mask,'none');
          assert.ok(new Set(expanded.tags.map(t=>t.top)).size>=2,'Expanded tags must wrap again');
          await pointer('#dTagExpand');assert.equal((await geometry()).mask,folded.mask);
          win.setResizable(true);win.setSize(780,360);win.setResizable(false);await delay(180);
          assert.equal(await js('innerHeight'),360);const low=await geometry();
          assert.equal(new Set(low.tags.map(t=>t.top)).size,1);assert.equal(low.hidden,false);assert.equal(low.mask,folded.mask);
          await tagPicker();await key('Backspace');await exactTags('visibility-fade',['One','Two','Three']);await key('Escape');
          const fit=await geometry();assert.equal(fit.hidden,true);assert.equal(fit.mask,'none');
          await tagPicker();for(let i=0;i<3;i++)await key('Backspace');await exactTags('visibility-fade',[]);await key('Escape');
          const empty=await geometry();assert.equal(empty.hidden,true);assert.equal(empty.mask,'none');
          assert.deepEqual(disk().tasks.find(t=>t.id==='reuse-witness'),witness);
        }finally{win.setResizable(true);win.setBounds(original);win.setResizable(false);}
      });
      await run('tag-selected-backgrounds',async()=>{
        await openFixture('visibility-colors');
        await js("document.querySelector('.task[data-id=visibility-colors]').scrollIntoView({block:'nearest'})");await delay(250);
        const visibleRow=await js("(()=>{const row=document.querySelector('.task[data-id=visibility-colors]').getBoundingClientRect(),list=document.querySelector('#tasks').getBoundingClientRect();return {row:row.toJSON(),list:list.toJSON(),visible:row.top>=list.top-1&&row.bottom<=list.bottom+1}})()");
        assert.ok(visibleRow.visible,'Selected row must be visible in the screenshot, not only in the DOM: '+JSON.stringify(visibleRow));
        assert.deepEqual(await js("[...document.querySelectorAll('.task[data-id=visibility-colors] .t-tags .chip')].map(e=>e.textContent)"),['Work','Proposal','Тест2']);
        const before=disk().tasks.find(t=>t.id==='visibility-colors');
        const styles=await js(`(()=>{const row=document.querySelector('.task[data-id=visibility-colors]');return {selected:row.classList.contains('selected'),background:getComputedStyle(row).backgroundColor,tags:[...row.querySelectorAll('.t-tags .chip')].map(e=>{const s=getComputedStyle(e);return {name:e.textContent,bg:s.backgroundColor,fg:s.color}})}})()`);
        assert.equal(styles.selected,true);assert.equal(styles.background,'rgb(234, 241, 252)','Keep the accepted row highlight');
        const rgb=s=>s.match(/[\d.]+/g).slice(0,3).map(Number);
        const luminance=s=>rgb(s).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4}).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
        const contrast=(a,b)=>{const [lo,hi]=[luminance(a),luminance(b)].sort((a,b)=>a-b);return(hi+.05)/(lo+.05)};
        for(const tag of styles.tags){
          assert.ok(contrast(tag.bg,styles.background)>=1.15,'Tag background must stand apart from selected row: '+JSON.stringify(tag));
          assert.ok(contrast(tag.bg,tag.fg)>=4.5,'Readable dark tag text: '+JSON.stringify(tag));
        }
        assert.equal(new Set(styles.tags.map(t=>t.bg)).size,3,'The screenshot names must have three distinct hues');
        assert.ok(styles.tags.some(t=>{const [r,g,b]=rgb(t.bg);return r>g+15&&r>b+15}),'Include a warm hue, not only blues and greens');
        assert.deepEqual(disk().tasks.find(t=>t.id==='visibility-colors'),before,'Colors are presentation only, never persisted metadata');
        fs.writeFileSync(path.join(runtime,'ui-tag-background-contrast.json'),JSON.stringify(styles,null,2));
        await js('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');await delay(120);
      });
      await run('tag-stable-colors',async()=>{
        await openFixture('p2-colors');await tagPicker();const colors=[];
        const allowed=['rgb(200, 219, 247)','rgb(207, 229, 199)','rgb(244, 213, 145)','rgb(240, 195, 212)','rgb(216, 200, 238)','rgb(189, 226, 217)','rgb(242, 198, 167)','rgb(240, 188, 184)'];
        for(const name of ['Work','Catalog One','Catalog Two']){
          await tagQuery(name);const option=await js(`(()=>{const e=[...document.querySelectorAll('#tagOptions [data-tag]')].find(e=>e.dataset.tag===${JSON.stringify(name)}),s=getComputedStyle(e);return[s.backgroundColor,s.color]})()`);assert.ok(allowed.includes(option[0]),'Only agreed light palette, not old neutral background');colors.push(option[0]);
          await pickTag(name);const surfaces=await js(`(()=>{const n=${JSON.stringify(name)},a=[...document.querySelectorAll('#dTags .tag')].find(e=>e.firstChild.textContent===n),b=[...document.querySelectorAll('.task[data-id=p2-colors] .t-tags .chip')].find(e=>e.textContent===n);return[a,b].map(e=>{const s=getComputedStyle(e);return[s.backgroundColor,s.color]})})()`);assert.deepEqual(surfaces,[option,option]);
        }
        assert.ok(new Set(colors).size>=2,'Not every tag may have one shared neutral color');await key('Escape');await openFixture('p2-colors');
        assert.deepEqual(await js("[...document.querySelectorAll('#dTags .tag')].map(e=>getComputedStyle(e).backgroundColor)"),colors);
      });
      for (const [suffix, assigned, other] of [['upper','Work','work'],['lower','work','Work']]) {
        await run('tag-enter-existing-'+suffix,async()=>{
          const id='p2-enter-'+suffix;await openFixture(id);await savedTask(id,t=>t.tags.length===1);
          const before=disk().tasks.find(t=>t.id===id);
          await tagPicker();await tagQuery(' WoRk ');await key('Enter');await delay(280);
          assert.deepEqual(disk().tasks.find(t=>t.id===id),before,'Enter must not add another case variant of an assigned tag');
          await exactTags(id,[assigned]);
          await tagQuery(other);await pickTag(other);await exactTags(id,[assigned,other]);
        });
      }
      await run('idle', async () => {
        const list = await js('document.getAnimations().filter(a => a.effect.getTiming().iterations === Infinity).map(a => a.animationName)');
        assert.deepEqual(list, [], 'Idle list must not run infinite decorative or status animations');
        await js("document.querySelector('#tabs .tab[data-id=\"c0\"]').click()");
        await delay(400);
        assert.ok(await js("document.querySelector('#tasks').textContent.includes('Nothing here yet')"));
        const empty = await js('document.getAnimations().filter(a => a.effect.getTiming().iterations === Infinity).map(a => a.animationName)');
        assert.deepEqual(empty, [], 'Empty state must be static too');
      });
      if (requested) assert.deepEqual(results.map(r=>r.name).sort(),requested.split(',').sort(),'Requested test names must exist exactly once');
      finish();
    } catch (error) { finish(error); }
  });
});
require(path.join(__dirname, '..', 'main.js'));
