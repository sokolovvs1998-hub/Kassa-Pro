(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.KassaSQLiteStorage=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const suffixes=['','_last_good','_before_restore','_before_transfer','_before_bank_import'];
  function createStorage(legacy,native,scope){
    if(!['kassa_pro_v2','kassa_pro_v2_demo'].includes(scope))throw Error('Недопустимая база');
    const keys=suffixes.map(s=>scope+s), allowed=new Set(keys);
    function parse(raw){
      if(typeof raw!=='string')throw Error('SQLite: база недоступна');
      const data=JSON.parse(raw);
      if(!data||typeof data!=='object'||Array.isArray(data))throw Error('SQLite: неверный снимок');
      for(const [k,v] of Object.entries(data))if(!allowed.has(k)||typeof v!=='string')throw Error('SQLite: неверный ключ или значение');
      return data;
    }
    function checkKey(key){if(!allowed.has(key))throw Error('SQLite: неизвестный ключ');}
    let raw=native.read(scope);
    const marker=scope+'_sqlite_initialized';
    if(native.migrate&&raw===null&&legacy.getItem(marker))throw Error('Основная база SQLite недоступна. Автоматический перенос старой копии остановлен.');
    if(raw===null){
      const initial={};
      for(const key of keys){const value=legacy.getItem(key);if(value!==null)initial[key]=String(value);}
      const snapshot=JSON.stringify(initial);
      // A concurrent first opener may win; never overwrite its database.
      const inserted=native.compareAndSet(scope,null,snapshot);
      raw=native.read(scope);
      if(inserted===true&&raw!==snapshot)throw Error('SQLite: проверка переноса не пройдена');
    }
    const initialData=parse(raw);
    if(native.migrate){
      if(!Object.hasOwn(initialData,scope)&&(Object.keys(initialData).length||legacy.getItem(marker)))
        throw Error('Отсутствует основной снимок SQLite.');
      if(Object.values(initialData).some(slot=>slot.includes('"photo"')&&
          (JSON.parse(slot).txs||JSON.parse(slot)).some(t=>t.smartScan?.photo))){
        if(!native.migrate(scope,raw))throw Error('Перенос чеков прерван. Освободи память и повтори запуск. Исходная база сохранена.');
        raw=native.read(scope);
        if(!parse(raw)[scope])throw Error('Не удалось проверить результат переноса.');
      }
      if(initialData[scope]&&!legacy.getItem(marker))legacy.setItem(marker,'1');
    }
    const detached=typeof native.compareAndSetDetached==='function';
    function failedWrite(previous){
      let current;
      try{current=native.read(scope);}catch{throw Error('Не удалось проверить сохранение. Не удаляй приложение; открой диагностику или перезапусти его.');}
      if(typeof current!=='string'&&current!==null)throw Error('Не удалось проверить состояние базы. Не удаляй приложение.');
      if(current!==previous){const error=Error('Данные изменились в другом окне. Сохрани черновик и перезагрузи приложение.');error.code='STALE_STORAGE';throw error;}
      const error=Error('Не удалось сохранить данные. Проверь свободное место на устройстве и повтори попытку.');error.code='STORAGE_WRITE_FAILED';throw error;
    }
    function transactCommitted(fn){
      const previous=native.read(scope),data=parse(previous);
      const draft={
        getItem(key){checkKey(key);return Object.hasOwn(data,key)?data[key]:null;},
        setItem(key,value){checkKey(key);data[key]=String(value);},
        removeItem(key){checkKey(key);delete data[key];}
      };
      const result=fn(draft),next=JSON.stringify(data);
      let committed=previous;
      if(next!==previous){
        if(detached){
          committed=native.compareAndSetDetached(scope,previous,next);
          if(typeof committed!=='string')failedWrite(previous);
        }else{
          if(native.compareAndSet(scope,previous,next)!==true)failedWrite(previous);
          committed=next;
        }
      }
      const saved=committed===next?data:parse(committed);
      if(native.migrate&&saved[scope]&&!legacy.getItem(marker)){
        try{legacy.setItem(marker,'1');}catch{} // Never report failure after a successful CAS.
      }
      return {result,getItem(key){checkKey(key);return Object.hasOwn(saved,key)?saved[key]:null;}};
    }
    function transact(fn){return transactCommitted(fn).result;}
    function change(key,value,remove){
      return transact(d=>remove?d.removeItem(key):d.setItem(key,value));
    }
    return Object.freeze({
      transact,
      ...(detached?{detachedPhotos:true,transactCommitted,
        readPhoto(digest,checksum){
          if(typeof native.readPhoto!=='function')throw Error('SQLite: фотографии недоступны');
          return native.readPhoto(scope,digest,checksum);
        }}:{}),
      getItems(keys){
        const data=parse(native.read(scope));
        return keys.map(key=>{checkKey(key);return Object.hasOwn(data,key)?data[key]:null;});
      },
      getItem(key){checkKey(key);const data=parse(native.read(scope));return Object.hasOwn(data,key)?data[key]:null;},
      setItem(key,value){change(key,value,false);},
      removeItem(key){change(key,null,true);}
    });
  }
  // KPA2: header, checked manifest, ledger chunks, then unique JPEGs in ledger order.
  // A fresh salt derives a new AES key per file. Frame indices supply unique IVs.
  const magic='KPA2',chunk=512000,utf=new TextEncoder();
  function b64(bytes){
    let s='';
    for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192));
    return btoa(s);
  }
  function refs(data){
    const map=new Map();
    for(const row of data.txs){
      const a=row.smartScan;if(!a?.photoRef)continue;
      if(map.has(a.photoRef)&&map.get(a.photoRef)!==a.checksum)throw Error('Разные контрольные суммы фото');
      map.set(a.photoRef,a.checksum);
    }
    return map;
  }
  const digest=async b=>new Uint8Array(await crypto.subtle.digest('SHA-256',b));
  const hex=bytes=>Array.from(bytes,x=>x.toString(16).padStart(2,'0')).join('');
  async function codec(header,password){
    let key,i=0;
    if(header[4]===1){
      if(typeof password!=='string'||password.length<12)throw Error('Проверь пароль копии.');
      const material=await crypto.subtle.importKey('raw',utf.encode(password),'PBKDF2',false,['deriveKey']);
      key=await crypto.subtle.deriveKey({name:'PBKDF2',salt:header,iterations:600000,hash:'SHA-256'},material,
        {name:'AES-GCM',length:256},false,['encrypt','decrypt']);
    }else if(header[4]!==0)throw Error('Неизвестный формат защиты.');
    return async (bytes,writing)=>{
      const iv=new Uint8Array(12);new DataView(iv.buffer).setUint32(8,i++);
      if(key){
        try{return new Uint8Array(await crypto.subtle[writing?'encrypt':'decrypt']({name:'AES-GCM',iv,additionalData:header},key,bytes));}
        catch{throw Error('Проверь пароль и целостность файла.');}
      }
      const plain=writing?bytes:bytes.slice(32);
      const checksum=await digest(await new Blob([header,iv,plain]).arrayBuffer());
      if(!writing){
        if(hex(checksum)!==hex(bytes.slice(0,32)))throw Error('Повреждена часть копии.');
        return plain;
      }
      const out=new Uint8Array(plain.length+32);out.set(checksum);out.set(plain,32);return out;
    };
  }
  function checkedJpeg(bytes){
    if(bytes.length<4||bytes.length>525000||bytes[0]!==255||bytes[1]!==216||
       bytes[bytes.length-2]!==255||bytes[bytes.length-1]!==217)throw Error('Некорректное фото чека.');
    return bytes;
  }
  function checkPhotoChecksum(encoded,checksum){
    let hash=2166136261;
    const value='data:image/jpeg;base64,'+encoded;
    for(let i=0;i<value.length;i++)hash=Math.imul(hash^value.charCodeAt(i),16777619);
    if((hash>>>0).toString(16)!==checksum)throw Error('Не совпадает контрольная сумма фото.');
  }
  async function pack(raw,password,read,append,progress=()=>{}){
    const header=crypto.getRandomValues(new Uint8Array(21));header.set(utf.encode(magic));header[4]=password===null?0:1;
    const encode=await codec(header,password),ledger=utf.encode(raw),photos=refs(JSON.parse(raw));
    if(ledger.length>32000000)throw Error('Финансовая часть архива превышает 32 МБ.');
    append(header);
    async function write(bytes){
      const out=await encode(bytes,true),size=new Uint8Array(4);
      new DataView(size.buffer).setUint32(0,out.length);append(size);append(out);
    }
    await write(utf.encode(String(ledger.length)));
    for(let i=0;i<ledger.length;i+=chunk)await write(ledger.subarray(i,i+chunk));
    let n=0;
    for(const [id,checksum] of photos){
      const data=read(id,checksum);
      if(typeof data!=='string'||!/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(data)||data.length>700000)
        throw Error('Некорректное фото чека.');
      const encoded=data.slice('data:image/jpeg;base64,'.length);
      checkPhotoChecksum(encoded,checksum);
      const str=atob(encoded),jpeg=new Uint8Array(str.length);
      for(let j=0;j<str.length;j++)jpeg[j]=str.charCodeAt(j);
      checkedJpeg(jpeg);
      if(b64(jpeg)!==encoded||hex(await digest(jpeg))!==id)throw Error('Не совпадает SHA-256 фото.');
      await write(jpeg);progress(++n,photos.size);
    }
  }
  async function unpack(file,ask,validate,stage,progress=()=>{}){
    let offset=0;
    async function take(n){
      if(n>525032||offset+n>file.size)throw Error('Неполный файл копии.');
      const bytes=new Uint8Array(await file.slice(offset,offset+n).arrayBuffer());offset+=n;
      if(bytes.length!==n)throw Error('Ошибка чтения копии.');
      return bytes;
    }
    const decoder=new TextDecoder('utf-8',{fatal:true}),header=await take(21);
    if(decoder.decode(header.slice(0,4))!==magic)throw Error('Неизвестный формат.');
    const password=header[4]===1?await ask():null;
    if(header[4]===1&&password===null)return null;
    const decode=await codec(header,password);
    async function frame(){return decode(await take(new DataView((await take(4)).buffer).getUint32(0)),false);}
    const length=Number(decoder.decode(await frame()));
    if(!Number.isSafeInteger(length)||length<1||length>32000000)throw Error('Неверный размер истории.');
    const ledger=new Uint8Array(length);
    for(let i=0;i<length;i+=chunk){
      const part=await frame();
      if(part.length!==Math.min(chunk,length-i))throw Error('История неполная.');
      ledger.set(part,i);
    }
    const db=validate(decoder.decode(ledger)),photos=refs(db);let n=0;
    for(const [id,checksum] of photos){
      const jpeg=checkedJpeg(await frame());
      if(hex(await digest(jpeg))!==id)throw Error('Фото повреждено.');
      const encoded=b64(jpeg);
      checkPhotoChecksum(encoded,checksum);
      stage(id,encoded,checksum);progress(++n,photos.size);
    }
    if(offset!==file.size)throw Error('Лишние данные в конце копии.');
    return db;
  }
  return Object.freeze({createStorage,pack,unpack,b64,magic});
});
