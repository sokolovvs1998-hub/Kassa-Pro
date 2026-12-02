const {test}=require('node:test');
const assert=require('node:assert/strict');
const {cashNavigator}=require('../src/finance/core.js');
const today='2026-12-01';
test('spend limit reserves every prefix, including expenses before same-day income',()=>{
 const events=[{day:2,type:'exp',sum:800},{day:2,type:'inc',sum:5000}];
 const model=cashNavigator(today,1000,events,100,7);
 assert.equal(model.daily,33.33);
 assert.equal(model.limitingDay,2);
 for(const row of model.rows)assert.ok(row.low-model.daily*(row.day+1)>=100-1e-8);
});
test('cash gap and reserve breach are distinguished',()=>{
 const events=[{day:0,type:'exp',sum:1100},{day:0,type:'inc',sum:2000}];
 const model=cashNavigator(today,1000,events,100,30);
 assert.equal(model.gap.day,0);assert.equal(model.daily,0);assert.equal(model.end,1900);
 assert.equal(cashNavigator(today,50,[],100,7).gap,null);
 assert.equal(cashNavigator(today,50,[],100,7).reserveBreach.day,0);
});
test('ninety-day timeline crosses year and includes its final day',()=>{
 const events=[{day:90,type:'exp',sum:100},{day:91,type:'exp',sum:9000}];
 const before=JSON.stringify(events),model=cashNavigator(today,1010,events,0,90);
 assert.equal(model.rows.length,91);assert.equal(model.rows.at(-1).date,'2027-03-01');
 assert.equal(model.daily,10);assert.equal(model.end,910);assert.equal(JSON.stringify(events),before);
});
test('invalid input fails explicitly',()=>{
 for(const args of [[today,NaN,[],0,7],[today,10,[],0,91],[today,10,[{day:0,type:'exp',sum:-2}],0,7]]){
  assert.throws(()=>cashNavigator(...args));
 }
});
test('simulations change copies of future cash events only',()=>{
 const {simulateCash}=require('../src/finance/core.js');
 const events=[{day:5,type:'inc',sum:1000},{day:10,type:'exp',sum:400}],before=JSON.stringify(events);
 const scenario=simulateCash(today,500,events,50,30,{purchase:100,incomeChange:10,expenseChange:-25});
 assert.equal(scenario.end,1200);assert.equal(JSON.stringify(events),before);
 assert.equal(cashNavigator(today,500,events,50,30).end,1100);
 assert.throws(()=>simulateCash(today,500,events,50,30,{expenseChange:-101}));
});
