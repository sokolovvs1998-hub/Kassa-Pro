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

const {monthlyPlanFact,planLinkCandidates}=require('../src/finance/core.js');
test('manual future income and expense enter the monthly plan but not actuals',()=>{
 const rows=[{id:'a',type:'inc',date:'2026-12-20',sum:85000},{id:'b',type:'exp',date:'2026-12-24',sum:12000},{id:'c',type:'inc',date:'2026-12-01',sum:10000}];
 assert.deepEqual(monthlyPlanFact(rows,[],'2026-12','2026-12-08'),{income:10000,expense:0,plannedIncome:85000,plannedExpense:12000});
});
test('linked variable salary replaces estimate exactly once and next month retains estimate',()=>{
 const p={id:'p',type:'inc',name:'Зарплата',sum:100000};
 const t={id:'t',type:'inc',cat:'Зарплата',date:'2026-12-20',sum:85000};
 assert.deepEqual(planLinkCandidates(t,[p],[t]),[p]);
 const linked={...t,planId:'p',planMonth:'2026-12'};
 assert.equal(planOccurrenceDone(p,'2026-12',[linked],'2026-12-20'),true);
 assert.equal(monthlyPlanFact([linked],[p],'2026-12','2026-12-08').plannedIncome,85000);
 assert.equal(monthlyPlanFact([linked],[p],'2027-01','2026-12-08').plannedIncome,100000);
 assert.equal(monthlyPlanFact([linked],[p],'2026-12','2026-12-21').income,85000);
 assert.equal(monthlyPlanFact([linked],[p],'2026-12','2026-12-21').plannedIncome,85000);
 assert.deepEqual(planLinkCandidates({...t,id:'other'},[p],[linked]),[]);
});
test('separate income is retained; ambiguous matching must not be automatic',()=>{
 const t={id:'t',type:'inc',cat:'Зарплата',date:'2026-12-20',sum:85000};
 const p={id:'p',type:'inc',name:'Зарплата',sum:100000};
 assert.equal(monthlyPlanFact([t],[p],'2026-12','2026-12-08').plannedIncome,185000);
 assert.equal(planLinkCandidates(t,[p,{...p,id:'q'}],[t]).length,2);
 assert.deepEqual(planLinkCandidates({...t,cat:'Премия'},[p],[t]),[]);
});

test('one-off scheduled entry remains in the monthly plan after its date arrives',()=>{
 const t={id:'t',type:'inc',date:'2026-12-20',sum:85000,scheduledEntry:true};
 for(const today of ['2026-12-08','2026-12-20','2026-12-31']){
  const result=monthlyPlanFact([t],[],'2026-12',today);
  assert.equal(result.plannedIncome,85000);
  assert.equal(result.income,today>=t.date?85000:0);
 }
 assert.equal(monthlyPlanFact([t],[],'2027-01','2027-01-01').plannedIncome,0);
});
test('unlinking or deleting replacement restores recurring estimate without altering other income',()=>{
 const p={id:'p',type:'inc',name:'Зарплата',sum:100000};
 const t={id:'t',type:'inc',date:'2026-12-20',sum:85000,planId:'p',planMonth:'2026-12'};
 const other={id:'bonus',type:'inc',date:'2026-12-22',sum:5000};
 const calc=rows=>monthlyPlanFact(rows,[p],'2026-12','2026-12-08').plannedIncome;
 assert.equal(calc([t,other]),90000);
 assert.equal(calc([{...t,sum:91000},other]),96000);
 assert.equal(calc([other]),105000);
 assert.equal(calc([{...t,date:'2027-01-20',planMonth:'2027-01'},other]),105000);
});
