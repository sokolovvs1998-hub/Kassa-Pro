// Run each sample in a separate Node 24 process: node scripts/benchmark-photo-storage.cjs receipt.jpg 50000 1000 compact
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {DatabaseSync}=require('node:sqlite'),{createHash}=require('node:crypto');
const K=require('../src/finance/core'),S=require('../src/finance/sqlite-storage');
const [sample,count,images,mode]=process.argv.slice(2),compact=mode==='compact',key='kassa_pro_v2';
const root=fs.mkdtempSync(path.join(os.tmpdir(),'kassa-test-')),input=fs.readFileSync(sample);
const hash=b=>createHash('sha256').update(b).digest('hex'),photo=b=>'data:image/jpeg;base64,'+Buffer.from(b).toString('base64');
const report={mode,rows:+count,photos:+images,jpeg:input.length+8};
function open(name){
 const f=path.join(root,name),sql=new DatabaseSync(f);
 sql.exec('CREATE TABLE snapshots(k TEXT PRIMARY KEY,data TEXT); CREATE TABLE photos(id TEXT PRIMARY KEY,jpeg BLOB)');
 const read=()=>sql.prepare('SELECT data FROM snapshots WHERE k=?').get(key)?.data??null;
 const write=(k,old,next)=>{
  if(old!==read())throw Error('CAS');
  sql.prepare('INSERT OR REPLACE INTO snapshots VALUES(?,?)').run(key,next);
  return next;
 };
 const stage=(id,b)=>{if(hash(b)!==id)throw Error('digest');sql.prepare('INSERT INTO photos VALUES (?,?)').run(id,b);};
 const readPhoto=(id,c)=>{
  const b=sql.prepare('SELECT jpeg FROM photos WHERE id=?').get(id).jpeg,v=photo(b);
  if(hash(b)!==id||K.photoChecksum(v)!==c)throw Error('corruption');
  return v;
 };
 const adapter=()=>K.createStorageAdapter(S.createStorage({getItem:()=>null},{read,
  compareAndSet:(...args)=>!!write(...args),...(compact?{compareAndSetDetached:write}:{})},key),key);
 return {f,sql,write,stage,readPhoto,adapter};
}
function seed(d){
 const txs=Array.from({length:+count},(_,i)=>({id:String(i),type:'exp',date:'2026-01-03',sum:1600,cat:'Продукты'}));
 for(let i=0;i<+images;i++){
  // A legal JPEG COM segment gives each receipt a unique byte identity.
  const tag=Buffer.from('fffe000600000000','hex');tag.writeUInt32BE(i,4);
  const jpeg=Buffer.concat([input.subarray(0,2),tag,input.subarray(2)]),v=photo(jpeg),id=hash(jpeg);
  txs[i].smartScan={items:[],checksum:K.photoChecksum(v),...(compact?{photoRef:id}:{photo:v})};
  if(compact)d.stage(id,jpeg);
 }
 d.write(key,null,JSON.stringify({[key]:JSON.stringify({txs})}));
}
async function bench(){
 const d=open('source'),other=open('restored');
 seed(d);global.gc?.();
 let t=performance.now();
 function mark(k){const now=performance.now();report[k]=Math.round(now-t);t=now;}
 const adapter=d.adapter(),validate=compact?K.validateLocalSnapshot:K.validateBackup;
 const data=validate(JSON.parse(adapter.initialValue()));
 mark('open');
 data.txs.push({id:'new',date:'2026-01-04',sum:1,type:'exp'});adapter.save(data);
 mark('save');
 if(K.historyView(data.txs).count!==+count+1)throw Error('history');
 mark('history');
 const file=path.join(root,'backup'),raw=adapter.read();
 if(compact){
  const fd=fs.openSync(file,'w');
  await S.pack(raw,null,d.readPhoto,b=>fs.writeFileSync(fd,b));fs.closeSync(fd);
 }else fs.writeFileSync(file,JSON.stringify(K.validateBackup(JSON.parse(raw))));
 mark('export');
 const restored=compact?await S.unpack(await fs.openAsBlob(file),()=>null,x=>validate(JSON.parse(x)),
  (id,v)=>other.stage(id,Buffer.from(v,'base64'))):validate(JSON.parse(fs.readFileSync(file)));
 other.adapter().replace(restored);mark('restore');
 if(restored.txs.length!==+count+1||restored.txs.filter(x=>x.smartScan).length!==+images)throw Error('restore');
 report.database=fs.statSync(d.f).size;report.backup=fs.statSync(file).size;
 report.rssMiB=Math.round(process.resourceUsage().maxRSS/1024);
 console.log(JSON.stringify(report));d.sql.close();other.sql.close();
}
bench().finally(()=>fs.rmSync(root,{recursive:true,force:true}));
