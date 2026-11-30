const {test}=require('node:test');
const assert=require('node:assert/strict');
const {creditForecastEvents}=require('../src/finance/core.js');
const today='2026-11-30',card={name:'Карта',used:20000,minimum:1500,due:'2026-12-10',graceDue:'2026-12-20',graceAmount:10000,forecastMinimum:true};
test('minimum payment enters forecast once, grace does not double it',()=>{
 const r=creditForecastEvents([card],today);
 assert.equal(r.length,1);assert.equal(r[0].sum,1500);assert.equal(r[0].day,10);
});
test('existing cards default to manual forecast',()=>assert.equal(creditForecastEvents([{...card,forecastMinimum:undefined}],today).length,0));
test('same-name expense plan prevents duplicate',()=>assert.equal(creditForecastEvents([card],today,30,[{type:'exp',name:' КАРТА '}]).length,0));
test('income plan does not suppress card payment',()=>assert.equal(creditForecastEvents([card],today,30,[{type:'inc',name:'Карта'}]).length,1));
test('overdue minimum counted today',()=>{
 const r=creditForecastEvents([{...card,due:'2026-11-20'}],today);
 assert.equal(r[0].day,0);assert.equal(r[0].date,today);assert.equal(r[0].overdue,true);
});
test('zero debt, zero minimum and outside horizon are ignored',()=>{
 for(const patch of [{used:0},{minimum:0},{due:'2027-01-01'},{due:'2026-02-30'}])assert.equal(creditForecastEvents([{...card,...patch}],today).length,0);
});
