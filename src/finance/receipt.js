const Receipt = (()=>{
 'use strict';
 function parse(text){
  const lines=String(text||'').split(/\r?\n/).map(s=>s.replace(/[\u00a0\u202f\u2007]/g,' ').trim()).filter(Boolean);
  const totals=new Set(), dates=new Set(),items=[],discounts=[];
  const money=s=>Number(s.replace(/\s/g,'').replace(',','.'));
  let time='',store='',payment='';
  const currencies=[[/₽|(?:^|[^а-яёa-z])(?:руб(?:ль|ля|лей)?|RUB)(?![а-яёa-z])/i,'₽'],[/\$|(?:^|[^a-z])USD(?![a-z])/i,'$'],[/€|(?:^|[^a-z])EUR(?![a-z])/i,'€']].filter(([r])=>r.test(text));
  const currency=currencies.length===1?currencies[0][1]:'';
  for(const [i,line] of lines.entries()){
   const matches=[...line.matchAll(/\b(\d\d)[./-](\d\d)[./-](20\d\d)\b|\b(20\d\d)-(\d\d)-(\d\d)\b/g)];
   for(const date of matches){
    const iso=(date[3]||date[4])+'-'+(date[2]||date[5])+'-'+(date[1]||date[6]);
    if(Number.isFinite(Date.parse(iso))&&new Date(iso).toISOString().startsWith(iso))dates.add(iso);
   }
   time ||= line.match(/\b(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?\b/)?.[0]||'';
   if(/безнал|карт[аой]|электронными|наличн|cash\b|card\b/i.test(line)&&!/кассир|cashier/i.test(line))payment+=(payment?' / ':'')+line;
   if(/скидк|discount/i.test(line))discounts.push(line);
   if(/ндс|vat|tax|скидк|discount|сдач|change|внес|налич|безнал|cash|card|subtotal|подытог|промежут|оплачено/i.test(line))continue;
   const total=line.match(/^(?:[*#\s]*)(?:итог[о]?(?:\s+к\s+оплате)?|всего(?:\s+к\s+оплате)?|сумма\s+к\s+оплате|к\s+оплате|(?:grand\s+)?total(?:\s+due)?|amount\s+due)(?![a-zа-яё])/i);
   if(total){
    const clean=value=>value.replace(/руб\.?|RUB|USD|EUR|[₽$€:=*]/ig,'').trim();
    let rest=clean(line.slice(total[0].length));
    if(!rest)rest=clean(lines[i+1]||'');
    if(/^\d+(?: \d{3})*(?:[.,]\d{2})?$/.test(rest)&&money(rest)>0)totals.add(money(rest));
    continue;
   }
   if(matches.length||/чек|receipt|фиск|кассир|инн|фн\s|фд\s|фп\s|терминал|оплата|электронными/i.test(line))continue;
   const product=line.match(/^(.+?)\s+(?:(\d+(?:[.,]\d+)?)\s*[хx×*]\s*((?:\d{1,3}(?: \d{3})+|\d+)[.,]\d\d)\s*=?\s*)?[=₽$€]?\s*((?:\d{1,3}(?: \d{3})+|\d+)[.,]\d\d)\s*(?:₽|\$|€|руб\.?)?$/i);
   if(product&&/[a-zа-яё]/i.test(product[1])){
    items.push({name:product[1],original:product[1],qty:product[2]||'',price:(product[3]||'').replace(/ /g,''),cost:product[4].replace(/ /g,''),cat:''});
   }else if(!store&&i<4&&/[a-zа-яё]{3}/i.test(line)&&!/\d|приход|возврат/i.test(line))store=line;
  }
  const fiscal=['ФН','ФД','ФП(?:Д)?'].map(k=>text.match(new RegExp('(?:^|\\s)'+k+'[ №:=]*(\\d+)','im'))?.[1]||'');
  return {store,time,date:dates.size===1?[...dates][0]:'',amount:totals.size===1?[...totals][0]:null,
   currency,payment,discount:discounts.join(' / '),fiscal:fiscal.some(Boolean)?fiscal.join(':'):'',items,
   ambiguous:dates.size>1||totals.size>1||currencies.length>1,refund:/возврат\s+(?:прихода|расхода)|refund/i.test(text)};
 }
 function conflicts(q,t){
  return q&&(t.ambiguous||t.amount&&q.amount!==t.amount||t.date&&q.date!==t.date||
   t.time&&q.time.slice(0,5)!==t.time.slice(0,5)||t.currency&&t.currency!=='₽'||
   t.fiscal&&t.fiscal.split(':').some((v,i)=>v&&v!==q.key.split(':')[i]));
 }
 function duplicate(rows,rec,finance){
  const scan=rec.smartScan||{},key=rec.receiptQr?finance.parseFiscalReceipt(rec.receiptQr).key:scan.fiscal;
  return rows.find(t=>{
   if(t.type!=='exp'||t.id===rec.id)return false;
   if(scan.hash&&scan.hash===t.smartScan?.hash)return true;
   if(key&&/^\d+:\d+:\d+$/.test(key)){
    if(t.smartScan?.fiscal===key)return true;
    if(t.receiptQr)try{if(finance.parseFiscalReceipt(t.receiptQr).key===key)return true;}catch{}
   }
   const same=Math.round(t.sum*100)===Math.round(rec.sum*100)||rec.fx&&t.fx?.sum===rec.fx.sum&&t.fx.cur===rec.fx.cur;
   // Rephotographed receipts may have different image hashes; never silently merge.
   const merchant=s=>String(s||'').toLowerCase().replace(/[^a-zа-яё0-9]/gi,'');
   const left=merchant(scan.store),right=merchant(t.smartScan?.store);
   if(left&&left===right&&t.date===rec.date&&scan.time&&t.smartScan?.time&&scan.time.slice(0,5)===t.smartScan.time.slice(0,5))return true;
   return same&&(t.date===rec.date||scan.store&&Math.abs(Date.parse(t.date)-Date.parse(rec.date))<=3*86400000&&
    String(t.smartScan?.store||t.note||'').toLowerCase().includes(scan.store.toLowerCase()));
  });
 }
 return {parse,conflicts,duplicate};
})();
if(typeof module==='object')module.exports=Receipt;
