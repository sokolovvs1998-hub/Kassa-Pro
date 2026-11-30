const {test}=require('node:test');
const assert=require('node:assert/strict');
const {expenseBreakdown,historyView}=require('../src/finance/core.js');
const tx=(id,type,cat,sum,note='')=>({id,type,cat,sum,note,date:'2026-11-30'});
const rows=[tx('1','exp','Еда',200),tx('2','exp','Еда',100),tx('3','exp','Кафе',100,'Еда'),tx('4','inc','Еда',800),tx('5','move','Еда',500),tx('6','exp','',100)];
test('expense breakdown excludes income and transfers and counts transactions',()=>{
 const r=expenseBreakdown(rows);
 assert.equal(r.total,500);assert.deepEqual(r.rows.find(x=>x.category==='Еда'),{category:'Еда',amount:300,count:2,share:60});
 assert.equal(r.rows.reduce((s,x)=>s+x.share,0),100);
});
test('category filter is exact and ignores matching notes',()=>{
 const r=historyView(rows,{type:'exp',category:'Еда'});
 assert.equal(r.count,2);assert.equal(r.expense,300);
});
test('empty category can be inspected',()=>assert.equal(historyView(rows,{type:'exp',category:'Без категории'}).expense,100));
test('category and search combine',()=>assert.equal(historyView(rows,{type:'exp',category:'Кафе',query:'Еда'}).count,1));
test('no expenses produces empty chart',()=>assert.deepEqual(expenseBreakdown([rows[3],rows[4]]),{total:0,rows:[]}));
