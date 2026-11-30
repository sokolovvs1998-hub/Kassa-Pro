const {test}=require('node:test');
const assert=require('node:assert/strict');
const {bulkCategory,updateCategoryRule,categoryRule,transferCandidates,mergeTransfer,splitTransfer,accountDelta,walletFlow,reviewImport}=require('../src/finance/core.js');
const accounts=[{id:'a',cur:'₽'},{id:'b',cur:'₽'}],out={id:'o',type:'exp',src:'a',sum:100,date:'2026-11-30',bank:'A',note:'Перевод',ref:'11',cat:'Другое'},inc={id:'i',type:'inc',dst:'b',sum:100,date:'2026-11-30',bank:'B',note:'СБП',ref:'22',cat:'Другое'};
test('bulk edit preserves all unrelated fields and original records',()=>{
 const r=bulkCategory([out,inc],['o'],'exp','Еда');assert.equal(r.changed,1);assert.deepEqual(r.rows[0],{...out,cat:'Еда'});assert.equal(r.rows[1],inc);assert.equal(out.cat,'Другое');
});
test('bulk cannot modify income or transfer in expense selection',()=>assert.throws(()=>bulkCategory([out,inc],['o','i'],'exp','Еда')));
test('bulk stale selection rejected',()=>assert.throws(()=>bulkCategory([out],['missing'],'exp','Еда')));
test('rule update resolves conflicts and removes all matching duplicates',()=>{
 const r=updateCategoryRule([{key:'a',cat:'Еда'},{key:'a',cat:'Связь'},{key:'b',cat:'Кафе'}],'a','Транспорт');
 assert.equal(categoryRule('a',r),'Транспорт');assert.equal(r.length,2);assert.equal(categoryRule('a',updateCategoryRule(r,'a',null)),null);
});
test('only mutually unambiguous exact-date pairs offered',()=>{
 assert.equal(transferCandidates([out,inc]).length,1);assert.equal(transferCandidates([out,inc,{...inc,id:'i2'}]).length,0);assert.equal(transferCandidates([out,{...inc,date:'2026-12-01'}]).length,0);
});
test('FX and linked plan entries are never paired',()=>{
 assert.equal(transferCandidates([out,{...inc,fx:{cur:'USD'}}]).length,0);assert.equal(transferCandidates([{...out,planId:'p'},inc]).length,0);
});
test('merge and split preserve balances and bank fingerprints',()=>{
 const tx=mergeTransfer([out,inc],'o','i','m',accounts,'₽');assert.equal(tx.length,1);assert.equal(accountDelta('a',tx),-100);assert.equal(accountDelta('b',tx),100);assert.equal(walletFlow(tx[0]),0);
 assert.equal(reviewImport([out],tx,'A','a').duplicates,1);assert.deepEqual(splitTransfer(tx,'m',accounts),[out,inc]);
});
test('split refuses changed amounts and missing accounts',()=>{
 const tx=mergeTransfer([out,inc],'o','i','m',accounts,'₽');assert.throws(()=>splitTransfer([{...tx[0],sum:110}],'m',accounts));assert.throws(()=>splitTransfer(tx,'m',[accounts[0]]));
});
