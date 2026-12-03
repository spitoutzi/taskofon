const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const file=path.join(__dirname,'../src/window-shape.cjs');
// A missing implementation is an explicit behavioral RED, not an import error.
const shape=fs.existsSync(file)?require(file).windowShape:()=>[];
const viewport={width:780,height:680};
const card={x:390,y:10,width:380,height:660,radius:18};
const contains=(rs,x,y)=>rs.some(r=>x>=r.x&&y>=r.y&&x<r.x+r.width&&y<r.y+r.height);
test('closed card excludes invisible left surface and rounded corners, keeps header/list',()=>{
 const rs=shape([card],viewport,1);
 assert.equal(contains(rs,200,200),false);
 assert.equal(contains(rs,390,10),false);
 assert.equal(contains(rs,410,12),true,'visible top edge');
 assert.equal(contains(rs,400,40),true,'drag header');
 assert.equal(contains(rs,760,650),true,'list/composer');
 assert.equal(contains(rs,775,200),false,'outer gutter');
});
test('expanded and intermediate card expose only the current reveal',()=>{
 for(const [x,hidden,visible] of [[10,-1,30],[200,190,220]]){
  const rs=shape([{...card,x,width:770-x}],viewport,1);
  assert.equal(contains(rs,hidden,200),false);
  assert.equal(contains(rs,visible,200),true);
  assert.equal(contains(rs,750,200),true);
 }
});
test('sibling menu outside card is added, then removed without leaving an invisible input region',()=>{
 const menu={x:120,y:80,width:200,height:240,radius:12};
 assert.equal(contains(shape([card,menu],viewport,1),150,120),true);
 assert.equal(contains(shape([card],viewport,1),150,120),false);
});
test('zoom converts CSS pixels to native DIP, clamps overhanging overlays',()=>{
 const rs=shape([{x:300,y:-20,width:400,height:120,radius:0}],viewport,1.25);
 assert.equal(contains(rs,374,60),false);
 assert.equal(contains(rs,375,60),true);
 assert.equal(contains(rs,779,124),true);
 assert.equal(contains(rs,779,125),false);
 for(const r of rs){assert.ok(r.x>=0&&r.y>=0&&r.x+r.width<=780&&r.y+r.height<=680);for(const n of Object.values(r))assert.ok(Number.isInteger(n));}
});
test('mini card does not leave a full-height input region',()=>{
 const rs=shape([{...card,height:56}],{width:780,height:78},1);
 assert.equal(contains(rs,500,40),true);
 assert.equal(contains(rs,500,70),false);
});
test('malformed, unbounded and empty shapes are rejected, never reset to full rectangle',()=>{
 for(const rects of [[],[null],[{...card,x:NaN}],[{...card,width:-1}],Array(33).fill(card),[{...card,x:900}]])assert.throws(()=>shape(rects,viewport,1));
 for(const zoom of [0,NaN,Infinity,-1])assert.throws(()=>shape([card],viewport,zoom));
});
