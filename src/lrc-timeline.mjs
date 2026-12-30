export function parseLrc(input=''){
 const rows=[]
 for(const raw of String(input).replace(/\r/g,'').split('\n')){
  const stamps=[...raw.matchAll(/\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g)]
  const lyric=raw.replace(/\[\d{1,2}:\d{2}(?:\.\d{1,3})?\]/g,'').trim()
  for(const m of stamps){const fraction=(m[3]||'').padEnd(2,'0').slice(0,3);const seconds=Number(m[1])*60+Number(m[2])+Number('0.'+fraction);rows.push({time:seconds,text:lyric})}
 }
 return rows.sort((a,b)=>a.time-b.time)
}
export function activeLrcIndex(rows,time){
 let low=0,high=rows.length-1,found=-1
 while(low<=high){const mid=(low+high)>>1;if(rows[mid].time<=time){found=mid;low=mid+1}else high=mid-1}
 return found
}
