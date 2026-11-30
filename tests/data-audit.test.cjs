const {test}=require('node:test');
const assert=require('node:assert/strict');
const {dataAudit,createStorageAdapter}=require('../src/finance/core.js');
const base={txs:[],accounts:[],settings:{cur:'₽'}};
test('audit is read-only and flags review items',()=>{
 const db={...base,txs:[{id:'a',type:'exp',date:'2026-12-01',sum:0,src:'missing'}]};
 const before=JSON.stringify(db),r=dataAudit(db,'2026-11-30');
 assert.deepEqual(r.findings.map(x=>x.key),['future','zero','unclassified','dangling']);assert.equal(JSON.stringify(db),before);
});
test('repeated references are scoped by bank and account',()=>{
 const t={bank:'A',src:'a',ref:'r',date:'2026-11-30',sum:1,type:'exp',cat:'Еда'};
 const r=dataAudit({...base,accounts:[{id:'a'},{id:'b'}],txs:[t,{...t},{...t,bank:'B'},{...t,src:'b'}]},'2026-11-30');
 assert.equal(r.findings.find(x=>x.key==='bank-ref').count,1);
});
test('recovery copies exclude corrupted and missing slots',()=>{
 const key='db',map=new Map([[key,JSON.stringify(base)],[key+'_last_good',JSON.stringify(base)],[key+'_before_restore','bad']]);
 const storage={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};
 const a=createStorageAdapter(storage,key);
 assert.equal(a.recoveryCopies().length,1);a.guardedBatch({...base,txs:[{id:'x',date:'2026-11-30',type:'inc',sum:10}]},'_before_transfer');
 assert.equal(a.recoveryCopies().find(x=>x.suffix==='_before_transfer').count,0);
 assert.equal(JSON.parse(a.read()).txs.length,1);
});
