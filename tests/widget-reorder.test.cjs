const {test}=require('node:test');
const assert=require('node:assert/strict');
const {reorderWidgetGroup}=require('../src/finance/core.js');
test('drag inserts at new position without losing any widget',()=>assert.deepEqual(reorderWidgetGroup(['a','b','c'],['a','b','c'],['b','c','a']),['b','c','a']));
test('planning drag changes only slots of the chosen group',()=>assert.deepEqual(reorderWidgetGroup(['a','x','b','y','c'],['a','b','c'],['c','a','b']),['c','x','a','y','b']));
test('rejects duplicate or unknown widget keys',()=>{assert.throws(()=>reorderWidgetGroup(['a','b'],['a','b'],['a','a']));assert.throws(()=>reorderWidgetGroup(['a','b'],['a','b'],['a','x']));});
