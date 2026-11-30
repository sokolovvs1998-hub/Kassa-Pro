(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.KassaFinance=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  function monthSummary(txs,year,month){
    const prefix=String(year).padStart(4,'0')+'-'+String(month+1).padStart(2,'0')+'-';
    let income=0,expense=0,count=0;
    for(const t of txs){
      if(!t.date.startsWith(prefix))continue;
      count++;
      if(t.type==='inc')income+=t.sum;
      else if(t.type==='exp')expense+=t.sum;
    }
    return {income,expense,net:income-expense,count};
  }
  function calculateLoan(principal,annual,months,extra){
    if(![principal,annual,months,extra].every(Number.isFinite)||principal<=0||annual<0||annual>100||!Number.isInteger(months)||months<1||months>600||extra<0)throw Error('Проверь сумму, ставку и срок');
    const r=annual/1200,payment=r===0?principal/months:principal*r/(-Math.expm1(-months*Math.log1p(r)));
    function run(add){
      let balance=principal,interest=0,count=0;
      while(balance>0.000001&&count<months){
        const i=balance*r;
        interest+=i;
        balance=Math.max(0,balance+i-Math.min(balance+i,payment+add));
        count++;
      }
      return {interest,count};
    }
    const normal=run(0),faster=run(extra);
    return {payment,interest:normal.interest,extraInterest:faster.interest,saved:Math.max(0,normal.interest-faster.interest),months:faster.count,shorter:months-faster.count};
  }
  return Object.freeze({monthSummary,calculateLoan});
});
