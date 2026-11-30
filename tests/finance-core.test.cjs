function testCore(core){
 const results=[];
 function check(name,fn){try{if(!fn())throw Error("assertion failed");results.push({name,ok:true});}catch(e){results.push({name,ok:false,error:e.message});}}
 check("loan module exposes calculation",()=>typeof core?.calculateLoan==="function");
 check("monthly summary excludes transfers",()=>{const v=core.monthSummary([{date:"2026-11-01",type:"inc",sum:1000},{date:"2026-11-03",type:"exp",sum:200},{date:"2026-11-04",type:"move",sum:900},{date:"2026-12-01",type:"exp",sum:500}],2026,10);return v.income===1000&&v.expense===200&&v.net===800&&v.count===3;});
 check("monthly summary year boundary",()=>{const v=core.monthSummary([{date:"2027-01-01",type:"inc",sum:100}],2027,0);return v.income===100&&v.count===1;});
 check("loan zero interest",()=>{const x=core.calculateLoan(120000,0,12,10000);return x.payment===10000&&x.months===6&&x.saved===0;});
 check("loan standard rate",()=>Math.abs(core.calculateLoan(100000,12,12,0).payment-8884.8789)<0.01);
 check("loan invalid inputs",()=>{if(typeof core?.calculateLoan!=="function")return false;try{core.calculateLoan(100000,12,0,0);return false;}catch(e){return true;}});
 check("loan early payoff",()=>{const x=core.calculateLoan(100000,12,12,5000);return x.months===8&&Math.abs(x.saved-2299.377)<0.01;});
 check("wallet flow handles bank income and internal transfers",()=>core.walletFlow({type:"inc",sum:100,dst:"cash"})===0&&core.walletFlow({type:"move",sum:500})===0&&core.walletFlow({type:"exp",sum:80})===-80);
 check("wallet flow handles savings withdrawal",()=>core.walletFlow({type:"take",sum:120})===120&&core.walletFlow({type:"save",sum:120})===-120);
 check("account movements preserve internal transfers",()=>{const txs=[{type:"move",sum:300,acc:"cash",to:"sav"},{type:"inc",sum:1000,dst:"cash"},{type:"exp",sum:100,src:"sav"}];return core.accountDelta("cash",txs)===700&&core.accountDelta("sav",txs)===200;});
 check("account savings and investment flows",()=>core.accountDelta("a",[{type:"save",acc:"a",sum:200},{type:"take",acc:"a",sum:50},{type:"invest",acc:"a",sum:100},{type:"divest",acc:"a",sum:30}])===220);
 check("account delta ignores unrelated operations",()=>core.accountDelta("a",[{type:"exp",src:"b",sum:100},{type:"inc",sum:300},{type:"move",acc:"b",to:"c",sum:50}])===0);
 return results;
}
const {test}=require('node:test');
const assert=require('node:assert/strict');
const core=require('../src/finance/core.js');
for(const r of testCore(core))test(r.name,()=>assert.ok(r.ok,r.error));
