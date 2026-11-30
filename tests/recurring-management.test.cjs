const {test}=require('node:test');
const assert=require('node:assert/strict');
const {recurringKey,recurringExpenses,recurringStatus,planOccurrenceDone}=require('../src/finance/core.js');
const txs=['2026-09-10','2026-10-10','2026-11-10'].map((date,i)=>({id:String(i),type:'exp',date,sum:500,note:i===1?'Netflix (по плану)':'Netflix',cat:'Связь'}));
test('normalizes generated plan notes into one recurring series',()=>{
 const r=recurringExpenses(txs,'2026-11-30');
 assert.equal(r.length,1);assert.equal(r[0].monthly,500);assert.equal(r[0].name,'Netflix');
});
test('recurring status detects existing plan and paid month',()=>{
 const r=recurringStatus(txs,[{id:'p',type:'exp',name:' NETFLIX ',sum:500}], '2026-11-30')[0];
 assert.equal(r.planId,'p');assert.equal(r.paidThisMonth,true);assert.equal(r.ignored,false);
});
test('ignored recurring suggestions remain identifiable for restore',()=>{
 const r=recurringStatus(txs,[],'2026-11-30',[recurringKey('Netflix')])[0];assert.equal(r.ignored,true);
});
test('future transaction cannot establish recurring pattern',()=>{
 assert.equal(recurringExpenses(txs,'2026-10-31').length,0);
});
test('explicit plan occurrence identity survives changed amount and month shift',()=>{
 const p={id:'p',type:'exp',name:'Rent',sum:600};
 assert.equal(planOccurrenceDone(p,'2026-12',[{type:'exp',planId:'p',planMonth:'2026-12',sum:500,date:'2026-11-30'}],'2026-11-30'),true);
 assert.equal(planOccurrenceDone(p,'2027-01',[{type:'exp',planId:'p',planMonth:'2026-12',sum:500,date:'2026-11-30'}],'2027-01-01'),false);
});
test('legacy exact planned operation is recognized, unrelated transaction is not',()=>{
 const p={id:'p',type:'exp',name:'Rent',sum:600};
 assert.equal(planOccurrenceDone(p,'2026-12',[{type:'exp',note:'Rent (по плану)',sum:600,date:'2026-11-30'}],'2026-11-30'),true);
 assert.equal(planOccurrenceDone(p,'2026-12',[{type:'exp',note:'Rent',sum:600,date:'2026-12-01'}],'2026-12-01'),false);
});
test('explicitly skipped month remains skipped',()=>assert.equal(planOccurrenceDone({lastDone:'2026-11'},'2026-11',[],'2026-11-30'),true));
