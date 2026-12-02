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
 test(backend+' rejects invalid operations before changing any saved data',()=>{
  const {a}=fixture();
  a.save(updated);
  const before=a.read(),copies=a.recoveryCopies();
  assert.throws(()=>a.save({...updated,txs:[{id:'bad',type:'inc',date:'2026-02-30',sum:25}]}));
  assert.equal(a.read(),before);
  assert.deepEqual(a.recoveryCopies(),copies);
  assert.equal(a.isCurrent(),true);
 });
 test(backend+' importing the current snapshot preserves the previous restore point',()=>{
  const {a}=fixture();
  a.replace(updated);
  const copies=a.recoveryCopies();
  a.replace(updated);
  assert.deepEqual(a.recoveryCopies(),copies);
 });
}

test('browser keeps existing or absent safety copy when a guarded write runs out of space',()=>{
 for(const prior of [null,JSON.stringify({...db,extension:'older backup'})]){
  for(const suffix of ['_before_restore','_before_bank_import','_before_transfer']){
   const slot=key+suffix,m=new Map([[key,initial],[key+'_last_good','previous']]);
   if(prior!==null)m.set(slot,prior);
   const before=new Map(m);
   let full=true;
   const adapter=createStorageAdapter({
    getItem:k=>m.get(k)??null,
    setItem(k,v){if(full&&k===key)throw Error('quota');m.set(k,v);},
    removeItem:k=>m.delete(k)
   },key);
   assert.throws(()=>adapter.guardedBatch(updated,suffix),/quota/);
   assert.deepEqual(m,before);
   full=false;
   adapter.guardedBatch(updated,suffix);
   assert.equal(m.get(slot),initial);
   assert.deepEqual(JSON.parse(adapter.read()),updated);
  }
 }
});

test('repairing an unreadable opening balance retains the last readable checkpoint',()=>{
 const damaged=JSON.stringify({...db,settings:{cur:'₽',handStart:'15 рублей'}});
 const m=new Map([[key,damaged],[key+'_last_good',initial]]);
 const adapter=createStorageAdapter({
  getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)
 },key);
 adapter.replace(updated);
 assert.equal(adapter.checkpoint(),initial);
 assert.equal(m.get(key+'_before_restore'),damaged);
 assert.deepEqual(adapter.recoveryCopies().map(c=>c.suffix),['_last_good']);
});
