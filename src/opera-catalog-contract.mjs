const ROOT_KEYS=['schemaVersion','updatedAt','items']
const ENTRY_KEYS=['id','genre','title','provider','sourceUrl','rightsEvidence','validation','expiresAt']
const RIGHTS_KEYS=['status','rightsHolder','licenseType','evidenceRef','territories','validFrom','validUntil','distributionScope','playbackScope','checkedAt']
const VALIDATION_KEYS=['catalog','detail','direct','firstFrame','sustainedPlayback']
const STAGE_KEYS=['status','checkedAt','environment','durationMs']
const ENV_KEYS=['platform','playerEngine','deviceModel','osVersion','region','network','testEnvironment']
const PRIVATE_KEYS=new Set(['type','script','scripturl','exec','command','headers','authorization','cookie','token','password','credential','private','privatenas','nasurl','webdavurl','useragent','referer','iframe','html','javascript','payload','code'])
const STATUSES=new Set(['not_tested','in_progress','passed','failed','blocked'])
const GENRES=new Set(['秦腔','蒲剧','京剧','豫剧','越剧','黄梅戏'])
const own=(value,key)=>Object.prototype.hasOwnProperty.call(value,key)
function exactKeys(value,keys,path,errors){
 if(!value||typeof value!=='object'||Array.isArray(value)){errors.push(path+' must be an object');return}
 for(const key of Object.keys(value))if(!keys.includes(key))errors.push(path+' contains unknown field: '+key)
 for(const key of keys)if(!own(value,key))errors.push(path+' is missing field: '+key)
}
function isIsoDate(value){return typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T/.test(value)&&Number.isFinite(Date.parse(value))}
function safeHttpsUrl(value){
 try{
  const url=new URL(value)
  if(url.protocol!=='https:'||url.username||url.password)return false
  const host=url.hostname.toLowerCase()
  if(host==='localhost'||host.endsWith('.localhost')||host.endsWith('.local'))return false
  if(/^127\./.test(host)||/^10\./.test(host)||/^192\.168\./.test(host)||/^169\.254\./.test(host)||/^172\.(1[6-9]|2\d|3[01])\./.test(host)||host==='::1'||host.startsWith('fc')||host.startsWith('fd'))return false
  if(/\.(?:jar|js)(?:$|[?#])/i.test(url.pathname+url.search))return false
  for(const key of url.searchParams.keys())if(/token|key|auth|cookie|password|secret|credential/i.test(key))return false
  return true
 }catch{return false}
}
function scanPrivateKeys(value,path,errors){
 if(!value||typeof value!=='object')return
 for(const [key,child] of Object.entries(value)){
  if(PRIVATE_KEYS.has(key.toLowerCase()))errors.push(path+'.'+key+' is forbidden')
  scanPrivateKeys(child,path+'.'+key,errors)
 }
}
function validateStage(stage,path,errors){
 exactKeys(stage,STAGE_KEYS,path,errors)
 if(!stage||typeof stage!=='object'||Array.isArray(stage))return
 if(!STATUSES.has(stage.status))errors.push(path+'.status is invalid')
 if(stage.checkedAt!==null&&!isIsoDate(stage.checkedAt))errors.push(path+'.checkedAt must be ISO date-time or null')
 if(!Number.isInteger(stage.durationMs)&&stage.durationMs!==null)errors.push(path+'.durationMs must be an integer or null')
 exactKeys(stage.environment,ENV_KEYS,path+'.environment',errors)
 if(stage.environment&&typeof stage.environment==='object'&&!Array.isArray(stage.environment)){
  for(const key of ENV_KEYS)if(stage.environment[key]!==null&&typeof stage.environment[key]!=='string')errors.push(path+'.environment.'+key+' must be string or null')
 }
}
export function validateOperaCatalog(catalog){
 const errors=[]
 exactKeys(catalog,ROOT_KEYS,'catalog',errors)
 if(!catalog||typeof catalog!=='object'||Array.isArray(catalog))return errors
 if(catalog.schemaVersion!==1)errors.push('catalog.schemaVersion must equal 1')
 if(catalog.updatedAt!==null&&!isIsoDate(catalog.updatedAt))errors.push('catalog.updatedAt must be ISO date-time or null')
 if(!Array.isArray(catalog.items)||catalog.items.length<2)errors.push('catalog.items must contain at least two entries')
 scanPrivateKeys(catalog,'catalog',errors)
 for(const [index,entry] of (Array.isArray(catalog.items)?catalog.items:[]).entries()){
  const path='catalog.items['+index+']'
  exactKeys(entry,ENTRY_KEYS,path,errors)
  if(!entry||typeof entry!=='object'||Array.isArray(entry))continue
  if(typeof entry.id!=='string'||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(entry.id))errors.push(path+'.id is not a stable slug')
  if(!GENRES.has(entry.genre))errors.push(path+'.genre is unsupported')
  if(typeof entry.title!=='string'||!entry.title.trim())errors.push(path+'.title is required')
  if(entry.provider!==null&&typeof entry.provider!=='string')errors.push(path+'.provider must be string or null')
  if(entry.sourceUrl!==null&&(typeof entry.sourceUrl!=='string'||!safeHttpsUrl(entry.sourceUrl)))errors.push(path+'.sourceUrl must be a safe public HTTPS URL or null')
  if(entry.expiresAt!==null&&!isIsoDate(entry.expiresAt))errors.push(path+'.expiresAt must be ISO date-time or null')
  exactKeys(entry.rightsEvidence,RIGHTS_KEYS,path+'.rightsEvidence',errors)
  const rights=entry.rightsEvidence
  if(rights&&typeof rights==='object'&&!Array.isArray(rights)){
   if(!['missing','pending','verified','rejected'].includes(rights.status))errors.push(path+'.rightsEvidence.status is invalid')
   for(const key of ['rightsHolder','licenseType','evidenceRef','validFrom','validUntil','checkedAt'])if(rights[key]!==null&&typeof rights[key]!=='string')errors.push(path+'.rightsEvidence.'+key+' must be string or null')
   for(const key of ['territories','distributionScope','playbackScope'])if(!Array.isArray(rights[key])||rights[key].some(value=>typeof value!=='string'))errors.push(path+'.rightsEvidence.'+key+' must be a string array')
   if(rights.evidenceRef&&/^https?:/i.test(rights.evidenceRef)&&!safeHttpsUrl(rights.evidenceRef))errors.push(path+'.rightsEvidence.evidenceRef is unsafe')
   for(const key of ['validFrom','validUntil','checkedAt'])if(rights[key]!==null&&!isIsoDate(rights[key]))errors.push(path+'.rightsEvidence.'+key+' must be ISO date-time or null')
  }
  exactKeys(entry.validation,VALIDATION_KEYS,path+'.validation',errors)
  if(entry.validation&&typeof entry.validation==='object'&&!Array.isArray(entry.validation))for(const key of VALIDATION_KEYS)validateStage(entry.validation[key],path+'.validation.'+key,errors)
 }
 return errors
}
function envComplete(stage){
 const env=stage?.environment
 return !!stage&&stage.status==='passed'&&isIsoDate(stage.checkedAt)&&!!env&&ENV_KEYS.every(key=>typeof env[key]==='string'&&env[key].trim())
}
export function getOperaStageStatus(entry,key){
 const validation=entry?.validation
 if(!validation)return 'not_tested'
 if(key!=='playback')return validation[key]?.status||'not_tested'
 const first=validation.firstFrame,sustained=validation.sustainedPlayback
 if(first?.status==='passed'&&sustained?.status==='passed'&&Number(sustained.durationMs)>=180000)return 'passed'
 if([first?.status,sustained?.status].some(status=>status==='failed'||status==='blocked'))return 'failed'
 if([first?.status,sustained?.status].some(status=>status==='in_progress'))return 'in_progress'
 return 'not_tested'
}
export function isOperaPlayable(entry,now=Date.now()){
 const time=now instanceof Date?now.getTime():Number(now)
 const rights=entry?.rightsEvidence,validation=entry?.validation
 if(!Number.isFinite(time)||!rights||!validation)return false
 if(rights.status!=='verified'||!rights.rightsHolder?.trim()||!rights.licenseType?.trim()||!rights.evidenceRef?.trim()||!isIsoDate(rights.checkedAt))return false
 if(!Array.isArray(rights.territories)||!rights.territories.includes('GLOBAL'))return false
 if(!Array.isArray(rights.distributionScope)||!rights.distributionScope.includes('vela-public-catalog'))return false
 if(!Array.isArray(rights.playbackScope)||!rights.playbackScope.includes('vela-player'))return false
 if(!isIsoDate(rights.validFrom)||!isIsoDate(rights.validUntil)||Date.parse(rights.validFrom)>time||Date.parse(rights.validUntil)<time)return false
 if(!isIsoDate(entry.expiresAt)||Date.parse(entry.expiresAt)<=time||Date.parse(entry.expiresAt)>Date.parse(rights.validUntil))return false
 if(!safeHttpsUrl(entry.sourceUrl||''))return false
 for(const key of ['catalog','detail','direct','firstFrame','sustainedPlayback'])if(!envComplete(validation[key]))return false
 if(Number(validation.sustainedPlayback.durationMs)<180000)return false
 return true
}
