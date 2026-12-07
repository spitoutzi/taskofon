// Real Electron window geometry/motion; disposable profile only.
const {app,screen,ipcMain,globalShortcut}=require('electron');
globalShortcut.register=()=>false; // No OS-wide shortcuts in a synthetic UI check.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {validateMotion}=require('./layout-motion-oracle.cjs');
const runtimeRoot=path.join(__dirname,'.runtime');
const allowed=['category-initial','composer','fixed-panels','motion','native-frame','edge','rapid','late-close','reduced-motion','mini','minimize','collapse-list','collapse-detail','compact-menu','compact-counter','compact-composer','compact-draft','compact-enter','compact-plus','compact-repeat','compact-race','compact-pin-toast'];
const arg=process.argv.find(a=>a.startsWith('--case='));
const expected=arg?arg.slice(7).split(','):allowed;
if(!expected.length||new Set(expected).size!==expected.length||expected.some(x=>!allowed.includes(x))){console.error('Invalid layout scenario selection');app.exit(1);}
fs.mkdirSync(runtimeRoot,{recursive:true});
const runtime=fs.mkdtempSync(path.join(runtimeRoot,'window-controls-layout-'));
const appData=fs.mkdtempSync(path.join(runtime,'layout-'));const profile=path.join(appData,'Taskofon');fs.mkdirSync(profile);
app.setPath('appData',appData);app.setPath('userData',profile);
app.getLoginItemSettings=()=>({openAtLogin:false});app.setLoginItemSettings=()=>{throw new Error('No OS autostart changes');};
fs.writeFileSync(path.join(profile,'window.json'),JSON.stringify({v2:true,autoStartInit:true,autoStart:false}));
const categories=Array.from({length:10},(_,i)=>({id:'c'+i,name:'Категория '+i,icon:'📝'}));
const base={catId:'c9',done:false,status:'todo',date:'',time:'',priority:'none',desc:'Описание\n'.repeat(12),tags:['Work'],subtasks:[{id:'s',text:'Подзадача',done:false}],comments:[{id:'n',text:'Заметка без изменений',source:'user',createdAt:1700000000000,updatedAt:null}],commentDraft:null,commentEditDraft:null,createdAt:1700000000000};
const tasks=[{...base,id:'a',title:'Карточка A'},{...base,id:'b',title:'Карточка B'},...Array.from({length:22},(_,i)=>({...base,id:'long'+i,title:'Задача списка '+i,comments:[],subtasks:[]}))];
fs.writeFileSync(path.join(profile,'tasknest.json'),JSON.stringify({version:2,activeCat:'c9',categories,tasks}));
const disk=()=>JSON.parse(fs.readFileSync(path.join(profile,'tasknest.json'),'utf8'));
const delay=ms=>new Promise(r=>setTimeout(r,ms));const results=[],errors=[];let finished=false,composerAdded=false,compactAdded=0;
const deadline=setTimeout(()=>finish(new Error('Layout smoke timeout')),120000);
// Delay only delivery of one IPC reply, after the real main handler completed.
let holdCloseReply=false,releaseCloseReply=null;
const register=ipcMain.handle;
ipcMain.handle=function(channel,handler){return register.call(this,channel,channel==='win:set-expanded'?async(event,on)=>{const response=handler(event,on);if(!on&&holdCloseReply)await new Promise(resolve=>{releaseCloseReply=resolve;});return response;}:handler);};
function finish(error){if(finished)return;finished=true;clearTimeout(deadline);const observed=results.map(r=>r.name);const exact=observed.length===expected.length&&observed.length>0&&new Set(observed).size===observed.length&&expected.every(n=>observed.includes(n));const report={status:!error&&!errors.length&&exact&&results.every(r=>r.status==='PASS')?'PASS':'FAIL',platform:process.platform,evidenceDirectory:runtime,results,error:error?.stack,errors};fs.writeFileSync(path.join(runtime,'layout-smoke-results.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));app.exit(report.status==='PASS'?0:1);}
app.on('browser-window-created',(_e,win)=>{
 const nativeCalls={minimize:0,hide:0};
 for(const name of Object.keys(nativeCalls)){const original=win[name].bind(win);win[name]=(...args)=>{nativeCalls[name]++;return original(...args);};}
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
 async function run(name,fn){if(!expected.includes(name))return;try{await fn();const saved=disk();for(const t of tasks)assert.deepEqual(saved.tasks.filter(item=>item.id===t.id),[t],'Original task preserved after '+name);assert.equal(saved.tasks.length,tasks.length+(composerAdded?1:0)+compactAdded,'Only expected composer tasks may be added');assert.deepEqual(errors,[]);results.push({name,status:'PASS'});}catch(e){results.push({name,status:'FAIL',error:e.stack});}finally{await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');await delay(60);fs.writeFileSync(path.join(runtime,'layout-'+name+'.png'),(await win.webContents.capturePage()).toPNG());}}
 async function compact(on){if(await js("document.body.classList.contains('mini')")!==on)await pointer('#btnMini');await until(()=>js("document.body.classList.contains('mini') === "+on),'Compact state '+on);await delay(80);}
 async function full(){await compact(false);await close();}
 async function visible(selector){const g=await js(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e)return null;const r=e.getBoundingClientRect();return {x:r.x,y:r.y,left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height,display:getComputedStyle(e).display,viewport:innerHeight};})()`);assert.ok(g,'Required control '+selector);assert.ok(g.width>0&&g.height>0&&g.display!=='none','Visible control '+selector);assert.ok(g.top>=10&&g.bottom<=g.viewport-10+1,'Control fits native viewport '+selector+': '+JSON.stringify(g));return g;}
 async function fillComposer(text){await pointer('#addInput');await js(`(()=>{const e=document.querySelector('#addInput');e.value=${JSON.stringify(text)};e.dispatchEvent(new Event('input',{bubbles:true}));})()`);}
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
  near(after.detail.top,after.header.bottom,'Card begins directly below window bar');near(after.detail.bottom,await js("document.querySelector('#btnMini').getBoundingClientRect().top"),'Detail fills height above disclosure');assert.ok(after.detail.right<=after.list.left+1,'Detail on the left');assert.equal(after.title,'Карточка A');assert.equal(await js("getComputedStyle(document.querySelector('.header')).webkitAppRegion"),'drag');assert.equal(await js("getComputedStyle(document.querySelector('.win-btns')).webkitAppRegion"),'no-drag');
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
  await full();const h=win.getBounds().height;await compact(true);assert.equal(win.getBounds().height,146,'Compact native height');assert.equal(await js('innerHeight'),146);await compact(false);await until(()=>win.getBounds().height===h,'Restore full height');assert.equal(win.getBounds().width,780);assert.ok((await geometry()).form.height>0);
 });
 await run('minimize',async()=>{
  await full();assert.equal(await js("document.querySelector('#btnMinimize')?.title"),'Minimize');const before=win.getBounds(),calls={...nativeCalls};await pointer('#btnMinimize');await until(()=>nativeCalls.minimize===calls.minimize+1,'Real native minimize requested');assert.equal(nativeCalls.hide,calls.hide);assert.equal(await js("document.body.classList.contains('mini')"),false);app.emit('second-instance');await until(()=>win.isVisible(),'Return from minimize request');assert.deepEqual(win.getBounds(),before);
 });
 for(const detail of [false,true])await run(detail?'collapse-detail':'collapse-list',async()=>{
  await full();if(detail)await open();assert.equal(await js("!!document.querySelector('#btnMini').closest('.header')"),false,'Disclosure is below composer, not a header minimize');const bar=await visible('#btnMini'),g=await geometry();assert.ok(bar.top>=g.form.bottom-1,'Disclosure follows composer');near(bar.bottom,g.card.bottom-1,'Disclosure at bottom of visible card');if(detail){near(bar.left,g.card.left+1,'Wide disclosure left');near(bar.width,g.card.width-2,'Wide disclosure width');}else{near(bar.left,g.list.left,'List disclosure left');near(bar.width,g.list.width,'List disclosure width');}const center=await visible('#btnMini svg');near(center.x+center.width/2,bar.x+bar.width/2,'Chevron centered in visible strip');for(const x of [bar.left+5,bar.right-5])assert.equal(await js(`document.querySelector('#btnMini').contains(document.elementFromPoint(${Math.round(x)},${Math.round(bar.top+bar.height/2)}))`),true,'Full disclosure hit area');assert.equal(await js("document.querySelector('#btnMini').getAttribute('aria-expanded')"),'true');
 });
 await run('compact-menu',async()=>{
  await full();await pointer('#btnMenu');await until(()=>js("document.querySelectorAll('.menu').length>0"),'Settings opens in full');await compact(true);assert.equal(await js("getComputedStyle(document.querySelector('#btnMenu')).display"),'none','Settings takes no compact space');assert.equal(await js("document.querySelectorAll('.menu').length"),0,'Open popup closes on collapse');await js("document.querySelector('#btnPin').focus()");for(let i=0;i<8;i++){await key('Tab');assert.notEqual(await js('document.activeElement.id'),'btnMenu','Hidden Settings not reachable by Tab');}await compact(false);await visible('#btnMenu');await pointer('#btnMenu');await until(()=>js("document.querySelectorAll('.menu').length>0"),'Settings works again after Expand');await key('Escape');
 });
 await run('compact-counter',async()=>{
  await compact(true);assert.equal(await js("!!document.querySelector('#miniCount')"),false,'Remove the former compact aggregate counter');assert.equal(await js("document.querySelector('.brand').innerText"),'Taskofon');await compact(false);assert.equal(await js("document.querySelector('.tab.active .count').textContent"),String(tasks.length+(composerAdded?1:0)+compactAdded),'Category counter remains');
 });
 await run('compact-composer',async()=>{
  await compact(true);const field=await visible('#addInput'),plus=await visible('#addForm button[type=submit]'),bar=await visible('#btnMini');assert.equal(win.getBounds().height,146);assert.ok(field.bottom<=bar.top&&plus.bottom<=bar.top,'Composer does not overlap disclosure');assert.equal(await js("document.querySelectorAll('#addInput').length"),1);assert.equal(await js("getComputedStyle(document.querySelector('#tasks')).display"),'none');assert.equal(await js("document.querySelector('#btnMini').title"),'Expand');await pointer('#addInput');
 });
 await run('compact-draft',async()=>{
  await full();const h=win.getBounds().height,text='  Черновик 🙂 17:30 !high  ';await fillComposer(text);await compact(true);assert.equal(await js("document.querySelector('#addInput').value"),text);await compact(false);assert.equal(await js("document.querySelector('#addInput').value"),text);await compact(true);const n=nativeCalls.minimize,hidden=nativeCalls.hide;assert.equal(await js("!!document.querySelector('#btnMinimize')"),true,'Separate Minimize exists');await pointer('#btnMinimize');await until(()=>nativeCalls.minimize===n+1,'Compact minimize API request');assert.equal(nativeCalls.hide,hidden);app.emit('second-instance');await until(()=>win.isVisible(),'Compact reveal');assert.equal(await js("document.body.classList.contains('mini')"),true);assert.equal(await js("document.querySelector('#addInput').value"),text);assert.equal(win.getBounds().height,146);await compact(false);assert.equal(win.getBounds().height,h);assert.equal(await js("document.querySelector('#addInput').value"),text);await fillComposer('');
 });
 for(const [name,text,title,time,priority] of [['compact-enter','Быстрая запись Enter 17:30 !high','Быстрая запись Enter','17:30','high'],['compact-plus','Быстрая запись Plus 09:00 !low','Быстрая запись Plus','09:00','low']])await run(name,async()=>{
  await compact(true);await visible('#addInput');await fillComposer(text);if(name==='compact-enter')await key('Enter');else{await visible('#addForm button[type=submit]');await pointer('#addForm button[type=submit]');}await until(()=>disk().tasks.some(t=>t.title===title),'Compact addition persisted');compactAdded++;const matches=disk().tasks.filter(t=>t.title===title);assert.equal(matches.length,1);assert.equal(matches[0].catId,'c9');assert.equal(matches[0].time,time);assert.equal(matches[0].priority,priority);assert.equal(await js("document.querySelector('#addInput').value"),'');const count=disk().tasks.length;if(name==='compact-enter')await key('Enter');else await pointer('#addForm button[type=submit]');await delay(300);assert.equal(disk().tasks.length,count,'Empty repeat does not duplicate');
 });
 await run('compact-repeat',async()=>{
  await full();await open();await js("document.querySelector('#btnMini').click();document.querySelector('#btnMini').click()");await delay(500);assert.equal(await js("document.body.classList.contains('mini')"),true,'Ignore a repeated click while detail closes');assert.equal(win.getBounds().height,146);assert.equal(await js("document.querySelector('#btnMini').getAttribute('aria-expanded')"),'false');assert.equal(await js("document.querySelector('#btnMini').disabled"),false);await compact(false);
 });
 await run('compact-race',async()=>{
  await full();const draft='  Черновик при Collapse 🙂  ';await fillComposer(draft);await open('a');
  const during=await js(`(()=>{
   document.querySelector('#btnMini').click();
   const state={locked:document.querySelector('#btnMini').disabled,expanded:document.body.classList.contains('expanded'),open:document.body.classList.contains('open'),mini:document.body.classList.contains('mini')};
   document.querySelector('.task[data-id="b"]').click();
   return state;
  })()`);
  assert.deepEqual(during,{locked:true,expanded:true,open:false,mini:false},'Competing row click occurs during unfinished detail close');
  await until(()=>js("!document.querySelector('#btnMini').disabled"),'Collapse transition ends');
  const state=await js("({mini:document.body.classList.contains('mini'),expanded:document.body.classList.contains('expanded'),open:document.body.classList.contains('open'),inert:document.querySelector('#detail').inert,draft:document.querySelector('#addInput').value})");
  fs.writeFileSync(path.join(runtime,'compact-race-state.json'),JSON.stringify({during,state,bounds:win.getBounds()},null,2));
  assert.equal(win.getBounds().height,146);assert.deepEqual(state,{mini:true,expanded:false,open:false,inert:true,draft},'Collapse owns the transition despite a competing detail open');
  const bar=await visible('#btnMini'),g=await geometry();near(bar.width,g.list.width,'Compact disclosure spans only visible list');near(bar.left,g.list.left,'Compact disclosure stays aligned with list');
  await compact(false);assert.equal(await js("document.body.classList.contains('expanded')||document.body.classList.contains('open')"),false,'Expand does not reopen the competing card');assert.equal(await js("document.querySelector('#addInput').value"),draft);
  await open('b');assert.equal(await js("document.querySelector('#dTitle').value"),'Карточка B','Opening a card is available again after Expand');await close();await fillComposer('');
 });
 await run('compact-pin-toast',async()=>{
  await compact(true);assert.equal(win.isAlwaysOnTop(),false,'Synthetic fixture starts unpinned');
  for(const [pinned,message,raw,title] of [[true,'📌 Pinned — stays above other apps','  Заметка при закреплении 🙂  ','Заметка при закреплении 🙂'],[false,'Unpinned — other apps can cover it','  Заметка при откреплении 🙂  ','Заметка при откреплении 🙂']]){
   await pointer('#btnPin');await until(()=>js("document.querySelector('#toast').classList.contains('show')&&parseFloat(getComputedStyle(document.querySelector('#toast')).opacity)>=.99"),'Real pin notification is visible');
   assert.equal(await js("document.querySelector('#toast span').textContent"),message);assert.equal(win.isAlwaysOnTop(),pinned);assert.equal(JSON.parse(fs.readFileSync(path.join(profile,'window.json'),'utf8')).pinned,pinned);
   const toastRect=await visible('#toast');
   for(const selector of ['#addInput','#addForm button[type=submit]','#btnMini','#btnPin','#btnMinimize','#btnClose']){
    const r=await visible(selector),overlap=Math.min(r.right,toastRect.right)>Math.max(r.left,toastRect.left)&&Math.min(r.bottom,toastRect.bottom)>Math.max(r.top,toastRect.top);
    fs.writeFileSync(path.join(runtime,'pin-toast-'+pinned+'-'+selector.replace(/[^a-z]/gi,'')+'.json'),JSON.stringify({toastRect,control:r,overlap},null,2));
    assert.equal(overlap,false,'Notification does not cover '+selector);assert.equal(await js(`document.querySelector(${JSON.stringify(selector)}).contains(document.elementFromPoint(${Math.round(r.x+r.width/2)},${Math.round(r.y+r.height/2)}))`),true,'Notification does not intercept '+selector);
   }
   await fillComposer(raw);assert.equal(await js("document.querySelector('#addInput').value"),raw,'Raw input remains usable while notification is visible');assert.equal(await js("document.querySelector('#toast').classList.contains('show')"),true);await pointer('#addForm button[type=submit]');
   await until(()=>disk().tasks.some(t=>t.title===title),'Add through plus while notification is visible');compactAdded++;const matches=disk().tasks.filter(t=>t.title===title);assert.equal(matches.length,1);assert.equal(matches[0].catId,'c9');assert.equal(await js("document.querySelector('#addInput').value"),'');
  }
 });
 finish();
 }catch(e){finish(e);}
 });
});
require(path.resolve(__dirname,'..','main.js'));
ipcMain.handle=register;
