// Exercise the real Electron harness entrypoint: invalid selection must never be green.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
for (const [name,args] of [
  ['unknown scenario',['--case=publsih']],
  ['empty selection',['--case=']],
  ['duplicate selection',['--case=available,available']],
  ['restore with non-restore scenario',['--restore','--case=layout']],
]) test('harness refuses '+name,()=>{
  const child=spawnSync('xvfb-run',['-a',path.join(root,'node_modules/.bin/electron'),path.join(__dirname,'comments-smoke.cjs'),...args],{cwd:root,encoding:'utf8',timeout:25000});
  assert.equal(child.error,undefined,'Harness must exit, not time out');
  assert.equal(child.status,1,'Invalid selection must exit 1, never PASS: '+child.stdout+child.stderr);
  assert.match(child.stdout+child.stderr,/Invalid comments scenario selection/,'Failure must identify selection, not an unrelated runtime error');
});
// Post-fix report-boundary hardening: run the real finish function without app startup.
test('report requires an exact nonempty unique executed set',()=>{
 const source=fs.readFileSync(path.join(__dirname,'comments-smoke.cjs'),'utf8');
 const body=source.slice(source.indexOf('function finish(error){'),source.indexOf("app.on('browser-window-created'"));
 for(const [names,valid] of [[['publish','edit-time'],true],[['edit-time','publish'],true],[[],false],[['publish'],false],[['publish','publish'],false],[['publish','extra'],false]]){
  let report,exit;
  const sandbox={finished:false,deadline:0,clearTimeout(){},fs:{renameSync:null,writeFileSync:(_p,text)=>{report=JSON.parse(text);}},nativeRename(){},results:names.map(name=>({name,status:'PASS'})),expected:['publish','edit-time'],restore:false,process:{platform:'test'},errors:[],profile:'synthetic',runtime:'synthetic',path,console:{log(){}},app:{exit:code=>{exit=code;}}};
  vm.runInNewContext(body+'\nfinish();',sandbox);
  assert.equal(report.status,valid?'PASS':'FAIL',JSON.stringify(names));assert.equal(exit,valid?0:1,JSON.stringify(names));
 }
});
