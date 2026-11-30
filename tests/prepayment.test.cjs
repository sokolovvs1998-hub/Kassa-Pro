const {test}=require('node:test');
const assert=require('node:assert/strict');
const {prepaymentScenarios}=require('../src/finance/core.js');
const near=(a,b)=>assert.ok(Math.abs(a-b)<0.0001);
test('zero prepayment equals baseline',()=>{
 const s=prepaymentScenarios(100000,12,12,0);
 near(s.shorter.interest,s.baseline.interest);near(s.lower.payment,s.baseline.payment);assert.equal(s.shorter.months,12);
});
test('interest-free prepayment gives lower payment or shorter term',()=>{
 const s=prepaymentScenarios(120000,0,12,60000);
 near(s.lower.payment,5000);near(s.shorter.payment,10000);
 assert.equal(s.shorter.months,6);assert.equal(s.lower.months,12);near(s.lower.saved,0);
});
test('shortening term saves more interest than lower payment',()=>{
 const s=prepaymentScenarios(500000,20,36,100000);
 assert.ok(s.shorter.saved>s.lower.saved);assert.ok(s.shorter.months<36);assert.ok(s.lower.payment<s.baseline.payment);assert.equal(s.lower.months,36);
 near(s.shorter.total,500000+s.shorter.interest);
});
test('full prepayment leaves no payment or future interest',()=>{
 const s=prepaymentScenarios(100000,12,12,100000);
 for(const x of [s.shorter,s.lower]){assert.equal(x.months,0);assert.equal(x.payment,0);assert.equal(x.interest,0);near(x.saved,s.baseline.interest);}
});
test('invalid prepayment rejected',()=>{
 for(const amount of [-1,100001,NaN])assert.throws(()=>prepaymentScenarios(100000,12,12,amount));
});
