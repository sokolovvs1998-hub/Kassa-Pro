const {test}=require('node:test');
const assert=require('node:assert/strict');
const {cashAllocation,favoriteTemplates}=require('../src/finance/core.js');
test('cash allocated without counting future income',()=>assert.deepEqual(cashAllocation(125000,43750,25000),{cash:125000,payments:43750,protectedReserve:25000,free:56250,shortage:0}));
test('obligations use available cash before reserve',()=>assert.deepEqual(cashAllocation(100,80,40),{cash:100,payments:80,protectedReserve:20,free:0,shortage:20}));
test('negative balance and uncovered obligations are explicit',()=>assert.deepEqual(cashAllocation(-10,30,20),{cash:0,payments:0,protectedReserve:0,free:0,shortage:60}));
test('invalid inputs rejected',()=>assert.throws(()=>cashAllocation(10,-1,0)));
test('favorites preserve old unpinned templates and exclude invalid amounts',()=>assert.deepEqual(favoriteTemplates([{id:'a',sum:1},{id:'b',sum:2,favorite:true},{id:'c',sum:0,favorite:true}]),[{id:'b',sum:2,favorite:true}]));
