const {test}=require('node:test');
const assert=require('node:assert/strict');
const {periodReport}=require('../src/finance/core.js');
const t=(date,type,sum,cat='Еда')=>({date,type,sum,cat});
const current={from:'2026-02-01',to:'2026-02-28'},previous={from:'2026-01-01',to:'2026-01-31'};
test('daily comparison adjusts for unequal calendar lengths',()=>{
 const r=periodReport([t('2026-02-01','exp',280),t('2026-01-01','exp',310)],current,previous,'2026-03-01');
 assert.equal(r.daily.current.expense,10);assert.equal(r.daily.previous.expense,10);assert.equal(r.daily.expenseChange,0);
 assert.equal(r.categories[0].dailyDelta,0);
});
test('future operations excluded and end date clipped',()=>{
 const r=periodReport([t('2026-02-01','exp',100),t('2026-02-10','exp',500),t('2026-02-02','move',50)],current,previous,'2026-02-05');
 assert.equal(r.ranges.current.to,'2026-02-05');assert.equal(r.current.days,5);assert.equal(r.current.expense,100);assert.equal(r.daily.current.expense,20);
});
test('zero-day periods have unavailable averages, not zero',()=>{
 const r=periodReport([],current,previous,'2026-01-20');
 assert.equal(r.daily.current.expense,null);assert.equal(r.daily.expenseChange,null);
});
test('new category has no prior growth baseline',()=>{
 const r=periodReport([t('2026-02-01','exp',28)],current,previous,'2026-03-01');
 assert.equal(r.categories[0].dailyChange,null);assert.equal(r.categories[0].dailyDelta,1);
});
test('income and expense totals exclude transfers',()=>{
 const r=periodReport([t('2026-02-01','inc',2800),t('2026-02-02','exp',280),t('2026-02-03','save',500)],current,previous,'2026-03-01');
 assert.equal(r.current.net,2520);assert.equal(r.daily.current.net,90);
});
