function runFinanceTests(html,core){
  const results=[];
  function test(name,fn){try{fn();results.push({name,ok:true});}catch(e){results.push({name,ok:false,error:String(e.message||e)});}}
  function equal(a,b){if(a!==b)throw Error('expected '+b+', got '+a);}
  function near(a,b){if(Math.abs(a-b)>0.01||!Number.isFinite(a))throw Error('expected '+b+', got '+a);}
  function chunk(a,b){const i=html.indexOf(a),j=html.indexOf(b,i);if(i<0||j<i)throw Error('missing section '+a);return html.slice(i,j);}
  class Clock extends Date{constructor(...args){super(...(args.length?args:[2026,10,30,12,0,0]));}}
  const fixture={settings:{handStart:1000,cur:'₽',rates:{},proReserve:100},accounts:[{id:'cash',kind:'cash',start:2000,cur:'₽'},{id:'sav',kind:'sav',start:500,cur:'₽'}],plans:[{name:'Salary',type:'inc',sum:5000,day:5,lastDone:'2026-11'}],txs:[
    {date:'2026-10-10',type:'inc',sum:1000,dst:'cash'},
    {date:'2026-11-01',type:'exp',sum:200,src:'cash'},
    {date:'2026-11-02',type:'move',sum:300,acc:'cash',to:'sav'},
    {date:'2026-11-03',type:'exp',sum:100,src:'sav'},
    {date:'2026-12-01',type:'exp',sum:400}
  ]};
  const calc=new Function('DB','Date','BASE_CATS','KassaFinance',chunk('const flow =','// отложено за набор')+chunk('const putOf =','function txIcon')+chunk('const monthTx =','// ============ УСТОЙЧИВОСТЬ')+chunk('function proActualTxs(','function proDebts(')+chunk('function proPlanFact(','function proLoanCalculate(')+chunk('function proLoanCalculate(','function renderProPlanning(')+chunk('function proMonthBalances(','function proTrendData(')+'return {handTotal,kindTotal,monthTx,proMonthBalances,proProjection,proPlanFact,proLoanCalculate,putOf};')(fixture,Clock,{},core);
  test('November excludes December expense',()=>equal(calc.handTotal(),3500));
  test('October closing liquid balance',()=>equal(calc.proMonthBalances(2026,9).liquid,4000));
  test('November closing liquid balance',()=>equal(calc.proMonthBalances(2026,10).liquid,3500));
  test('Saving balance after transfer and direct expense',()=>equal(calc.kindTotal('sav'),700));
  test('Internal transfer does not change assets',()=>equal(calc.handTotal()+calc.kindTotal('sav'),4200));
  test('Month boundaries',()=>{equal(calc.monthTx(2026,9).length,1);equal(calc.monthTx(2026,10).length,3);equal(calc.monthTx(2026,11).length,1);equal(calc.monthTx(2027,0).length,0);});
  test('Future expense in forecast not actual',()=>{const p=calc.proProjection();equal(p.obligations,400);equal(p.free,3000);});
  test('Plan fact excludes a future expense while keeping the plan',()=>{const fact=calc.proPlanFact(2026,11);equal(fact.expense,0);equal(fact.plannedIncome,5000);});
  test('Ninety-day projection includes the third following month',()=>{
    const result=calc.proProjection(90);
    if(!result.events.some(event=>event.name==='Salary'&&event.date==='2027-02-05'))throw Error('Missing February salary');
  });
  test('Zero interest extra payment',()=>{const p=calc.proLoanCalculate(120000,0,12,10000);equal(p.payment,10000);equal(p.months,6);equal(p.saved,0);});
  test('Annuity payment',()=>near(calc.proLoanCalculate(100000,12,12,0).payment,8884.8789));
  test('Early repayment reduces interest and term',()=>{const p=calc.proLoanCalculate(100000,12,12,5000);equal(p.months,8);near(p.saved,2299.377);});
  test('Annual fact excludes future records and internal moves',()=>{const body=chunk('function renderYear(){','  const max = Math.max(...mi, ...me, 1);');const aggregate=new Function('viewYear','putOf','proActualTxs',body+'\nreturn {mi,me,mp};\n} return renderYear();');const rows=aggregate(2026,calc.putOf,()=>fixture.txs.filter(t=>t.date<='2026-11-30'));equal(rows.mp[10],0);equal(rows.me[10],300);equal(rows.me[11],0);});
  test('six month trend uses only actual finance records',()=>{const trend=new Function('KassaFinance','Date','proActualTxs',chunk('function proTrendData(','function proTrendScale(')+'return proTrendData;')(core,Clock,()=>fixture.txs.filter(t=>t.date<='2026-11-30'));const rows=trend(2026,11);equal(rows.length,6);equal(rows[5].expense,0);equal(rows[4].expense,300);});
  return results;
}
const fs=require('node:fs');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const html=fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8');
for(const result of runFinanceTests(html,require('../src/finance/core.js')))test(result.name,()=>assert.ok(result.ok,result.error));
