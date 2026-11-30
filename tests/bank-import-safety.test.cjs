const {test}=require('node:test');
const assert=require('node:assert/strict');
const {reviewImport,createStorageAdapter}=require('../src/finance/core.js');
const {createStorage}=require('../src/finance/sqlite-storage.js');
const old={id:'a',date:'2026-11-30',type:'exp',sum:100,note:'Кафе · Кофейня',bank:'A',src:'cash',ref:'1234'};
test('cross-format amount match with altered description is flagged',()=>{
 const r=reviewImport([{...old,note:'Кофейня',ref:undefined}],[old],'A','cash');
 assert.equal(r.pending.length,1);assert.equal(r.pending[0].possibleDuplicate,true);
});
test('manual transaction in same account requires review',()=>{
 const r=reviewImport([{...old,ref:undefined}],[{...old,bank:undefined,ref:undefined}],'A','cash');
 assert.equal(r.pending[0].possibleDuplicate,true);
});
test('distinct accounts do not produce ambiguous matches',()=>{
 const r=reviewImport([{...old,ref:undefined}],[old],'A','other');assert.equal(r.pending[0].possibleDuplicate,false);
});
test('distinct referenced purchases remain selectable',()=>{
 const r=reviewImport([{...old,ref:'5678'}],[old],'A','cash');assert.equal(r.pending[0].possibleDuplicate,false);
});
test('extra identical purchase without reference is preserved',()=>{
 const a={...old,ref:undefined};const r=reviewImport([a,a],[a],'A','cash');
 assert.equal(r.duplicates,1);assert.equal(r.pending[0].possibleDuplicate,false);
});
test('atomic import failure leaves database and recovery slots unchanged',()=>{
 const key='kassa_pro_v2',db={txs:[],accounts:[],settings:{}},legacy={getItem:k=>k===key?JSON.stringify(db):null};
 let snapshot=null,fail=false;
 const native={read:()=>snapshot,compareAndSet:(scope,expected,next)=>{if(fail||snapshot!==expected)return false;snapshot=next;return true;}};
 const s=createStorageAdapter(createStorage(legacy,native,key),key),prior=snapshot;
 fail=true;assert.throws(()=>s.importBatch({...db,txs:[{id:'x',date:'2026-11-30',type:'exp',sum:1}]}));assert.equal(snapshot,prior);
 fail=false;s.importBatch({...db,txs:[{id:'x',date:'2026-11-30',type:'exp',sum:1}]});
 assert.equal(JSON.parse(s.read()).txs.length,1);assert.equal(JSON.parse(snapshot)[key+'_before_bank_import'],JSON.stringify(db));
});
