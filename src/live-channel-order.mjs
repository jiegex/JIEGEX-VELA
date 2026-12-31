const GROUP_ORDER=['央视频道','卫视频道','国际频道','体育频道','赛事']
const SATELLITE_PRIORITY=['北京卫视','东方卫视','湖南卫视','浙江卫视','河南卫视']
const INTERNATIONAL_PRIORITY=['凤凰资讯','凤凰中文']
const EVENT_PRIORITY=[/足球|英超|西甲|意甲|德甲|法甲|欧冠|亚冠|世界杯|欧洲杯|FIFA\\+|Serie\\s+A/i,/篮球|NBA|CBA/i]
const stable=(a,b)=>String(a.name||'').localeCompare(String(b.name||''),'zh-CN',{numeric:true,sensitivity:'base'})
const comparisonName=value=>String(value||'').replace(/[（(][^）)]*[）)]/g,'').replace(/\s*(?:高清|超清|FHD|HD|4K|备用)+$/i,'').trim()

export function cleanLiveDisplayName(rawName, category) {
  const original=String(rawName??'')
  if(category==='international'){
    const compact=original.replace(/\s+/g,'')
    if(/^翡翠台(?:北美版|[（(]北美版[）)])(?:高清|超清|FHD|HD|4K|备用)*$/i.test(compact))return '翡翠台北美版'
    const name=original.replace(/[（(][^）)]*[）)]/g,'')
      .replace(/\s+/g,'')
      .replace(/(?:高清|超清|FHD|HD|4K|备用)+$/i,'')
      .replace(/卫视台$/,'卫视')
      .trim()
    const phoenixAliases={'凤凰卫视资讯台':'凤凰资讯','凤凰资讯台':'凤凰资讯','凤凰卫视中文台':'凤凰中文','凤凰中文台':'凤凰中文'}
    if(phoenixAliases[name]) return phoenixAliases[name]
    return name
  }
  return original
}
export function classifyLiveM3uDiscard({groupTitle='',url=''}={}) {
  if(String(groupTitle).includes('更新时间')) return 'updated_group'
  const value=String(url)
  if(/[?&/]mac=/i.test(value)||/(?:^|\/)vip(?:\/|$)/i.test(value)) return 'private_path'
  try { const parsed=new URL(value); if(/(?:^|\/)[^/]*\.php(?:\/|$)/i.test(parsed.pathname)) return 'dynamic_php'; if(/(?:^|[?&])(?:url|target|redirect|next|dest)=/i.test(parsed.search)) return 'dynamic_redirect' } catch {}
  return null
}
function priority(name,rows){const value=comparisonName(name);return rows.findIndex(item=>value===item||value.startsWith(item+'(')||value.startsWith(item+'（'))}
export function compareLiveChannels(a,b,group=''){
 const left=String(a?.name||''),right=String(b?.name||'')
 if(group==='卫视频道'){
  const x=priority(left,SATELLITE_PRIORITY),y=priority(right,SATELLITE_PRIORITY)
  if(x!==y)return(x<0?999:x)-(y<0?999:y)
  if(x<0&&y<0)return 0
 }
 if(group==='国际频道'){
  const x=priority(left,INTERNATIONAL_PRIORITY),y=priority(right,INTERNATIONAL_PRIORITY)
  if(x!==y)return(x<0?999:x)-(y<0?999:y)
  if(x<0&&y<0)return 0
 }
 if(group==='赛事')return 0
 const cctv=name=>{const m=comparisonName(name).match(/^CCTV[-_ ]?(\d{1,2})(\+)?$/i);return m?{n:Number(m[1]),plus:!!m[2]}:null}
 const x=cctv(left),y=cctv(right)
 if(x&&y)return x.n-y.n||Number(x.plus)-Number(y.plus)
 if(x)return-1
 if(y)return 1
 if(/^CGTN/i.test(left)!==/^CGTN/i.test(right))return /^CGTN/i.test(left)?-1:1
 return stable(a,b)
}
export function sortLiveChannels(channels=[],group=''){
 const rows=[...channels]
 if(group!=='赛事')return rows.sort((a,b)=>compareLiveChannels(a,b,group))
 // Pin the first real football and basketball channels; keep the remaining
 // playlist order as the upstream popularity/frequency signal.
 const takeFirst=pattern=>{
  const index=rows.findIndex(row=>pattern.test(String(row?.name||'')))
  return index<0?null:rows.splice(index,1)[0]
 }
 const football=takeFirst(EVENT_PRIORITY[0])
 const basketball=takeFirst(EVENT_PRIORITY[1])
 return [football,basketball,...rows].filter(Boolean)
}
export function liveGroupOrder(){return [...GROUP_ORDER]}
