import {useState,type ReactNode} from 'react';
import {createRoot, type Root} from 'react-dom/client';
import {flushSync} from 'react-dom';

type MonthRow = Readonly<{year:number;month:number;income:number;expense:number}>;
type TrendProps = Readonly<{rows:ReadonlyArray<MonthRow>;currency:string;initial:number;max:number;onOpen:(index:number)=>void}>;
const names=['Янв','Фев','Мар','Апр','Май','Июн','Июл','Авг','Сен','Окт','Ноя','Дек'];
const fullNames=['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь'];
function Trend({rows,currency,initial,max,onOpen}:TrendProps){
  const [selected,setSelected]=useState(Math.max(0,Math.min(rows.length-1,initial)));
  const r=rows[selected];
  if(!r)return <p className="pro-caption">Нет данных для графика.</p>;
  const number=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2});
  const compact=new Intl.NumberFormat('ru-RU',{notation:'compact',maximumFractionDigits:1});
  const money=(n:number)=>number.format(n)+' '+currency;
  const height=(n:number)=>Math.max(0,Math.min(100,n/Math.max(1,max)*100))+'%';
  return <>
    <h3>Динамика за 6 месяцев</h3>
    <div className="pro-chart-key"><span><i style={{background:'var(--inc)'}}/>Доходы</span><span><i style={{background:'var(--exp)'}}/>Расходы</span><span>{currency}</span></div>
    <div className="pro-chart-grid">
      <div className="pro-chart-axis">{[max,max*2/3,max/3,0].map((n,i)=><span key={i}>{compact.format(n)}</span>)}</div>
      <div className="pro-chart-cols">{rows.map((row,i)=><button key={row.year+'-'+row.month} type="button" className={'pro-chart-month'+(i===selected?' selected':'')} aria-pressed={i===selected} aria-label={fullNames[row.month]+' '+row.year+': доходы '+money(row.income)+', расходы '+money(row.expense)} onClick={()=>setSelected(i)}>
        <span><i style={{height:height(row.income),background:'var(--inc)'}}/><i style={{height:height(row.expense),background:'var(--exp)'}}/></span><span>{names[row.month]}</span>
      </button>)}</div>
    </div>
    <div className="pro-chart-detail" id="proTrendDetail" aria-live="polite">
      <strong>{fullNames[r.month]} {r.year}</strong>
      <div className="pro-row"><span>Доходы</span><strong className="pro-sensitive">{money(r.income)}</strong></div>
      <div className="pro-row"><span>Расходы</span><strong className="pro-sensitive">{money(r.expense)}</strong></div>
      <div className="pro-row"><span>Итог</span><strong className="pro-sensitive">{money(r.income-r.expense)}</strong></div>
    </div>
    <button className="pro-link" id="proTrendOpen" type="button" onClick={()=>onOpen(selected)}>Открыть выбранный месяц →</button>
  </>;
}
const roots=new Map<string,Root>();
function unmountAll(){for(const root of roots.values())root.unmount();roots.clear();}
function mountComponent(key:string,element:HTMLElement,component:ReactNode){
  const host=document.createElement('div');host.dataset.kassaReact=key;
  const root=createRoot(host);
  try{
    flushSync(()=>root.render(component));
    if(!host.querySelector('h3'))throw Error('React component did not render');
    roots.get(key)?.unmount();
    element.replaceChildren(host);
    roots.set(key,root);
  }catch(error){root.unmount();throw error;}
}
function mountTrend(element:HTMLElement,props:TrendProps){
  mountComponent('trend',element,<Trend {...props}/>);
}
type ExpenseRow=Readonly<{category:string;amount:number;count:number;share:number}>;
type ExpenseProps=Readonly<{rows:ReadonlyArray<ExpenseRow>;total:number;currency:string;onOpen:(category:string)=>void;onAnalytics:()=>void}>;
const palette=['#168b78','#4785b6','#8971c5','#d79a49','#cf756d'];
function Expenses({rows,total,currency,onOpen,onAnalytics}:ExpenseProps){
  const [expanded,setExpanded]=useState(false);
  const number=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2});
  const compact=new Intl.NumberFormat('ru-RU',{notation:'compact',maximumFractionDigits:1});
  const rest=rows.slice(4).reduce((sum,r)=>sum+r.amount,0);
  const segments=[...rows.slice(0,4).map(r=>({name:r.category,amount:r.amount})),...(rest>0?[{name:'Остальное',amount:rest}]:[])];
  let position=0;
  const gradient=segments.map((r,i)=>{const from=position;position+=r.amount/total*100;return palette[i]+' '+from+'% '+position+'%';}).join(',');
  return <>
    <h3>Куда уходят деньги</h3>
    {total>0&&segments.length>0&&<div className="pro-donut-wrap"><div className="pro-donut" style={{background:'conic-gradient('+gradient+')'}} role="img" aria-label={'Всего расходов '+number.format(total)+' '+currency}><div><small>Расходы · {currency}</small><strong>{compact.format(total)}</strong></div></div><div className="pro-donut-legend">{segments.map((r,i)=><div key={i}><i style={{background:palette[i]}}/><span>{r.name}</span><b>{Math.round(r.amount/total*100)}%</b></div>)}</div></div>}
    {!rows.length&&<p className="pro-empty">Пока нет расходов.</p>}
    {rows.slice(0,expanded?rows.length:4).map(r=><div key={r.category}><button type="button" className="v3-category-drill" onClick={()=>onOpen(r.category)}><span>{r.category}<small>{r.count} оп. · {Math.round(r.share)}%</small></span><strong className="pro-sensitive">{number.format(r.amount)} {currency} ›</strong></button><div className="pro-mini"><i style={{width:Math.min(100,r.share)+'%'}}/></div></div>)}
    {rows.length>4&&<button type="button" className="pro-link" aria-expanded={expanded} onClick={()=>setExpanded(v=>!v)}>{expanded?'Свернуть':'Все категории · '+rows.length}</button>}
    {' '}<button type="button" className="pro-link" id="proAnalytics" onClick={onAnalytics}>Вся аналитика →</button>
  </>;
}
function mountExpenses(element:HTMLElement,props:ExpenseProps){mountComponent('expenses',element,<Expenses {...props}/>);}
declare global{interface Window{KassaReact?:{mountTrend:(element:HTMLElement,props:TrendProps)=>void;mountExpenses:(element:HTMLElement,props:ExpenseProps)=>void;unmountAll:()=>void};}}
window.KassaReact={mountTrend,mountExpenses,unmountAll};
