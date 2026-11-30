const {test}=require('node:test');
const assert=require('node:assert/strict');
const {capitalSnapshot,capitalHistory,recordCapitalSnapshot,investmentStats}=require('../src/finance/core.js');
const today='2026-11-30',base={date:today,currency:'₽',liquid:100000,saved:50000,invested:20000,debt:30000};
test('net capital subtracts all liabilities',()=>{
 const s=capitalSnapshot({...base,today});assert.equal(s.assets,170000);assert.equal(s.net,140000);
});
test('negative cash and net worth are valid',()=>assert.equal(capitalSnapshot({...base,liquid:-100000,saved:0,invested:0,today}).net,-130000));
test('same-day capture replaces only same currency',()=>{
 const old=[capitalSnapshot({...base,today}),capitalSnapshot({...base,currency:'USD',today})];
 const next=recordCapitalSnapshot(old,{...base,debt:10000},today);
 assert.equal(next.length,2);assert.equal(capitalHistory(next,'₽',today).rows[0].net,160000);assert.equal(capitalHistory(next,'USD',today).rows[0].net,140000);
});
test('history excludes invalid and future dates and computes absolute change',()=>{
 const old=[{...base,date:'2026-10-31',debt:50000},{...base,date:'2026-12-01'},null,base];
 const r=capitalHistory(old,'₽',today);assert.equal(r.rows.length,2);assert.equal(r.change,20000);assert.equal(r.lastChange,20000);
});
test('only one observation cannot produce a change',()=>assert.equal(capitalHistory([base],'₽',today).change,null));
test('funding after a dated valuation is reported independently',()=>{
 const a={id:'i',kind:'inv',cur:'₽',start:100,value:120,valueKnown:true,valuations:[{date:'2026-11-01',cur:'₽',value:120}]};
 const r=investmentStats(a,[{date:'2026-11-20',type:'invest',acc:'i',sum:50}],today);
 assert.equal(r.fundingSinceMark,50);assert.equal(r.current,120);assert.equal(r.netFunding,150);
});
