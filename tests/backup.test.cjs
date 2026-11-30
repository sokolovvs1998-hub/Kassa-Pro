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
 check("unknown transaction type rejected",()=>{const x=valid();x.txs[0].type="unknown";return rejects(x);});
 check("empty ID rejected",()=>{const x=valid();x.txs[0].id="";return rejects(x);});
 return result;
}
const {test}=require('node:test');
const assert=require('node:assert/strict');
const core=require('../src/finance/core.js');
for(const r of testBackup(core))test(r.name,()=>assert.ok(r.ok,r.error));
