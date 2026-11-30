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
 check("PRO current capital deducts debts",()=>{const v=core.dashboardOverview({liquid:1000,saved:500,invested:200,past:false,future:false},false,[{balance:100}],[{used:50}],[]);return v.primary===1550&&v.debt===150&&v.showCapital;});
 check("historical view never subtracts current debts",()=>{const v=core.dashboardOverview({liquid:700,saved:500,invested:200,past:true,future:false},false,[{balance:100}],[],[]);return v.primary===700&&!v.showCapital;});
 check("simple view retains liquid balance",()=>{const v=core.dashboardOverview({liquid:700,saved:500,invested:200,past:false,future:false},true,[],[],[]);return v.primary===700&&!v.showCapital;});
 check("upcoming payments omit income and recorded entries",()=>{const v=core.dashboardOverview({liquid:1000,saved:0,invested:0},false,[],[],[{day:3,type:"exp",sum:20},{day:1,type:"inc",sum:50},{day:0,type:"exp",sum:10},{day:2,type:"exp",sum:30,recorded:true}]);return v.payments.length===2&&v.payments[0].day===0&&v.payments[1].day===3;});
 check("widget defaults differ by mode",()=>core.normalizeWidgetOrder(null,true)[0]==="month"&&core.normalizeWidgetOrder(null,false)[0]==="daily");
 check("widget order removes duplicates and unknown IDs",()=>{const r=core.normalizeWidgetOrder(["recent","fake","recent"],false);return r[0]==="recent"&&r.length===7&&new Set(r).size===7&&!r.includes("fake");});
 check("widget order appends missing widgets",()=>core.normalizeWidgetOrder(["payments"],true).join(",")==="payments,month,recent,categories,daily,trend,budget");
 check("widget order does not mutate preferences",()=>{const a=["recent","month"];core.normalizeWidgetOrder(a,false);return a.join(",")==="recent,month";});
 check("history filters accounts on either side",()=>{const x=core.historyView([{id:"a",type:"move",acc:"one",to:"two",date:"2026-11-02",sum:50},{id:"b",type:"exp",src:"two",date:"2026-11-01",sum:20},{id:"c",type:"inc",dst:"three",date:"2026-11-03",sum:100}],{account:"two"});return x.count===2&&x.income===0&&x.expense===20&&x.groups[0].date==="2026-11-02";});
 check("history search normalizes formatted amounts and notes",()=>{const rows=[{id:"a",type:"exp",date:"2026-11-01",sum:1250.5,note:"Продукты",cat:"Еда"}];return core.historyView(rows,{query:"1 250,5"}).count===1&&core.historyView(rows,{query:"ПРОДУКТЫ"}).count===1;});
 check("history transfers excluded from income and expense",()=>{const x=core.historyView([{id:"a",type:"save",sum:100,date:"2026-11-01"},{id:"b",type:"inc",sum:200,date:"2026-11-01"}],{type:"transfer"});return x.count===1&&x.income===0&&x.expense===0;});
 check("history chronological sort does not change original",()=>{const rows=[{id:"a",date:"2026-11-01",type:"exp",sum:3},{id:"b",date:"2026-11-02",type:"exp",sum:5}];const x=core.historyView(rows,{});return x.groups[0].date==="2026-11-02"&&rows[0].id==="a";});
 check("assistant detects shortage before next income",()=>{const r=core.financeInsights({txs:[],today:"2026-11-30",projection:{next:{date:"2026-12-04"},available:1000,free:-500,reserve:100,points:[]},budgets:{}});return r[0].id==="shortage"&&r[0].amount===500;});
 check("assistant distinguishes no income plan from spending allowance",()=>{const r=core.financeInsights({txs:[],today:"2026-11-30",projection:{available:10000,free:10000,points:[]},budgets:{}});return r.some(x=>x.id==="no-income")&&!r.some(x=>x.id==="daily");});
 check("assistant excludes future expenses and internal transfers from category limits",()=>{const r=core.financeInsights({txs:[{type:"exp",cat:"Еда",sum:120,date:"2026-11-10"},{type:"exp",cat:"Еда",sum:1000,date:"2026-12-01"},{type:"save",cat:"Еда",sum:400,date:"2026-11-10"}],today:"2026-11-30",projection:{next:{date:"2026-12-04"},free:1000,daily:250,points:[]},budgets:{Еда:100}});return r.some(x=>x.id==="limit"&&x.amount===20&&x.category==="Еда");});
 check("assistant finds future cash deficit after next payday",()=>{const r=core.financeInsights({txs:[],today:"2026-11-30",projection:{next:{date:"2026-12-04"},free:1000,daily:250,points:[{day:0,balance:1000},{day:18,balance:-400}]},budgets:{}});return r.some(x=>x.id==="forecast"&&x.amount===400&&x.day===18);});
 check("assistant does not invent savings or a deficit from empty history",()=>{const r=core.financeInsights({txs:[],today:"2026-11-30",projection:{available:0,free:0,points:[]},budgets:{}});return !r.some(x=>["shortage","limit","daily","top-category"].includes(x.id));});
 return results;
}
const {test}=require('node:test');
const assert=require('node:assert/strict');
const core=require('../src/finance/core.js');
for(const r of testCore(core))test(r.name,()=>assert.ok(r.ok,r.error));
