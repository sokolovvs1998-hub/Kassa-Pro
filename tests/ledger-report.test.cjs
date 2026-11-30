const {test}=require('node:test');
const assert=require('node:assert/strict');
const {ledgerScope,ledgerPage,historyView,encodeCsv}=require('../src/finance/core.js');
const tx=(id,date,sum)=>({id,date,sum,type:'exp',cat:'Еда'});
const txs=[tx('a','2025-12-31',1),tx('b','2026-01-01',2),tx('c','2026-01-31',3),tx('d','2026-02-01',4)];
test('month and year boundaries are inclusive',()=>{
 assert.equal(ledgerScope(txs,{mode:'month',year:2026,month:0}).length,2);
 assert.equal(ledgerScope(txs,{mode:'year',year:2026}).length,3);
 assert.equal(ledgerScope(txs,{mode:'all'}).length,4);
});
test('custom range crosses the year boundary',()=>assert.deepEqual(ledgerScope(txs,{mode:'custom',from:'2025-12-31',to:'2026-01-01'}).map(t=>t.id),['a','b']));
test('invalid range and impossible date rejected',()=>{
 assert.throws(()=>ledgerScope(txs,{mode:'custom',from:'2026-02-30',to:'2026-03-01'}));
 assert.throws(()=>ledgerScope(txs,{mode:'custom',from:'2026-03-01',to:'2026-02-01'}));
});
test('pagination does not change totals and handles single large day',()=>{
 const r=historyView(Array.from({length:205},(_,i)=>tx(String(i),'2026-01-01',1)));
 const p=ledgerPage(r.groups,100);
 assert.equal(p.shown,100);assert.equal(p.total,205);assert.equal(p.groups[0].partial,true);
 assert.equal(p.groups[0].net,-205);assert.equal(r.expense,205);
 assert.equal(ledgerPage(r.groups,300).groups[0].partial,false);
});
test('CSV preserves decimal numbers and Unicode and escapes delimiters',()=>{
 assert.equal(encodeCsv([['Дата','Заметка'],[12.5,'текст;"да"\nстрока']]),'\uFEFF"Дата";"Заметка"\r\n"12,5";"текст;""да""\nстрока"');
});
test('CSV neutralizes formulas even with leading whitespace',()=>{
 const csv=encodeCsv([['=1+1','  +cmd','\t@SUM(1)','-42',-42]]);
 assert.equal(csv,'\uFEFF"\'=1+1";"\'  +cmd";"\'\t@SUM(1)";"\'-42";"-42"');
});
