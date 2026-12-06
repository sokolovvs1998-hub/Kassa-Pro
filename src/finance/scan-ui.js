'use strict';
// Only same-origin bundled assets. Images and OCR text stay in memory until review.
const scanRoot=new URL('vendor/scan/',document.baseURI).href;
const scanLoads=new Map();
function scanScript(name){
 if(!scanLoads.has(name))scanLoads.set(name,new Promise((resolve,reject)=>{
  const s=document.createElement('script');s.src=scanRoot+name;
  const fail=()=>{clearTimeout(timer);s.remove();scanLoads.delete(name);reject(Error('Не загрузился локальный модуль '+name));};
  const timer=setTimeout(fail,12000);
  s.onload=()=>{clearTimeout(timer);resolve();};s.onerror=fail;document.head.append(s);
 }));
 return scanLoads.get(name);
}
function scanCanvas(image,angle=0,max=5200){
 const w=image.videoWidth||image.width,h=image.videoHeight||image.height;
 if(!w||!h)throw Error('Изображение ещё не готово');
 const scale=Math.min(1,max/Math.max(w,h),Math.sqrt(4500000/(w*h)));
 const c=document.createElement('canvas');
 c.width=(angle%180?h:w)*scale;c.height=(angle%180?w:h)*scale;
 const ctx=c.getContext('2d',{willReadFrequently:true});
 ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height);
 ctx.translate(c.width/2,c.height/2);ctx.rotate(angle*Math.PI/180);
 ctx.drawImage(image,-w*scale/2,-h*scale/2,w*scale,h*scale);
 ctx.resetTransform();return c;
}
// Rectify only a large convex sheet. If no confident outline is found retain the frame.
async function rectify(c){
 await scanScript('opencv.js');
 const cv=await window.cv, objects=[],keep=x=>(objects.push(x),x);
 try{
  const src=keep(cv.imread(c)),gray=keep(new cv.Mat()),mask=keep(new cv.Mat());
  cv.cvtColor(src,gray,cv.COLOR_RGBA2GRAY);
  cv.threshold(gray,mask,0,255,cv.THRESH_BINARY|cv.THRESH_OTSU);
  const contours=keep(new cv.MatVector()),hier=keep(new cv.Mat()),poly=keep(new cv.Mat());
  cv.findContours(mask,contours,hier,cv.RETR_EXTERNAL,cv.CHAIN_APPROX_SIMPLE);
  let best=c.width*c.height*.28,points;
  for(let i=0;i<contours.size();i++){
   const contour=contours.get(i);
   try{
    const area=cv.contourArea(contour);
    if(area<=best||area>c.width*c.height*.98)continue;
    cv.approxPolyDP(contour,poly,cv.arcLength(contour,true)*.015,true);
    if(poly.rows!==4||!cv.isContourConvex(poly)||cv.contourArea(poly)<area*.92)continue;
    best=area;points=Array.from({length:4},(_,n)=>Array.from(poly.data32S.slice(n*2,n*2+2)));
   }finally{contour.delete();}
  }
  let result=gray;
  if(points){
   const corner=(a,b)=>points.reduce((p,q)=>a*p[0]+b*p[1]>a*q[0]+b*q[1]?p:q);
   const quad=[corner(-1,-1),corner(1,-1),corner(1,1),corner(-1,1)];
   if(new Set(quad).size===4){
    const len=(i,j)=>Math.ceil(Math.hypot(quad[i][0]-quad[j][0],quad[i][1]-quad[j][1]));
    const w=Math.max(len(0,1),len(2,3)),h=Math.max(len(1,2),len(3,0));
    if(w*h<6500000){
     const mat=data=>keep(cv.matFromArray(4,1,cv.CV_32FC2,data));
     const transform=keep(cv.getPerspectiveTransform(mat(quad.flat()),mat([0,0,w-1,0,w-1,h-1,0,h-1])));
     result=keep(new cv.Mat());cv.warpPerspective(gray,result,transform,new cv.Size(w,h));
    }
   }
  }
  cv.normalize(result,result,0,255,cv.NORM_MINMAX);
  const out=document.createElement('canvas');cv.imshow(out,result);return out;
 }finally{objects.reverse().forEach(x=>x.delete());}
}
let scanEpoch=0,scanFrame,scanResult,scanStream,activeWorker,scanController;
// Every asynchronous stage is bounded; a cancelled scan cannot publish late results.
function scanAwait(promise,signal,ms,stage){
 return new Promise((resolve,reject)=>{
  let timer;
  const finish=(fn,value)=>{clearTimeout(timer);signal.removeEventListener('abort',cancel);fn(value);};
  const cancel=()=>finish(reject,Error('Распознавание отменено'));
  Promise.resolve(promise).then(v=>finish(resolve,v),e=>finish(reject,e));
  if(signal.aborted){cancel();return;}
  signal.addEventListener('abort',cancel,{once:true});
  timer=setTimeout(()=>finish(reject,Error('Превышено время: '+stage)),Math.max(1,ms));
 });
}
// One disposal per worker, even when cancel and the recognition finally block race.
const scanDisposals=new WeakMap();
function disposeScanWorker(worker){
 if(!worker)return Promise.resolve();
 if(!scanDisposals.has(worker))scanDisposals.set(worker,Promise.resolve().then(()=>worker.terminate()).catch(()=>{}));
 return scanDisposals.get(worker);
}
function stopCamera(){
 scanStream?.getTracks().forEach(t=>t.stop());scanStream=null;
 $('scanVideo').srcObject=null;$('scanLive').hidden=true;
}
function invalidateScan(){
 scanEpoch++;scanController?.abort();scanController=null;stopCamera();void disposeScanWorker(activeWorker);activeWorker=null;
 scanResult=null;$('scanReview').hidden=true;$('scanText').value='';
}
function clearScanFrame(){
 scanFrame=null;$('scanRetry').hidden=true;$('scanPreview').removeAttribute('src');
}
$('receiptDialog').addEventListener('close',()=>{
 invalidateScan();clearScanFrame();
 $('scanArchive').checked=false;$('scanItems').checked=false;$('receiptRaw').value='';
});
document.addEventListener('visibilitychange',()=>{if(document.hidden)stopCamera();});
$('scanPhoto').onclick=async()=>{
 invalidateScan();clearScanFrame();$('scanArchive').checked=false;const id=scanEpoch;
 try{
  const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'environment',width:{ideal:2560},height:{ideal:1920}},audio:false});
  if(id!==scanEpoch||document.hidden||!$('receiptDialog').open){stream.getTracks().forEach(t=>t.stop());return;}
  scanStream=stream;$('scanLive').hidden=false;$('scanVideo').srcObject=stream;
  receiptFailure('Помести весь чек в кадр.');
 }catch{if(id===scanEpoch)receiptFailure('Камера недоступна. Разреши доступ в настройках или выбери фото.');}
};
$('scanSnap').onclick=()=>{try{scanFrame=scanCanvas($('scanVideo'));readScan();}catch(e){receiptFailure(e.message);}};
$('scanFile').onchange=async e=>{
 const file=e.target.files[0];e.target.value='';if(!file)return;
 invalidateScan();clearScanFrame();$('scanArchive').checked=false;const id=scanEpoch;
 try{
  if(!/^image\/(jpeg|png|webp|heic|heif|bmp|avif)$/.test(file.type)||file.size>32000000)throw Error('Выбери фото или скриншот до 32 МБ.');
  const image=await createImageBitmap(file);
  try{if(id!==scanEpoch)return;scanFrame=scanCanvas(image);}finally{image.close();}
  readScan();
 }catch(err){if(id===scanEpoch&&$('receiptDialog').open)receiptFailure(err.message);}
};
$('scanAgain').onclick=()=>readScan();
$('scanTurn').onclick=()=>{if(!scanFrame)return;try{scanFrame=scanCanvas(scanFrame,90);readScan();}catch(e){receiptFailure(e.message);}};
async function readScan(){
 invalidateScan();
 const id=scanEpoch,c=scanFrame,alive=()=>id===scanEpoch&&$('receiptDialog').open;
 if(!c||!alive())return;
 const controller=new AbortController();scanController=controller;
 const deadline=Date.now()+75000;
 const wait=(promise,ms,stage)=>scanAwait(promise,controller.signal,Math.min(ms,deadline-Date.now()),stage);
 $('scanRetry').hidden=false;$('scanPreview').src=c.toDataURL('image/jpeg',.88);
 receiptFailure('Читаю чек на устройстве…');
 let worker,abandoned=false,best,qr=null,hash;
 const publishBest=()=>{
  scanResult={qr,hash};
  $('scanPreview').src=best.rotated.toDataURL('image/jpeg',.85);
  $('scanReview').hidden=false;$('scanText').value=best.data.text;
  receiptFailure((qr?'QR найден. ':'Фискальный QR не прочитан. ')+(best.data.confidence<75?'Низкая уверенность. ':'')+'Сверь данные с оригиналом.');
  describeScan();
 };
 try{
  const pixels=x=>x.getContext('2d').getImageData(0,0,x.width,x.height).data;
  hash=Array.from(new Uint8Array(await wait(crypto.subtle.digest('SHA-256',pixels(c)),5000,'проверка фото')),v=>v.toString(16).padStart(2,'0')).join('');
  if(!alive())return;
  let decoder=false;
  const decode=x=>{try{const code=jsQR(pixels(x),x.width,x.height);return code?KassaFinance.parseFiscalReceipt(code.data):null;}catch{return null;}};
  const publishQR=()=>{scanResult={qr,hash};if(qr){$('scanReview').hidden=false;describeScan();receiptFailure('QR найден. Можно использовать его, пока читается текст.');}};
  try{await wait(scanScript('jsQR.js'),12000,'загрузка QR');decoder=true;}catch{}
  if(!alive())return;
  if(decoder)qr=decode(c);
  publishQR();
  // Read the original first. Optional OpenCV startup must not block a clean receipt.
  await wait(scanScript('tesseract.min.js'),12000,'загрузка OCR');
  if(!alive())return;
  if(!qr)receiptFailure('Запускаю локальное распознавание текста…');
  let rejectWorker;
  const workerError=new Promise((_,reject)=>{rejectWorker=reject;});
  workerError.catch(()=>{});
  const ocr=(promise,ms,stage)=>wait(Promise.race([promise,workerError]),ms,stage);
  const initializing=Tesseract.createWorker('rus+eng',1,{workerPath:scanRoot+'worker.min.js',workerBlobURL:false,
   corePath:scanRoot.slice(0,-1),langPath:scanRoot.slice(0,-1),gzip:false,cacheMethod:'none',
   errorHandler:error=>rejectWorker(Error('Ошибка OCR: '+String(error?.message||error)))});
  const pendingWorker=initializing.then(w=>{if(abandoned||!alive())void disposeScanWorker(w);return w;});
  worker=await ocr(pendingWorker,45000,'запуск OCR');
  if(!alive())return;
  activeWorker=worker;
  await ocr(worker.setParameters({tessedit_pageseg_mode:'6'}),8000,'настройка OCR');
  const recognize=async rotated=>{
   const {data}=await ocr(worker.recognize(rotated),25000,'чтение текста');
   if(!alive())return false;
   const t=Receipt.parse(data.text),score=data.confidence+(t.amount?45:0)+(t.date?20:0);
   if(!best||score>best.score)best={score,rotated,data,t};
   return !!t.amount&&data.confidence>=70;
  };
  const clean=await recognize(c);
  if(!alive())return;
  if(!clean&&$('scanAuto').checked&&Date.now()<deadline){
   let image=c;
   try{image=await wait(rectify(c),8000,'автообработка фото');}catch{}
   if(!alive())return;
   if(!qr&&decoder&&image!==c){qr=decode(image);publishQR();}
   for(const angle of (image===c?[180,90,270]:[0,180,90,270])){
    if(!alive()||Date.now()>=deadline)break;
    if(await recognize(angle?scanCanvas(image,angle):image))break;
   }
  }
  if(alive()&&best)publishBest();
 }catch(e){
  if(alive()){
   if(best&&best.data.text.trim()){publishBest();receiptFailure('Распознавание завершено частично. Сверь данные с оригиналом.');}
   else receiptFailure(scanResult?.qr?'QR прочитан. OCR недоступен: можно использовать QR или повторить распознавание.':'Не удалось прочитать. Повтори без автообработки. '+(e.message||e));
  }
 }finally{
  abandoned=true;
  if(scanController===controller)scanController=null;
  if(worker){if(activeWorker===worker)activeWorker=null;void disposeScanWorker(worker);}
 }
}
function describeScan(){
 const q=scanResult?.qr,t=Receipt.parse($('scanText').value);
 $('scanComparison').textContent=(q?'QR · '+q.amount+' ₽ · '+q.date+' '+q.time+' · '+q.key+'\n':'')+
 'Текст · '+(t.amount||'итог не найден')+' '+t.currency+' · '+(t.date||'дата не найдена')+' '+t.time+
 ' · '+(t.store||'магазин не определён')+' · '+t.items.length+' позиций '+t.fiscal+
 (Receipt.conflicts(q,t)?'\nРасхождение. Выбери источник данных.':'');
 $('scanUseText').hidden=!q;
}
$('scanText').oninput=describeScan;
const scanKey=s=>String(s||'').trim().toLowerCase();
function scanRules(kind){
 const rows=DB.settings.scanRules?.[kind];
 return new Map((Array.isArray(rows)?rows:[]).filter(r=>r&&r.key).map(r=>[r.key,r]));
}
function learnScan(next,t){
 const a=t.smartScan;if(!a)return;
 const stores=scanRules('stores'),items=scanRules('items');
 function remember(map,original,name,cat,src){
  const key=scanKey(original||name);
  if(key&&name){map.delete(key);map.set(key,{key,name,cat,src});}
 }
 remember(stores,a.original,a.store,t.split?'':t.cat,t.src||'');
 for(const item of a.items)remember(items,item.original,item.name,item.cat);
 next.settings.scanRules={stores:[...stores.values()].slice(-300),items:[...items.values()].slice(-2000),last:t.src||''};
}
$('scanReset').onclick=()=>{
 if(!confirm('Забыть подсказки магазинов, товаров и счетов? История сохранится.'))return;
 const next={...DB,settings:{...DB.settings}};delete next.settings.scanRules;
 try{storage.save(next);DB=next;receiptFailure('Подсказки сброшены.');}catch(e){receiptFailure(e.message);}
};
function acceptScan(useQR){
 if(!scanResult||editingId||!sheetWrap.classList.contains('open'))return;
 const {hash,qr}=scanResult,t=Receipt.parse($('scanText').value),q=useQR&&qr;
 if(t.refund||qr&&qr.kind!==1)return receiptFailure('Возврат или иной тип чека. Введи операцию вручную.');
 if(Receipt.conflicts(qr,t)&&!confirm('QR и текст различаются. Использовать '+(q?'QR':'текст')+' для суммы и даты?'))return;
 const merchant=scanRules('stores').get(scanKey(t.store)),items=scanRules('items');
 const a={hash,store:merchant?.name||t.store,original:t.store,time:q?q.time:t.time,
  payment:t.payment,discount:t.discount,fiscal:q?q.key:t.fiscal,items:$('scanItems').checked?t.items:[]};
 for(const item of a.items){
  const rule=items.get(scanKey(item.name));if(rule){item.name=rule.name;item.cat=rule.cat||'';}
 }
 if($('scanArchive').checked){
  for(const [size,quality] of [[2100,.76],[2100,.60],[1800,.60],[1400,.55]]){
   a.photo=scanCanvas(scanFrame,0,size).toDataURL('image/jpeg',quality);
   if(a.photo.length<=700000)break;
  }
  if(a.photo.length>700000)return receiptFailure('Фото слишком большое. Отключи сохранение фото или выбери другой снимок.');
  a.checksum=KassaFinance.photoChecksum(a.photo);
 }
 if(q){applyReceipt(q.qr);if($('receiptDialog').open)return;}
 else{
  if(($('amount').value||$('note').value||scanDraft||formReceipt)&&!confirm('Заменить черновик данными чека?'))return;
  initScanForm(null);formReceipt=null;setExpressType('exp',true);
  $('amount').value=t.amount?String(t.amount).replace('.',','):'';
  $('date').value=t.date;formDateChoice=t.date===proISO(new Date())?'today':t.date===yesterdayISO()?'yesterday':'other';
  formCur=t.currency||DB.settings.cur;$('rate').value='';$('note').value='';$('receiptDialog').close();
 }
 formSource=null;formCat=getCats('exp').some(c=>c.n===merchant?.cat)?merchant.cat:'';
 initScanForm({smartScan:a});renderCurChips();renderChips();updateTxSummary();persistDraft();
 $('amount').scrollIntoView({block:'nearest'});
}
$('scanApply').onclick=()=>acceptScan(true);
$('scanUseText').onclick=()=>acceptScan(false);
function initScanForm(t){
 scanDraft=t?.smartScan?JSON.parse(JSON.stringify(t.smartScan)):t?.split?.length?{items:[]}:null;
 scanParts=(t?.split||[]).map(p=>({...p}));
 $('scanDetails').open=false;renderScanFields();
}
function renderScanFields(){
 const a=scanDraft,root=$('scanFields');
 root.replaceChildren();$('scanDetails').hidden=!a;
 const hint=$('scanHint');hint.hidden=!a;
 if(!a)return;
 const last=scanRules('stores').get(scanKey(a.original))?.src??DB.settings.scanRules?.last;
 const name=last===''?'Наличные':last&&accById(last)?.name;
 hint.textContent='Сверь сумму, валюту и дату'+(a.store?' · '+a.store:'')+(name&&!editingId?' · Прошлый счёт — '+name:'')+(scanParts.length?' · Категории по распределению':'');
 const el=(parent,type,label='')=>{const x=document.createElement(type);x.textContent=label;parent.append(x);return x;};
 function button(parent,label,fn){
  const b=el(parent,'button',label);b.type='button';b.className='pro-switch';
  b.onclick=()=>{fn();renderScanFields();updateTxSummary();persistDraft();};
 }
 function field(parent,obj,key,label){
  const cat=key==='cat',x=el(el(parent,'label',label),cat?'select':'input');
  if(cat){
   x.add(new Option('Выбери категорию',''));
   for(const c of getCats('exp'))x.add(new Option(c.n,c.n));
  }
  x.value=obj[key]??'';if(['qty','cost','price','sum'].includes(key))x.inputMode='decimal';
  if(formReceipt&&['time','fiscal'].includes(key))x.readOnly=true;
  x.oninput=()=>{obj[key]=x.value;if(key==='store')hint.textContent='Сверь сумму, валюту и дату · '+x.value;persistDraft();};
 }
 for(const [k,label] of Object.entries({store:'Магазин',time:'Время',payment:'Оплата',discount:'Скидка',fiscal:'ФН / ФД / ФП через двоеточие'}))field(root,a,k,label);
 if(a.photo?.startsWith('data:image/jpeg;base64,')||a.photoRef){
  const d=el(root,'details');el(d,'summary','Посмотреть фото'+(a.photo?' · '+Math.ceil(a.photo.length*0.75/1024)+' КБ':''));
  const status=el(d,'p');status.hidden=true;
  d.ontoggle=()=>{
   if(!d.open){d.querySelector('img')?.remove();status.hidden=true;return;}
   if(d.querySelector('img'))return;
   try{
    const photo=a.photo||storageBackend.readPhoto(a.photoRef,a.checksum);
    if(typeof photo!=='string'||!photo.startsWith('data:image/jpeg;base64,')||KassaFinance.photoChecksum(photo)!==a.checksum)throw Error('Фото недоступно');
    const img=el(d,'img');img.alt='Сохранённый чек';img.src=photo;status.hidden=true;
   }catch(e){status.textContent='Не удалось открыть фото. Данные покупки сохранены.';status.hidden=false;}
  };
  button(d,'Убрать фото',()=>{delete a.photo;delete a.photoRef;delete a.checksum;});
 }
 const list=el(root,'details');el(list,'summary','Состав покупки · '+a.items.length);
 list.ontoggle=()=>{
  if(!list.open||list.childElementCount>1)return;
  for(const item of a.items){
   const row=el(list,'details');el(row,'summary',item.name+' · '+item.cost);
   for(const [k,label] of Object.entries({name:'Название',qty:'Количество',price:'Цена',cost:'За позицию',cat:'Категория товара'}))field(row,item,k,label);
   button(row,'Убрать товар',()=>a.items.splice(a.items.indexOf(item),1));
  }
  button(list,'Добавить товар',()=>a.items.push({name:'',cost:''}));
  if(a.items.length)button(list,'Распределить по товарам',()=>{
   const sums=new Map();
   for(const item of a.items){
    const v=scanMoney(item.cost);
    if(!item.cat||!v||formCur!==DB.settings.cur)return alert('Укажи категории и стоимость всех позиций. Для иностранной валюты распредели сумму вручную.');
    sums.set(item.cat,(sums.get(item.cat)||0)+Math.round(v*100));
   }
   if(sums.size<2)return alert('Для одной категории выбери её в основной форме.');
   scanParts=[...sums].map(([cat,n])=>({cat,sum:n/100}));
  });
 };
 el(root,'p','Распределение заменяет общую категорию. Суммы в '+DB.settings.cur+' должны дать итог чека после скидок. Товары сами по себе не списывают деньги.');
 for(const part of scanParts){
  field(root,part,'cat','Категория');field(root,part,'sum','Часть суммы');
  button(root,'Убрать часть',()=>scanParts.splice(scanParts.indexOf(part),1));
 }
 button(root,scanParts.length?'Добавить часть':'Разделить по категориям',()=>{
  if(!scanParts.length)scanParts.push({cat:formCat,sum:''});
  scanParts.push({cat:'',sum:''});
 });
 if(scanParts.length)button(root,'Одна категория',()=>scanParts=[]);
 button(root,'Убрать чек и распределение',()=>{if(confirm('Оставить обычную операцию без чека, фото и распределения?')){formReceipt=null;initScanForm(null);}});
}
function scanMoney(v){
 const s=String(v).trim().replace(',','.');
 return /^\d+(?:\.\d{1,2})?$/.test(s)?Number(s):0;
}
function attachScan(rec){
 delete rec.smartScan;delete rec.split;
 if(!scanDraft)return;
 if(rec.type!=='exp'||!$('date').value||rec.date>proISO(new Date()))throw Error('Выбери дату состоявшейся покупки.');
 const cats=new Set(getCats('exp').map(c=>c.n));
 if(scanParts.length){
  const rows=scanParts.map(p=>({cat:p.cat,sum:scanMoney(p.sum)}));
  if(rows.length<2||rows.some(p=>!cats.has(p.cat)||!p.sum)||new Set(rows.map(p=>p.cat)).size!==rows.length||
     rows.reduce((s,p)=>s+Math.round(p.sum*100),0)!==Math.round(rec.sum*100))
    throw Error('Выбери разные категории и распредели ровно '+fmtC(rec.sum,DB.settings.cur)+'.');
  rec.split=rows;rec.cat=rows[0].cat;
 }else if(!cats.has(formCat))throw Error('Выбери категорию покупки.');
 rec.smartScan=JSON.parse(JSON.stringify(scanDraft));
 if(formReceipt){rec.smartScan.time=formReceipt.time;rec.smartScan.fiscal=formReceipt.key;}
 const dup=Receipt.duplicate(DB.txs,rec,KassaFinance);
 if(dup&&!confirm('Похожий расход · '+dup.date+' · '+fmtC(dup.sum,DB.settings.cur)+' · '+(dup.smartScan?.store||dup.note||dup.cat)+'. Это отдельная покупка?'))throw Error('Запись отменена. Проверь историю.');
}
