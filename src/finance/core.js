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
  function walletFlow(t){
    if(t.type==='move')return 0;
    if(t.type==='inc')return t.dst?0:t.sum;
    if(t.type==='exp')return t.src?0:-t.sum;
    return (t.type==='take'||t.type==='divest')?t.sum:-t.sum;
  }
  function accountDelta(id,txs){
    return txs.reduce((s,t)=>{
      if(t.type==='move'){
        if(t.acc===id)return s-t.sum;
        if(t.to===id)return s+t.sum;
        return s;
      }
      if(t.acc===id)return s+((t.type==='save'||t.type==='invest')?t.sum:-t.sum);
      if(t.type==='inc'&&t.dst===id)return s+t.sum;
      if(t.type==='exp'&&t.src===id)return s-t.sum;
      return s;
    },0);
  }
  function validateBackup(input){
    const data=Array.isArray(input)?{txs:input}:input;
    const record=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
    const id=x=>typeof x==='string'&&x.trim().length>0;
    if(!record(data)||!Array.isArray(data.txs))throw Error('Неверный формат резервной копии');
    for(const k of ['accounts','plans','templates','rules'])if(data[k]!==undefined&&!Array.isArray(data[k]))throw Error('Неверный раздел: '+k);
    for(const k of ['settings','budgets','customCats'])if(data[k]!==undefined&&!record(data[k]))throw Error('Неверный раздел: '+k);
    const accounts=new Set(),ids=new Set();
    for(const a of data.accounts||[]){
      if(!record(a)||!id(a.id)||accounts.has(a.id)||!['cash','sav','inv'].includes(a.kind))throw Error('Неверный или повторный счёт');
      accounts.add(a.id);
    }
    for(const t of data.txs){
      if(!record(t)||!id(t.id)||ids.has(t.id)||!['inc','exp','save','take','invest','divest','move'].includes(t.type)||!Number.isFinite(t.sum)||t.sum<0)throw Error('Неверная или повторная операция');
      const d=new Date(t.date+'T00:00:00Z');
      if(typeof t.date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(t.date)||!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==t.date)throw Error('Неверная дата операции');
      ids.add(t.id);
      for(const k of ['acc','to','src','dst'])if(t[k]&&!accounts.has(t[k]))throw Error('Не найден счёт операции');
      if(t.type==='move'&&(!accounts.has(t.acc)||!accounts.has(t.to)||t.acc===t.to))throw Error('Неверный перевод');
    }
    return JSON.parse(JSON.stringify(data));
  }
  function dashboardOverview(balances,simple,debts,creditLines,events){
    const showCapital=!simple&&!balances.past&&!balances.future;
    const debt=debts.reduce((n,d)=>n+(Number(d.balance)||0),0)+creditLines.reduce((n,d)=>n+(Number(d.used)||0),0);
    const primary=showCapital?balances.liquid+balances.saved+balances.invested-debt:balances.liquid;
    const payments=events.filter(e=>e.type==='exp'&&!e.recorded&&e.day>=0).sort((a,b)=>a.day-b.day).slice(0,4);
    return {showCapital,debt,primary,payments};
  }
  function normalizeWidgetOrder(saved,simple){
    const defaults=simple?['month','payments','recent','categories','daily','trend','budget']:['daily','month','trend','payments','categories','budget','recent'];
    const valid=Array.isArray(saved)?saved.filter(k=>defaults.includes(k)):[];
    return [...new Set([...valid,...defaults])];
  }
  function historyView(txs,{type='all',account='',query='',label=t=>t.cat||'',via=()=>''}={}){
    const norm=s=>String(s??'').toLocaleLowerCase('ru-RU').replace(/ё/g,'е');
    const q=norm(query).trim(),num=q.replace(/\s/g,'').replace(',','.');
    const matches=txs.filter(t=>{
      if(type!=='all'&&(type==='transfer'?!['save','take','invest','divest','move'].includes(t.type):t.type!==type))return false;
      if(account==='@wallet'){
        if(t.type==='move'||(t.type==='inc'&&t.dst)||(t.type==='exp'&&t.src))return false;
      }else if(account&&![t.acc,t.to,t.src,t.dst].includes(account))return false;
      if(!q)return true;
      return [label(t),via(t),t.note,t.cat,t.date].some(v=>norm(v).includes(q))||String(t.sum).includes(num);
    });
    let income=0,expense=0;const map=new Map();
    for(const t of matches){if(t.type==='inc')income+=t.sum;else if(t.type==='exp')expense+=t.sum;if(!map.has(t.date))map.set(t.date,[]);map.get(t.date).push(t);}
    return {count:matches.length,income,expense,groups:[...map].sort((a,b)=>b[0].localeCompare(a[0])).map(([date,rows])=>({date,rows,net:rows.reduce((s,t)=>s+(t.type==='inc'?t.sum:t.type==='exp'?-t.sum:0),0)}))};
  }
  function financeInsights({txs=[],today,projection={},budgets={}}){
    const out=[],p=projection;
    if(Number.isFinite(p.free)&&p.free<0)out.push({id:'shortage',level:'warn',amount:-p.free,hasIncome:!!p.next});
    const deficit=(p.points||[]).find(x=>x.balance<0);
    if(deficit)out.push({id:'forecast',level:'warn',amount:-deficit.balance,day:deficit.day});
    const cats=new Map();
    for(const t of txs)if(t.date<=today&&t.date.slice(0,7)===today.slice(0,7)&&t.type==='exp')cats.set(t.cat||'Без категории',(cats.get(t.cat||'Без категории')||0)+t.sum);
    const exceeded=[...cats].map(([category,spent])=>({category,amount:spent-Number(budgets[category]),limit:Number(budgets[category])})).filter(x=>x.limit>0&&x.amount>0).sort((a,b)=>b.amount-a.amount);
    for(const x of exceeded.slice(0,2))out.push({id:'limit',level:'warn',...x});
    if(!p.next)out.push({id:'no-income',level:'info'});
    else if(p.free>=0&&Number.isFinite(p.daily))out.push({id:'daily',level:'good',amount:p.daily,date:p.next.date});
    if(cats.size){const [category,amount]=[...cats].sort((a,b)=>b[1]-a[1])[0],total=[...cats.values()].reduce((a,b)=>a+b,0);if(total>0)out.push({id:'top-category',level:'info',category,amount,share:Math.round(amount/total*100)});}
    return out;
  }
  function loanSchedule(principal,annual,months,extra=0){
    const calc=calculateLoan(principal,annual,months,extra),rows=[];
    let balance=principal;
    for(let i=1;i<=calc.months;i++){
      const interest=balance*annual/1200,payment=Math.min(balance+interest,calc.payment+extra),principalPaid=Math.min(balance,payment-interest);
      balance=Math.max(0,balance-principalPaid);if(balance<0.000001)balance=0;
      rows.push({month:i,payment,interest,principal:principalPaid,balance});
    }
    return rows;
  }
  function forecastCalendar(today,available,events,horizon=30){
    const base=new Date(today+'T00:00:00Z'),rows=[];
    let balance=available;
    for(let day=0;day<=horizon;day++){
      const date=new Date(base.getTime()+day*86400000).toISOString().slice(0,10);
      const items=events.filter(e=>e.day===day).sort((a,b)=>(a.type==='exp'?0:1)-(b.type==='exp'?0:1));
      const income=items.filter(e=>e.type==='inc').reduce((n,e)=>n+e.sum,0),expense=items.filter(e=>e.type==='exp').reduce((n,e)=>n+e.sum,0);
      const low=balance-expense;balance=low+income;
      rows.push({day,date,income,expense,low,balance,events:items});
    }
    return rows;
  }
  function creditOverview(debts,lines){
    const amount=x=>Math.max(0,Number(x)||0);
    const loanDebt=debts.reduce((n,d)=>n+amount(d.balance),0);
    const creditDebt=lines.reduce((n,l)=>n+amount(l.used),0);
    const availableCredit=lines.reduce((n,l)=>n+Math.max(0,amount(l.limit)-amount(l.used)),0);
    const minimum=lines.reduce((n,l)=>n+amount(l.minimum),0);
    return {loanDebt,creditDebt,totalDebt:loanDebt+creditDebt,availableCredit,minimum};
  }
  return Object.freeze({monthSummary,calculateLoan,walletFlow,accountDelta,validateBackup,dashboardOverview,normalizeWidgetOrder,historyView,financeInsights,loanSchedule,forecastCalendar,creditOverview});
});
