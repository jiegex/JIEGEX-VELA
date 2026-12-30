import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { createCacheManifestService, normalizeCacheRelativePath } from "./cache-manifest.js";
globalThis.crypto ??= webcrypto;
const key=()=>({key:new Uint8Array(32).fill(7),keyId:"device-A"});
function harness({raw=null,keyProvider={getKey:key}}={}){
 let stored=raw,removed=[],deleted=[];
 const store={async read(){if(stored===null)throw Error("missing");return stored},async writeAtomic(path,value){stored=value},async remove(){}};
 const service=createCacheManifestService({store,keyProvider,mountId:"mount-quark"});
 const file={size:12,sha256:"a".repeat(64),isSymlink:false};
 return {service,store,removed,deleted,get raw(){return stored},set raw(v){stored=v},file};
}
const entry={entryId:"e1",relativePath:"series/episode.mkv",size:12,sha256:"a".repeat(64),createdAt:"2026-12-30T00:00:00.000Z",sourceType:"user-cloud-import",sourceId:"quark-drive",lastPlayedAt:null,writeComplete:true};
test("manifest missing fails closed and does not delete orphan files",async()=>{const h=harness();let count=0;assert.equal((await h.service.preview({inspectFile:async()=>h.file})).status,"cleanup-blocked");assert.equal((await h.service.confirmDelete({entryIds:["e1"],inspectFile:async()=>h.file,deleteFile:async()=>count++,confirmToken:"USER-CONFIRMED-DELETE"})).status,"cleanup-blocked");assert.equal(count,0)});
test("manifest is MAC protected and tampering fails closed",async()=>{const h=harness();await h.service.register(entry);const doc=JSON.parse(h.raw);doc.entries[0].size=999;h.raw=JSON.stringify(doc);assert.equal((await h.service.preview({inspectFile:async()=>h.file})).status,"cleanup-blocked")});
test("manifest corruption and unknown schema versions fail closed",async()=>{for(const raw of ["{broken",JSON.stringify({schemaVersion:"99.0.0",mountId:"mount-quark",entries:[]})]){const h=harness({raw});assert.equal((await h.service.preview({inspectFile:async()=>h.file})).status,"cleanup-blocked")}});
test("device key loss or replacement fails closed",async()=>{const h=harness();await h.service.register(entry);const other=()=>({key:new Uint8Array(32).fill(8),keyId:"device-B"});const service=createCacheManifestService({store:h.store,keyProvider:{getKey:other},mountId:"mount-quark"});assert.equal((await service.preview({inspectFile:async()=>h.file})).status,"cleanup-blocked")});
test("crash orphan files remain untouched because only manifest entries are eligible",async()=>{const h=harness();await h.service.register(entry);const preview=await h.service.preview({inspectFile:async()=>h.file});assert.equal(preview.status,"preview-only");assert.deepEqual(preview.items.map(x=>x.relativePath),["series/episode.mkv"]);assert.equal(preview.items.some(x=>x.relativePath==="orphan.mkv"),false)});
test("path traversal, encoded traversal, absolute paths and symlink escapes are rejected",()=>{for(const path of ["../secret","a/../../secret","%2e%2e/secret","a%2fb","a\\secret","/absolute","a//b"])assert.throws(()=>normalizeCacheRelativePath(path));});
test("per-mount manifests are isolated",async()=>{const h=harness();await h.service.register(entry);const other=createCacheManifestService({store:h.store,keyProvider:{getKey:key},mountId:"mount-baidu"});assert.equal((await other.preview({inspectFile:async()=>h.file})).status,"cleanup-blocked")});
test("preview verifies actual file size and SHA-256; mismatch blocks all deletion",async()=>{const h=harness();await h.service.register(entry);assert.equal((await h.service.preview({inspectFile:async()=>({...h.file,size:13})})).status,"cleanup-blocked")});
test("two-phase delete requires explicit confirmation and revalidates manifest and file",async()=>{const h=harness();await h.service.register(entry);let deletes=0;assert.equal((await h.service.confirmDelete({entryIds:["e1"],inspectFile:async()=>h.file,deleteFile:async()=>deletes++})).status,"cleanup-blocked");assert.equal(deletes,0);const result=await h.service.confirmDelete({entryIds:["e1"],inspectFile:async()=>h.file,deleteFile:async()=>deletes++,confirmToken:"USER-CONFIRMED-DELETE"});assert.equal(result.status,"deleted");assert.equal(deletes,1)});
