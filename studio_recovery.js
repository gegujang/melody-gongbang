/* Local-only project recovery. The original project JSON and raw audio are not modified. */
'use strict';
const StudioRecovery=(()=>{
  const DB='melody-gongbang-drafts-v1',MAX=50;
  let opening=null;
  function open(){
    if(opening)return opening;
    opening=new Promise((resolve,reject)=>{
      if(typeof indexedDB==='undefined'){reject(new Error('브라우저 자동저장을 지원하지 않아요.'));return;}
      const r=indexedDB.open(DB,1);
      r.onupgradeneeded=()=>{const db=r.result;db.createObjectStore('drafts',{keyPath:'id'});db.createObjectStore('meta',{keyPath:'id'});};
      r.onsuccess=()=>{const db=r.result;db.onversionchange=()=>{db.close();opening=null;};resolve(db);};
      r.onerror=()=>reject(r.error||new Error('자동저장 공간을 열지 못했어요.'));
      r.onblocked=()=>reject(new Error('다른 탭이 자동저장 공간을 사용 중이에요.'));
    }).catch(e=>{opening=null;throw e;});
    return opening;
  }
  function transaction(db,stores,mode,action){
    return new Promise((resolve,reject)=>{
      const tx=db.transaction(stores,mode);let value,fault;
      const set=v=>value=v,fail=e=>{fault=e;try{tx.abort();}catch{reject(e);}};
      tx.oncomplete=()=>resolve(value);tx.onabort=tx.onerror=()=>reject(fault||tx.error||new Error('자동저장에 실패했어요.'));
      try{action(tx,set,fail);}catch(e){fail(e);}
    });
  }
  async function save(id,text,updated=Date.now()){
    const p=StudioTracks.parse(text);
    if(typeof id!=='string'||!id||id.length>100||!Number.isFinite(updated))throw new Error('자동저장 식별자가 올바르지 않아요.');
    const db=await open();
    return transaction(db,['drafts','meta'],'readwrite',(tx,set,fail)=>{
      const meta=tx.objectStore('meta'),drafts=tx.objectStore('drafts'),count=meta.count(),hit=meta.get(id);
      // Both requests are queued in the same atomic transaction.
      hit.onsuccess=()=>{
        if(!hit.result&&count.result>=MAX){fail(new Error('보관본 50개 한도입니다. 오래된 보관본을 직접 삭제하거나 프로젝트 파일로 저장해 주세요.'));return;}
        const info={id,title:p.title,updated,bytes:new TextEncoder().encode(text).length};
        drafts.put({id,text});meta.put(info);set(info);
      };
    });
  }
  async function list(){
    const db=await open();
    return transaction(db,['meta'],'readonly',(tx,set)=>{const r=tx.objectStore('meta').getAll();r.onsuccess=()=>set(r.result.sort((a,b)=>b.updated-a.updated));});
  }
  async function read(id){
    const db=await open(),text=await transaction(db,['drafts'],'readonly',(tx,set)=>{const r=tx.objectStore('drafts').get(id);r.onsuccess=()=>set(r.result?.text);});
    if(!text)throw new Error('보관본이 없어요.');
    StudioTracks.parse(text);return text;
  }
  async function remove(id){
    const db=await open();
    await transaction(db,['drafts','meta'],'readwrite',tx=>{tx.objectStore('drafts').delete(id);tx.objectStore('meta').delete(id);});
  }
  return {save,list,read,remove};
})();
