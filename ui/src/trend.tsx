import {useState} from 'react';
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
let active:Root|null=null;
function mountTrend(element:HTMLElement,props:TrendProps){
  const host=document.createElement('div');
  host.dataset.kassaReact='trend';
  const root=createRoot(host);
  try{
    flushSync(()=>root.render(<Trend {...props}/>));
    if(!host.querySelector('h3'))throw Error('React trend did not render');
    active?.unmount();
    element.replaceChildren(host);
    active=root;
  }catch(error){root.unmount();throw error;}
}
declare global{interface Window{KassaReact?:{mountTrend:(element:HTMLElement,props:TrendProps)=>void};}}
window.KassaReact={mountTrend};
