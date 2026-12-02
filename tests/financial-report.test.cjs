const {test}=require('node:test');
const assert=require('node:assert/strict');
const {financialReport}=require('../src/finance/core.js');
const db={txs:[
 {date:'2026-11-30',type:'exp',sum:50,cat:'Еда'},
 {date:'2026-12-01',type:'inc',sum:1000,cat:'Работа'},
 {date:'2026-12-02',type:'exp',sum:100,cat:'<img src=x onerror=alert(1)>'},
 {date:'2026-12-02',type:'move',sum:300,cat:'Перевод'},
 {date:'2026-12-03',type:'exp',sum:999999,cat:'Будущий расход'}
],settings:{cur:'₽',proCapitalSnapshots:[{date:'2026-12-02',currency:'₽',net:2000},{date:'2026-12-03',currency:'₽',net:999999}]}};
test('PDF report clips current period, excludes transfers and future transactions, escapes categories and never mutates data',()=>{
 const before=JSON.stringify(db),r=financialReport(db,'month','2026-12','2026-12-02');
 assert.equal(r.from,'2026-12-01');assert.equal(r.to,'2026-12-02');
 assert.match(r.html,/900 ₽/);assert.match(r.html,/&lt;img src=x onerror=alert\(1\)&gt;/);
 assert.doesNotMatch(r.html,/<img|Будущий расход|999.?999/);
 assert.match(r.html,/2026-11-01 — 2026-11-30/);assert.equal(JSON.stringify(db),before);
});
test('PDF quarter and year ranges cross years and respect leap February',()=>{
 assert.equal(financialReport(db,'quarter','2026-02','2026-12-02').from,'2026-01-01');
 assert.match(financialReport(db,'quarter','2026-02','2026-12-02').html,/2025-10-01 — 2025-12-31/);
 assert.equal(financialReport(db,'month','2024-02','2026-12-02').to,'2024-02-29');
 assert.equal(financialReport(db,'year','2026-05','2026-12-02').from,'2026-01-01');
});
test('PDF rejects invalid or future periods and tolerates missing capital snapshots',()=>{
 for(const [kind,month] of [['week','2026-12'],['month','2026-13'],['month','2027-01']])assert.throws(()=>financialReport(db,kind,month,'2026-12-02'));
 assert.doesNotThrow(()=>financialReport({txs:[],settings:{proCapitalSnapshots:{}}},'month','2026-12','2026-12-02'));
});
test('PDF totals remain correct on 1,000 / 10,000 / 50,000 transactions',()=>{
 for(const size of [1000,10000,50000]){
  const txs=Array.from({length:size},()=>({date:'2026-01-15',type:'exp',sum:1,cat:'Тест'}));
  const start=performance.now(),r=financialReport({txs,settings:{}},'year','2026-01','2026-12-02');
  assert.ok(r.html.includes(new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2}).format(-size)+' ₽'));
  console.log(`PDF ${size} operations: ${(performance.now()-start).toFixed(1)} ms`);
 }
});
