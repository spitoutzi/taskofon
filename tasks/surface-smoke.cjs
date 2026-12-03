// Real Electron contract; only profiles and OS autostart/hotkeys are isolated.
const {app,ipcMain,globalShortcut}=require('electron');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {insetEdges}=require('./layout-motion-oracle.cjs');
if(process.argv.slice(2).length){console.error('surface-smoke accepts no scenario arguments');app.exit(1);}
const runtime=path.join(__dirname,'.runtime');fs.mkdirSync(runtime,{recursive:true});
const root=fs.mkdtempSync(path.join(runtime,'surface-profile-')),profile=path.join(root,'Task Nest ZI');fs.mkdirSync(profile);
app.setPath('appData',root);app.setPath('userData',profile);
app.getLoginItemSettings=()=>({openAtLogin:false});app.setLoginItemSettings=()=>{throw Error('OS startup writes forbidden');};globalShortcut.register=()=>false;
const seed={version:2,activeCat:'surface',categories:[{id:'surface',name:'Surface fixture',icon:'🧪'}],tasks:[{id:'fixture',catId:'surface',title:'Fixed surface fixture',done:false,status:'todo',date:'',time:'',priority:'none',desc:'Synthetic data only',tags:[],subtasks:[],comments:[],commentDraft:null,commentEditDraft:null,createdAt:1700000000000}]};
fs.writeFileSync(path.join(profile,'window.json'),JSON.stringify({v2:true,autoStartInit:true,autoStart:false,pinned:false}));fs.writeFileSync(path.join(profile,'tasknest.json'),JSON.stringify(seed));
const errors=[],mutations=[],reached=[],shapes=[],shapeTimeline=[],motionEvidence=[];let win,recording=false,finished=false,surfaceRequests=0;
const register=ipcMain.handle;
ipcMain.handle=function(channel,handler){return register.call(this,channel,channel==='win:set-surface'?function(...args){surfaceRequests++;return handler.apply(this,args);}:handler);};
const shapeHas=(x,y)=>(shapes.at(-1)||[]).some(r=>x>=r.x&&y>=r.y&&x<r.x+r.width&&y<r.y+r.height);
const timeout=setTimeout(()=>finish('FAIL',Error('Bounded surface smoke timeout')),30000);
function finish(status,error){if(finished)return;finished=true;clearTimeout(timeout);app.isQuitting=true;
 const report={name:'fixed-surface',status,platform:process.platform,electronVersion:process.versions.electron,reached,shapeUpdates:shapes.length,surfaceRequests,motionEvidence,nativeMutations:mutations,errors,...(win&&!win.isDestroyed()?{bounds:win.getBounds()}:{}),...(error?{error:error.stack}:{})};
 fs.writeFileSync(path.join(runtime,'surface-smoke-results.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));app.exit(status==='PASS'?0:1);
}
app.on('browser-window-created',(_event,w)=>{win=w;
 const nativeShape=w.setShape;w.setShape=function(rects){const result=nativeShape.call(this,rects);const copy=structuredClone(rects);shapes.push(copy);shapeTimeline.push({t:Date.now(),rects:copy});return result;};
 for(const name of ['setBounds','setSize','setResizable','setIgnoreMouseEvents','show','hide']){const original=w[name];w[name]=function(...args){if(recording)mutations.push({name,args});return original.apply(this,args);};}
 w.webContents.on('preload-error',(_e,_p,error)=>{errors.push(String(error));finish('FAIL',error);});
 w.webContents.on('render-process-gone',(_e,d)=>{errors.push(d.reason);finish('FAIL',Error('Renderer lost'));});
 w.webContents.on('console-message',d=>{if(d.level==='error')errors.push(d.message);});
 w.webContents.once('did-finish-load',async()=>{try{
  const js=code=>w.webContents.executeJavaScript(code),delay=ms=>new Promise(r=>setTimeout(r,ms));
  async function until(fn,label){for(let i=0;i<100;i++){if(await fn())return;await delay(25);}assert.fail(label);}
  async function armMotion(){await js(`window.__shapeFrames=[];window.__shapeCollect=true;(()=>{const token=window.__shapeToken=(window.__shapeToken||0)+1;function frame(){if(!window.__shapeCollect||token!==window.__shapeToken)return;const c=document.querySelector('#card'),r=c.getBoundingClientRect();window.__shapeFrames.push({t:Date.now(),clip:getComputedStyle(c).clipPath,x:r.x,y:r.y,width:r.width,height:r.height});requestAnimationFrame(frame);}requestAnimationFrame(frame);})()`);}
  async function assertMotion(label,directions){
   await delay(100);const frames=await js('window.__shapeCollect=false;window.__shapeFrames');
   fs.writeFileSync(path.join(runtime,'surface-motion-'+label+'.json'),JSON.stringify({frames,native:shapeTimeline.filter(s=>frames.length&&s.t>=frames[0].t-20&&s.t<=frames.at(-1).t+80)},null,2));
   const decoded=frames.map(f=>({...f,left:insetEdges(f.clip,f.width,f.height).left}));
   const intermediate=decoded.filter(f=>f.left>76&&f.left<304);
   assert.ok(intermediate.length>=3,label+': real intermediate Chromium frames required');
   const contains=(rs,x,y)=>rs.some(r=>x>=r.x&&y>=r.y&&x<r.x+r.width&&y<r.y+r.height);
   for(const f of intermediate){
    // At the deadline 80ms AFTER this CSS observation, the applied mask must
    // lie between that observation and subsequent CSS frames up to the deadline.
    // This allows the stated delivery budget, not an impossible same-tick ACK.
    const deadline=f.t+80;
    const recent=decoded.filter(p=>p.t>=f.t&&p.t<=deadline).map(p=>p.x+p.left);
    const applied=shapeTimeline.findLast(s=>s.t<=deadline),y=f.y+f.height/2;
    const hidden=Math.min(...recent)-2,visible=Math.max(...recent)+2;
    assert.ok(applied&&contains(applied.rects,visible,y)&&!contains(applied.rects,hidden,y)&&contains(applied.rects,700,y),label+': applied region must match CSS within its 80ms delivery deadline, ±2px rounding, t='+f.t+' envelope='+JSON.stringify([hidden,visible]));
   }
   for(const direction of directions)assert.ok(intermediate.some((f,i)=>i>0&&direction*(f.left-intermediate[i-1].left)>1),label+': intermediate direction '+direction);
   motionEvidence.push({label,frames:frames.length,intermediate:intermediate.length,directions,maxLagMs:80,edgeTolerancePx:2});
  }
  async function pointer(selector){const p=await js(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e)return null;const r=e.getBoundingClientRect(),x=Math.round(r.x+r.width/2),y=Math.round(r.y+r.height/2),hit=document.elementFromPoint(x,y);return{x,y,hit:!!hit&&(hit===e||e.contains(hit)),within:x>=0&&y>=0&&x<innerWidth&&y<innerHeight};})()`);assert.ok(p&&p.hit&&p.within,'Visible pointer target '+selector);w.webContents.sendInputEvent({type:'mouseMove',x:p.x,y:p.y});for(const type of ['mouseDown','mouseUp'])w.webContents.sendInputEvent({type,x:p.x,y:p.y,button:'left',clickCount:1});}
  await until(()=>js("document.querySelector('.task[data-id=fixture] .t-title')?.textContent==='Fixed surface fixture'"),'Exact fixture must load through real preload');reached.push('fixture-ready');
  assert.equal(app.getPath('userData'),profile);assert.deepEqual(errors,[]);
  reached.push('startup-width');assert.equal(w.getBounds().width,780,'Native surface must be 780 from construction, even while visually collapsed');
  w.show();w.focus();await until(()=>js("parseFloat(getComputedStyle(document.querySelector('#card')).opacity)>=.999"),'Startup paint');
  await until(()=>shapes.length>0&&shapeHas(500,100),'Real renderer/preload/main must apply an input shape');
  assert.equal(shapeHas(200,100),false,'Invisible surface excluded from native shape');reached.push('closed-shape');
  const initial=w.getBounds();recording=true;
  for(let i=0;i<2;i++){
   await pointer('.task[data-id=fixture] .t-title');await until(()=>js("document.body.classList.contains('open')&&parseFloat(getComputedStyle(document.querySelector('#card')).getPropertyValue('--detail-reveal'))>=.999"),'Open must finish');
   assert.deepEqual(w.getBounds(),initial,'Open must preserve actual native bounds');reached.push('open-'+i);
   await until(()=>shapeHas(100,100),'Open native region includes detail');
   await pointer('#dClose');await until(()=>js("!document.body.classList.contains('expanded')&&parseFloat(getComputedStyle(document.querySelector('#card')).getPropertyValue('--detail-reveal'))<=.001"),'Close must finish');
   assert.deepEqual(w.getBounds(),initial,'Close must preserve actual native bounds');reached.push('close-'+i);
   await until(()=>!shapeHas(200,100),'Close excludes hidden detail');
  }
  recording=false;assert.deepEqual(mutations,[],'Detail motion must not mutate native geometry/visibility/input styles');
  await js("showMenu({x:180,y:120},[{label:'Synthetic overlay',onClick:()=>{}}])");
  await until(()=>shapeHas(200,140),'Sibling overlay outside card must be in native shape');
  await js('closeMenu()');await until(()=>!shapeHas(200,140),'Closed overlay must not retain an input region');reached.push('overlay-union');
  await js("toast('Synthetic undo notice',()=>{window.__surfaceUndo=true})");
  await until(()=>js("getComputedStyle(document.querySelector('#toast')).opacity==='1'"),'Toast shown');
  const notice=await js("(()=>{const r=document.querySelector('#toast').getBoundingClientRect();return {left:r.left,right:r.right,x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)};})()");
  assert.ok(notice.left>=390&&notice.right<=770,'Compact notice anchored over visible list');await until(()=>shapeHas(notice.x,notice.y),'Undo notice retained in mask');
  await pointer('#toast button');assert.equal(await js('window.__surfaceUndo'),true);reached.push('compact-toast-undo');
  for(const zoom of [1.25,1.5]){w.webContents.setZoomFactor(zoom);await until(async()=>Math.abs(await js('innerWidth')-780/zoom)<=1,'Zoom viewport');
   await js("toast('Synthetic zoom notice',()=>{window.__zoomUndo=(window.__zoomUndo||0)+1})");await until(()=>js("getComputedStyle(document.querySelector('#toast')).opacity==='1'"),'Zoom toast visible');
   const g=await js("(()=>{const t=document.querySelector('#toast').getBoundingClientRect(),l=document.querySelector('.list-col').getBoundingClientRect();return {toastCenter:t.x+t.width/2,listCenter:l.x+l.width/2,left:t.left,right:t.right,listLeft:l.left,listRight:l.right,y:t.y+t.height/2};})()");
   assert.ok(Math.abs(g.toastCenter-g.listCenter)<=1,'Compact toast must stay centered over list at zoom '+zoom+': '+JSON.stringify(g));assert.ok(g.left>=g.listLeft&&g.right<=g.listRight,'Zoom toast contained in list');
   await until(()=>shapeHas(Math.round(g.toastCenter*zoom),Math.round(g.y*zoom)),'Zoomed notice in native DIP mask');await js("document.querySelector('#toast button').click()");
  }
  assert.equal(await js('window.__zoomUndo'),2);w.webContents.setZoomFactor(1);await until(()=>js('innerWidth===780'),'Restore zoom');reached.push('zoom-toast');
  // Slow only the diagnostic transition so the renderer/main boundary is sampled reliably.
  await js("document.querySelector('#card').style.transitionDuration='1s'");await armMotion();
  await js("document.querySelector('.task[data-id=fixture] .t-title').click()");await until(()=>js("parseFloat(getComputedStyle(document.querySelector('#card')).getPropertyValue('--detail-reveal'))>=.999"),'Sampled open');await assertMotion('open',[-1]);
  await armMotion();await js("document.querySelector('#dClose').click()");await until(()=>js("!document.body.classList.contains('expanded')"),'Sampled close');await assertMotion('close',[1]);reached.push('motion-mask');
  await armMotion();await js("document.querySelector('.task[data-id=fixture] .t-title').click()");await until(()=>js("parseFloat(getComputedStyle(document.querySelector('#card')).getPropertyValue('--detail-reveal'))>.45"),'Reverse midpoint');
  await js("document.querySelector('#dClose').click()");await until(()=>js("!document.body.classList.contains('expanded')"),'Sampled reversal closes');await assertMotion('reverse',[-1,1]);reached.push('reverse-mask');await js("document.querySelector('#card').style.transitionDuration=''");
  await js("document.querySelector('.task[data-id=fixture] .t-title').click()");await delay(100);await js("document.querySelector('#dClose').click()");await delay(60);await js("document.querySelector('.task[data-id=fixture] .t-title').click()");
  await until(()=>js("document.body.classList.contains('open')&&parseFloat(getComputedStyle(document.querySelector('#card')).getPropertyValue('--detail-reveal'))>=.999"),'Rapid reverse completes');await until(()=>shapeHas(100,100),'Reverse updates native region');
  await js("document.querySelector('#dClose').click()");await until(()=>!shapeHas(200,100),'Reverse finally collapses');reached.push('rapid-mask');
  await js("document.querySelector('#btnMini').click()");await until(()=>w.getBounds().height===78,'Mini height');await until(()=>shapeHas(500,35)&&!shapeHas(500,70),'Mini mask follows header');
  await js("document.querySelector('#btnMini').click()");await until(()=>w.getBounds().height===initial.height&&shapeHas(500,100),'Exit mini shape');reached.push('mini-mask');
  await delay(400);const settled=shapes.length,settledRequests=surfaceRequests;await delay(200);assert.equal(shapes.length,settled,'No repeated native shape updates');assert.equal(surfaceRequests,settledRequests,'No idle renderer→main surface polling');reached.push('idle-shape');
  await assert.rejects(js('window.nest.setSurface([])'),'Empty mask must not restore full-window input');
  assert.equal(shapeHas(200,100),false,'Rejected input preserves last shape');reached.push('invalid-mask');
  w.setPosition(100,50);await until(()=>w.getBounds().x===100&&w.getBounds().y===50,'Position setup');w.emit('moved');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(profile,'window.json'),'utf8')).bounds,{x:480,y:50},'Collapsed moves must persist the legacy compact anchor, not the invisible surface origin');reached.push('compact-anchor');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(profile,'tasknest.json'),'utf8')),seed,'Tasks and schema untouched');assert.deepEqual(errors,[]);finish('PASS');
 }catch(error){finish('FAIL',error);}});
});
require(path.join(__dirname,'..','main.js'));
ipcMain.handle=register;
