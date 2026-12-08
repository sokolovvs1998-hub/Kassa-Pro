(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.KassaFinance=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  // Monetary arithmetic in minor units avoids fractional-cent shortfalls.
  const cents=n=>Math.sign(n)*Math.round((Math.abs(n)+Number.EPSILON)*100);
  const money=n=>n===0?0:n/100;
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
    if(t.type==='adjust')return t.acc?0:t.delta;
    if(t.type==='move')return 0;
    if(t.type==='inc')return t.dst?0:t.sum;
    if(t.type==='exp')return t.src?0:-t.sum;
    if(t.type==='take'||t.type==='divest')return t.dst?0:t.sum;
    return t.src?0:-t.sum;
  }
  function movementAmount(t,side){
    const value=t.exchange&&Number(t.exchange[side]);
    return Number.isFinite(value)&&value>0?value:t.sum;
  }
  function accountDelta(id,txs){
    return txs.reduce((s,t)=>{
      if(t.type==='move'){
        if(t.acc===id)return s-movementAmount(t,'from');
        if(t.to===id)return s+movementAmount(t,'to');
        return s;
      }
      if(t.type==='adjust')return t.acc===id?s+t.delta:s;
      if(t.acc===id)s+=((t.type==='save'||t.type==='invest')?movementAmount(t,'to'):-movementAmount(t,'from'));
      if((t.type==='save'||t.type==='invest')&&t.src===id)s-=movementAmount(t,'from');
      if((t.type==='take'||t.type==='divest')&&t.dst===id)s+=movementAmount(t,'to');
      const ledger=Number(t.accountAmount?.sum);
      const accountSum=Number.isFinite(ledger)&&ledger>0?ledger:t.sum;
      if(t.type==='inc'&&t.dst===id)return s+accountSum;
      if(t.type==='exp'&&t.src===id)return s-accountSum;
      return s;
    },0);
  }
  function rankCategories(txs,type,categories,pinned=[]){
    const valid=[...new Set((categories||[]).map(x=>typeof x==='string'?x:x?.n).filter(Boolean))];
    const pins=new Set((pinned||[]).filter(x=>valid.includes(x))),stats=new Map(valid.map(x=>[x,{count:0,last:''}]));
    for(const t of txs||[]){
      if(t?.type!==type||!stats.has(t.cat))continue;
      const item=stats.get(t.cat);item.count++;if(typeof t.date==='string'&&t.date>item.last)item.last=t.date;
    }
    return valid.slice().sort((a,b)=>Number(pins.has(b))-Number(pins.has(a))||stats.get(b).count-stats.get(a).count||stats.get(b).last.localeCompare(stats.get(a).last)||valid.indexOf(a)-valid.indexOf(b));
  }
  function expressPreferences(settings,accounts){
    const source=settings&&typeof settings.expressEntry==='object'&&!Array.isArray(settings.expressEntry)?settings.expressEntry:{};
    const ids=new Set((accounts||[]).map(a=>a.id)),defaults={expSource:'',incDestination:'',saveSource:'',saveDestination:'',investSource:'',investDestination:'',moveSource:'',moveDestination:'',takeSource:'',takeDestination:'',divestSource:'',divestDestination:''};
    const last={},preferred={};
    for(const key of Object.keys(defaults)){
      const recent=source.lastAccounts?.[key],chosen=source.defaultAccounts?.[key];
      if(typeof recent==='string'&&(recent===''||ids.has(recent)))last[key]=recent;
      if(typeof chosen==='string'&&(chosen===''||ids.has(chosen)))preferred[key]=chosen;
    }
    const quick=(Array.isArray(source.quickAmounts)?source.quickAmounts:[500,1000,3000]).map(Number).filter(x=>Number.isFinite(x)&&x>0).slice(0,6);
    return {lastAccounts:last,defaultAccounts:preferred,pinnedAccounts:(source.pinnedAccounts||[]).filter(id=>ids.has(id)),pinnedCategories:{exp:Array.isArray(source.pinnedCategories?.exp)?source.pinnedCategories.exp:[],inc:Array.isArray(source.pinnedCategories?.inc)?source.pinnedCategories.inc:[]},quickAmounts:quick.length?quick:[500,1000,3000]};
  }
  function parseAccountAmount(input,label='начальный остаток'){
    if(input==null)return 0;
    if(typeof input==='number'&&Number.isFinite(input))return input;
    if(typeof input==='string'){
      const text=input.trim();
      if(!text)return 0;
      if(/^[+-]?(?:(?:\d+|\d{1,3}(?:[ \u00a0\u202f]\d{3})+)(?:[.,]\d*)?|[.,]\d+)$/.test(text)){
        const value=Number(text.replace(/\s/g,'').replace(',','.'));
        if(Number.isFinite(value)&&Math.abs(value)<=Number.MAX_SAFE_INTEGER)return value;
      }
    }
    throw Error('Проверь '+label+'. Пример суммы: 12 345,67.');
  }
  function checkBackup(input,allowPhotoRefs=false){
    const data=Array.isArray(input)?{txs:input}:input;
    const record=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
    const id=x=>typeof x==='string'&&x.trim().length>0;
    if(!record(data)||!Array.isArray(data.txs))throw Error('Неверный формат резервной копии');
    for(const k of ['accounts','plans','templates','rules'])if(data[k]!==undefined&&!Array.isArray(data[k]))throw Error('Неверный раздел: '+k);
    for(const k of ['settings','budgets','customCats'])if(data[k]!==undefined&&!record(data[k]))throw Error('Неверный раздел: '+k);
    for(const k of ['plans','templates','rules']){
      if(data[k]?.some(item=>!record(item)))throw Error('Некорректная запись в разделе '+k);
    }
    for(const plan of data.plans||[]){
      const amount=Number(plan.sum),day=Number(plan.day);
      if(typeof plan.name!=='string'||!plan.name.trim()||!['inc','exp'].includes(plan.type)||
         !['number','string'].includes(typeof plan.sum)||!['number','string'].includes(typeof plan.day)||
         !Number.isFinite(amount)||amount<=0||!Number.isInteger(day)||day<1||day>31||
         (plan.id!==undefined&&!id(plan.id))||
         (plan.shift!==undefined&&!['none','before','after'].includes(plan.shift)))
        throw Error('Некорректный регулярный платёж: проверь название, сумму и день месяца');
    }
    parseAccountAmount(data.settings?.handStart);
    const accounts=new Set(),ids=new Set();
    for(const a of data.accounts||[]){
      if(!record(a)||!id(a.id)||accounts.has(a.id)||!['cash','sav','inv'].includes(a.kind))throw Error('Неверный или повторный счёт');
      parseAccountAmount(a.start);
      accounts.add(a.id);
    }
    for(const t of data.txs){
      if(!record(t)||!id(t.id)||ids.has(t.id)||!['inc','exp','save','take','invest','divest','move','adjust'].includes(t.type)||!Number.isFinite(t.sum)||t.sum<0)throw Error('Неверная или повторная операция');
      const d=new Date(t.date+'T00:00:00Z');
      if(typeof t.date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(t.date)||!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==t.date)throw Error('Неверная дата операции');
      ids.add(t.id);
      if(t.type==='adjust'&&(!Number.isFinite(t.delta)||!t.delta||!t.sum||!id(t.currency)))throw Error('Неверная корректировка остатка');
      if(t.split!==undefined){
        if(t.type!=='exp'||!Array.isArray(t.split)||t.split.length<2||
          t.split.some(p=>!p||!id(p.cat)||!Number.isFinite(p.sum)||p.sum<=0||Math.round(p.sum*100)/100!==p.sum)||
          new Set(t.split.map(p=>p.cat)).size!==t.split.length||
          t.split.reduce((s,p)=>s+Math.round(p.sum*100),0)!==Math.round(t.sum*100))throw Error('Проверь категории и сумму распределения');
      }
      if(t.smartScan!==undefined){
        const a=t.smartScan;
        if(!record(a)||t.type!=='exp'||!Array.isArray(a.items)||a.items.some(p=>!record(p)))throw Error('Повреждены данные чека');
        if(Object.hasOwn(a,'photoRef')){
          if(!allowPhotoRefs||Object.hasOwn(a,'photo')||typeof a.photoRef!=='string'||!/^[0-9a-f]{64}$/.test(a.photoRef)||typeof a.checksum!=='string'||!/^[0-9a-f]{1,8}$/.test(a.checksum))throw Error('Недопустимая ссылка на фото чека');
        }else if((a.photo||a.checksum)&&(!/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(a.photo)||photoChecksum(a.photo)!==a.checksum))throw Error('Повреждено фото чека');
      }
      for(const k of ['acc','to','src','dst'])if(t[k]&&!accounts.has(t[k]))throw Error('Не найден счёт операции');
      if(t.type==='move'&&(!accounts.has(t.acc)||!accounts.has(t.to)||t.acc===t.to))throw Error('Неверный перевод');
      if(t.exchange!==undefined){
        if(!record(t.exchange)||!Number.isFinite(t.exchange.from)||t.exchange.from<=0||!Number.isFinite(t.exchange.to)||t.exchange.to<=0)throw Error('Неверные суммы валютного перемещения');
      }
      if(t.accountAmount!==undefined&&(!record(t.accountAmount)||!Number.isFinite(t.accountAmount.sum)||t.accountAmount.sum<=0||typeof t.accountAmount.cur!=='string'||!t.accountAmount.cur.trim()))throw Error('Неверная сумма в валюте счёта');
      if(['save','invest'].includes(t.type)&&t.src&&t.src===t.acc)throw Error('Источник и назначение должны отличаться');
      if(['take','divest'].includes(t.type)&&t.dst&&t.dst===t.acc)throw Error('Источник и назначение должны отличаться');
    }
    return data;
  }
  // A fiscal QR contains no shop name, product list or payment method.
  function parseFiscalReceipt(raw){
    if(typeof raw!=='string'||raw.length>512)throw Error('Это не QR-код кассового чека');
    const parts=raw.trim().split('&'),values=Object.create(null);
    if(parts.length!==6)throw Error('Нужны шесть реквизитов кассового QR-кода');
    for(const part of parts){
      const m=/^(t|s|fn|i|fp|n)=([0-9T.]+)$/.exec(part);
      if(!m||Object.prototype.hasOwnProperty.call(values,m[1]))throw Error('Некорректный кассовый QR-код');
      values[m[1]]=m[2];
    }
    const t=/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?$/.exec(values.t||'');
    if(!t)throw Error('Некорректная дата чека');
    const date=t[1]+'-'+t[2]+'-'+t[3],d=new Date(date+'T00:00:00Z');
    if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==date||Number(t[4])>23||Number(t[5])>59||(t[6]&&Number(t[6])>59))throw Error('Некорректная дата или время чека');
    if(!/^\d{1,12}\.\d{2}$/.test(values.s||'')||Number(values.s)<=0)throw Error('Некорректная сумма чека');
    if(!/^\d{1,20}$/.test(values.fn||'')||! /^(?:[1-9]\d{0,14})$/.test(values.i||'')||! /^(?:0|[1-9]\d{0,19})$/.test(values.fp||'')||! /^[1-4]$/.test(values.n||''))throw Error('Некорректные фискальные реквизиты');
    return {date,time:t[4]+':'+t[5]+(t[6]?':'+t[6]:''),amount:Number(values.s),kind:Number(values.n),key:[values.fn,values.i,values.fp].join(':'),qr:['t','s','fn','i','fp','n'].map(k=>k+'='+values[k]).join('&')};
  }
  function receiptAlreadyRecorded(txs,receipt,exceptId=null){
    return txs.some(t=>{
      if(t.id===exceptId||typeof t.receiptQr!=='string')return false;
      try{return parseFiscalReceipt(t.receiptQr).key===receipt.key;}catch(e){return false;}
    });
  }
  function reconcileBalance(expected,actual){
    if(!Number.isFinite(expected)||typeof actual!=='string'||! /^-?\d{1,12}(?:[.,]\d{1,2})?$/.test(actual.trim().replace(/\s/g,'')))throw Error('Введи фактический остаток, до двух знаков после запятой');
    const value=Number(actual.trim().replace(/\s/g,'').replace(',','.')),difference=Math.round((value-expected)*100)/100;
    return {actual:value,difference,matched:difference===0};
  }
  function validateBackup(input){
    return JSON.parse(JSON.stringify(checkBackup(input)));
  }
  // Internal reference-bearing snapshots are not portable backups.
  // Native storage must additionally verify the referenced BLOBs.
  function validateLocalSnapshot(input){
    return JSON.parse(JSON.stringify(checkBackup(input,true)));
  }
  function portableBackup(input,readPhoto){
    const data=validateLocalSnapshot(input),cache=new Map();
    for(const tx of data.txs){
      const scan=tx.smartScan;
      if(!scan||!Object.hasOwn(scan,'photoRef'))continue;
      if(typeof readPhoto!=='function')throw Error('Хранилище фотографий недоступно');
      const key=scan.photoRef+':'+scan.checksum;
      if(!cache.has(key)){
        const photo=readPhoto(scan.photoRef,scan.checksum);
        if(typeof photo!=='string'||!/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(photo)||photoChecksum(photo)!==scan.checksum)throw Error('Не удалось восстановить фото чека');
        cache.set(key,photo);
      }
      scan.photo=cache.get(key);delete scan.photoRef;
    }
    return validateBackup(data);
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
  // Category projections never enter the ledger or account balances.
  function categoryRows(rows){
    return rows.some(t=>t.split)?rows.flatMap(t=>t.split?t.split.map(p=>({...t,cat:p.cat,sum:p.sum,split:undefined,partOf:t.sum})):t):rows;
  }
  function photoChecksum(data){
    let hash=2166136261;
    for(let i=0;i<data.length;i++)hash=Math.imul(hash^data.charCodeAt(i),16777619);
    return (hash>>>0).toString(16);
  }
  function historyView(txs,{type='all',account='',category=null,query='',label=t=>t.cat||'',via=()=>''}={}){
    const norm=s=>String(s??'').toLocaleLowerCase('ru-RU').replace(/ё/g,'е');
    const q=norm(query).trim(),num=q.replace(/\s/g,'').replace(',','.');
    const matches=(category===null?txs:categoryRows(txs)).filter(t=>{
      if(type!=='all'&&(type==='transfer'?!['save','take','invest','divest','move'].includes(t.type):t.type!==type))return false;
      if(category!==null&&(t.cat||'Без категории')!==category)return false;
      if(account==='@wallet'){
        if(t.type==='move'||t.src||t.dst||(t.type==='adjust'&&t.acc))return false;
      }else if(account&&![t.acc,t.to,t.src,t.dst].includes(account))return false;
      if(!q)return true;
      return [label(t),via(t),t.note,t.cat,t.date].some(v=>norm(v).includes(q))||String(t.sum).includes(num);
    });
    let income=0,expense=0;const map=new Map();
    for(const t of matches){if(t.type==='inc')income+=t.sum;else if(t.type==='exp')expense+=t.sum;if(!map.has(t.date))map.set(t.date,[]);map.get(t.date).push(t);}
    return {count:matches.length,income,expense,groups:[...map].sort((a,b)=>b[0].localeCompare(a[0])).map(([date,rows])=>({date,rows,net:rows.reduce((s,t)=>s+(t.type==='inc'?t.sum:t.type==='exp'?-t.sum:0),0)}))};
  }
  function ledgerScope(txs,{mode='month',year,month,from,to}={}){
    const valid=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d;
    if(mode==='all')return txs.slice();
    if(mode==='custom'){
      if(!valid(from)||!valid(to)||from>to)throw Error('Проверь даты периода');
      return txs.filter(t=>t.date>=from&&t.date<=to);
    }
    const prefix=String(year).padStart(4,'0')+(mode==='year'?'-':'-'+String(month+1).padStart(2,'0')+'-');
    return txs.filter(t=>t.date.startsWith(prefix));
  }
  function ledgerPage(groups,limit=100){
    let left=Math.max(0,Math.floor(limit)),shown=0;
    const visible=[];
    for(const g of groups){
      if(!left)break;
      const rows=g.rows.slice(0,left);left-=rows.length;shown+=rows.length;
      visible.push({...g,rows,partial:rows.length<g.rows.length});
    }
    return {groups:visible,shown,total:groups.reduce((n,g)=>n+g.rows.length,0)};
  }
  function csvRecords(text,sep){
    if(![';',',','\t'].includes(sep))throw Error('Неверный разделитель');
    text=String(text).replace(/^\uFEFF/,'');
    const rows=[];let row=[],cell='',quoted=false,closed=false;
    const finishCell=()=>{row.push(cell.trim());cell='';closed=false;};
    const finishRow=()=>{finishCell();if(row.some(v=>v!==''))rows.push(row);row=[];};
    for(let i=0;i<text.length;i++){
      const ch=text[i];
      if(quoted){
        if(ch==='"'){if(text[i+1]==='"'){cell+='"';i++;}else{quoted=false;closed=true;}}
        else cell+=ch;
      }else if(ch===sep)finishCell();
      else if(ch==='\r'||ch==='\n'){if(ch==='\r'&&text[i+1]==='\n')i++;finishRow();}
      else if(ch==='"'&&!cell.trim()&&!closed){cell='';quoted=true;}
      else if(closed){if(ch!==' '&&ch!=='\t')throw Error('Неверная структура CSV');}
      else cell+=ch;
    }
    if(quoted)throw Error('В CSV не закрыта кавычка');
    if(cell||row.length||closed)finishRow();
    return rows;
  }
  function detectBankCsv(text){
    const date=/дата|date/i,amount=/сумма|amount/i;
    let best=null;
    for(const sep of [';',',','\t']){
      try{
        const rows=csvRecords(text,sep);
        const header=rows.findIndex(r=>r.some((x,i)=>date.test(x)&&r.some((y,j)=>j!==i&&amount.test(y))));
        if(header<0)continue;
        const width=rows[header].length;
        if(!best||width>best.width)best={rows,header,sep,width};
      }catch(e){}
    }
    if(!best)throw Error('Не найдены отдельные колонки «Дата» и «Сумма» или повреждён CSV.');
    return best;
  }
  function encodeCsv(rows){
    const cell=value=>{
      let text=typeof value==='number'&&Number.isFinite(value)?String(value).replace('.',','):String(value??'');
      if(typeof value!=='number'&&/^[\s\u0000-\u001f\u007f]*[=+@\-]/u.test(text))text="'"+text;
      else if(typeof value!=='number'&&/^[\t\r\n]/.test(text))text="'"+text;
      return '"'+text.replace(/"/g,'""')+'"';
    };
    return '\uFEFF'+rows.map(row=>row.map(cell).join(';')).join('\r\n');
  }
  function expenseBreakdown(txs){
    const map=new Map();let total=0;
    for(const t of categoryRows(txs)){if(t.type!=='exp')continue;const category=t.cat||'Без категории';const amount=Number(t.sum);if(!Number.isFinite(amount)||amount<=0)continue;const row=map.get(category)||{category,amount:0,count:0};row.amount+=amount;row.count++;map.set(category,row);total+=amount;}
    const rows=[...map.values()].sort((a,b)=>b.amount-a.amount||a.category.localeCompare(b.category,'ru')).map(r=>({...r,share:total?r.amount/total*100:0}));
    return {total,rows};
  }
  function financeInsights({txs=[],today,projection={},budgets={}}){
    const out=[],p=projection;
    if(Number.isFinite(p.free)&&p.free<0)out.push({id:'shortage',level:'warn',amount:-p.free,hasIncome:!!p.next});
    const deficit=(p.points||[]).find(x=>x.balance<0);
    if(deficit)out.push({id:'forecast',level:'warn',amount:-deficit.balance,day:deficit.day});
    const cats=new Map();
    for(const t of categoryRows(txs))if(t.date<=today&&t.date.slice(0,7)===today.slice(0,7)&&t.type==='exp')cats.set(t.cat||'Без категории',(cats.get(t.cat||'Без категории')||0)+t.sum);
    const exceeded=[...cats].map(([category,spent])=>({category,amount:spent-Number(budgets[category]),limit:Number(budgets[category])})).filter(x=>x.limit>0&&x.amount>0).sort((a,b)=>b.amount-a.amount);
    for(const x of exceeded.slice(0,2))out.push({id:'limit',level:'warn',...x});
    if(!p.next)out.push({id:'no-income',level:'info'});
    else if(p.free>=0&&Number.isFinite(p.daily))out.push({id:'daily',level:'good',amount:p.daily,date:p.next.date});
    if(cats.size){const [category,amount]=[...cats].sort((a,b)=>b[1]-a[1])[0],total=[...cats.values()].reduce((a,b)=>a+b,0);if(total>0)out.push({id:'top-category',level:'info',category,amount,share:Math.round(amount/total*100)});}
    return out;
  }
  function prepaymentScenarios(principal,annual,months,lump){
    const baseline=calculateLoan(principal,annual,months,0);
    if(!Number.isFinite(lump)||lump<0||lump>principal)throw Error('Разовый взнос должен быть от нуля до остатка долга');
    const remaining=principal-lump,r=annual/1200;
    function amortize(payment){
      let balance=remaining,interest=0,count=0;
      while(balance>0.000001&&count<months){
        const i=balance*r,paid=Math.min(balance+i,payment);
        if(paid<=i)throw Error('Платёж не покрывает проценты');
        interest+=i;balance=Math.max(0,balance+i-paid);count++;
      }
      return {payment:remaining>0?payment:0,months:count,interest,saved:Math.max(0,baseline.interest-interest),total:lump+remaining+interest};
    }
    const lowerPayment=remaining===0?0:calculateLoan(remaining,annual,months,0).payment;
    return {baseline:{payment:baseline.payment,months,interest:baseline.interest,total:principal+baseline.interest},lump,remaining,shorter:amortize(baseline.payment),lower:amortize(lowerPayment)};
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
    const base=new Date(today+'T00:00:00Z'),rows=[],byDay=new Map();
    for(const event of events){
      if(!byDay.has(event.day))byDay.set(event.day,[]);
      byDay.get(event.day).push(event);
    }
    let balance=cents(available);
    for(let day=0;day<=horizon;day++){
      const date=new Date(base.getTime()+day*86400000).toISOString().slice(0,10);
      const items=(byDay.get(day)||[]).slice().sort((a,b)=>(a.type==='exp'?0:1)-(b.type==='exp'?0:1));
      const income=items.filter(e=>e.type==='inc').reduce((n,e)=>n+cents(e.sum),0),expense=items.filter(e=>e.type==='exp').reduce((n,e)=>n+cents(e.sum),0);
      const low=balance-expense;balance=low+income;
      rows.push({day,date,income:money(income),expense:money(expense),low:money(low),balance:money(balance),events:items});
    }
    return rows;
  }
  function cashNavigator(today,available,events,reserve=0,horizon=30){
    if(!validISODate(today)||!Number.isFinite(available)||!Number.isFinite(reserve)||reserve<0||
       !Number.isInteger(horizon)||horizon<0||horizon>90)throw Error('Проверь условия прогноза');
    for(const event of events){
      if(!Number.isInteger(event.day)||event.day<0||!['inc','exp'].includes(event.type)||
         !Number.isFinite(event.sum)||event.sum<0)throw Error('Проверь сумму и дату платежа');
    }
    const rows=forecastCalendar(today,available,events,horizon);
    // Daily purchases occur before today's income. Every prefix must preserve the reserve.
    const reserved=cents(reserve);
    let daily=Math.max(0,cents(available)-reserved),limitingDay=0;
    for(const row of rows){
      const limit=Math.max(0,(cents(row.low)-reserved)/(row.day+1));
      if(limit<daily){daily=limit;limitingDay=row.day;}
    }
    daily=money(Math.floor(daily));
    return {rows,daily,limitingDay,reserve,available,horizon,
      gap:rows.find(row=>row.low<0)||null,
      reserveBreach:rows.find(row=>cents(row.low)<reserved)||null,
      end:rows.at(-1).balance,
      minimum:Math.min(available,...rows.map(row=>row.low))};
  }
  function simulateCash(today,available,events,reserve,horizon,{purchase=0,incomeChange=0,expenseChange=0}={}){
    if(!Number.isFinite(purchase)||purchase<0||
       ![incomeChange,expenseChange].every(value=>Number.isFinite(value)&&value>=-100&&value<=1000))
      throw Error('Проверь стоимость и изменение доходов и расходов');
    const changed=events.map(event=>({...event,sum:Math.round(event.sum*(1+(event.type==='inc'?incomeChange:expenseChange)/100)*100)/100}));
    return cashNavigator(today,available-purchase,changed,reserve,horizon);
  }
  function creditOverview(debts,lines){
    const amount=x=>Math.max(0,Number(x)||0);
    const loanDebt=debts.reduce((n,d)=>n+amount(d.balance),0);
    const creditDebt=lines.reduce((n,l)=>n+amount(l.used),0);
    const availableCredit=lines.reduce((n,l)=>n+Math.max(0,amount(l.limit)-amount(l.used)),0);
    const minimum=lines.reduce((n,l)=>n+amount(l.minimum),0);
    return {loanDebt,creditDebt,totalDebt:loanDebt+creditDebt,availableCredit,minimum};
  }
  function comparePeriods(txs,current,previous,today){
    const percent=(a,b)=>b===0?null:(a-b)/b*100;
    const valid=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d;
    const period=r=>{
      if(!valid(r.from)||!valid(r.to)||r.from>r.to||!valid(today))throw Error('Проверь даты периода');
      const to=r.to>today?today:r.to;
      let income=0,expense=0,count=0;const categories=new Map();
      for(const t of txs){if(t.date<r.from||t.date>to)continue;if(t.type==='inc'){income+=t.sum;count++;}else if(t.type==='exp'){expense+=t.sum;count++;for(const p of t.split||[t]){const cat=p.cat||'Без категории';categories.set(cat,(categories.get(cat)||0)+p.sum);}}}
      return {income,expense,net:income-expense,count,categories,days:Math.max(0,Math.round((Date.parse(to)-Date.parse(r.from))/86400000)+1)};
    };
    const a=period(current),b=period(previous);
    const categories=[...new Set([...a.categories.keys(),...b.categories.keys()])].map(category=>{const current=a.categories.get(category)||0,previous=b.categories.get(category)||0;return {category,current,previous,delta:current-previous,change:percent(current,previous)};}).sort((x,y)=>Math.abs(y.delta)-Math.abs(x.delta));
    const {categories:ac,...av}=a,{categories:bc,...bv}=b;
    return {current:av,previous:bv,incomeChange:percent(a.income,b.income),expenseChange:percent(a.expense,b.expense),categories};
  }
  function storageKey(base,demo){return base+(demo?'_demo':'');}
  function demoDatabase(today){
    const now=new Date(today+'T00:00:00Z'),txs=[];
    const date=(offset,day)=>new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth()+offset,day)).toISOString().slice(0,10);
    const add=(offset,day,type,sum,cat,note,other={})=>{const d=date(offset,day);if(d<=today)txs.push({id:'demo-t'+txs.length,date:d,type,sum,cat,note,...other});};
    for(let m=-3;m<=0;m++){
      add(m,1,'inc',105000+m*2000,'Зарплата','Демо: основное поступление',{dst:'demo-cash'});
      add(m,1,'exp',1350,'Еда','Продукты',{src:'demo-cash'});
      add(m,1,'exp',450,'Транспорт','Поездки',{src:'demo-cash'});
      add(m,16,'inc',25000,'Зарплата','Демо: аванс',{dst:'demo-cash'});
      add(m,5,'exp',26000,'Жильё','Аренда',{src:'demo-cash'});
      add(m,10,'exp',12000,'Другое','Кредит',{src:'demo-cash'});
      add(m,12,'exp',900,'Связь','Интернет',{src:'demo-cash'});
      for(let d=2;d<=28;d+=3){add(m,d,'exp',1400+(d*173)%2300+(m+3)*120,'Еда','Продукты',{src:'demo-cash'});add(m,d,'exp',350+(d*31)%900,'Транспорт','Поездки',{src:'demo-cash'});}
      add(m,18,'exp',4500,'Кафе','Ужин',{src:'demo-cash'});
      add(m,20,'move',15000,'Перевод','В отпуск',{acc:'demo-cash',to:'demo-sav'});
      add(m,24,'move',7000,'Перевод','Инвестиции',{acc:'demo-cash',to:'demo-inv'});
    }
    const plan=(id,name,type,sum,day)=>({id,name,type,sum,day,shift:'none',lastDone:day<=now.getUTCDate()?today.slice(0,7):''});
    return {txs,accounts:[{id:'demo-cash',kind:'cash',name:'Основной счёт',cur:'₽',start:25000},{id:'demo-sav',kind:'sav',name:'Отпуск',cur:'₽',start:35000,goal:200000},{id:'demo-inv',kind:'inv',name:'Инвестиции',cur:'₽',start:55000}],plans:[plan('demo-p1','Зарплата','inc',105000,1),plan('demo-p2','Аванс','inc',25000,16),plan('demo-p3','Аренда','exp',26000,5),plan('demo-p4','Кредит','exp',12000,10),plan('demo-p5','Интернет','exp',900,12)],budgets:{Еда:25000,Кафе:3500,Транспорт:10000},settings:{cur:'₽',palette:'premium',proSimple:false,proReserve:20000,proDebts:[{name:'Демо: потребительский кредит',balance:180000}],proCreditLines:[{name:'Демо: кредитная карта',limit:100000,used:18000,minimum:1200,due:date(1,10)}]}};
  }
  function budgetPulse(p,breakdown,budgets){
    // low includes obligations before any income credited on the same date.
    const floor=p.points.reduce((n,row)=>Math.min(n,cents(row.low??row.balance)),cents(p.available)-cents(p.obligations));
    if(floor<0)return 'risk';
    if(floor<cents(p.reserve))return 'reserve';
    if(breakdown.rows.some(row=>Number(budgets[row.category])>0&&cents(row.amount)>cents(Number(budgets[row.category]))))return 'over';
    return p.next?'ok':'setup';
  }
  function expenseSeries(scope,month,last){
    const sums=Array(last).fill(0);
    let found=false;
    for(const t of scope){
      if(t.type!=='exp'||!t.date.startsWith(month+'-'))continue;
      const day=Number(t.date.slice(8));
      if(day>=1&&day<=last){sums[day-1]+=t.sum;found=true;}
    }
    let total=0;
    return found?sums.map(n=>total+=n):[];
  }
  function cashAllocation(available,obligations,reserve){
    if(![available,obligations,reserve].every(Number.isFinite)||obligations<0||reserve<0)throw Error('Некорректные данные бюджета');
    const funds=cents(available),due=cents(obligations),target=cents(reserve);
    const cash=Math.max(0,funds),payments=Math.min(cash,due),protectedReserve=Math.min(cash-payments,target),free=Math.max(0,cash-payments-protectedReserve);
    return {cash:money(cash),payments:money(payments),protectedReserve:money(protectedReserve),free:money(free),shortage:money(Math.max(0,due+target-funds))};
  }
  function favoriteTemplates(templates){
    return (Array.isArray(templates)?templates:[]).filter(t=>t&&t.favorite===true&&typeof t.id==='string'&&(t.variable===true||(Number.isFinite(t.sum)&&t.sum>0)));
  }
  function reorderWidgetGroup(order,group,next){
    if(!Array.isArray(order)||!Array.isArray(group)||!Array.isArray(next))throw Error('Некорректный порядок карточек');
    const all=new Set(order),selected=new Set(group);
    if(all.size!==order.length||selected.size!==group.length||next.length!==group.length||new Set(next).size!==next.length||next.some(k=>!selected.has(k))||group.some(k=>!all.has(k)))throw Error('Некорректный порядок карточек');
    let i=0;return order.map(k=>selected.has(k)?next[i++]:k);
  }
  function widgetLayout(settings,simple,screen,context={}){
    const mode=simple?'simple':'pro',home=screen==='home';
    const debts=Array.isArray(settings.proDebts)?settings.proDebts:[],lines=Array.isArray(settings.proCreditLines)?settings.proCreditLines:[];
    const defs=home?(simple?['month','categories','payments','recent','assistant','daily','trend','budget','favorites','capital']:['month','categories','payments','daily','recent','assistant','trend','budget','favorites','capital']):(simple?['calendar','payments','goals','recurring','fact','forecast','daily','simulator','credit','debts','lines','loan']:['credit','calendar','goals','recurring','fact','forecast','payments','daily','simulator','debts','loan','lines']);
    const saved=(home?settings.proWidgetOrder:settings.proPlanWidgetOrder)?.[mode];
    const order=[...new Set([...(Array.isArray(saved)?saved.filter(k=>defs.includes(k)):[]),...defs])];
    const prefs=settings.proWidgetVisibility?.[mode]?.[screen]||{};
    const legacy={categories:'category',recent:'recent',budget:'budget',assistant:'assistant'};
    return order.map(key=>{
      let auto=home?(!simple||!['daily','trend','budget'].includes(key)):(!simple||['calendar','payments','goals'].includes(key));
      if(home&&legacy[key]&&settings.proWidgets?.[legacy[key]]&&!Object.prototype.hasOwnProperty.call(prefs,key))auto=false;
      if(!home&&['credit','debts','lines','loan'].includes(key)){
        auto=!simple&&(key==='credit'?debts.length+lines.length>0:key==='lines'?lines.length>0:debts.some(d=>Number(d.balance)>0));
      }
      const choice=['on','off','auto'].includes(prefs[key])?prefs[key]:'auto';
      const available=!(home&&context.current===false&&['assistant','daily','payments'].includes(key));
      return {key,choice,auto,available,visible:available&&(choice==='on'||(choice==='auto'&&auto))};
    });
  }
  function savingsGoal(account,balance,txs,today){
    const target=Number(account.goal)||0,remaining=Math.max(0,target-balance),done=target>0&&remaining===0,progress=target>0?Math.min(100,Math.max(0,balance/target*100)):0;
    const now=new Date(today+'T00:00:00Z'),start=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth()-3,1)).toISOString().slice(0,10),end=today.slice(0,7)+'-01';
    const monthlyRate=accountDelta(account.id,txs.filter(t=>t.date>=start&&t.date<end))/3;
    const months=done?0:monthlyRate>0?Math.ceil(remaining/monthlyRate):null;
    const due=typeof account.goalDue==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(account.goalDue)&&Number.isFinite(Date.parse(account.goalDue))&&new Date(account.goalDue+'T00:00:00Z').toISOString().slice(0,10)===account.goalDue?account.goalDue:null;
    const overdue=!done&&!!due&&due<today;
    let requiredMonthly=done?0:null;
    if(due&&!done&&!overdue){
      const d=new Date(due+'T00:00:00Z'),n=Math.max(1,(d.getUTCFullYear()-now.getUTCFullYear())*12+d.getUTCMonth()-now.getUTCMonth()+(d.getUTCDate()>now.getUTCDate()?1:0));
      requiredMonthly=Math.ceil(remaining/n*100)/100;
    }
    return {target,balance,remaining,progress,done,monthlyRate,months,due,overdue,requiredMonthly};
  }
  function recurringKey(value){
    return String(value||'').trim().toLocaleLowerCase('ru-RU').replace(/\s+/g,' ').replace(/ \(по плану\)$/,'').trim();
  }
  function recurringStatus(txs,plans,today,ignored=[]){
    const hidden=new Set(Array.isArray(ignored)?ignored:[]);
    return recurringExpenses(txs,today).map(x=>{
      const key=recurringKey(x.name);
      const plan=plans.find(p=>p.type==='exp'&&recurringKey(p.name)===key);
      return {...x,key,planId:plan?.id||null,ignored:hidden.has(key),paidThisMonth:x.last.slice(0,7)===today.slice(0,7)};
    });
  }
  function planOccurrenceDone(plan,month,txs,scheduledDate){
    if(plan.lastDone===month)return true;
    return txs.some(t=>{
      if(t.type!==plan.type)return false;
      if(plan.id&&t.planId===plan.id&&t.planMonth===month)return true;
      if(t.planId&&t.planMonth)return false;
      return (t.date.slice(0,7)===month||t.date===scheduledDate)&&t.sum===plan.sum&&t.note===plan.name+' (по плану)';
    });
  }
  // Reconcile an occurrence with at most one ledger record, without modifying history.
  // Explicit links win. Manual matches must be unique in both directions.
  function resolvePlanOccurrences(occurrences,txs){
    const rows=occurrences.map(o=>({...o,record:null,done:false}));
    const used=new Set();
    function match(predicate){
      const proposals=new Map(),counts=new Map();
      for(const o of rows){
        if(o.done)continue;
        const candidates=txs.filter(t=>!used.has(t)&&t.type===o.plan.type&&predicate(o,t));
        if(candidates.length===1)proposals.set(o,candidates[0]);
        for(const t of candidates)counts.set(t,(counts.get(t)||0)+1);
      }
      for(const [o,t] of proposals)if(counts.get(t)===1){o.record=t;o.done=true;used.add(t);}
    }
    const unlinked=t=>!t.planId&&!t.planMonth;
    const sameMonth=(o,t)=>t.date.slice(0,7)===o.month||t.date.slice(0,7)===o.date.slice(0,7);
    const noteMatches=(o,t)=>!!recurringKey(o.plan.name)&&recurringKey(t.note)===recurringKey(o.plan.name);
    const incomeCategory=(o,t)=>o.plan.type==='inc'&&!!recurringKey(o.plan.name)&&recurringKey(t.cat)===recurringKey(o.plan.name);
    // An explicit link suppresses the template even if multiple ledger records exist;
    // the recorded transactions themselves are never silently deleted or collapsed.
    for(const o of rows){
      const linked=txs.filter(t=>t.type===o.plan.type&&o.plan.id&&t.planId===o.plan.id&&t.planMonth===o.month);
      if(linked.length){o.record=linked[0];o.done=true;linked.forEach(t=>used.add(t));}
    }
    match((o,t)=>unlinked(t)&&sameMonth(o,t)&&t.note===o.plan.name+' (по плану)'&&Number(t.sum)===Number(o.plan.sum));
    for(const o of rows)if(o.plan.lastDone===o.month)o.done=true;
    match((o,t)=>unlinked(t)&&t.date===o.date&&noteMatches(o,t));
    match((o,t)=>unlinked(t)&&sameMonth(o,t)&&noteMatches(o,t));
    match((o,t)=>unlinked(t)&&t.date===o.date&&incomeCategory(o,t)&&!String(t.note||'').trim());
    // Salary may move within the month; avoid guessing when there are several
    // candidates or templates (e.g. advance and salary).
    match((o,t)=>unlinked(t)&&sameMonth(o,t)&&incomeCategory(o,t)&&recurringKey(o.plan.name)==='зарплата'&&!String(t.note||'').trim());
    return rows;
  }
  function monthlyPlanSummary(txs,events,month,today){
    const rows=txs.filter(t=>t.date.startsWith(month+'-'));
    const total=(items,type)=>money(items.filter(t=>t.type===type).reduce((n,t)=>n+cents(Number(t.sum)||0),0));
    const actual=rows.filter(t=>t.date<=today);
    const pending=events.filter(e=>!e.recorded&&e.date.startsWith(month+'-'));
    return {income:total(actual,'inc'),expense:total(actual,'exp'),
      plannedIncome:money(cents(total(rows,'inc'))+cents(total(pending,'inc'))),
      plannedExpense:money(cents(total(rows,'exp'))+cents(total(pending,'exp')))};
  }
  function recurringExpenses(txs,today){
    const index=d=>Number(d.slice(0,4))*12+Number(d.slice(5,7))-1,current=index(today),groups=new Map();
    for(const t of txs){
      if(t.type!=='exp'||t.date>today||index(t.date)<current-5||!(t.sum>0))continue;
      const name=String(t.note||'').trim().replace(/\s+/g,' ');if(!name)continue;
      const key=recurringKey(name);if(!key)continue;if(!groups.has(key))groups.set(key,{name:name.replace(/ \(по плану\)$/i,''),rows:[]});groups.get(key).rows.push(t);
    }
    const result=[];
    for(const {name,rows} of groups.values()){
      const ordered=[...rows].sort((a,b)=>a.date.localeCompare(b.date)),last=ordered[ordered.length-1],lastMonth=index(last.date);
      if(lastMonth<current-1)continue;
      const months=new Map();for(const t of ordered){const k=index(t.date);if(!months.has(k))months.set(k,[]);months.get(k).push(t);}
      const recent=[];for(let m=lastMonth;m>=lastMonth-2;m--){const entries=months.get(m);if(!entries||entries.length!==1)break;recent.unshift(entries[0]);}
      if(recent.length!==3)continue;
      const sums=recent.map(t=>t.sum),mean=sums.reduce((a,b)=>a+b,0)/3;
      if(sums.some(v=>Math.abs(v-mean)>Math.max(1,mean*.15)))continue;
      if(recent.slice(1).some((t,i)=>{const gap=(Date.parse(t.date)-Date.parse(recent[i].date))/86400000;return gap<24||gap>38;}))continue;
      const monthly=Math.round(mean*100)/100;
      result.push({name,monthly,annual:Math.round(monthly*1200)/100,last:last.date,day:Number(last.date.slice(8)),category:last.cat||'Другое',count:3});
    }
    return result.sort((a,b)=>b.monthly-a.monthly);
  }
  function reviewImport(rows,existing,bank,account){
    const norm=s=>String(s||'').trim().toLocaleLowerCase('ru-RU').replace(/\s+/g,' ');
    const base=(t,b,a)=>JSON.stringify([b||'',a||'',t.date,t.type,t.sum]);
    const plain=(t,b,a)=>base(t,b,a)+'|'+JSON.stringify(norm(t.note));
    const ref=(t,b,a)=>base(t,b,a)+'|'+JSON.stringify(String(t.ref));
    const refs=new Set(),counts=new Map(),refPlain=new Set(),plainSeen=new Set(),used=new Map();
    const bankAmounts=new Set(),unreferencedAmounts=new Set(),manualAmounts=new Set();
    const amountKey=(t,a)=>JSON.stringify([a||'',t.date,t.type,t.sum]);
    for(const t of existing.flatMap(t=>Array.isArray(t.proOriginals)?t.proOriginals:[t])){
      const a=t.src||t.dst||'',k=plain(t,t.bank,a);
      if(t.bank){bankAmounts.add(base(t,t.bank,a));if(!t.ref)unreferencedAmounts.add(base(t,t.bank,a));}
      else manualAmounts.add(amountKey(t,a));
      if(t.ref){refs.add(ref(t,t.bank,a));refPlain.add(k);}
      else{counts.set(k,(counts.get(k)||0)+1);plainSeen.add(k);}
    }
    const pending=[];let duplicates=0,invalid=0;
    for(const t of rows){
      const date=t.date;
      if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date+'T00:00:00Z').toISOString().slice(0,10)!==date||!['inc','exp'].includes(t.type)||!Number.isFinite(t.sum)||t.sum<=0){invalid++;continue;}
      const k=plain(t,bank,account);
      const manual=manualAmounts.has(amountKey(t,account));
      if(t.ref){
        const id=ref(t,bank,account);if(refs.has(id)){duplicates++;continue;}refs.add(id);
        const possibleDuplicate=manual||plainSeen.has(k)||unreferencedAmounts.has(base(t,bank,account));
        pending.push({...t,bank,possibleDuplicate});
      }else{
        const n=used.get(k)||0;used.set(k,n+1);if(n<(counts.get(k)||0)){duplicates++;continue;}
        // Preserve additional identical purchases in a statement; ambiguous near matches require review.
        const possibleDuplicate=manual||refPlain.has(k)||(bankAmounts.has(base(t,bank,account))&&!plainSeen.has(k));
        pending.push({...t,bank,possibleDuplicate});
      }
    }
    return {pending,duplicates,invalid};
  }
  function bulkCategory(txs,ids,type,category){
    if(!['inc','exp'].includes(type)||typeof category!=='string'||!category.trim()||!Array.isArray(ids))throw Error('Проверь тип и категорию');
    const selected=new Set(ids);
    if(!selected.size)throw Error('Не выбраны операции');
    const matches=txs.filter(t=>selected.has(t.id));
    if(matches.length!==selected.size||matches.some(t=>t.type!==type))throw Error('Выбор изменился: обнови список');
    let changed=0;
    const rows=txs.map(t=>{if(selected.has(t.id)&&t.split)throw Error('Измени распределение в самом чеке');if(!selected.has(t.id)||t.cat===category)return t;changed++;return {...t,cat:category};});
    return {rows,changed};
  }
  function updateCategoryRule(rules,key,category){
    if(typeof key!=='string'||!key.trim()||!(category===null||typeof category==='string'&&category.trim()))throw Error('Проверь правило');
    const rest=(Array.isArray(rules)?rules:[]).filter(r=>r.key!==key);
    return category===null?rest:[...rest,{key,cat:category}];
  }
  function transferCandidates(txs){
    const groups=new Map();
    for(const t of txs){
      if(!['inc','exp'].includes(t.type)||!t.bank||t.fx||t.split||t.smartScan||t.receiptQr||t.planId||!Number.isFinite(t.sum)||t.sum<=0||!validISODate(t.date)||!(/перевод|transfer|сбп|между счет/i.test(t.note||'')))continue;
      if(t.type==='inc'&&!t.dst||t.type==='exp'&&!t.src)continue;
      const key=JSON.stringify([t.date,Math.round(t.sum*100)]);
      if(!groups.has(key))groups.set(key,{inc:[],exp:[]});
      groups.get(key)[t.type].push(t);
    }
    const result=[];
    for(const g of groups.values()){
      if(g.inc.length!==1||g.exp.length!==1)continue;
      const [i]=g.inc,[e]=g.exp;
      if(e.src!==i.dst&&e.sum===i.sum)result.push({out:e,in:i});
    }
    return result.sort((a,b)=>b.out.date.localeCompare(a.out.date));
  }
  function mergeTransfer(txs,outId,inId,id,accounts,currency){
    if(!id||txs.some(t=>t.id===id))throw Error('Повторный идентификатор');
    const pair=transferCandidates(txs).find(x=>x.out.id===outId&&x.in.id===inId);
    if(!pair)throw Error('Перевод больше не является однозначным');
    const a=accounts.find(a=>a.id===pair.out.src),b=accounts.find(a=>a.id===pair.in.dst);
    if(!a||!b||(a.cur||currency)!==currency||(b.cur||currency)!==currency)throw Error('Нужны два счёта в базовой валюте');
    const merged={id,type:'move',cat:'Перевод',sum:pair.out.sum,date:pair.out.date,acc:pair.out.src,to:pair.in.dst,note:'Объединённый банковский перевод',proOriginals:[pair.out,pair.in]};
    return [...txs.filter(t=>t.id!==outId&&t.id!==inId),merged];
  }
  function splitTransfer(txs,id,accounts){
    const t=txs.find(x=>x.id===id),originals=t?.proOriginals;
    if(t?.type!=='move'||!Array.isArray(originals)||originals.length!==2)throw Error('Нет исходных записей перевода');
    const [a,b]=originals;
    if(a?.type!=='exp'||b?.type!=='inc'||a.src!==t.acc||b.dst!==t.to||a.sum!==t.sum||b.sum!==t.sum||a.date!==t.date||b.date!==t.date||!a.id||!b.id||a.id===b.id||a.id===id||b.id===id)throw Error('Перевод изменён: восстанови исходные записи из резервной копии');
    if(txs.some(x=>x.id===a.id||x.id===b.id)||![a.src,b.dst].every(k=>accounts.some(x=>x.id===k)))throw Error('Исходные счета или идентификаторы изменились');
    return [...txs.filter(x=>x.id!==id),a,b];
  }
  function categoryRule(key,rules){
    if(!key)return null;
    const cats=new Set((rules||[]).filter(r=>r.key===key&&typeof r.cat==='string'&&r.cat).map(r=>r.cat));
    return cats.size===1?[...cats][0]:null;
  }
  function periodReport(txs,current,previous,today){
    const comparison=comparePeriods(txs,current,previous,today);
    const range=r=>({from:r.from,to:r.to>today?today:r.to});
    const ranges={current:range(current),previous:range(previous)};
    const rate=(sum,days)=>days>0?sum/days:null;
    const change=(a,b)=>a===null||b===null||b===0?null:(a-b)/b*100;
    const daily=p=>({income:rate(p.income,p.days),expense:rate(p.expense,p.days),net:rate(p.net,p.days)});
    const a=daily(comparison.current),b=daily(comparison.previous);
    const categories=comparison.categories.map(x=>{
      const currentDaily=rate(x.current,comparison.current.days),previousDaily=rate(x.previous,comparison.previous.days);
      return {...x,currentDaily,previousDaily,dailyDelta:currentDaily===null||previousDaily===null?null:currentDaily-previousDaily,dailyChange:change(currentDaily,previousDaily)};
    });
    return {...comparison,ranges,daily:{current:a,previous:b,expenseChange:change(a.expense,b.expense),incomeChange:change(a.income,b.income)},categories};
  }
  function financialReport(db,kind,month,today){
    if(!['month','quarter','year'].includes(kind)||!/^\d{4}-\d{2}$/.test(month)||
       !validISODate(month+'-01')||!validISODate(today))throw Error('Проверь период отчёта');
    const year=Number(month.slice(0,4)),selected=Number(month.slice(5))-1;
    const startMonth=kind==='year'?0:kind==='quarter'?Math.floor(selected/3)*3:selected;
    const months=kind==='year'?12:kind==='quarter'?3:1;
    const date=(y,m,d)=>new Date(Date.UTC(y,m,d)).toISOString().slice(0,10);
    const current={from:date(year,startMonth,1),to:date(year,startMonth+months,0)};
    const previous={from:date(year,startMonth-months,1),to:date(year,startMonth,0)};
    if(current.from>today)throw Error('Выбери текущий или прошедший период');
    const report=periodReport(db.txs,current,previous,today);
    const escape=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
    const currency=db.settings?.cur||'₽';
    const money=value=>escape(new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2}).format(value)+' '+currency);
    const row=(label,a,b)=>'<tr><th scope="row">'+escape(label)+'</th><td>'+money(a)+'</td><td>'+money(b)+'</td></tr>';
    const monthly=[],actualTxs=db.txs.filter(tx=>tx.date<=today);
    for(let i=0;i<months;i++){
      const label=date(year,startMonth+i,1).slice(0,7);
      if(label>today.slice(0,7))break;
      monthly.push({label,...monthSummary(actualTxs,year,startMonth+i)});
    }
    const snapshots=(Array.isArray(db.settings?.proCapitalSnapshots)?db.settings.proCapitalSnapshots:[]).filter(point=>point&&point.currency===currency&&
      point.date>=current.from&&point.date<=report.ranges.current.to&&Number.isFinite(point.net)).sort((a,b)=>a.date.localeCompare(b.date));
    const title=({month:'Итоги месяца',quarter:'Итоги квартала',year:'Итоги года'})[kind];
    const html='<!doctype html><html lang="ru"><head><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'"><title>'+title+'</title><style>'+
      '@page{size:A4;margin:16mm}*{box-sizing:border-box}body{font-family:Arial,sans-serif;color:#172c36;margin:0;font-size:12px;line-height:1.5}header{border-bottom:3px solid #146b5d;padding-bottom:18px;margin-bottom:24px}header b{letter-spacing:2px;color:#146b5d}h1{font-size:30px;margin:12px 0 4px}h2{font-size:17px;margin:26px 0 10px}p{color:#566672}.total{font-size:30px;font-weight:bold;color:#146b5d}.cards{display:flex;gap:14px}.card{flex:1;min-width:0;overflow-wrap:anywhere;background:#edf5f2;padding:16px;border-radius:12px}table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}th,td{text-align:right;border-bottom:1px solid #dfe5e9;padding:9px 6px}th:first-child{text-align:left}thead{display:table-header-group}tr,.card{break-inside:avoid}h2{break-after:avoid}.note{font-size:11px}footer{margin-top:30px;padding-top:12px;border-top:1px solid #dfe5e9;color:#566672}@media print{body{line-height:1.4}header{padding-bottom:12px;margin-bottom:16px}h2{margin-top:18px}th,td{padding:6px}.card{padding:12px}.total{font-size:26px}footer{margin-top:20px}}</style></head><body>'+
      '<header><b>КАССА PRO</b><h1>'+title+'</h1><p>'+escape(report.ranges.current.from)+' — '+escape(report.ranges.current.to)+'</p></header>'+
      '<div class="cards"><div class="card">Доходы<div class="total">'+money(report.current.income)+'</div></div><div class="card">Расходы<div class="total">'+money(report.current.expense)+'</div></div></div>'+
      '<h2>Результат периода</h2><div class="total">'+money(report.current.net)+'</div><p>Разница доходов и расходов по записанным операциям. Перемещения между своими счетами исключены из доходов и расходов.</p>'+
      '<h2>Сравнение периодов</h2><p class="note">Текущий период — '+escape(report.ranges.current.from)+' — '+escape(report.ranges.current.to)+'. Предыдущий — '+escape(report.ranges.previous.from)+' — '+escape(report.ranges.previous.to)+'. Незавершённый период содержит данные по дату формирования.</p>'+
      '<table><thead><tr><th>Показатель</th><th>Текущий</th><th>Предыдущий</th></tr></thead><tbody>'+row('Доходы',report.current.income,report.previous.income)+row('Расходы',report.current.expense,report.previous.expense)+row('Разница',report.current.net,report.previous.net)+'</tbody></table>'+
      '<h2>Динамика по месяцам</h2><table><thead><tr><th>Месяц</th><th>Доходы</th><th>Расходы</th><th>Разница</th></tr></thead><tbody>'+monthly.map(m=>'<tr><th>'+m.label+'</th><td>'+money(m.income)+'</td><td>'+money(m.expense)+'</td><td>'+money(m.net)+'</td></tr>').join('')+'</tbody></table>'+
      '<h2>Категории расходов</h2><table><thead><tr><th>Категория</th><th>Текущий период</th><th>Предыдущий</th></tr></thead><tbody>'+report.categories.sort((a,b)=>b.current-a.current).map(c=>row(c.category,c.current,c.previous)).join('')+'</tbody></table>'+
      '<h2>Сохранённые оценки капитала</h2>'+(snapshots.length?'<table><thead><tr><th>Дата</th><th>Чистый капитал</th></tr></thead><tbody>'+snapshots.map(point=>'<tr><th>'+escape(point.date)+'</th><td>'+money(point.net)+'</td></tr>').join('')+'</tbody></table>':'<p>В этом периоде оценки капитала ещё не сохранены. Их можно добавить в разделе счетов и капитала.</p>')+
      '<footer>Сформировано '+escape(today)+'. Расчёты выполнены локально по данным Кассы PRO. Полнота отчёта зависит от внесённых операций и оценок.</footer></body></html>';
    return {html,title,from:report.ranges.current.from,to:report.ranges.current.to};
  }
  function spendingChanges(txs,today){
    const d=new Date(today+'T00:00:00Z'),y=d.getUTCFullYear(),m=d.getUTCMonth(),day=Math.min(d.getUTCDate(),new Date(Date.UTC(y,m,0)).getUTCDate());
    const date=(y,m,d)=>new Date(Date.UTC(y,m,d)).toISOString().slice(0,10);
    const r=comparePeriods(txs,{from:date(y,m,1),to:date(y,m,day)},{from:date(y,m-1,1),to:date(y,m-1,day)},today);
    return r.categories.filter(x=>x.previous>0&&x.change>=30&&x.delta>=x.previous*.3).sort((a,b)=>b.delta-a.delta).slice(0,3);
  }
  function validISODate(s){return typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;}
  function hasInvestmentValue(a){return Number.isFinite(a.value)&&a.value>=0&&(a.valueKnown===true||a.value>0);}
  function markInvestment(a,value,date,today){
    if(a.kind!=='inv'||!Number.isFinite(value)||value<0||!validISODate(date)||date>today)throw Error('Проверь стоимость и дату оценки');
    const cur=a.cur||'₽',old=Array.isArray(a.valuations)?a.valuations:[];
    const valuations=[...old.filter(x=>x.date!==date||x.cur!==cur),{date,value,cur}].sort((a,b)=>a.date.localeCompare(b.date));
    const last=valuations.filter(x=>x.cur===cur&&validISODate(x.date)&&x.date<=today&&Number.isFinite(x.value)&&x.value>=0).at(-1);
    return {...a,valuations,value:last.value,valueKnown:true};
  }
  function capitalSnapshot({date,currency,liquid,saved,invested,debt,today}){
    if(!validISODate(date)||!validISODate(today)||date>today||typeof currency!=='string'||!currency.trim()||![liquid,saved,invested,debt].every(Number.isFinite)||debt<0)throw Error('Проверь данные капитала');
    const round=n=>Math.round(n*100)/100;
    const values={liquid:round(liquid),saved:round(saved),invested:round(invested),debt:round(debt)};
    const assets=round(values.liquid+values.saved+values.invested);
    return {date,currency,...values,assets,net:round(assets-values.debt)};
  }
  function capitalHistory(history,currency,today){
    const map=new Map();
    for(const s of Array.isArray(history)?history:[]){
      if(!s||s.currency!==currency)continue;
      try{const x=capitalSnapshot({...s,today});map.set(x.date,x);}catch(e){}
    }
    const rows=[...map.values()].sort((a,b)=>a.date.localeCompare(b.date));
    const first=rows[0],last=rows.at(-1),previous=rows.at(-2);
    const diff=(a,b)=>a&&b?Math.round((a.net-b.net)*100)/100:null;
    return {rows,change:diff(last,first===last?null:first),lastChange:diff(last,previous)};
  }
  function recordCapitalSnapshot(history,snapshot,today){
    const next=capitalSnapshot({...snapshot,today});
    const old=Array.isArray(history)?history:[];
    return [...old.filter(s=>!s||s.date!==next.date||s.currency!==next.currency),next];
  }
  function investmentStats(a,txs,today){
    const netFunding=(Number(a.start)||0)+accountDelta(a.id,txs.filter(t=>t.date<=today)),marked=hasInvestmentValue(a),current=marked?a.value:netFunding;
    const history=(Array.isArray(a.valuations)?a.valuations:[]).filter(x=>x.cur===(a.cur||'₽')&&validISODate(x.date)&&x.date<=today&&Number.isFinite(x.value)&&x.value>=0).sort((a,b)=>a.date.localeCompare(b.date));
    let periodResult=null;
    if(history.length>=2){const first=history[0],last=history.at(-1);periodResult=last.value-first.value-accountDelta(a.id,txs.filter(t=>t.date>first.date&&t.date<=last.date));}
    const last=history.at(-1),fundingSinceMark=marked&&last&&last.value===current?accountDelta(a.id,txs.filter(t=>t.date>last.date&&t.date<=today)):null;
    return {current,netFunding,marked,history,periodResult,fundingSinceMark};
  }
  function loanDetails(d){
    const name=String(d.name||'').trim(),balance=Number(d.balance);
    const annual=d.annual===null||d.annual===undefined||d.annual===''?null:Number(d.annual),months=d.months===null||d.months===undefined||d.months===''?null:Number(d.months);
    if(!name||!Number.isFinite(balance)||balance<0||((annual===null)!==(months===null))||(annual!==null&&(!Number.isFinite(annual)||annual<0||annual>100||!Number.isInteger(months)||months<1||months>600)))throw Error('Проверь название, остаток, ставку и срок. Ставку и срок укажи вместе.');
    return {...d,name,balance,annual,months};
  }
  function recordLoanPayment(d,p,today){
    const {date,total,principal}=p;
    if(!validISODate(date)||date>today||!Number.isFinite(total)||total<=0||!Number.isFinite(principal)||principal<0||principal>total||!Number.isFinite(d.balance)||principal>d.balance)throw Error('Проверь дату, сумму и погашение основного долга');
    const round=n=>Math.round(n*100)/100;
    return {...d,balance:round(d.balance-principal),payments:[...(Array.isArray(d.payments)?d.payments:[]),{date,total:round(total),principal:round(principal),other:round(total-principal)}]};
  }
  function creditForecastEvents(lines,today,horizon=30,plans=[]){
    const events=[];
    for(const l of lines){
      if(l.forecastMinimum!==true||!(Number(l.used)>0)||!validISODate(l.due))continue;
      const sum=Number(l.minimum);if(!Number.isFinite(sum)||sum<=0)continue;
      const rawDay=Math.round((Date.parse(l.due)-Date.parse(today))/86400000);
      if(rawDay>horizon)continue;
      const date=rawDay<0?today:l.due;
      // A matching named monthly expense already represents the obligation.
      if(plans.some(p=>p.type==='exp'&&recurringKey(p.name)===recurringKey(l.name)))continue;
      events.push({day:Math.max(0,rawDay),date,name:l.name+' · мин. платёж',type:'exp',sum,creditMinimum:true,due:l.due,overdue:rawDay<0});
    }
    return events.sort((a,b)=>a.day-b.day);
  }
  function creditReminders(lines,today){
    const out=[];
    for(const l of lines){
      if(!(Number(l.used)>0))continue;
      for(const [kind,date,raw] of [['minimum',l.due,l.minimum],['grace',l.graceDue,l.graceAmount]]){
        if(!validISODate(date))continue;
        const days=Math.round((Date.parse(date)-Date.parse(today))/86400000),amount=Number(raw);
        if(days<=7&&Number.isFinite(amount)&&amount>0)out.push({kind,name:l.name,date,days,amount});
      }
    }
    return out.sort((a,b)=>a.days-b.days);
  }
  function isEncryptedBackup(v){return !!v&&v.format==='kassa-pro-encrypted';}
  function backupEnvelope(v){
    const len=s=>typeof s==='string'&&s.length%4===0&&/^[A-Za-z0-9+/]+={0,2}$/.test(s)?s.length/4*3-(s.endsWith('==')?2:s.endsWith('=')?1:0):-1;
    if(!isEncryptedBackup(v)||v.version!==1||v.kdf!=='PBKDF2-SHA256'||v.iterations!==600000||v.cipher!=='AES-256-GCM'||len(v.salt)!==16||len(v.iv)!==12||typeof v.data!=='string'||v.data.length>48*1024*1024||len(v.data)<16)throw Error('Неверный формат зашифрованной копии');
    return v;
  }
  async function backupKey(password,salt,api){
    const material=await api.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveKey']);
    return api.subtle.deriveKey({name:'PBKDF2',salt,iterations:600000,hash:'SHA-256'},material,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  }
  function encodeBackupBytes(bytes){let s='';for(let i=0;i<bytes.length;i+=16384)s+=String.fromCharCode(...bytes.subarray(i,i+16384));return btoa(s);}
  function decodeBackupBytes(s){return Uint8Array.from(atob(s),x=>x.charCodeAt(0));}
  async function encryptBackup(db,password,api=globalThis.crypto){
    if(!api?.subtle)throw Error('Шифрование недоступно в этом браузере');
    if(typeof password!=='string'||password.length<12)throw Error('Пароль должен содержать не менее 12 символов');
    const plain=new TextEncoder().encode(JSON.stringify(validateBackup(db)));
    if(plain.length>32*1024*1024)throw Error('Слишком большая резервная копия');
    const salt=api.getRandomValues(new Uint8Array(16)),iv=api.getRandomValues(new Uint8Array(12)),key=await backupKey(password,salt,api);
    const data=new Uint8Array(await api.subtle.encrypt({name:'AES-GCM',iv,tagLength:128},key,plain));
    return {format:'kassa-pro-encrypted',version:1,kdf:'PBKDF2-SHA256',iterations:600000,cipher:'AES-256-GCM',salt:encodeBackupBytes(salt),iv:encodeBackupBytes(iv),data:encodeBackupBytes(data)};
  }
  async function decryptBackup(v,password,api=globalThis.crypto){
    backupEnvelope(v);
    if(!api?.subtle)throw Error('Шифрование недоступно в этом браузере');
    try{
      const salt=decodeBackupBytes(v.salt),iv=decodeBackupBytes(v.iv),data=decodeBackupBytes(v.data),key=await backupKey(password,salt,api);
      const plain=await api.subtle.decrypt({name:'AES-GCM',iv,tagLength:128},key,data);
      return validateBackup(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(plain)));
    }catch(e){throw Error('Неверный пароль или повреждённая копия');}
  }
  function dataAudit(db,today){
    const rows=db.txs||[],accounts=db.accounts||[],ids=new Set(accounts.map(a=>a.id)),findings=[];
    const count=(key,label,n)=>{if(n)findings.push({key,label,count:n});};
    count('future','Будущие записи',rows.filter(t=>t.date>today).length);
    count('zero','Операции с нулевой суммой',rows.filter(t=>t.sum===0).length);
    count('unclassified','Расходы и доходы без категории',rows.filter(t=>['exp','inc'].includes(t.type)&&!String(t.cat||'').trim()).length);
    count('dangling','Ссылки на отсутствующие счета',rows.filter(t=>['acc','to','src','dst'].some(k=>t[k]&&!ids.has(t[k]))).length);
    count('foreign','Счета в другой валюте',accounts.filter(a=>a.cur&&a.cur!==db.settings?.cur).length);
    const refs=new Map();
    for(const t of rows.flatMap(t=>Array.isArray(t.proOriginals)?t.proOriginals:[t])){
      if(!t.ref||!t.bank)continue;
      const key=JSON.stringify([t.bank,t.src||t.dst||'',t.date,t.type,t.sum,t.ref]);
      refs.set(key,(refs.get(key)||0)+1);
    }
    count('bank-ref','Повторяющиеся банковские идентификаторы', [...refs.values()].reduce((n,v)=>n+Math.max(0,v-1),0));
    return {findings,operations:rows.length,accounts:accounts.length,plans:(db.plans||[]).length};
  }
  function recoveryCheckpoint(previous,next,allowPhotoRefs=false){
    if(typeof previous!=='string'||previous===next)return null;
    try{checkBackup(JSON.parse(previous),allowPhotoRefs);return previous;}catch(e){return null;}
  }
  function createStorageAdapter(storage,key){
    const read=()=>storage.getItem(key),checkpoint=()=>storage.getItem(key+'_last_good');
    let expected=read();
    const detached=storage.detachedPhotos===true&&typeof storage.transactCommitted==='function';
    const validate=detached?validateLocalSnapshot:validateBackup;
    function commit(apply,db,next){
      if(detached){
        const committed=storage.transactCommitted(apply);
        // Use the exact CAS result, never a second read that might see another writer.
        const saved=committed.getItem(key);
        if(saved!==next){
          const parsed=checkBackup(JSON.parse(saved),true);
          // Native detachment may reserialize the entire live slot.
          for(const k of Object.keys(db))if(!Object.hasOwn(parsed,k))delete db[k];
          Object.defineProperties(db,Object.getOwnPropertyDescriptors(parsed));
        }
        expected=saved;
        return committed.result;
      }
      const result=typeof storage.transact==='function'?storage.transact(apply):apply(storage);
      expected=next;
      return result;
    }
    function check(raw){
      if(raw!==expected){const error=Error('База изменилась в другом окне. Сохрани черновик и перезагрузи приложение.');error.code='STALE_STORAGE';throw error;}
    }
    function isCurrent(){return read()===expected;}
    function save(db){
      const next=JSON.stringify(db);
      const apply=draft=>{
        const previous=draft.getItem(key);check(previous);
        if(previous===next)return {saved:true,changed:false,checkpointSaved:false};
        checkBackup(JSON.parse(next),detached);
        const copy=recoveryCheckpoint(previous,next,detached);
        draft.setItem(key,next);
        let checkpointSaved=false;
        if(copy!==null){
          if(draft===storage){try{draft.setItem(key+'_last_good',copy);checkpointSaved=true;}catch(e){}}
          else{draft.setItem(key+'_last_good',copy);checkpointSaved=true;}
        }
        return {saved:true,changed:true,checkpointSaved};
      };
      return commit(apply,db,next);
    }
    function recoveryCopies(){
      const suffixes=['_last_good','_before_restore','_before_transfer','_before_bank_import'];
      const keys=suffixes.map(suffix=>key+suffix);
      const values=storage.getItems?storage.getItems(keys):keys.map(k=>storage.getItem(k));
      return values.flatMap((raw,i)=>{
        if(raw===null)return [];
        try{return [{suffix:suffixes[i],raw,count:checkBackup(JSON.parse(raw),detached).txs.length}];}
        catch(e){return [];}
      });
    }
    function safetyCopy(suffix,raw){
      if(!['_before_restore','_before_transfer','_before_bank_import'].includes(suffix))throw Error('Недопустимый ключ копии');
      check(read());if(raw!==null)storage.setItem(key+suffix,raw);
    }
    function replace(db){return guardedBatch(db,'_before_restore');}
    function reset(db){
      const next=JSON.stringify(validate(db));
      const apply=draft=>{check(draft.getItem(key));draft.setItem(key,next);for(const suffix of ['_last_good','_before_restore','_before_transfer','_before_bank_import'])draft.removeItem(key+suffix);};
      commit(apply,db,next);
    }
    function guardedBatch(db,suffix='_before_bank_import'){
      if(!['_before_bank_import','_before_transfer','_before_restore'].includes(suffix))throw Error('Недопустимый ключ копии');
      const next=JSON.stringify(validate(db));
      const apply=draft=>{
        const old=draft.getItem(key);check(old);
        if(old===next)return;
        const slot=key+suffix;
        const previousCopy=draft===storage?draft.getItem(slot):null;
        if(old!==null)draft.setItem(slot,old);
        const copy=recoveryCheckpoint(old,next,detached);
        if(draft!==storage&&copy!==null)draft.setItem(key+'_last_good',copy);
        try{draft.setItem(key,next);}
        catch(error){
          // A failed browser restore must not consume the copy it was restoring.
          if(draft===storage&&old!==null&&draft.getItem(slot)===old){
            if(previousCopy===null)draft.removeItem(slot);
            else draft.setItem(slot,previousCopy);
          }
          throw error;
        }
        if(draft===storage&&copy!==null){try{draft.setItem(key+'_last_good',copy);}catch(e){}}
      };
      commit(apply,db,next);
    }
    const importBatch=db=>guardedBatch(db,'_before_bank_import');
    return Object.freeze({initialValue:()=>expected,read,checkpoint,save,replace,reset,safetyCopy,importBatch,guardedBatch,recoveryCopies,isCurrent});
  }
  function transactionIndex(rows,today){
    const months=new Map(),actual=[];
    for(const t of rows){const key=t.date.slice(0,7);if(!months.has(key))months.set(key,[]);months.get(key).push(t);if(t.date<=today)actual.push(t);}
    return {actual,month(year,month){return months.get(String(year).padStart(4,'0')+'-'+String(month+1).padStart(2,'0'))||[];}};
  }
  return Object.freeze({categoryRows,photoChecksum,parseFiscalReceipt,receiptAlreadyRecorded,reconcileBalance,validateLocalSnapshot,portableBackup,monthSummary,calculateLoan,prepaymentScenarios,walletFlow,accountDelta,movementAmount,rankCategories,expressPreferences,parseAccountAmount,validateBackup,dashboardOverview,normalizeWidgetOrder,historyView,ledgerScope,ledgerPage,encodeCsv,csvRecords,detectBankCsv,expenseBreakdown,financeInsights,loanSchedule,forecastCalendar,cashNavigator,simulateCash,creditOverview,comparePeriods,periodReport,financialReport,storageKey,demoDatabase,widgetLayout,reorderWidgetGroup,budgetPulse,expenseSeries,cashAllocation,favoriteTemplates,savingsGoal,recurringExpenses,recurringKey,recurringStatus,planOccurrenceDone,resolvePlanOccurrences,monthlyPlanSummary,reviewImport,categoryRule,bulkCategory,updateCategoryRule,transferCandidates,mergeTransfer,splitTransfer,spendingChanges,hasInvestmentValue,markInvestment,investmentStats,capitalSnapshot,capitalHistory,recordCapitalSnapshot,loanDetails,recordLoanPayment,creditReminders,creditForecastEvents,isEncryptedBackup,backupEnvelope,encryptBackup,decryptBackup,recoveryCheckpoint,dataAudit,createStorageAdapter,transactionIndex});
});
