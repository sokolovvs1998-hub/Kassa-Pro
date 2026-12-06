const test=require('node:test'),assert=require('node:assert/strict');
const {budgetPulse,expenseSeries,cashNavigator}=require('../src/finance/core.js');
test('pulse prioritizes low before same-day income, reserve, then confirmed category overrun',()=>{
 const p={available:100,obligations:0,reserve:20,points:[{low:-1,balance:200}],next:{}};
 const state=(limit=9)=>budgetPulse(p,{rows:[{category:'A',amount:10}]},{A:limit});
 assert.equal(state(),'risk');p.points[0].low=19;
 assert.equal(state(),'reserve');p.points[0].low=20;
 assert.equal(state(),'over');assert.equal(state(10),'ok');
 p.next=null;assert.equal(state(0),'setup');p.available=-1;assert.equal(state(),'risk');
});
test('expense series stops at cutoff and excludes other months and transfers',()=>{
 const tx=(date,type='exp')=>({date,type,sum:10});
 const rows=[tx('2026-10-02'),tx('2026-10-03'),tx('2026-10-04'),tx('2026-09-01'),tx('2026-10-01','move')];
 assert.deepEqual(expenseSeries(rows,'2026-10',3),[0,10,20]);
 assert.deepEqual(expenseSeries(rows,'2026-10',1),[]);
});
test('income today has a one-day budget and excludes tomorrow',()=>{
 assert.equal(cashNavigator('2026-12-06',100,[{day:0,type:'inc',sum:10},{day:1,type:'exp',sum:100}],20,0).daily,80);
});
