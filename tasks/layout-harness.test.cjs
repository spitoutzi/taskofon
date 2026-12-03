// Qualify selection at the real entrypoint and the exact report finalizer.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const path=require('node:path');
const fs=require('node:fs');
const vm=require('node:vm');
const root=path.resolve(__dirname,'..'),entry=path.join(__dirname,'layout-smoke.cjs');
for(const [name,value] of [['unknown','motoin'],['empty',''],['duplicate','motion,motion'],['empty member','motion,']])test('layout rejects '+name,()=>{
 const child=spawnSync('xvfb-run',['-a',path.join(root,'node_modules/.bin/electron'),entry,'--case='+value],{cwd:root,encoding:'utf8',timeout:25000});
 assert.equal(child.error,undefined,'Selection must exit, not time out');assert.equal(child.status,1,child.stdout+child.stderr);assert.match(child.stdout+child.stderr,/Invalid layout scenario selection/);
});
test('layout report rejects missing, extra, duplicate, empty and failed results',()=>{
 const source=fs.readFileSync(entry,'utf8'),body=source.slice(source.indexOf('function finish(error){'),source.indexOf("app.on('browser-window-created'"));
 for(const [names,valid] of [[['motion','rapid'],true],[['rapid','motion'],true],[[],false],[['motion'],false],[['motion','motion'],false],[['motion','extra'],false]]){
  let report,exit;
  const sandbox={finished:false,deadline:0,clearTimeout(){},results:names.map(name=>({name,status:'PASS'})),expected:['motion','rapid'],errors:[],process:{platform:'test'},path,runtime:'synthetic',fs:{writeFileSync(_p,text){report=JSON.parse(text);}},console:{log(){}},app:{exit(code){exit=code;}}};
  vm.runInNewContext(body+'\nfinish();',sandbox);assert.equal(report.status,valid?'PASS':'FAIL',JSON.stringify(names));assert.equal(exit,valid?0:1,JSON.stringify(names));
 }
 for(const failure of ['result','renderer','runner']){
  let report,exit;
  const sandbox={finished:false,deadline:0,clearTimeout(){},results:[{name:'motion',status:failure==='result'?'FAIL':'PASS'}],expected:['motion'],errors:failure==='renderer'?['synthetic renderer failure']:[],process:{platform:'test'},path,runtime:'synthetic',fs:{writeFileSync(_p,text){report=JSON.parse(text);}},console:{log(){}},app:{exit(code){exit=code;}}};
  vm.runInNewContext(body+(failure==='runner'?"\nfinish(new Error('synthetic runner failure'));":"\nfinish();"),sandbox);assert.equal(report.status,'FAIL',failure);assert.equal(exit,1,failure);
 }
});

// Run the actual frame oracle in isolation; a rounded radius is not motion.
function motionSamples(direction='open') {
 const rows=[
  {t:0,w:780,cardX:10,cardWidth:760,clipPath:'inset(0px 0px 0px calc(100% - 380px) round 18px)',detailX:391,tabsX:1000,tabsW:378,scroll:200,clip:18},
  {t:100,w:780,cardX:10,cardWidth:760,clipPath:'inset(0px 0px 0px calc(50% - 190px) round 18px)',detailX:201,tabsX:1000,tabsW:378,scroll:200,clip:18},
  {t:260,w:780,cardX:10,cardWidth:760,clipPath:'inset(0px 0px 0px 0% round 18px)',detailX:11,tabsX:1000,tabsW:378,scroll:200,clip:18}
 ];return direction==='open'?rows:rows.reverse();
}
async function frameOracle(samples,direction='open') {
 const source=fs.readFileSync(entry,'utf8'),body=source.match(/ async function frames\(direction\)\{[^\n]*\}/)?.[0];assert.ok(body,'Actual frame oracle definition');
 const helper=path.join(__dirname,'layout-motion-oracle.cjs'),oracle=fs.existsSync(helper)?require(helper):{};
 const sandbox={assert,...oracle,delay:async()=>{},js:async()=>samples,fs:{writeFileSync(){}},path,runtime:'synthetic',near:(a,b,label)=>assert.ok(Math.abs(a-b)<=1,label)};
 return vm.runInNewContext(body+'\nframes('+JSON.stringify(direction)+');',sandbox);
}
test('motion oracle accepts correct left reveal and reverse',async()=>{await frameOracle(motionSamples());await frameOracle(motionSamples('close'),'close');});
test('motion oracle rejects right-side clipping despite the same rounded radius',async()=>{
 const s=motionSamples();s.forEach((f,i)=>{f.clipPath=['inset(0px 380px 0px 0px round 18px)','inset(0px 190px 0px 0px round 18px)','inset(0px 0px 0px 0px round 18px)'][i];});await assert.rejects(frameOracle(s));
});
test('motion oracle rejects a backwards detail transform',async()=>{const s=motionSamples();[s[0].detailX,s[2].detailX]=[11,391];await assert.rejects(frameOracle(s));});
test('motion oracle rejects a static rounded shape',async()=>{const s=motionSamples();s.forEach(f=>{f.clipPath='inset(0px round 18px)';f.detailX=11;});await assert.rejects(frameOracle(s));});
test('motion oracle requires the expected endpoint positions',async()=>{const s=motionSamples();s[2].detailX=101;s[2].clipPath='inset(0px 0px 0px 90px round 18px)';await assert.rejects(frameOracle(s));});
test('motion oracle rejects added right clipping with an otherwise correct left trajectory',async()=>{const s=motionSamples();s[1].clipPath='inset(0px 30px 0px 190px round 18px)';await assert.rejects(frameOracle(s),/Right clipping/);});
test('motion oracle rejects a mid-transition reversal despite correct endpoints',async()=>{const s=motionSamples();s.splice(2,0,{...s[1],t:180,clipPath:'inset(0px 0px 0px 250px round 18px)',detailX:261});await assert.rejects(frameOracle(s),/direction/);});
