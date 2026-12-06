const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createStorage}=require('../src/finance/sqlite-storage.js');
const {createStorageAdapter}=require('../src/finance/core.js');
const key='kassa_pro_v2';
function fixture(initial={}){
  const source=new Map(Object.entries(initial)),db=new Map();
  const legacy={getItem:k=>source.get(k)??null};
  const native={read:k=>db.get(k)??null,compareAndSet(k,expected,next){
    if(this.read(k)!==expected)return false;
    db.set(k,next);return true;
  }};
  return {source,db,legacy,native};
}
test('migration copies original data and all recovery slots verbatim',()=>{
  const values={[key]:'{"txs":[],"extra":"₽🙂"}',[key+'_last_good']:'old',[key+'_before_restore']:'restore',[key+'_before_transfer']:'transfer',[key+'_before_bank_import']:'import'};
  const f=fixture(values),s=createStorage(f.legacy,f.native,key);
  for(const [k,v] of Object.entries(values)){assert.equal(s.getItem(k),v);assert.equal(f.source.get(k),v);}
});
test('second opening never reimports stale localStorage',()=>{
  const f=fixture({[key]:'original'}),s=createStorage(f.legacy,f.native,key);
  s.setItem(key,'updated');
  assert.equal(createStorage(f.legacy,f.native,key).getItem(key),'updated');
  assert.equal(f.source.get(key),'original');
});
test('deletion persists and does not resurrect old data',()=>{
  const f=fixture({[key]:'original'}),s=createStorage(f.legacy,f.native,key);
  s.removeItem(key);
  assert.equal(createStorage(f.legacy,f.native,key).getItem(key),null);
});
test('demo and real scopes are isolated',()=>{
  const f=fixture({[key]:'personal',[key+'_demo']:'demo'});
  const p=createStorage(f.legacy,f.native,key),d=createStorage(f.legacy,f.native,key+'_demo');
  d.setItem(key+'_demo','changed');
  assert.equal(p.getItem(key),'personal');assert.equal(d.getItem(key+'_demo'),'changed');
  assert.throws(()=>p.getItem(key+'_demo'));
});
test('failed initial write does not create an empty store',()=>{
  const f=fixture({[key]:'original'});
  f.native.compareAndSet=()=>false;
  assert.throws(()=>createStorage(f.legacy,f.native,key));
  assert.equal(f.source.get(key),'original');
});
test('conflicting change never overwrites newer snapshot',()=>{
  const f=fixture({[key]:'original'}),s=createStorage(f.legacy,f.native,key);
  f.native.compareAndSet=()=>false;
  assert.throws(()=>s.setItem(key,'new'));
  assert.equal(s.getItem(key),'original');
});
test('native read error never falls back to localStorage',()=>{
  const f=fixture({[key]:'original'});f.native.read=()=>{throw Error('disk error');};
  assert.throws(()=>createStorage(f.legacy,f.native,key),/disk error/);
});
test('corrupt legacy raw is retained for recovery, not replaced',()=>{
  const f=fixture({[key]:'{broken'}),s=createStorage(f.legacy,f.native,key);
  assert.equal(s.getItem(key),'{broken');
});
test('corrupt native snapshot is rejected',()=>{
  const f=fixture({[key]:'original'});f.db.set(key,'{"unknown":"value"}');
  assert.throws(()=>createStorage(f.legacy,f.native,key));
});
test('existing finance adapter saves and keeps checkpoint on SQLite backend',()=>{
  const db={txs:[],accounts:[],plans:[],templates:[],rules:[],settings:{cur:'₽'}};
  const f=fixture({[key]:JSON.stringify(db)}),s=createStorage(f.legacy,f.native,key),adapter=createStorageAdapter(s,key);
  const updated={...db,settings:{cur:'₽',test:1}};
  assert.equal(adapter.save(updated).saved,true);
  assert.equal(JSON.parse(adapter.read()).settings.test,1);
  assert.equal(JSON.parse(adapter.checkpoint()).settings.cur,'₽');
  assert.equal(f.source.get(key),JSON.stringify(db));
});

test('atomic save preserves previous snapshot on failure',()=>{
  const db={txs:[],accounts:[],plans:[],templates:[],rules:[],settings:{cur:'₽'}};
  const f=fixture({[key]:JSON.stringify(db)}),s=createStorage(f.legacy,f.native,key),a=createStorageAdapter(s,key);
  const old=f.db.get(key);f.native.compareAndSet=()=>false;
  assert.throws(()=>a.save({...db,settings:{cur:'₽',test:1}}));
  assert.equal(f.db.get(key),old);
});
test('atomic restore writes backup and replacement together',()=>{
  const db={txs:[],accounts:[],plans:[],templates:[],rules:[],settings:{cur:'₽'}};
  const f=fixture({[key]:JSON.stringify(db)}),s=createStorage(f.legacy,f.native,key),a=createStorageAdapter(s,key);
  a.replace({...db,settings:{cur:'₽',test:1}});
  assert.equal(s.getItem(key+'_before_restore'),JSON.stringify(db));
  assert.equal(JSON.parse(a.read()).settings.test,1);
});
test('atomic reset failure leaves every recovery slot intact',()=>{
  const db={txs:[],accounts:[],plans:[],templates:[],rules:[],settings:{cur:'₽'}};
  const f=fixture({[key]:JSON.stringify(db),[key+'_last_good']:'old',[key+'_before_restore']:'backup'}),s=createStorage(f.legacy,f.native,key),a=createStorageAdapter(s,key);
  const old=f.db.get(key);f.native.compareAndSet=()=>false;
  assert.throws(()=>a.reset(db));assert.equal(f.db.get(key),old);
});
test('atomic reset removes recovery slots without reimporting legacy data',()=>{
  const db={txs:[],accounts:[],plans:[],templates:[],rules:[],settings:{cur:'₽'}};
  const f=fixture({[key]:JSON.stringify(db),[key+'_last_good']:'old',[key+'_before_restore']:'backup'}),s=createStorage(f.legacy,f.native,key),a=createStorageAdapter(s,key);
  a.reset(db);assert.equal(s.getItem(key+'_last_good'),null);assert.equal(s.getItem(key+'_before_restore'),null);
  assert.equal(createStorage(f.legacy,f.native,key).getItem(key+'_last_good'),null);
});

