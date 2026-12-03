// Real Electron window geometry/motion; disposable profile only.
const {app,screen,ipcMain,globalShortcut}=require('electron');
globalShortcut.register=()=>false; // No OS-wide shortcuts in a synthetic UI check.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {validateMotion}=require('./layout-motion-oracle.cjs');
const runtime=path.join(__dirname,'.runtime');
const allowed=['category-initial','composer','fixed-panels','motion','native-frame','edge','rapid','late-close','reduced-motion','mini'];
const arg=process.argv.find(a=>a.startsWith('--case='));
const expected=arg?arg.slice(7).split(','):allowed;
if(!expected.length||new Set(expected).size!==expected.length||expected.some(x=>!allowed.includes(x))){console.error('Invalid layout scenario selection');app.exit(1);}
fs.mkdirSync(runtime,{recursive:true});
const appData=fs.mkdtempSync(path.join(runtime,'layout-'));const profile=path.join(appData,'Task Nest ZI');fs.mkdirSync(profile);
app.setPath('appData',appData);app.setPath('userData',profile);
app.getLoginItemSettings=()=>({openAtLogin:false});app.setLoginItemSettings=()=>{throw new Error('No OS autostart changes');};
fs.writeFileSync(path.join(profile,'window.json'),JSON.stringify({v2:true,autoStartInit:true,autoStart:false}));
const categories=Array.from({length:10},(_,i)=>({id:'c'+i,name:'Категория '+i,icon:'📝'}));
const base={catId:'c9',done:false,status:'todo',date:'',time:'',priority:'none',desc:'Описание\n'.repeat(12),tags:['Work'],subtasks:[{id:'s',text:'Подзадача',done:false}],comments:[{id:'n',text:'Заметка без изменений',source:'user',createdAt:1700000000000,updatedAt:null}],commentDraft:null,commentEditDraft:null,createdAt:1700000000000};
const tasks=[{...base,id:'a',title:'Карточка A'},{...base,id:'b',title:'Карточка B'},...Array.from({length:22},(_,i)=>({...base,id:'long'+i,title:'Задача списка '+i,comments:[],subtasks:[]}))];
fs.writeFileSync(path.join(profile,'tasknest.json'),JSON.stringify({version:2,activeCat:'c9',categories,tasks}));
const disk=()=>JSON.parse(fs.readFileSync(path.join(profile,'tasknest.json'),'utf8'));
const delay=ms=>new Promise(r=>setTimeout(r,ms));const results=[],errors=[];let finished=false,composerAdded=false;
const deadline=setTimeout(()=>finish(new Error('Layout smoke timeout')),120000);
// Delay only delivery of one IPC reply, after the real main handler completed.
let holdCloseReply=false,releaseCloseReply=null;
const register=ipcMain.handle;
ipcMain.handle=function(channel,handler){return register.call(this,channel,channel==='win:set-expanded'?async(event,on)=>{const response=handler(event,on);if(!on&&holdCloseReply)await new Promise(resolve=>{releaseCloseReply=resolve;});return response;}:handler);};
function finish(error){if(finished)return;finished=true;clearTimeout(deadline);const observed=results.map(r=>r.name);const exact=observed.length===expected.length&&observed.length>0&&new Set(observed).size===observed.length&&expected.every(n=>observed.includes(n));const report={status:!error&&!errors.length&&exact&&results.every(r=>r.status==='PASS')?'PASS':'FAIL',platform:process.platform,results,error:error?.stack,errors};fs.writeFileSync(path.join(runtime,'layout-smoke-results.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));app.exit(report.status==='PASS'?0:1);}
app.on('browser-window-created',(_e,win)=>{
 win.webContents.on('preload-error',(_e,_p,e)=>errors.push(String(e)));
 win.webContents.on('render-process-gone',(_e,details)=>errors.push('Renderer process gone: '+details.reason));
 win.webContents.on('console-message',d=>{if(d.level==='error')errors.push(d.message);});
 win.webContents.once('did-finish-load',async()=>{
 const js=code=>win.webContents.executeJavaScript(code);
 async function until(fn,label){let v;for(let i=0;i<100;i++){v=await fn();if(v)return v;await delay(30);}assert.fail(label+'; last='+JSON.stringify(v));}
 async function pointer(selector){await js(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:'nearest'})`);await delay(60);const p=await js(`(()=>{const e=document.querySelector(${JSON.stringify(selector)}),r=e.getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)};})()`);win.show();win.focus();win.webContents.sendInputEvent({type:'mouseMove',...p});await delay(40);assert.equal(await js(`document.querySelector(${JSON.stringify(selector)}).contains(document.elementFromPoint(${p.x},${p.y}))`),true,'Native hit '+selector);for(const type of ['mouseDown','mouseUp'])win.webContents.sendInputEvent({type,...p,button:'left',clickCount:1});await delay(40);}
 async function key(keyCode){for(const type of ['keyDown','char','keyUp'])win.webContents.sendInputEvent({type,keyCode:type==='char'?'\r':keyCode});await delay(40);}
 async function close(){await js("document.querySelector('#dClose').click()");await until(async()=>win.getBounds().width===780&&!await js("document.body.classList.contains('expanded')"),'Collapsed window');await delay(60);}
 async function open(id='a'){await pointer('.task[data-id="'+id+'"]');await until(async()=>win.getBounds().width===780&&await js("document.body.classList.contains('open')"),'Open panel');await delay(350);}
 const geometry=()=>js("(()=>{const r=s=>document.querySelector(s).getBoundingClientRect().toJSON(),n=document.querySelector('#tabs');return {tabs:r('#tabs'),scroll:n.scrollLeft,list:r('.list-col'),detail:r('#detail'),header:r('.header'),card:r('#card'),form:r('#addForm'),tasks:r('#tasks'),title:document.querySelector('#dTitle').value};})()");
 const near=(a,b,label)=>assert.ok(Math.abs(a-b)<=1,label+': '+a+' vs '+b);
 async function position(x){const b=win.getBounds();win.setResizable(true);win.setBounds({...b,x});win.setResizable(false);await delay(100);}
 async function run(name,fn){if(!expected.includes(name))return;try{await fn();const saved=disk();for(const t of tasks)assert.deepEqual(saved.tasks.filter(item=>item.id===t.id),[t],'Original task preserved after '+name);assert.equal(saved.tasks.length,tasks.length+(composerAdded?1:0),'Only the expected composer task may be added');assert.deepEqual(errors,[]);results.push({name,status:'PASS'});}catch(e){results.push({name,status:'FAIL',error:e.stack});}finally{fs.writeFileSync(path.join(runtime,'layout-'+name+'.png'),(await win.webContents.capturePage()).toPNG());}}
 async function arm(){await js(`
  window.__motionObserver?.disconnect();window.__frames=[];window.__collect=true;
  (()=>{
   const token=window.__frameToken=(window.__frameToken||0)+1;
   let previousExpanded=document.body.classList.contains('expanded');
   function sample(t,phase='raf'){
    if(!window.__collect||token!==window.__frameToken)return;
    const c=document.querySelector('#card'),n=document.querySelector('#tabs'),d=document.querySelector('#detail'),r=c.getBoundingClientRect();
    window.__frames.push({t,phase,w:innerWidth,clipPath:getComputedStyle(c).clipPath,cardWidth:r.width,cardHeight:r.height,cardX:r.x,detailX:d.getBoundingClientRect().x,tabsX:screenX+n.getBoundingClientRect().x,tabsW:n.getBoundingClientRect().width,scroll:n.scrollLeft});
   }
   window.__motionObserver=new MutationObserver(()=>{const expanded=document.body.classList.contains('expanded');if(previousExpanded&&!expanded)sample(performance.now(),'before-native-collapse');previousExpanded=expanded;});
   window.__motionObserver.observe(document.body,{attributes:true,attributeFilter:['class']});
   function frame(t){if(!window.__collect||token!==window.__frameToken)return;sample(t);requestAnimationFrame(frame);}
   requestAnimationFrame(frame);
  })();
 `);}

 async function frames(direction){await delay(400);const samples=await js('window.__collect=false;window.__motionObserver?.disconnect();window.__frames');fs.writeFileSync(path.join(runtime,'layout-motion-'+direction+'.json'),JSON.stringify(samples,null,2));validateMotion(samples,direction);return samples;}
 try{
 await until(()=>js("document.querySelectorAll('#tabs .tab[data-id]').length===10&&document.querySelector('.task[data-id=a]')?.textContent.includes('Карточка A')"),'Populated fixture');await delay(500);
 await js("window.addEventListener('error',e=>console.error(e.message));window.addEventListener('unhandledrejection',e=>console.error(String(e.reason)))");
 await run('category-initial',async()=>{
  const c=await js("(()=>{const n=document.querySelector('#tabs'),t=n.querySelector('.tab.active');return {nav:n.getBoundingClientRect().toJSON(),tab:t.getBoundingClientRect().toJSON(),name:t.querySelector('.name').textContent,count:t.querySelector('.count').textContent};})()");
  assert.equal(c.name,'Категория 9');assert.equal(c.count,String(tasks.length));assert.ok(c.tab.left>=c.nav.left-1&&c.tab.right<=c.nav.right+1,'Active category fully visible after counters are filled: '+JSON.stringify(c));
 });
 await run('composer',async()=>{
  assert.equal(await js("document.querySelectorAll('.progress-summary,#progressBar,#progressPct,.grip').length"),0,'Remove progress summary and decorative grip');
  const g=await geometry();assert.ok(g.form.top>=g.tasks.bottom-1,'Composer below task list');assert.ok(g.form.bottom<=g.list.bottom&&g.list.bottom-g.form.bottom<=20);assert.equal(await js("document.querySelectorAll('#addInput').length"),1);
  await js("document.querySelector('#tasks').scrollTop=99999");near((await geometry()).form.top,g.form.top,'Composer pinned on scroll');
  await pointer('#addInput');await js("const e=document.querySelector('#addInput');e.value='Нижняя задача 17:30 !high';e.dispatchEvent(new Event('input',{bubbles:true}))");await key('Enter');
  await until(()=>disk().tasks.some(t=>t.title==='Нижняя задача'),'Quick add persisted');composerAdded=true;const added=disk().tasks.find(t=>t.title==='Нижняя задача');assert.equal(added.time,'17:30');assert.equal(added.priority,'high');assert.equal(added.catId,'c9');assert.equal(await js("document.querySelector('#addInput').value"),'');assert.deepEqual(disk().tasks.find(t=>t.id==='a'),tasks[0]);
 });
 await run('fixed-panels',async()=>{
  await close();const wa=screen.getDisplayMatching(win.getBounds()).workArea;await position(wa.x+wa.width-790);
  const b=win.getBounds(),before=await geometry();await open();const after=await geometry(),opened=win.getBounds();
  near(opened.x+after.tabs.x,b.x+before.tabs.x,'Categories stay on screen');near(after.tabs.width,before.tabs.width,'Category width');near(after.tabs.top,before.tabs.top,'Category top');assert.equal(after.scroll,before.scroll);
  near(after.detail.top,after.header.bottom,'Card begins directly below window bar');near(after.detail.bottom,after.card.bottom-1,'Card fills remaining height');assert.ok(after.detail.right<=after.list.left+1,'Detail on the left');assert.equal(after.title,'Карточка A');assert.equal(await js("getComputedStyle(document.querySelector('.header')).webkitAppRegion"),'drag');assert.equal(await js("getComputedStyle(document.querySelector('.win-btns')).webkitAppRegion"),'no-drag');
  await close();const c=await geometry();near(win.getBounds().x+c.tabs.x,b.x+before.tabs.x,'Categories remain after close');assert.equal(c.scroll,before.scroll);
 });
 await run('motion',async()=>{
  await close();const paints=[];let paintStart=0;
  win.webContents.beginFrameSubscription(false,image=>{
   const b=win.getBounds(),size=image.getSize(),bitmap=image.toBitmap(),x=Math.round((b.width-380)*size.width/b.width),y=Math.floor(size.height/2),i=(y*size.width+x)*4;
   const row={time:Date.now(),bounds:b,image:size,pixel:Array.from(bitmap.subarray(i,i+4))};paints.push(row);
  });
  try{
   // Subscription can first deliver a cached startup-animation frame. Establish
   // the opaque baseline before any open action, retaining those raw samples.
   await until(()=>paints.length>0&&paints.at(-1).pixel.length===4&&paints.at(-1).pixel.every((v,i)=>v===[247,250,251,255][i]),'Opaque compositor baseline before opening');
   paintStart=paints.length-1;
   await arm();await pointer('.task[data-id="a"]');
   for(let i=0;i<3;i++){await delay(40);fs.writeFileSync(path.join(runtime,'layout-open-frame-'+i+'.png'),(await win.webContents.capturePage()).toPNG());}
   await frames('open');
   const closeIndex=paints.length;await arm();await pointer('#dClose');await frames('close');await until(()=>win.getBounds().width===780,'Fixed native width after motion');
   await until(()=>paints.length>closeIndex,'Compositor frame after close');
   assert.ok(paints.every(p=>p.bounds.width===780),'Native width stays fixed throughout detail motion');
   assert.ok(paints.some(p=>p.bounds.width===780),'Wide compositor frames recorded');
   for(const p of paints.slice(paintStart))assert.deepEqual(p.pixel,[247,250,251,255],'Right-column background must stay opaque in compositor frames');
  }finally{win.webContents.endFrameSubscription();fs.writeFileSync(path.join(runtime,'layout-paint-probe.json'),JSON.stringify(paints,null,2));fs.writeFileSync(path.join(runtime,'layout-paint-boundary.json'),JSON.stringify({assertedFromIndex:paintStart},null,2));}
 });
 await run('native-frame',async()=>{
  await close();const changes=[],original=win.setResizable;
  win.setResizable=function(on){changes.push(on);return original.call(this,on);};
  try{await open();await close();assert.equal(win.isResizable(),false);assert.deepEqual(changes,[],'Detail open/close must not toggle the native window frame style');}
  finally{win.setResizable=original;fs.writeFileSync(path.join(runtime,'layout-native-frame.json'),JSON.stringify({platform:process.platform,changes},null,2));}
 });
 await run('edge',async()=>{
  await close();const wa=screen.getDisplayMatching(win.getBounds()).workArea;await position(wa.x+20-380);const edgeBefore=win.getBounds();await open();const b=win.getBounds(),g=await geometry();assert.deepEqual(b,edgeBefore,'Free drag: opening must not clamp or shift off-screen detail');assert.ok(b.x<wa.x,'Detail may extend past left screen edge');assert.ok(g.detail.right<=g.list.left+1);const screenTabs=b.x+g.tabs.x;await close();near(win.getBounds().x+(await geometry()).tabs.x,screenTabs,'No extra edge shift on close');
 });
 await run('rapid',async()=>{
  await close();const before=disk();await js("document.querySelector('.task[data-id=a]').click();setTimeout(()=>document.querySelector('#dClose').click(),15);setTimeout(()=>document.querySelector('.task[data-id=b]').click(),35)");await delay(800);assert.equal(win.getBounds().width,780);assert.equal((await geometry()).title,'Карточка B');assert.equal(await js("document.body.classList.contains('open')"),true);assert.equal(await js("document.querySelector('#detail').inert"),false);assert.deepEqual(disk(),before);
  await close();await js("document.querySelector('.task[data-id=a]').click();setTimeout(()=>document.querySelector('#dClose').click(),15)");await until(async()=>win.getBounds().width===780&&!await js("document.body.classList.contains('expanded')"),'No stale wide shell');await delay(400);assert.equal(win.getBounds().width,780);assert.equal(await js("document.querySelector('#detail').inert"),true);
 });
 await run('late-close',async()=>{
  await close();await open();const before=disk();holdCloseReply=true;
  try{
   await js("document.querySelector('#dClose').click()");await until(()=>win.getBounds().width===780&&!!releaseCloseReply,'Native close before delayed reply');
   await js("document.querySelector('.task[data-id=b]').click()");holdCloseReply=false;releaseCloseReply();releaseCloseReply=null;
   await until(async()=>win.getBounds().width===780&&await js("document.body.classList.contains('open')&&document.querySelector('#dTitle').value==='Карточка B'"),'Reopen survives delayed close reply');await delay(350);assert.equal(await js("document.body.classList.contains('expanded')"),true);assert.deepEqual(disk(),before);
  }finally{holdCloseReply=false;releaseCloseReply?.();releaseCloseReply=null;}
  await close();
 });
 await run('reduced-motion',async()=>{
  await close();win.webContents.debugger.attach('1.3');try{await win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});await open();assert.equal(await js("matchMedia('(prefers-reduced-motion: reduce)').matches"),true);assert.ok(await js("getComputedStyle(document.querySelector('#card')).transitionDuration.split(',').every(t=>parseFloat(t)===0)"),'Reduced motion has no panel animation');await close();}finally{await win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia',{features:[]});win.webContents.debugger.detach();}
 });
 await run('mini',async()=>{
  await close();const h=win.getBounds().height;await pointer('#btnMini');await until(()=>win.getBounds().height===78,'Mini mode');assert.ok(await js("document.querySelector('#miniCount').textContent.includes('left')"));await pointer('#btnMini');await until(()=>win.getBounds().height===h,'Restore mini');assert.equal(win.getBounds().width,780);assert.ok((await geometry()).form.height>0);
 });
 finish();
 }catch(e){finish(e);}
 });
});
require(path.resolve(__dirname,'..','main.js'));
ipcMain.handle=register;
