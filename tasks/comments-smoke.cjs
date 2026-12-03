// Real Electron UI + IPC + synthetic profile. Never uses the installed profile.
const { app, globalShortcut } = require('electron');
globalShortcut.register=()=>false; // Synthetic UI checks never claim desktop shortcuts.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const runtime=path.join(__dirname,'.runtime');fs.mkdirSync(runtime,{recursive:true});
const restore=process.argv.includes('--restore');
const requested=process.argv.find(a=>a.startsWith('--case='))?.slice(7)?.split(',');
const allowed=restore?['restart-drafts-history']:['available','edit-hover','publish','keyboard','edit-time','retry','edit-buttons-refusal','draft-refusal','timestamp-24h','drafts','duplicate','layout','undo-clear-publish','undo-clear-edit'];
const expected=requested??allowed;
if(!expected.length||new Set(expected).size!==expected.length||expected.some(name=>!allowed.includes(name))){
 console.error('Invalid comments scenario selection: '+JSON.stringify(expected));app.exit(1);
}
const appData=restore?fs.readFileSync(path.join(runtime,'comments-restart-profile.txt'),'utf8'):fs.mkdtempSync(path.join(runtime,'comments-ui-'));
assert.equal(path.dirname(appData),runtime,'Only disposable profiles inside this harness runtime are allowed');
const profile=path.join(appData,'Task Nest ZI');fs.mkdirSync(profile,{recursive:true});
app.setPath('appData',appData);app.setPath('userData',profile);
app.getLoginItemSettings=()=>({openAtLogin:false});app.setLoginItemSettings=()=>{throw new Error('No OS autostart writes permitted');};
const originalText='  Прежняя заметка\n📝 <b>не HTML</b>\n  ';
const base={catId:'c',status:'todo',done:false,date:'',time:'',desc:'Описание',priority:'none',tags:['Work'],subtasks:[],createdAt:1700000000000,comments:[],commentDraft:null,commentEditDraft:null};
if(!restore){
 fs.writeFileSync(path.join(profile,'window.json'),JSON.stringify({v2:true,autoStartInit:true,autoStart:false}));
 fs.writeFileSync(path.join(profile,'tasknest.json'),JSON.stringify({version:1,activeCat:'c',categories:[{id:'c',name:'Проверка',icon:'📝'}],tasks:[
  {...base,id:'a',title:'Комментарии A',notes:originalText},
  {...base,id:'b',title:'Комментарии B',notes:''},
 ]}));
 fs.writeFileSync(path.join(runtime,'comments-restart-profile.txt'),appData);
}
const disk=()=>JSON.parse(fs.readFileSync(path.join(profile,'tasknest.json'),'utf8'));
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const results=[];const errors=[];let finished=false;let denyRename=false;
const nativeRename=fs.renameSync;
fs.renameSync=function(from,to){if(denyRename&&to===path.join(profile,'tasknest.json'))throw Object.assign(new Error('Synthetic rename refusal'),{code:'EACCES'});return nativeRename.apply(this,arguments);};
const deadline=setTimeout(()=>finish(new Error('Comments smoke timeout')),120000);
function finish(error){
 if(finished)return;
 finished=true;clearTimeout(deadline);fs.renameSync=nativeRename;
 const observed=results.map(result=>result.name);
 const complete=observed.length>0&&observed.length===expected.length&&new Set(observed).size===observed.length&&expected.every(name=>observed.includes(name));
 if(!complete&&!error)error=new Error('Comments scenario results incomplete: '+JSON.stringify({expected,observed}));
 const report={status:error||results.some(r=>r.status==='FAIL')?'FAIL':'PASS',platform:process.platform,restore,results,error:error?.stack,errors,profile};
 fs.writeFileSync(path.join(runtime,restore?'comments-restore-results.json':'comments-smoke-results.json'),JSON.stringify(report,null,2));
 console.log(JSON.stringify(report,null,2));app.exit(report.status==='PASS'?0:1);
}
app.on('browser-window-created',(_e,win)=>{
 win.webContents.on('preload-error',(_e,_p,e)=>errors.push(String(e)));
 win.webContents.on('console-message',d=>{if(d.level==='error')errors.push(d.message);});
 win.webContents.once('did-finish-load',async()=>{
 const js=code=>win.webContents.executeJavaScript(code);
 async function eventually(fn,label){let v;for(let i=0;i<80;i++){v=await fn();if(v)return v;await delay(50);}assert.fail(label+'; last='+JSON.stringify(v));}
 async function pointer(selector){assert.equal(await js(`!!document.querySelector(${JSON.stringify(selector)})`),true,'Control must exist: '+selector);await js(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:'nearest'})`);await delay(80);const p=await js(`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)};})()`);win.show();win.focus();win.webContents.sendInputEvent({type:'mouseMove',...p});await delay(80);assert.equal(await js(`document.querySelector(${JSON.stringify(selector)}).contains(document.elementFromPoint(${p.x},${p.y}))`),true,'Visible native pointer target '+selector);for(const type of ['mouseDown','mouseUp'])win.webContents.sendInputEvent({type,...p,button:'left',clickCount:1});await delay(80);}
 async function key(keyCode,modifiers=[]){win.webContents.sendInputEvent({type:'keyDown',keyCode,modifiers});if(keyCode==='Enter')win.webContents.sendInputEvent({type:'char',keyCode:'\r',modifiers});win.webContents.sendInputEvent({type:'keyUp',keyCode,modifiers});await delay(80);}
 async function input(selector,value){await pointer(selector);await js(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('input',{bubbles:true}));})()`);}
 async function open(id){if(await js(`document.body.classList.contains('open')&&document.querySelector('#dTitle').value===${JSON.stringify('Комментарии '+id.toUpperCase())}`))return;if(!await js(`!!document.querySelector('.task[data-id="${id}"]')`))await pointer('#doneToggle');await js(`document.querySelector('.task[data-id="${id}"]').click()`);await eventually(()=>js(`document.body.classList.contains('open')&&document.querySelector('#dTitle').value===${JSON.stringify('Комментарии '+id.toUpperCase())}`),'Detail must open');await delay(250);}
 async function run(name,fn){if(requested&&!requested.includes(name))return;try{await fn();assert.deepEqual(errors,[]);results.push({name,status:'PASS'});}catch(e){results.push({name,status:'FAIL',error:e.stack});}finally{denyRename=false;await js('void 0').catch(()=>{});fs.writeFileSync(path.join(runtime,'comments-'+name+'.png'),(await win.webContents.capturePage()).toPNG());}}
 try{
 await eventually(()=>js("document.querySelector('#tasks').textContent.includes('Комментарии A')"),'Fixture must render');
 await open('a');
 if(restore){
  await run('restart-drafts-history',async()=>{
   const a=disk().tasks.find(t=>t.id==='a');assert.ok(a.comments.length>=2);assert.equal(a.commentDraft.text,'Новый черновик A\n');assert.equal(a.commentEditDraft.text,'Незаконченная правка A');
   assert.equal(await js("document.querySelector('#dCommentInput').value"),'Новый черновик A\n');assert.equal(await js("document.querySelector('.comment-edit-input').value"),'Незаконченная правка A');
   assert.ok(await js("document.querySelector('#dComments').textContent.includes('Несохранённая правка')"));
   await open('b');assert.equal(await js("document.querySelector('#dCommentInput').value"),'Отдельный черновик B');
  });return finish();
 }
 await run('available',async()=>{assert.deepEqual(await js("[document.querySelector('#commentsHeading')?.textContent,document.querySelector('#dCommentSend')?.textContent,document.querySelector('#dCommentInput')?.placeholder]"),['Заметки','Добавить','Добавить заметку']);assert.equal(await js("document.querySelector('#dNotes')"),null);assert.equal(await js("document.querySelector('.comment-text').textContent"),originalText);assert.equal(await js("document.querySelector('#dComments b')"),null);assert.equal(await js("document.querySelector('.comment-time')"),null);assert.ok(await js("document.querySelector('#dComments').textContent.includes('Из прежних заметок')"));assert.equal(disk().version,2);});
 await run('edit-hover',async()=>{
  const before=disk();
  const state=()=>js("(()=>{const c=document.querySelector('.comment'),e=c.querySelector('.comment-edit'),s=getComputedStyle(e),r=c.querySelector('.comment-text').getBoundingClientRect();return {hover:c.matches(':hover'),opacity:s.opacity,pointerEvents:s.pointerEvents,text:r.toJSON()};})()");
  await pointer('#commentsHeading');const idle=await state();assert.equal(idle.hover,false);assert.equal(idle.opacity,'0','Edit pencil must be hidden away from the note');assert.equal(idle.pointerEvents,'none');
  fs.writeFileSync(path.join(runtime,'comments-edit-hover-idle.png'),(await win.webContents.capturePage()).toPNG());
  const p=await js("(()=>{const r=document.querySelector('.comment-text').getBoundingClientRect();return {x:Math.round(r.x+8),y:Math.round(r.y+r.height/2)};})()");win.webContents.sendInputEvent({type:'mouseMove',...p});await delay(100);
  const hovered=await state();assert.equal(hovered.hover,true);assert.equal(hovered.opacity,'1');assert.equal(hovered.pointerEvents,'auto');assert.deepEqual(hovered.text,idle.text,'Revealing pencil must not move note text');
  fs.writeFileSync(path.join(runtime,'comments-edit-hover-active.png'),(await win.webContents.capturePage()).toPNG());
  await pointer('.comment-edit');assert.equal(await js("document.querySelector('.comment-edit-input').value"),originalText);await pointer('.comment-cancel');
  await pointer('#commentsHeading');assert.equal((await state()).opacity,'0','Pencil must hide again after pointer leaves');
  await pointer('#dCommentInput');await key('Tab',['shift']);assert.equal(await js("document.activeElement.matches('.comment-edit')"),true,'Keyboard navigation retains edit access');assert.equal((await state()).hover,false);assert.equal((await state()).opacity,'1','Keyboard focus must remain visible');await key('Enter');assert.equal(await js("document.querySelector('.comment-edit-input').value"),originalText);await key('Escape');
  assert.deepEqual(disk(),before,'Hover, focus and cancelled edit preserve all task data');
 });
 await run('publish',async()=>{
  const text='  Новый комментарий\n🙂 <img src=x onerror=alert(1)>  ';
  await input('#dCommentInput',text);await key('Enter');
  await eventually(()=>disk().tasks[0].comments.some(c=>c.text===text),'Enter must publish exact text');
  const saved=disk().tasks[0].comments.find(c=>c.text===text);assert.equal(saved.source,'user');assert.equal(typeof saved.createdAt,'number');assert.equal(saved.updatedAt,null);assert.equal(disk().tasks[0].commentDraft,null);
  assert.equal(await js("document.querySelector('#dCommentInput').value"),'');assert.equal(await js("document.activeElement.id"),'dCommentInput');assert.equal(await js("document.querySelector('#dComments img')"),null);
  await key('Enter');await pointer('#dCommentSend');await delay(350);assert.equal(disk().tasks[0].comments.filter(c=>c.text===text).length,1);
 });
 await run('keyboard',async()=>{
  await input('#dCommentInput','Строка');const before=disk().tasks[0].comments.length;await key('Enter',['shift']);assert.equal(await js("document.querySelector('#dCommentInput').value"),'Строка\n');await delay(350);assert.equal(disk().tasks[0].comments.length,before);
  await js("(()=>{const e=document.querySelector('#dCommentInput');e.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));e.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true,isComposing:true}));e.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true}));})()");await delay(350);assert.equal(disk().tasks[0].comments.length,before);
  await input('#dCommentInput',' \n\t ');await key('Enter');await delay(350);assert.equal(disk().tasks[0].comments.length,before);
 });
 await run('edit-time',async()=>{
  const id=disk().tasks[0].comments[0].id;const original=disk().tasks[0].comments[0];
  await pointer('.comment-edit');assert.equal(await js("!!document.querySelector('.comment-edit-input')"),true,'Edit button must open a text editor');assert.equal(await js("document.querySelector('.comment-edit-input').value"),original.text);
  await input('.comment-edit-input','Исправлено\nбез потери строк');await js("window.__clock=Date.now;Date.now=()=>new Date(2031,1,3,23,45).getTime();void 0");await key('Enter');await js('Date.now=window.__clock;void 0');
  await eventually(()=>disk().tasks[0].comments[0].text==='Исправлено\nбез потери строк','Edit must save existing comment');
  const changed=disk().tasks[0].comments[0];assert.equal(changed.id,id);assert.equal(changed.createdAt,original.createdAt);assert.equal(changed.updatedAt,new Date(2031,1,3,23,45).getTime());assert.equal(changed.source,'legacy-notes');
  assert.ok(await js("document.querySelector('.comment-time').textContent.includes('23:45')"));assert.equal(await js("document.querySelector('.comment-time').title"),'Последнее изменение');assert.equal(await js("document.querySelector('.comment-time .comment-edited')?.getAttribute('aria-label')"),'Изменено');
  await pointer('.comment-edit');await input('.comment-edit-input','Отменённая правка');await key('Escape');assert.equal(await js("document.body.classList.contains('open')"),true);assert.equal(await js("document.querySelector('.comment-edit-input')"),null);await delay(350);assert.equal(disk().tasks[0].comments[0].text,changed.text);assert.equal(disk().tasks[0].commentEditDraft,null);
 });
 await run('retry',async()=>{
  await input('#dCommentInput','Сохранить после отказа');await delay(350);const draft=disk().tasks[0].commentDraft;assert.ok(draft,'Typing must persist an unpublished draft');const before=disk();denyRename=true;
  await pointer('#dCommentSend');assert.equal(await js("document.querySelector('#dCommentInput').value"),'Сохранить после отказа');assert.equal(await js("document.querySelector('#saveError').hidden"),false,'Save refusal must be visible');assert.ok(await js("document.querySelector('#saveError').textContent.includes('Не удалось сохранить')"));assert.deepEqual(disk(),before);
  denyRename=false;await pointer('#dCommentSend');await eventually(()=>disk().tasks[0].comments.some(c=>c.id===draft.id),'Retry must reuse draft id');assert.equal(disk().tasks[0].comments.filter(c=>c.id===draft.id).length,1);assert.equal(disk().tasks[0].commentDraft,null);
 });
 await run('edit-buttons-refusal',async()=>{
  const original=disk().tasks[0].comments[0];await pointer('.comment-edit');await input('.comment-edit-input','Правка после отказа');await delay(350);const before=disk();denyRename=true;await pointer('.comment-save');assert.deepEqual(disk(),before);assert.equal(await js("document.querySelector('.comment-edit-input').value"),'Правка после отказа');assert.equal(await js("document.querySelector('#saveError').hidden"),false);denyRename=false;await pointer('.comment-save');await eventually(()=>disk().tasks[0].comments[0].text==='Правка после отказа','Save button retries edit');assert.equal(disk().tasks[0].comments[0].createdAt,original.createdAt);assert.equal(disk().tasks[0].comments[0].id,original.id);
  await pointer('.comment-edit');await input('.comment-edit-input','Не сохранять');await pointer('.comment-cancel');assert.equal(await js("document.querySelector('.comment-edit-input')"),null);assert.equal(disk().tasks[0].comments[0].text,'Правка после отказа');
 });
 await run('draft-refusal',async()=>{
  await input('#dCommentInput','Исходный черновик');await delay(350);const before=disk();denyRename=true;await input('#dCommentInput','Черновик при ошибке');await delay(2500);assert.equal(await js("document.querySelector('#saveError').hidden"),false);assert.equal(await js("document.querySelector('#dCommentInput').value"),'Черновик при ошибке');assert.deepEqual(disk(),before);denyRename=false;await pointer('#retrySave');await eventually(()=>disk().tasks[0].commentDraft?.text==='Черновик при ошибке','Retry saves unpublished draft');assert.deepEqual(disk().tasks[0].comments,before.tasks[0].comments);assert.deepEqual(disk().tasks[1],before.tasks[1]);
 });
 await run('timestamp-24h',async()=>{
  await js("window.__locale=Date.prototype.toLocaleString;Date.prototype.toLocaleString=function(_locale,opts){return window.__locale.call(this,'en-US',opts);};window.__clock=Date.now;void 0");
  for(const [h,m,literal]of [[0,0,'00:00'],[12,0,'12:00'],[23,45,'23:45']]){
   await js(`Date.now=()=>new Date(2032,1,3,${h},${m}).getTime();void 0`);await input('#dCommentInput','Часы '+literal);await key('Enter');const c=disk().tasks[0].comments.find(c=>c.text==='Часы '+literal);assert.ok(c);assert.equal(c.createdAt,new Date(2032,1,3,h,m).getTime());assert.equal(c.updatedAt,null);const sel='.comment[data-comment-id="'+c.id+'"]';assert.ok(await js(`document.querySelector(${JSON.stringify(sel+' .comment-time')}).textContent.includes(${JSON.stringify(literal)})`));assert.equal(await js(`document.querySelector(${JSON.stringify(sel+' .comment-edited')})`),null);
  }
  const c=disk().tasks[0].comments.find(c=>c.text==='Часы 12:00');const order=disk().tasks[0].comments.map(c=>c.id);const sel='.comment[data-comment-id="'+c.id+'"]';await pointer(sel+' .comment-edit');await pointer('.comment-save');assert.deepEqual(disk().tasks[0].comments.find(x=>x.id===c.id),c,'No-op edit preserves date');await pointer(sel+' .comment-edit');await input('.comment-edit-input','Часы исправлены');await js('Date.now=()=>new Date(2032,1,3,23,55).getTime();void 0');await pointer('.comment-save');const edited=disk().tasks[0].comments.find(x=>x.id===c.id);assert.equal(edited.createdAt,c.createdAt);assert.equal(edited.updatedAt,new Date(2032,1,3,23,55).getTime());assert.deepEqual(disk().tasks[0].comments.map(c=>c.id),order);assert.ok(await js(`document.querySelector(${JSON.stringify(sel+' .comment-time')}).textContent.includes('23:55')`));assert.equal(await js(`document.querySelector(${JSON.stringify(sel+' .comment-time')}).title`),'Последнее изменение');assert.equal(await js(`!!document.querySelector(${JSON.stringify(sel+' .comment-edited')})`),true);
  await js('Date.now=window.__clock;delete window.__clock;Date.prototype.toLocaleString=window.__locale;delete window.__locale;void 0');
 });
 await run('drafts',async()=>{
  await input('#dCommentInput','Новый черновик A\n');await pointer('.comment-edit');await input('.comment-edit-input','Незаконченная правка A');await open('b');assert.equal(await js("document.querySelector('#dCommentInput').value"),'');await input('#dCommentInput','Отдельный черновик B');await open('a');assert.equal(await js("document.querySelector('#dCommentInput').value"),'Новый черновик A\n');assert.equal(await js("document.querySelector('.comment-edit-input').value"),'Незаконченная правка A');
  await eventually(()=>disk().tasks[0].commentEditDraft?.text==='Незаконченная правка A'&&disk().tasks[1].commentDraft?.text==='Отдельный черновик B','Both task drafts must persist');
 });
 await run('duplicate',async()=>{
  const before=disk().tasks[0];await pointer('#dMore');const duplicate=await js("[...document.querySelectorAll('.menu-item')].find(e=>e.textContent.includes('Duplicate'))?.outerHTML");assert.ok(duplicate);await js("[...document.querySelectorAll('.menu-item')].find(e=>e.textContent.includes('Duplicate')).click()");await eventually(()=>disk().tasks.length===3,'Duplicate persists');const copy=disk().tasks.find(t=>t.id!=='a'&&t.id!=='b');assert.equal(copy.commentDraft,null);assert.equal(copy.commentEditDraft,null);assert.deepEqual(copy.comments.map(({id,...c})=>c),before.comments.map(({id,...c})=>c));assert.ok(copy.comments.every(c=>!before.comments.some(old=>old.id===c.id)));
 });
 await run('layout',async()=>{
  win.setResizable(true);win.setSize(780,360);win.setResizable(false);await delay(250);assert.equal(win.getBounds().height,360);assert.equal(await js('innerHeight'),360);
  await js("document.querySelector('#dCommentForm').scrollIntoView({block:'end'})");await delay(100);const geometry=await js("(()=>{const area=document.querySelector('.detail-scroll').getBoundingClientRect(),input=document.querySelector('#dCommentInput').getBoundingClientRect(),send=document.querySelector('#dCommentSend').getBoundingClientRect(),head=document.querySelector('.detail-head').getBoundingClientRect();return {area:area.toJSON(),input:input.toJSON(),send:send.toJSON(),head:head.toJSON(),overflow:document.querySelector('.detail-scroll').scrollWidth>document.querySelector('.detail-scroll').clientWidth};})()");assert.equal(geometry.overflow,false);for(const r of [geometry.input,geometry.send]){assert.ok(r.height>0&&r.top>=geometry.area.top-1&&r.bottom<=geometry.area.bottom+1,'Form controls must fit low scroll viewport: '+JSON.stringify(geometry));}fs.writeFileSync(path.join(runtime,'comments-layout-low.png'),(await win.webContents.capturePage()).toPNG());fs.writeFileSync(path.join(runtime,'comments-layout-geometry.json'),JSON.stringify({bounds:win.getBounds(),...geometry},null,2));await pointer('#dCommentInput');await pointer('#dCommentSend');win.setResizable(true);win.setSize(780,620);win.setResizable(false);
 });
 for (const action of ['publish','edit']) await run('undo-clear-'+action,async()=>{
  await open('a');
  if(!disk().tasks.find(t=>t.id==='b').done){
   await pointer('.task[data-id="b"] .check');
   await eventually(()=>disk().tasks.find(t=>t.id==='b').done,'Completed witness persists before clearing');
  }
  const removed=disk().tasks.find(t=>t.id==='b');
  if(action==='publish')await input('#dCommentInput','Публикация после очистки');
  else{if(!await js("!!document.querySelector('.comment-edit-input')"))await pointer('.comment-edit');await input('.comment-edit-input','Правка после очистки');}
  await delay(350);
  await pointer('#btnMenu');
  const menuIndex=await js("[...document.querySelector('#menuLayer .menu').children].findIndex(e=>e.classList.contains('menu-item')&&e.textContent.includes('Clear completed in this list'))");assert.ok(menuIndex>=0);
  await pointer('#menuLayer .menu > :nth-child('+(menuIndex+1)+')');
  for(let i=0;i<25&&disk().tasks.some(t=>t.id==='b');i++)await delay(50);
  assert.equal(disk().tasks.some(t=>t.id==='b'),false,'Completed task must reach deleted state on disk before Undo');
  if(action==='publish')await pointer('#dCommentSend');else await pointer('.comment-save');
  const confirmed=disk();const saved=confirmed.tasks.find(t=>t.id==='a');
  assert.ok(saved.comments.some(c=>c.text===(action==='publish'?'Публикация после очистки':'Правка после очистки')),'Publication/edit must already be confirmed before Undo');
  assert.equal(await js("document.querySelector('#toast').classList.contains('show')&&document.querySelector('#toast button')?.textContent==='Undo'"),true,'Undo must still be live');
  await pointer('#toast button');
  await eventually(()=>disk().tasks.some(t=>t.id==='b'),'Undo restores completed witness');
  assert.deepEqual(disk().tasks.find(t=>t.id==='b'),removed,'Undo restores full removed task');
  for(const current of confirmed.tasks)assert.deepEqual(disk().tasks.find(t=>t.id===current.id),current,'Undo must retain current surviving task '+current.id+' after '+action);
  assert.deepEqual(await js("[...document.querySelectorAll('#dComments .comment-text')].map(e=>e.textContent)"),saved.comments.map(c=>c.text),'Rendered history and disk agree after Undo');
 });
 // Leave deterministic drafts for the next completely separate Electron process.
 if(!requested){await open('a');await input('#dCommentInput','Новый черновик A\n');if(!await js("!!document.querySelector('.comment-edit-input')"))await pointer('.comment-edit');await input('.comment-edit-input','Незаконченная правка A');await eventually(()=>disk().tasks[0].commentDraft?.text==='Новый черновик A\n'&&disk().tasks[0].commentEditDraft?.text==='Незаконченная правка A','Restart fixture saved');}
 finish();
 }catch(e){finish(e);}
 });
});
require(path.resolve(__dirname,'..','main.js'));
