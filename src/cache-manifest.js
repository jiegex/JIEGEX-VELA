const encoder = new TextEncoder();
const VERSION = "1.0.0";
const safeSegment = value => {
  if (typeof value !== "string" || !value || value === "." || value === ".." || value.includes("\\") ||
      value.includes("/") || /%2f|%5c|%2e/i.test(value) || value.includes("\0") || value.startsWith("/"))
    throw new Error("Unsafe cache path segment");
  let decoded;
  try { decoded = decodeURIComponent(value); } catch { throw new Error("Invalid encoded cache path"); }
  if (decoded !== value || decoded === "." || decoded === ".." || /[\\/]/.test(decoded)) throw new Error("Encoded cache traversal rejected");
  return value;
};
export function normalizeCacheRelativePath(value) {
  if (typeof value !== "string" || !value || value.startsWith("/") || value.startsWith("\\") || value.includes("\\"))
    throw new Error("Cache path must be relative and normalized");
  const parts=value.split("/");
  if(parts.some(part=>!part)) throw new Error("Empty cache path segment");
  return parts.map(safeSegment).join("/");
}
export function canonicalJson(value) {
  if(Array.isArray(value)) return "["+value.map(canonicalJson).join(",")+"]";
  if(value && typeof value==="object") return "{"+Object.keys(value).sort().map(key=>JSON.stringify(key)+":"+canonicalJson(value[key])).join(",")+"}";
  return JSON.stringify(value);
}
const bytesToHex=bytes=>[...new Uint8Array(bytes)].map(v=>v.toString(16).padStart(2,"0")).join("");
async function macFor(key,payload) {
  const cryptoKey=await crypto.subtle.importKey("raw",key,{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  return bytesToHex(await crypto.subtle.sign("HMAC",cryptoKey,encoder.encode(canonicalJson(payload))));
}
export function createCacheManifestService({store,keyProvider,mountId}) {
  if(!store||typeof store.read!=="function"||typeof store.writeAtomic!=="function"||!keyProvider||typeof keyProvider.getKey!=="function"||!mountId) throw new Error("A per-mount manifest store and device key provider are required");
  const storageKey="vela-cache-manifest-v1";
  async function verify(doc) {
    try {
      if(!doc||doc.schemaVersion!==VERSION||doc.mountId!==mountId||!Array.isArray(doc.entries)) return {ok:false,reason:"manifest-invalid"};
      const identity=await keyProvider.getKey();
      if(!identity||!identity.key||identity.keyId!==doc.deviceKeyId) return {ok:false,reason:"device-key-mismatch"};
      const {mac,deviceKeyId,...payload}=doc,expected=await macFor(identity.key,payload);
      if(typeof mac!=="string"||mac.length!==expected.length) return {ok:false,reason:"manifest-mac-invalid"};
      let diff=0;for(let i=0;i<mac.length;i++)diff|=mac.charCodeAt(i)^expected.charCodeAt(i);
      return diff===0?{ok:true,payload,identity}:{ok:false,reason:"manifest-mac-invalid"};
    } catch { return {ok:false,reason:"manifest-invalid"}; }
  }
  async function readVerified() {
    let raw;try{raw=await store.read(storageKey)}catch{return{ok:false,reason:"manifest-missing"}}
    if(typeof raw!=="string"||!raw)return{ok:false,reason:"manifest-missing"};
    let doc;try{doc=JSON.parse(raw)}catch{return{ok:false,reason:"manifest-corrupt"}}
    const result=await verify(doc);return result.ok?{ok:true,doc,payload:result.payload,identity:result.identity}:result;
  }
  async function commit(entries) {
    const identity=await keyProvider.getKey();
    if(!identity||!identity.key||!identity.keyId)return{status:"cleanup-blocked",reason:"device-key-missing"};
    const payload={schemaVersion:VERSION,mountId,entries},cryptoKey=await crypto.subtle.importKey("raw",identity.key,{name:"HMAC",hash:"SHA-256"},false,["sign"]);
    const doc={...payload,deviceKeyId:identity.keyId,mac:bytesToHex(await crypto.subtle.sign("HMAC",cryptoKey,encoder.encode(canonicalJson(payload))))};
    const temp=storageKey+".tmp";
    await store.writeAtomic(temp,JSON.stringify(doc));
    const readback=JSON.parse(await store.read(temp)),checked=await verify(readback);
    if(!checked.ok)return{status:"cleanup-blocked",reason:checked.reason};
    await store.writeAtomic(storageKey,JSON.stringify(doc));await store.remove?.(temp);
    return{status:"saved",count:entries.length};
  }
  return {
    async initialize(){const state=await readVerified();return state.ok?{status:"ready",count:state.doc.entries.length}:{status:"cleanup-blocked",reason:state.reason}},
    async register(entry){
      const path=normalizeCacheRelativePath(entry.relativePath),state=await readVerified();
      if(!state.ok&&state.reason!=="manifest-missing")return{status:"cleanup-blocked",reason:state.reason};
      const identity=await keyProvider.getKey();if(!identity?.keyId)return{status:"cleanup-blocked",reason:"device-key-missing"};
      const entries=state.ok?state.doc.entries:[];
      if(entries.some(item=>item.relativePath===path))return{status:"cleanup-blocked",reason:"entry-already-registered"};
      const record={schemaVersion:VERSION,deviceKeyId:identity.keyId,entryId:String(entry.entryId),relativePath:path,ownership:"vela-created",size:Number(entry.size),sha256:String(entry.sha256).toLowerCase(),createdAt:String(entry.createdAt),sourceType:String(entry.sourceType),sourceId:String(entry.sourceId),lastPlayedAt:entry.lastPlayedAt||null,writeComplete:entry.writeComplete===true,state:"active"};
      if(!record.entryId||!Number.isSafeInteger(record.size)||record.size<0||!/^[a-f0-9]{64}$/.test(record.sha256)||!record.writeComplete)return{status:"cleanup-blocked",reason:"entry-not-verified"};
      return commit([...entries,record]);
    },
    async preview({inspectFile,quotaBytes=0,requiredFreeBytes=0}={}){
      const state=await readVerified();if(!state.ok)return{status:"cleanup-blocked",reason:state.reason,items:[]};
      if(typeof inspectFile!=="function")return{status:"cleanup-blocked",reason:"file-inspector-unavailable",items:[]};
      const candidates=[];
      for(const entry of state.doc.entries){
        if(entry.deviceKeyId!==state.doc.deviceKeyId||entry.state!=="active"||entry.ownership!=="vela-created"||entry.writeComplete!==true)continue;
        try{const actual=await inspectFile(entry.relativePath);if(!actual||actual.isSymlink||actual.size!==entry.size||String(actual.sha256).toLowerCase()!==entry.sha256)return{status:"cleanup-blocked",reason:"file-integrity-mismatch",items:[]};candidates.push({entryId:entry.entryId,relativePath:entry.relativePath,size:entry.size,sourceType:entry.sourceType,createdAt:entry.createdAt,lastPlayedAt:entry.lastPlayedAt})}
        catch{return{status:"cleanup-blocked",reason:"file-inspection-failed",items:[]}}
      }
      candidates.sort((a,b)=>Date.parse(a.lastPlayedAt||a.createdAt)-Date.parse(b.lastPlayedAt||b.createdAt));
      return{status:"preview-only",items:candidates,quotaBytes,requiredFreeBytes};
    },
    async confirmDelete({entryIds,inspectFile,deleteFile,confirmToken}={}){
      if(confirmToken!=="USER-CONFIRMED-DELETE"||!Array.isArray(entryIds)||!entryIds.length||typeof deleteFile!=="function")return{status:"cleanup-blocked",reason:"explicit-confirmation-required",deleted:[]};
      const state=await readVerified();if(!state.ok)return{status:"cleanup-blocked",reason:state.reason,deleted:[]};
      const selected=state.doc.entries.filter(entry=>entryIds.includes(entry.entryId));
      if(selected.length!==new Set(entryIds).size||selected.some(entry=>entry.deviceKeyId!==state.doc.deviceKeyId||entry.state!=="active"||entry.ownership!=="vela-created"||entry.writeComplete!==true))return{status:"cleanup-blocked",reason:"manifest-ownership-mismatch",deleted:[]};
      if(typeof inspectFile!=="function")return{status:"cleanup-blocked",reason:"file-inspector-unavailable",deleted:[]};
      for(const entry of selected){try{const actual=await inspectFile(entry.relativePath);if(!actual||actual.isSymlink||actual.size!==entry.size||String(actual.sha256).toLowerCase()!==entry.sha256)return{status:"cleanup-blocked",reason:"file-integrity-mismatch",deleted:[]}}catch{return{status:"cleanup-blocked",reason:"file-inspection-failed",deleted:[]}}}
      const pending=state.doc.entries.map(entry=>selected.some(item=>item.entryId===entry.entryId)?{...entry,state:"pending-delete"}:entry),saved=await commit(pending);
      if(saved.status!=="saved")return{status:"cleanup-blocked",reason:saved.reason||"manifest-commit-failed",deleted:[]};
      const latest=await readVerified();if(!latest.ok)return{status:"cleanup-blocked",reason:latest.reason,deleted:[]};
      const deleted=[];
      for(const entry of selected){const actual=await inspectFile(entry.relativePath);if(!actual||actual.isSymlink||actual.size!==entry.size||String(actual.sha256).toLowerCase()!==entry.sha256)return{status:"cleanup-blocked",reason:"file-integrity-mismatch",deleted};await deleteFile(entry.relativePath);deleted.push(entry.entryId)}
      const final=await commit(latest.doc.entries.filter(entry=>!deleted.includes(entry.entryId)));
      return final.status==="saved"?{status:"deleted",deleted}:{status:"cleanup-blocked",reason:"manifest-finalize-failed",deleted};
    }
  };
}
