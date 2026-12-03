// Real persistence code and real disposable files; Electron startup is not run.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const root = path.resolve(__dirname, '..');
const runtime = path.join(__dirname, '.runtime');
fs.mkdirSync(runtime, { recursive: true });
const oldText = '  Прежняя заметка\r\n📝 e\u0301 <b>текст</b>\n  ';
const comment = (extra = {}) => ({ id: 'existing', text: 'Уже опубликовано', createdAt: 1700000000000, updatedAt: null, source: 'user', ...extra });
const legacy = (extra = {}) => ({ version: 1, activeCat: 'c', categories: [{ id: 'c', name: 'Тест', icon: '📝' }], tasks: [{ id: 't', catId: 'c', title: 'Синтетическая задача', notes: oldText, tags: [], subtasks: [], createdAt: 1700000000000, ...extra }], untouched: { value: 'Сохранить' } });
const modern = () => { const d = legacy({ comments: [comment()], commentDraft: null, commentEditDraft: null }); d.version = 2; delete d.tasks[0].notes; return d; };
function harness(data, fail = () => false, raw) {
  const dir = fs.mkdtempSync(path.join(runtime, 'comments-storage-'));
  const profile = path.join(dir, 'Task Nest ZI'); fs.mkdirSync(profile);
  const file = path.join(profile, 'tasknest.json');
  const bytes = raw || JSON.stringify(data, null, 3) + '\n'; fs.writeFileSync(file, bytes);
  fs.writeFileSync(path.join(profile, 'window.json'), '{"v2":true,"autoStartInit":true,"autoStart":false}');
  const paths = { appData: dir, userData: profile };
  const handlers = {};
  const lifecycle = {};
  const app = { setName() {}, getPath: k => paths[k], setPath: (k,v) => { paths[k] = v; }, whenReady: () => ({ then() {} }), requestSingleInstanceLock: () => true, on:(name,fn)=>{lifecycle[name]=fn;} };
  const wrappedFs = new Proxy(fs, { get(target,key) { const value = target[key]; if(typeof value !== 'function') return value; return (...args) => { if(fail(key,args,profile)) throw Object.assign(new Error('Synthetic filesystem refusal'), { code:'EACCES' }); return value(...args); }; } });
  const nativeRequire = createRequire(path.join(root, 'main.js'));
  const sandbox = { console, process, Buffer, __dirname:root, setTimeout, clearTimeout, Int32Array, SharedArrayBuffer, Atomics:{ wait(){} }, require: name => name === 'electron' ? { app, ipcMain:{handle:(n,f)=>{handlers[n]=f;},on:(n,f)=>{handlers[n]=f;}} } : name === 'fs' ? wrappedFs : nativeRequire(name) };
  vm.runInNewContext(fs.readFileSync(path.join(root,'main.js'),'utf8') + '\n;globalThis.subject = {loadData,saveData};', sandbox, { filename:'main.js' });
  const clean = value => JSON.parse(JSON.stringify(value));
  return { dir, profile, file, bytes, handlers, quit:()=>lifecycle['before-quit'](), load:()=>clean(sandbox.subject.loadData()), save:d=>sandbox.subject.saveData(d), disk:()=>JSON.parse(fs.readFileSync(file,'utf8')), archives:()=>fs.readdirSync(profile).filter(n=>n.includes('.pre-comments-')), raw:()=>fs.readFileSync(file,'utf8') };
}
test('legacy text migrates once with unknown date and exact original archive', () => {
  const h=harness(legacy()); const r=h.load(); assert.equal(r.status,'ok'); assert.equal(r.data.version,2);
  const t=r.data.tasks[0]; assert.equal(t.comments.length,1); assert.equal(t.comments[0].text,oldText); assert.equal(t.comments[0].createdAt,null); assert.equal(t.comments[0].updatedAt,null); assert.equal(t.comments[0].source,'legacy-notes'); assert.ok(t.comments[0].id); assert.equal('notes' in t,false); assert.equal(t.commentDraft,null); assert.equal(t.commentEditDraft,null); assert.deepEqual(r.data.untouched,{value:'Сохранить'});
  assert.equal(h.archives().length,1); assert.equal(fs.readFileSync(path.join(h.profile,h.archives()[0]),'utf8'),h.bytes); assert.deepEqual(h.disk(),r.data);
  const again=h.load(); assert.deepEqual(again.data,r.data); assert.equal(h.archives().length,1);
});
test('mixed file retains both distinct histories and deduplicates exact legacy source', () => {
  for(const same of [false,true]) {
    const existing=comment({id:'older-legacy',source:'legacy-notes',createdAt:null,text:same?oldText:'Другая старая заметка'});
    const h=harness(legacy({comments:[existing,comment()],commentDraft:{id:'draft',text:'  черновик\n'},commentEditDraft:{commentId:'existing',text:'Правка'}}));
    const r=h.load(); assert.equal(r.status,'ok'); assert.equal(r.data.version,2); const t=r.data.tasks[0];
    assert.equal(t.comments.length,same?2:3); assert.equal(t.comments[0].text,oldText); assert.deepEqual(t.comments.slice(same?0:1),[existing,comment()]); assert.equal(t.commentDraft.text,'  черновик\n'); assert.deepEqual(h.load().data,r.data);
  }
});
test('archive refusal blocks migration and all save paths without modifying original', () => {
  const h=harness(legacy(),(op,args)=>['writeFileSync','copyFileSync','openSync'].includes(op)&&String(args[0]||args[1]).includes('.pre-comments-'));
  assert.equal(h.load().status,'error'); assert.equal(h.raw(),h.bytes); assert.equal(h.save(modern()),false); assert.equal(h.raw(),h.bytes);
});
test('rename refusal leaves original intact and does not leave a recoverable rejected temporary', () => {
  const h=harness(legacy(),op=>op==='renameSync'); assert.equal(h.load().status,'error'); assert.equal(h.raw(),h.bytes); assert.equal(fs.existsSync(h.file+'.tmp'),false);
});
test('unsupported version is not silently replaced by older backup or overwritten', () => {
  const d=modern();d.version=9;const h=harness(d); fs.writeFileSync(path.join(h.profile,'tasknest.bak.json'),JSON.stringify(legacy()));
  assert.equal(h.load().status,'error');assert.equal(h.raw(),h.bytes);assert.equal(h.save(modern()),false);assert.equal(h.raw(),h.bytes);
});
for(const [name,mutate] of [
 ['non-string notes',d=>{d.tasks[0].notes=4;}],
 ['invalid comments array',d=>{d.tasks[0].comments={};}],
 ['duplicate comment ids',d=>{d.tasks[0].comments=[comment(),comment()];}],
 ['invalid comment text',d=>{d.tasks[0].comments=[comment({text:3})];}],
 ['invalid date',d=>{d.tasks[0].comments=[comment({createdAt:'yesterday'})];}],
 ['invalid draft',d=>{d.tasks[0].commentDraft={id:'draft',text:4};}],
 ['unknown edit target',d=>{d.tasks[0].commentEditDraft={commentId:'missing',text:'Правка'};}],
]) test('load refuses '+name+' without lossy normalization',()=>{
 const d=legacy();mutate(d);const h=harness(d);assert.equal(h.load().status,'error');assert.equal(h.raw(),h.bytes);
});
test('new format saves with acknowledgement and refuses invalid nested fields', async () => {
 const h=harness(modern());assert.equal(h.load().status,'ok');const good=modern();good.tasks[0].commentDraft={id:'draft',text:'\n'};
 assert.equal(h.save(good),true);assert.deepEqual(h.disk(),good);
 const wrong=structuredClone(good);wrong.tasks[0].comments[0].updatedAt=-1;
 assert.equal(h.save(wrong),false);assert.deepEqual(h.disk(),good);
 assert.equal(typeof h.handlers['data:save-confirmed'],'function','Confirmed IPC endpoint must exist');
 assert.equal(await h.handlers['data:save-confirmed']({},good),true);
});
test('failed publication does not poison last successful state or overwrite primary', () => {
 let refuse=false;const h=harness(modern(),(op)=>refuse&&op==='renameSync');h.load();const good=modern();assert.equal(h.save(good),true);
 refuse=true;const bad=modern();bad.tasks[0].comments.push(comment({id:'next',text:'Отклонённая публикация'}));assert.equal(h.save(bad),false);assert.deepEqual(h.disk(),good);assert.equal(fs.existsSync(h.file+'.tmp'),false);
});
// Post-implementation boundary hardening; not attributed to the initial RED.
test('absent version and mixed v2 retain exact text and pure v2 rejects omitted fields',()=>{
 for(const version of [undefined,2]){const d=legacy();if(version===undefined)delete d.version;else d.version=version;const h=harness(d);assert.equal(h.load().data.tasks[0].comments[0].text,oldText);}
 for(const key of ['comments','commentDraft','commentEditDraft']){const d=modern();delete d.tasks[0][key];const h=harness(d);assert.equal(h.load().status,'error',key);assert.equal(h.raw(),h.bytes);}
});
test('strict nested schema rejects missing fields and invalid date/draft combinations',()=>{
 const {validateData}=require('../src/comments-data.cjs');
 for(const key of ['id','text','createdAt','updatedAt','source']){const d=modern();delete d.tasks[0].comments[0][key];assert.throws(()=>validateData(d),Error,key);}
 for(const extra of [{createdAt:null},{createdAt:NaN},{createdAt:8640000000000001},{updatedAt:1699999999999},{updatedAt:1.5},{text:' \n '},{source:'unknown'}]){const d=modern();Object.assign(d.tasks[0].comments[0],extra);assert.throws(()=>validateData(d),Error,JSON.stringify(extra));}
 const d=modern();d.tasks[0].commentDraft={id:'existing',text:'collision'};assert.throws(()=>validateData(d));
});
test('legacy whitespace survives and migration never mutates its input',()=>{
 const {migrateData}=require('../src/comments-data.cjs');const d=legacy({notes:' \n\t '});const before=structuredClone(d);const r=migrateData(d);assert.deepEqual(d,before);assert.equal(r.data.tasks[0].comments[0].text,' \n\t ');
});
for(const candidate of ['tasknest.bak.json','tasknest.json.tmp'])test('corrupt primary recovery from '+candidate+' archives both source files exactly',()=>{
 const h=harness(modern());const corrupt='{"broken":';fs.writeFileSync(h.file,corrupt);const source=JSON.stringify(legacy(),null,4)+'\n';fs.writeFileSync(path.join(h.profile,candidate),source);
 const r=h.load();assert.equal(r.status,'ok');assert.equal(r.data.version,2);assert.equal(r.data.tasks[0].comments[0].text,oldText);assert.deepEqual(h.disk(),r.data);
 const preserved=fs.readdirSync(h.profile).filter(n=>n.includes('.corrupt-'));assert.equal(preserved.length,1);assert.equal(fs.readFileSync(path.join(h.profile,preserved[0]),'utf8'),corrupt);assert.equal(fs.readFileSync(path.join(h.profile,h.archives()[0]),'utf8'),source);
});
test('corrupt-primary archive refusal prevents fallback publication',()=>{
 const h=harness(modern(),(op,args)=>op==='writeFileSync'&&String(args[0]).includes('.corrupt-'));const corrupt='{"broken":';fs.writeFileSync(h.file,corrupt);fs.writeFileSync(path.join(h.profile,'tasknest.bak.json'),JSON.stringify(legacy()));assert.equal(h.load().status,'error');assert.equal(h.raw(),corrupt);assert.equal(h.save(modern()),false);
});
test('shutdown only retries detached last successful state, never rejected publication',()=>{
 let refuse=false;const h=harness(modern(),op=>refuse&&op==='renameSync');h.load();const good=modern();assert.equal(h.save(good),true);good.tasks[0].comments[0].text='Caller changed after saving';const rejected=modern();rejected.tasks[0].comments.push(comment({id:'rejected',text:'Must not reach shutdown'}));refuse=true;assert.equal(h.save(rejected),false);refuse=false;h.quit();assert.deepEqual(h.disk(),modern());
});
module.exports={ harness,legacy,modern,comment };
