const ROOT_KEYS=['schemaVersion','catalog','updatedAt','status','policy','categories','songs']
const POLICY_KEYS=['rightsRequired','onlyAuthorizedSources','note']
const SONG_KEYS=['id','title','category','artist','accompanimentUrl','coverUrl','lrcUrl','rights']
const RIGHTS_KEYS=['status','rightsHolder','licenseType','evidenceRef']
const own=(v,k)=>Object.prototype.hasOwnProperty.call(v,k)
const forbiddenText=/(?:\.jar(?:$|[?#])|\.(?:m?js|cjs)(?:$|[?#])|javascript:|data:|vbscript:|file:|content:|intent:)/i
function safeAssetUrl(value){
 if(value===null)return true
 if(typeof value!=='string'||!value.trim()||forbiddenText.test(value))return false
 try{const u=new URL(value, 'https://vela.invalid/');return ['https:'].includes(u.protocol)&&!u.username&&!u.password}catch{return false}
}
export function validateKtvCatalog(catalog){
 const errors=[]
 if(!catalog||typeof catalog!=='object'||Array.isArray(catalog)){return ['catalog must be an object']}
 for(const k of Object.keys(catalog))if(!ROOT_KEYS.includes(k))errors.push('catalog contains unknown field: '+k)
 for(const k of ROOT_KEYS)if(!own(catalog,k))errors.push('catalog is missing field: '+k)
 if(catalog.schemaVersion!==1)errors.push('schemaVersion must equal 1')
 if(catalog.catalog!=='VELA-KTV')errors.push('catalog identifier must be VELA-KTV')
 if(!catalog.policy||catalog.policy.rightsRequired!==true||catalog.policy.onlyAuthorizedSources!==true)errors.push('policy must require rights and authorized sources')
 else for(const k of Object.keys(catalog.policy))if(!POLICY_KEYS.includes(k))errors.push('policy contains unknown field: '+k)
 if(!Array.isArray(catalog.categories)||catalog.categories.length!==10)errors.push('categories must retain the ten approved categories')
 if(!Array.isArray(catalog.songs))errors.push('songs must be an array')
 const ids=new Set()
 for(const [i,s] of (Array.isArray(catalog.songs)?catalog.songs:[]).entries()){
  const p='songs['+i+']'
  if(!s||typeof s!=='object'||Array.isArray(s)){errors.push(p+' must be an object');continue}
  for(const k of Object.keys(s))if(!SONG_KEYS.includes(k))errors.push(p+' contains unknown field: '+k)
  for(const k of SONG_KEYS)if(!own(s,k))errors.push(p+' is missing field: '+k)
  if(typeof s.id!=='string'||!s.id.trim()||ids.has(s.id))errors.push(p+'.id must be unique');ids.add(s.id)
  if(typeof s.title!=='string'||!s.title.trim())errors.push(p+'.title is required')
  if(!Array.isArray(catalog.categories)||!catalog.categories.some(c=>c?.id===s.category))errors.push(p+'.category is unknown')
  for(const k of ['accompanimentUrl','coverUrl','lrcUrl'])if(!safeAssetUrl(s[k])||(k==='accompanimentUrl'&&s[k]===null))errors.push(p+'.'+k+' must be a playable HTTPS URL or optional null')
  if(s.rights&&typeof s.rights==='object'&&!Array.isArray(s.rights)){
   for(const k of Object.keys(s.rights))if(!RIGHTS_KEYS.includes(k))errors.push(p+'.rights contains unknown field: '+k)
   if(s.rights.status!=='authorized'||!s.rights.rightsHolder||!s.rights.licenseType||!s.rights.evidenceRef)errors.push(p+'.rights must contain verified authorization evidence')
  }else errors.push(p+'.rights authorization marker is required')
  if(s.type===3)errors.push(p+' type=3 executable entries are forbidden')
  if(JSON.stringify(s).match(forbiddenText))errors.push(p+' contains a forbidden executable or dangerous URL')
 }
 return errors
}
export function isKtvSongPlayable(song){
 return !!song&&typeof song.accompanimentUrl==='string'&&safeAssetUrl(song.accompanimentUrl)&&song.rights?.status==='authorized'&&!!song.rights?.rightsHolder&&!!song.rights?.licenseType&&!!song.rights?.evidenceRef
}
