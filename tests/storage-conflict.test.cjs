const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createStorageAdapter}=require('../src/finance/core.js');
const {createStorage}=require('../src/finance/sqlite-storage.js');
const key='kassa_pro_v2',db={txs:[],settings:{cur:'₽'},accounts:[],plans:[],templates:[],rules:[]};
const initial=JSON.stringify(db),updated={...db,settings:{cur:'₽',first:1}};
for(const backend of ['browser','sqlite']){
 function fixture(){
  const m=new Map([[key,initial]]);
  const legacy={getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)};
  let snapshot=null;
  const native={read:()=>snapshot,compareAndSet:(scope,expected,next)=>{if(snapshot!==expected)return false;snapshot=next;return true;}};
  const open=()=>createStorageAdapter(backend==='browser'?legacy:createStorage(legacy,native,key),key);
  return {a:open(),b:open(),open};
 }
 test(backend+' rejects stale save even after a diagnostic read',()=>{
  const {a,b,open}=fixture();a.save(updated);b.read();
  assert.equal(b.isCurrent(),false);
  assert.throws(()=>b.save({...db,settings:{cur:'₽',second:2}}),e=>e.code==='STALE_STORAGE');
  assert.equal(JSON.parse(open().read()).settings.first,1);
 });
 test(backend+' rejects stale reset, import and restore',()=>{
  const {a,b,open}=fixture();a.save(updated);
  for(const action of ['reset','importBatch','replace'])assert.throws(()=>b[action](db),e=>e.code==='STALE_STORAGE');
  assert.equal(JSON.parse(open().read()).settings.first,1);
 });
 test(backend+' updates write baseline only after successful write',()=>{
  const {a,open}=fixture();a.save(updated);a.save({...updated,settings:{cur:'₽',second:2}});
  assert.equal(a.isCurrent(),true);assert.equal(JSON.parse(open().read()).settings.second,2);
 });
}
