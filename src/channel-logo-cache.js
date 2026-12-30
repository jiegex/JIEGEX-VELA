const DB_NAME='vela-channel-logo-cache',STORE='logos',MAX_BYTES=12*1024*1024,MAX_AGE=30*24*60*60*1000,TIMEOUT_MS=6500;
let dbPromise;
function openDb(){if(typeof indexedDB==='undefined')return Promise.resolve(null);if(!dbPromise)dbPromise=new Promise(resolve=>{const req=indexedDB.open(DB_NAME,1);req.onupgradeneeded=()=>{const db=req.result;if(!db.objectStoreNames.contains(STORE))db.createObjectStore(STORE,{keyPath:'url'})};req.onsuccess=()=>resolve(req.result);req.onerror=()=>resolve(null);req.onblocked=()=>resolve(null)});return dbPromise}
function result(req){return new Promise((resolve,reject)=>{req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error||new Error('IndexedDB error'))})}
async function remove(url){const db=await openDb();if(!db)return;try{await result(db.transaction(STORE,'readwrite').objectStore(STORE).delete(url))}catch{}}
async function read(url){const db=await openDb();if(!db)return null;try{const item=await result(db.transaction(STORE,'readonly').objectStore(STORE).get(url));if(!item)return null;if(Date.now()-item.savedAt>MAX_AGE){await remove(url);return null}return item.blob instanceof Blob?item.blob:null}catch{return null}}
async function save(url,blob){const db=await openDb();if(!db||!(blob instanceof Blob)||!blob.size)return;try{const all=await result(db.transaction(STORE,'readonly').objectStore(STORE).getAll());const valid=all.filter(x=>Date.now()-x.savedAt<=MAX_AGE&&x.blob instanceof Blob).sort((a,b)=>a.savedAt-b.savedAt);let total=valid.reduce((n,x)=>n+x.blob.size,0);for(const item of all){if(Date.now()-item.savedAt>MAX_AGE){await remove(item.url);total-=item.blob?.size||0}}for(const item of valid){if(total+blob.size<=MAX_BYTES)break;await remove(item.url);total-=item.blob.size}if(blob.size<=MAX_BYTES)await result(db.transaction(STORE,'readwrite').objectStore(STORE).put({url,blob,savedAt:Date.now(),size:blob.size}))}catch{}}
function attach(img,url){return new Promise(resolve=>{let done=false;const finish=ok=>{if(done)return;done=true;clearTimeout(timer);img.onload=null;img.onerror=null;if(ok){img.classList.add('is-loaded');img.closest('.channel-logo')?.classList.add('has-logo')}else{img.removeAttribute('src');img.hidden=true}resolve(ok)};img.onload=()=>finish(img.naturalWidth>0&&img.naturalHeight>0);img.onerror=()=>finish(false);const timer=setTimeout(()=>finish(false),TIMEOUT_MS);img.src=url})}
async function loadLogo(img,url){
 if(!url)return false
 const remote=/^https?:\/\//i.test(url),local=/^file:/i.test(url)
 if(!remote&&!local)return false
 if(remote){const cached=await read(url);if(cached){const cachedUrl=URL.createObjectURL(cached);if(await attach(img,cachedUrl))return true;URL.revokeObjectURL(cachedUrl)}}
 if(!(await attach(img,url)))return false
 if(remote)try{const cacheUrl=img.currentSrc||img.src||url;const response=await fetch(cacheUrl,{mode:'cors',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(TIMEOUT_MS)});if(response.ok){const blob=await response.blob();if(blob.type.startsWith('image/'))await save(url,blob)}}catch{}
 return true
}
export async function hydrateChannelLogos(root){if(!root)return;const imgs=[...root.querySelectorAll('img[data-logo-src]')];await Promise.all(imgs.map(async img=>{const primary=img.dataset.logoSrc,fallback=img.dataset.logoFallback;if(await loadLogo(img,primary))return;if(fallback&&fallback!==primary){img.hidden=false;await loadLogo(img,fallback)}}))}