test('listing recovery copies reads one snapshot without writing or mixing scopes',()=>{
  const raw=JSON.stringify({txs:[]}),f=fixture({[key]:raw,[key+'_last_good']:raw});
  const storage=createStorage(f.legacy,f.native,key),adapter=createStorageAdapter(storage,key);
  let reads=0;
  f.native.read=k=>{reads++;return f.db.get(k)??null;};
  f.native.compareAndSet=()=>{throw Error('unexpected write');};
  assert.deepEqual(adapter.recoveryCopies(),[{suffix:'_last_good',raw,count:0}]);
  assert.equal(reads,1);
  assert.throws(()=>storage.getItems([key+'_demo']));
});

test('detached adapter adopts exact compact commit and preserves recovery without stale false positives',()=>{
  const core=require('../src/finance/core.js');
  const photo='data:image/jpeg;base64,/9gBA//Z';
  const scan={items:[],photo,checksum:core.photoChecksum(photo)};
  const db={txs:[{id:'p',date:'2026-12-04',type:'exp',sum:1,smartScan:scan}]};
  const f=fixture({[key]:JSON.stringify({txs:[]})});
  f.native.compareAndSetDetached=function(scope,expected,next){
    if(this.read(scope)!==expected)return null;
    const envelope=JSON.parse(next);
    for(const k of Object.keys(envelope)){
      const ledger=JSON.parse(envelope[k]);
      for(const row of ledger.txs){
        if(row.smartScan?.photo){
          delete row.smartScan.photo;row.smartScan.photoRef='a'.repeat(64);
        }
      }
      envelope[k]=JSON.stringify(ledger);
    }
    const compact=JSON.stringify(envelope);
    f.db.set(scope,compact);return compact;
  };
  const s=createStorage(f.legacy,f.native,key),a=createStorageAdapter(s,key);
  a.save(db);
  assert.equal(db.txs[0].smartScan.photoRef,'a'.repeat(64));
  assert.equal(db.txs[0].smartScan.photo,undefined);
  assert.equal(a.isCurrent(),true);
  db.settings={cur:'₽'};
  a.save(db);
  assert.equal(a.isCurrent(),true);
  assert.equal(a.recoveryCopies()[0].count,1);
  a.replace({txs:[]});
  assert.equal(a.recoveryCopies().some(x=>x.suffix==='_before_restore'&&x.count===1),true);
  f.native.compareAndSetDetached=()=>null;
  const before=a.read();
  const next={txs:[{id:'q',date:'2026-12-04',type:'exp',sum:2,smartScan:{items:[],photo,checksum:core.photoChecksum(photo)}}]};
  assert.throws(()=>a.save(next));
  assert.equal(next.txs[0].smartScan.photo,photo);
  assert.equal(a.read(),before);
});


for(const detached of [false,true])test((detached?'detached':'legacy')+' failed native write is not falsely reported as a stale database',()=>{
  const db={txs:[],settings:{cur:'₽'}},f=fixture({[key]:JSON.stringify(db)});
  if(detached)f.native.compareAndSetDetached=(scope,expected,next)=>f.native.compareAndSet(scope,expected,next)?next:null;
  const s=createStorage(f.legacy,f.native,key),adapter=createStorageAdapter(s,key);
  const next={txs:[{id:'new',date:'2026-12-06',type:'inc',sum:10}],settings:{cur:'₽'}};
  const old=f.db.get(key),write=f.native.compareAndSet;
  f.native.compareAndSet=()=>false;
  assert.throws(()=>adapter.save(next),e=>e.code==='STORAGE_WRITE_FAILED'&&/свободное место/.test(e.message));
  assert.equal(f.db.get(key),old);assert.equal(adapter.isCurrent(),true);
  f.native.compareAndSet=write;adapter.save(next);assert.equal(JSON.parse(adapter.read()).txs.length,1);
  f.native.compareAndSet=(scope,expected,raw)=>{f.db.set(scope,JSON.stringify({[key]:JSON.stringify({txs:[],settings:{cur:'₽',external:true}})}));return false;};
  assert.throws(()=>adapter.save(db),e=>e.code==='STALE_STORAGE');
  assert.equal(JSON.parse(adapter.read()).settings.external,true);
});
