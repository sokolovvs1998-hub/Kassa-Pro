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
    if(raw===null){
      const initial={};
      for(const key of keys){const value=legacy.getItem(key);if(value!==null)initial[key]=String(value);}
      const snapshot=JSON.stringify(initial);
      // A concurrent first opener may win; never overwrite its database.
      const inserted=native.compareAndSet(scope,null,snapshot);
      raw=native.read(scope);
      if(inserted===true&&raw!==snapshot)throw Error('SQLite: проверка переноса не пройдена');
    }
    parse(raw);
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
      const saved=parse(committed);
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
