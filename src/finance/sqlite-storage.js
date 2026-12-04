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
          if(typeof committed!=='string')throw Error('SQLite: запись не сохранена, база изменилась');
        }else{
          if(native.compareAndSet(scope,previous,next)!==true)throw Error('SQLite: запись не сохранена, база изменилась');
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
  return Object.freeze({createStorage});
});
