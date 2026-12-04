const {test}=require('node:test'),a=require('node:assert/strict'),f=require('../src/finance/core');
test('one debit projects into categories; adjustment affects balance only',()=>{
 const txs=[{type:'exp',sum:3200,split:[{cat:'Еда',sum:2000},{cat:'Дом',sum:1200}],id:'1',date:'2026-11-01'},
 {type:'adjust',id:'2',date:'2026-12-01',currency:'$',acc:'usd',delta:-5,sum:450}];
 const db={txs,accounts:[{id:'usd',kind:'cash',cur:'$'}]};
 a.deepEqual(f.validateBackup(db),db);
 a.equal(f.accountDelta('usd',txs),-5);
 a.equal(f.walletFlow(txs[1]),0);
 a.equal(f.historyView(txs).expense,3200);
 a.equal(f.historyView(txs,{category:'Дом'}).expense,1200);
 a.equal(f.expenseBreakdown(txs).total,3200);
 txs[0].sum++;a.throws(()=>f.validateBackup(db));
});

