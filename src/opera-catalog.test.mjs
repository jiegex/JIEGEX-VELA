import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import Ajv from 'ajv'
import { createHash } from 'node:crypto'
import { validateOperaCatalog, isOperaPlayable } from './opera-catalog-contract.mjs'

const here=dirname(fileURLToPath(import.meta.url))
const root=resolve(here,'..')
const canonicalPath=resolve(root,'sources/opera-catalog.json')
const mirrorPath=resolve(root,'public/sources/opera-catalog.json')
const schemaPath=resolve(root,'sources/opera-catalog.schema.json')
const canonicalBytes=await readFile(canonicalPath)
const catalog=JSON.parse(canonicalBytes.toString('utf8'))
const clone=value=>JSON.parse(JSON.stringify(value))
function gitBlobSha(bytes){
 const text=bytes.toString('utf8').split(String.fromCharCode(13,10)).join(String.fromCharCode(10))
 const data=Buffer.from(text,'utf8')
 const header=Buffer.from('blob '+data.length+String.fromCharCode(0))
 return createHash('sha1').update(header).update(data).digest('hex')
}
const validEnvironment={platform:'Android TV',playerEngine:'Media3',deviceModel:'VELA QA device',osVersion:'Android 15',region:'GLOBAL',network:'controlled acceptance network',testEnvironment:'real-device acceptance'}
const passedStage=(durationMs=null)=>({status:'passed',checkedAt:'2026-12-30T00:00:00.000Z',environment:{...validEnvironment},durationMs})
function validEntry(){
 const entry=clone(catalog.items[0])
 entry.provider='rights-cleared-provider'
 entry.sourceUrl='https://media.example.org/opera/episode-01.m3u8'
 entry.rightsEvidence={status:'verified',rightsHolder:'Verified rights holder',licenseType:'public distribution license',evidenceRef:'https://rights.example.org/evidence/opera-001',territories:['GLOBAL'],validFrom:'2026-01-01T00:00:00.000Z',validUntil:'2099-12-31T23:59:59.000Z',distributionScope:['vela-public-catalog'],playbackScope:['vela-player'],checkedAt:'2026-12-30T00:00:00.000Z'}
 entry.validation={catalog:passedStage(),detail:passedStage(),direct:passedStage(),firstFrame:passedStage(),sustainedPlayback:passedStage(180000)}
 entry.expiresAt='2099-12-31T23:59:59.000Z'
 return entry
}
function catalogWith(entry){const copy=clone(catalog);copy.items[0]=entry;return copy}

test('canonical catalog and public mirror are byte-identical with identical Git Blob SHA',async()=>{
 const mirrorBytes=await readFile(mirrorPath)
 assert.deepEqual(mirrorBytes,canonicalBytes)
 const mirrorSha=await gitBlobSha(mirrorBytes),canonicalSha=await gitBlobSha(canonicalBytes)
 assert.equal(mirrorSha,canonicalSha)
 assert.equal(canonicalSha,'8d8291ac70fdba3c7a5cc33bfb963aa960a313b1','Git Blob SHA must match the canonical Git object')
})
test('canonical catalog conforms to the strict JSON Schema and semantic contract',async()=>{
 const schema=JSON.parse(await readFile(schemaPath,'utf8'))
 const ajv=new Ajv({allErrors:true,strict:true})
 const valid=ajv.compile(schema)
 assert.equal(valid(catalog),true,JSON.stringify(valid.errors))
 assert.deepEqual(validateOperaCatalog(catalog),[])
 assert.deepEqual(catalog.items.map(item=>item.genre),['秦腔','蒲剧'])
})
test('a complete, current rights and playback record can pass the gate',()=>{
 const entry=validEntry()
 assert.deepEqual(validateOperaCatalog(catalogWith(entry)),[])
 assert.equal(isOperaPlayable(entry,Date.parse('2026-12-30T12:00:00.000Z')),true)
})
test('type=3 and executable archive or remote script URLs are rejected',()=>{
 for(const mutation of [
  entry=>{entry.type=3},
  entry=>{entry.sourceUrl='https://media.example.org/package.jar'},
  entry=>{entry.sourceUrl='https://media.example.org/player.js'},
  entry=>{entry.sourceUrl='https://media.example.org/player.js?x=1'}
 ]){
  const entry=validEntry();mutation(entry)
  assert.ok(validateOperaCatalog(catalogWith(entry)).length>0)
 }
})
test('javascript, file, data and credential-bearing URLs are rejected',()=>{
 for(const url of ['javascript:alert(1)','file:///etc/passwd','data:text/html,hello','https://user:pass@media.example.org/a.m3u8','https://192.168.1.8/a.m3u8','http://media.example.org/a.m3u8']){
  const entry=validEntry();entry.sourceUrl=url
  assert.ok(validateOperaCatalog(catalogWith(entry)).length>0,url)
 }
})
test('unknown schema fields and executable fields are rejected',()=>{
 for(const key of ['unknownField','script','command','execution','payload','iframe']){
  const entry=validEntry();entry[key]=key==='type'?3:'not-allowed'
  assert.ok(validateOperaCatalog(catalogWith(entry)).length>0,key)
 }
})
test('private NAS, token, cookie and credential fields are rejected at every level',()=>{
 const mutations=[
  entry=>{entry.privateNasUrl='http://192.168.1.2/dav'},
  entry=>{entry.validation.catalog.environment.cookie='session=secret'},
  entry=>{entry.rightsEvidence.accessToken='secret'},
  entry=>{entry.validation.direct.environment.userAgent='private'}
 ]
 for(const mutation of mutations){const entry=validEntry();mutation(entry);assert.ok(validateOperaCatalog(catalogWith(entry)).length>0)}
})
test('missing rights evidence or mismatched rights scope never grants playback',()=>{
 const mutations=[
  rights=>{rights.status='missing'},
  rights=>{rights.rightsHolder=null},
  rights=>{rights.territories=['CN']},
  rights=>{rights.distributionScope=['internal-only']},
  rights=>{rights.playbackScope=['third-party-player']},
  rights=>{rights.evidenceRef=null}
 ]
 for(const mutation of mutations){const entry=validEntry();mutation(entry.rightsEvidence);assert.equal(isOperaPlayable(entry,Date.parse('2026-12-30T12:00:00.000Z')),false)}
})
test('expired resources, failed first frames and playback shorter than 180 seconds never pass',()=>{
 const now=Date.parse('2026-12-30T12:00:00.000Z')
 const expired=validEntry();expired.expiresAt='2026-12-29T00:00:00.000Z'
 assert.equal(isOperaPlayable(expired,now),false)
 const short=validEntry();short.validation.sustainedPlayback.durationMs=179999
 assert.equal(isOperaPlayable(short,now),false)
 const failed=validEntry();failed.validation.firstFrame.status='failed'
 assert.equal(isOperaPlayable(failed,now),false)
 const wrongEnv=validEntry();wrongEnv.validation.sustainedPlayback.environment.playerEngine=null
 assert.equal(isOperaPlayable(wrongEnv,now),false)
})
