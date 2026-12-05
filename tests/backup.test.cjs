function testBackup(core){
 const result=[];
 const check=(name,fn)=>{try{if(!fn())throw Error("assertion failed");result.push({name,ok:true});}catch(e){result.push({name,ok:false,error:e.message});}};
 const valid=()=>({txs:[{id:"t1",date:"2026-11-30",type:"inc",sum:100,custom:"keep"}],accounts:[{id:"a",kind:"sav",name:"Test"}],plans:[],templates:[],rules:[],settings:{cur:"₽",custom:"keep"},extension:{version:3}});
 const rejects=x=>{if(typeof core.validateBackup!=="function")return false;try{core.validateBackup(x);return false;}catch(e){return true;}};
 check("valid backup retains unknown fields",()=>{const x=valid(),v=core.validateBackup(x);return v.extension.version===3&&v.txs[0].custom==="keep"&&v.settings.custom==="keep";});
 check("legacy array accepted",()=>core.validateBackup(valid().txs).txs.length===1);
 check("invalid date rejected",()=>{const x=valid();x.txs[0].date="2026-02-30";return rejects(x);});
 check("duplicate transaction rejected",()=>{const x=valid();x.txs.push({...x.txs[0]});return rejects(x);});
 check("duplicate account rejected",()=>{const x=valid();x.accounts.push({...x.accounts[0]});return rejects(x);});
 check("missing account reference rejected",()=>{const x=valid();x.txs[0].dst="missing";return rejects(x);});
 check("negative amount rejected",()=>{const x=valid();x.txs[0].sum=-1;return rejects(x);});
 check("broken plans container rejected",()=>{const x=valid();x.plans={};return rejects(x);});
 check("invalid records inside backup sections rejected",()=>['plans','templates','rules'].every(k=>rejects({...valid(),[k]:[null]})));
 check("unknown transaction type rejected",()=>{const x=valid();x.txs[0].type="unknown";return rejects(x);});
 check("empty ID rejected",()=>{const x=valid();x.txs[0].id="";return rejects(x);});
 return result;
}
const {test}=require('node:test');
const assert=require('node:assert/strict');
const core=require('../src/finance/core.js');
for(const r of testBackup(core))test(r.name,()=>assert.ok(r.ok,r.error));

test('malformed scheduled payments cannot enter a restored database',()=>{
 const base={txs:[],plans:[{name:'Аренда',type:'exp',sum:12000,day:5}],accounts:[]};
 assert.equal(core.validateBackup(base).plans[0].name,'Аренда','legacy plans without IDs remain readable');
 for(const patch of [{name:''},{type:'move'},{sum:'слово'},{sum:0},{sum:'Infinity'},{day:0},{day:32},{day:'завтра'},{id:''},{shift:'later'}]){
  const invalid=structuredClone(base);Object.assign(invalid.plans[0],patch);
  assert.throws(()=>core.validateBackup(invalid),/регулярный платёж/,JSON.stringify(patch));
 }
 assert.equal(base.plans[0].sum,12000,'validation does not mutate the source');
});

function testBackupIntegration(html,core){
 const results=[];
 function check(name,fn){try{if(!fn())throw Error("assertion failed");results.push({name,ok:true});}catch(e){results.push({name,ok:false,error:e.message});}}
 const start=html.indexOf("function load("),end=html.indexOf("function save(){",start);
 const source=html.slice(start,end);
 const make=raw=>new Function("localStorage","KEY","uid","KIND_OF","KassaFinance",source+"return load(localStorage.getItem(KEY));")({getItem:()=>raw},"test",()=>Math.random().toString(36),{save:"sav",take:"sav",invest:"inv",divest:"inv",move:"sav"},core);
 check("loading keeps unknown root fields",()=>make(JSON.stringify({txs:[],extension:{key:42}})).extension?.key===42);
 check("corrupt local database refuses empty fallback",()=>{try{make("{invalid");return false;}catch(e){return true;}});
 check("valid empty installation starts normally",()=>make(null).txs.length===0);
 const balances=(start,handStart)=>JSON.stringify({txs:[],accounts:[{id:'card',kind:'cash',start}],settings:{handStart}});
 check("legacy text balances preserve signed amounts and cents",()=>{
  const db=make(balances('12\u202f345,67','-1 200.50'));
  return db.accounts[0].start===12345.67&&db.settings.handStart===-1200.5;
 });
 check("empty legacy balances default to zero",()=>{
  const db=make(balances(null,' '));return db.accounts[0].start===0&&db.settings.handStart===0;
 });
 check("malformed opening balances reject the source instead of zeroing it",()=>{
  return [balances('12.3.4',0),balances(0,'15 рублей'),balances({},0)].every(raw=>{
   try{make(raw);return false;}catch(error){return /остаток/i.test(error.message);}
  });
 });
 return results;
}
const html=require('node:fs').readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8');
for(const r of testBackupIntegration(html,core))test(r.name,()=>assert.ok(r.ok,r.error));

test('portable backups reject detached photo references; local snapshot validation accepts them',()=>{
 const db={txs:[{id:'p',date:'2026-12-04',type:'exp',sum:1,smartScan:{items:[],photoRef:'a'.repeat(64),checksum:'1234abcd'}}]};
 assert.throws(()=>core.validateBackup(db),/ссылка/);
 assert.equal(core.validateLocalSnapshot(db).txs[0].smartScan.photoRef,'a'.repeat(64));
 for(const patch of [{photoRef:'bad'},{checksum:''},{photo:'data:image/jpeg;base64,AAAA'},{photo:null}]){
  const next=JSON.parse(JSON.stringify(db));Object.assign(next.txs[0].smartScan,patch);
  assert.throws(()=>core.validateLocalSnapshot(next),/ссылка/);
 }
});
test('portable backup rejects a bare attachment reference even without a checksum',()=>{
 const db={txs:[{id:'p',date:'2026-12-04',type:'exp',sum:1,smartScan:{items:[],photoRef:'a'.repeat(64)}}]};
 assert.throws(()=>core.validateBackup(db),/ссылка/);
 assert.throws(()=>core.validateLocalSnapshot(db),/ссылка/);
});

test('portable backup hydrates references without modifying the live ledger',()=>{
 const photo='data:image/jpeg;base64,/9gBA//Z',checksum=core.photoChecksum(photo);
 const scan={items:[],photoRef:'a'.repeat(64),checksum};
 const db={txs:[1,2].map(n=>({id:'p'+n,date:'2026-12-04',type:'exp',sum:n,smartScan:{...scan}}))};
 let reads=0;
 const exported=core.portableBackup(db,(id,sum)=>{reads++;assert.equal(id,scan.photoRef);assert.equal(sum,checksum);return photo;});
 assert.equal(reads,1);assert.equal(exported.txs[1].smartScan.photo,photo);
 assert.equal(exported.txs[0].smartScan.photoRef,undefined);
 assert.equal(db.txs[0].smartScan.photoRef,scan.photoRef);
 assert.throws(()=>core.portableBackup(db,()=>null));
 assert.throws(()=>core.portableBackup(db,()=>photo+'A'));
 assert.throws(()=>core.portableBackup(db));
});
