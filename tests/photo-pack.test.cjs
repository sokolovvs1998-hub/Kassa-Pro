const {test}=require('node:test'),a=require('node:assert/strict');
const core=require('../src/finance/core'),s=require('../src/finance/sqlite-storage');
const jpeg=Buffer.from('ffd80102ffd9','hex'),id=require('node:crypto').createHash('sha256').update(jpeg).digest('hex');
const photo='data:image/jpeg;base64,'+jpeg.toString('base64');
const db={txs:[1,2].map(i=>({id:String(i),type:'exp',date:'2026-12-04',sum:2,smartScan:{items:[],photoRef:id,checksum:core.photoChecksum(photo)}})),note:'я'.repeat(300000)};
for(const password of [null,'secure password']){
 test('chunked multi-frame backup roundtrip and corruption '+!!password,async()=>{
  const parts=[],seen=[];
  await s.pack(JSON.stringify(db),password,()=>photo,b=>parts.push(b));
  const file=new Blob(parts);
  const read=(f,p=password)=>s.unpack(f,()=>p,x=>core.validateLocalSnapshot(JSON.parse(x)),(...v)=>seen.push(v));
  a.deepEqual(await read(file),db);a.equal(seen.length,1);a.equal(seen[0][0],id);
  await a.rejects(read(file.slice(0,-1)));
  if(password)await a.rejects(read(file,'wrong password'));
  parts[4][20]^=1;await a.rejects(read(new Blob(parts)));
 });
}
test('migration failure, interruption and missing database fail closed',()=>{
 const key='kassa_pro_v2',m=new Map(),legacy={getItem:k=>m.get(k)||null,setItem:(k,v)=>m.set(k,v)};
 let raw=JSON.stringify({[key]:JSON.stringify({txs:[{smartScan:{photo}}]})});
 const native={read:()=>raw,migrate:()=>false};
 a.throws(()=>s.createStorage(legacy,native,key),/прерван/);
 native.migrate=()=>{throw Error('memory');};a.throws(()=>s.createStorage(legacy,native,key),/memory/);
 native.migrate=()=>{raw=JSON.stringify({[key]:JSON.stringify(db)});return true;};
 s.createStorage(legacy,native,key);raw=null;
 a.throws(()=>s.createStorage(legacy,native,key),/недоступна/);
});

test('archive export refuses checksum mismatch and non-JPEG attachment',async()=>{
 const bad=JSON.parse(JSON.stringify(db));for(const row of bad.txs)row.smartScan.checksum='0';
 await a.rejects(s.pack(JSON.stringify(bad),null,()=>photo,()=>{}),/контрольная сумма/);
 const bytes=Buffer.from('01020304','hex'),badPhoto='data:image/jpeg;base64,'+bytes.toString('base64');
 const badId=require('node:crypto').createHash('sha256').update(bytes).digest('hex');
 for(const row of bad.txs){row.smartScan.photoRef=badId;row.smartScan.checksum=core.photoChecksum(badPhoto);}
 await a.rejects(s.pack(JSON.stringify(bad),null,()=>badPhoto,()=>{}),/Некорректное фото/);
});
