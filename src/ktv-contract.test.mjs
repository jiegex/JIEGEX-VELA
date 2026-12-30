import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {validateKtvCatalog} from './ktv-contract.mjs'
const source=JSON.parse(await readFile(new URL('../sources/ktv.json',import.meta.url),'utf8'))
test('KTV catalog preserves ten categories, rights policy and empty honest library',()=>{
 assert.equal(validateKtvCatalog(source).length,0)
 assert.equal(source.categories.length,10)
 assert.deepEqual(source.songs,[])
 assert.equal(source.policy.rightsRequired,true)
 assert.equal(source.policy.onlyAuthorizedSources,true)
})
test('KTV public mirror is byte-identical and normalized Git Blob SHA matches',async()=>{
 const {createHash}=await import('node:crypto')
 const a=await readFile(new URL('../sources/ktv.json',import.meta.url))
 const b=await readFile(new URL('../public/sources/ktv.json',import.meta.url))
 const sha=x=>{const n=Buffer.from(x.toString('utf8').replace(/\r\n/g,'\n'));return createHash('sha1').update(Buffer.concat([Buffer.from('blob '+n.length+'\0'),n])).digest('hex')}
 assert.deepEqual(a,b);assert.equal(sha(a),sha(b))
})
for(const [name,mutate] of [
 ['rejects .jar',s=>{s.songs=[{id:'x',title:'x',category:'mandarin',artist:null,accompanimentUrl:'https://cdn.example/a.jar',coverUrl:null,lrcUrl:null,rights:{status:'authorized',rightsHolder:'x',licenseType:'x',evidenceRef:'x'}}]}],
 ['rejects type=3',s=>{s.songs=[{id:'x',title:'x',category:'mandarin',artist:null,accompanimentUrl:'https://cdn.example/a.m3u8',coverUrl:null,lrcUrl:null,rights:{status:'authorized',rightsHolder:'x',licenseType:'x',evidenceRef:'x'},type:3}]}],
 ['rejects remote JS',s=>{s.songs=[{id:'x',title:'x',category:'mandarin',artist:null,accompanimentUrl:'https://cdn.example/a.js',coverUrl:null,lrcUrl:null,rights:{status:'authorized',rightsHolder:'x',licenseType:'x',evidenceRef:'x'}}]}],
 ['rejects dangerous protocols',s=>{s.songs=[{id:'x',title:'x',category:'mandarin',artist:null,accompanimentUrl:'javascript:alert(1)',coverUrl:null,lrcUrl:null,rights:{status:'authorized',rightsHolder:'x',licenseType:'x',evidenceRef:'x'}}]}],
 ['rejects missing rights',s=>{s.songs=[{id:'x',title:'x',category:'mandarin',artist:null,accompanimentUrl:'https://cdn.example/a.m3u8',coverUrl:null,lrcUrl:null,rights:null}]}]
]){
 test(name,()=>{const s=structuredClone(source);mutate(s);assert.ok(validateKtvCatalog(s).length>0)})
}
