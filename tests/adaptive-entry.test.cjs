const {test}=require('node:test');
const assert=require('node:assert/strict');
const {walletFlow,accountDelta,validateBackup,rankCategories,expressPreferences}=require('../src/finance/core.js');

const accounts=[
  {id:'card',kind:'cash',name:'Карта',cur:'₽',start:10000},
  {id:'safe',kind:'sav',name:'Копилка',cur:'₽',start:0},
  {id:'broker',kind:'inv',name:'Брокер',cur:'$',start:0}
];

test('funding a saving account from a real cash account moves own money once',()=>{
  const tx={id:'1',type:'save',sum:3000,cat:'Отложить',date:'2026-12-03',acc:'safe',src:'card'};
  assert.equal(walletFlow(tx),0);
  assert.equal(accountDelta('card',[tx]),-3000);
  assert.equal(accountDelta('safe',[tx]),3000);
});

test('investment exchange stores separate source and destination amounts without income',()=>{
  const tx={id:'2',type:'invest',sum:100,cat:'Вложить',date:'2026-12-03',acc:'broker',src:'card',exchange:{from:9000,to:100}};
  const db=validateBackup({txs:[tx],accounts,settings:{cur:'₽'}});
  assert.equal(walletFlow(db.txs[0]),0);
  assert.equal(accountDelta('card',db.txs),-9000);
  assert.equal(accountDelta('broker',db.txs),100);
});

test('withdrawal can target an existing account and legacy wallet movements remain compatible',()=>{
  const target={id:'3',type:'divest',sum:90,cat:'Вывести',date:'2026-12-03',acc:'broker',dst:'card',exchange:{from:90,to:8100}};
  assert.equal(walletFlow(target),0);
  assert.equal(accountDelta('broker',[target]),-90);
  assert.equal(accountDelta('card',[target]),8100);
  assert.equal(walletFlow({type:'take',sum:500}),500);
  const toWallet={id:'3b',type:'divest',sum:9500,cat:'Вывести',date:'2026-12-03',acc:'broker',exchange:{from:100,to:9500}};
  assert.equal(accountDelta('broker',[toWallet]),-100);
  assert.equal(walletFlow(toWallet),9500);
});

test('explicit account amounts support foreign accounts without changing legacy fx records',()=>{
  const txs=[
    {id:'fx1',type:'inc',sum:9000,cat:'Доход',date:'2026-12-03',dst:'broker',fx:{cur:'$',sum:100,rate:90},accountAmount:{sum:100,cur:'$'}},
    {id:'fx2',type:'exp',sum:4500,cat:'Расход',date:'2026-12-03',src:'broker',fx:{cur:'$',sum:50,rate:90},accountAmount:{sum:50,cur:'$'}}
  ];
  assert.equal(accountDelta('broker',txs),50);
  assert.equal(walletFlow(txs[0]),0);
  assert.equal(walletFlow(txs[1]),0);
  const legacy={id:'legacy-fx',type:'exp',sum:9000,cat:'Покупка',date:'2026-12-03',src:'card',fx:{cur:'$',sum:100,rate:90}};
  assert.equal(accountDelta('card',[legacy]),-9000);
  assert.throws(()=>validateBackup({txs:[{...legacy,id:'bad',accountAmount:{sum:0,cur:'$'}}],accounts,settings:{cur:'₽'}}),/валюте счёта/);
});

test('movement endpoints cannot be the same and deleted preferences are not substituted',()=>{
  assert.throws(()=>validateBackup({txs:[{id:'4',type:'save',sum:1,date:'2026-12-03',acc:'safe',src:'safe'}],accounts,settings:{}}));
  const prefs=expressPreferences({expressEntry:{lastAccounts:{expSource:'deleted',incDestination:'card',saveDestination:'safe'},defaultAccounts:{moveSource:'card',moveDestination:'deleted'},pinnedAccounts:['deleted','card']}},accounts);
  assert.deepEqual(prefs.lastAccounts,{incDestination:'card',saveDestination:'safe'});
  assert.deepEqual(prefs.defaultAccounts,{moveSource:'card'});
  assert.deepEqual(prefs.pinnedAccounts,['card']);
});

test('category ranking keeps pins first then usage frequency and recency',()=>{
  const txs=[
    {type:'exp',cat:'Еда',date:'2026-12-01'},
    {type:'exp',cat:'Еда',date:'2026-12-02'},
    {type:'exp',cat:'Кафе',date:'2026-12-03'},
    {type:'inc',cat:'Кафе',date:'2026-12-03'}
  ];
  assert.deepEqual(rankCategories(txs,'exp',['Еда','Кафе','Такси'],['Такси']),['Такси','Еда','Кафе']);
});
