const basketballPattern=/NBA|CBA|WNBA|篮球|basketball/i
const footballPattern=/足球|英超|西甲|意甲|德甲|法甲|欧冠|亚冠|世界杯|欧洲杯|中超|足协杯|soccer|football/i
const sportsNamePattern=/^CCTV[-_ ]?(?:5\+?|16)$/i
export const sportsGroups=[['足球','⚽ 足球'],['篮球','🏀 篮球'],['其他赛事','🏅 其他赛事']]
export function isSportsChannel(channel){
 const name=String(channel?.name||'').trim(),group=String(channel?.originalGroup||channel?.group||'')
 return /体育|赛事/.test(group)||sportsNamePattern.test(name)||basketballPattern.test(name)||footballPattern.test(name)||/广东体育|五星体育|纬来体育|东森体育|ELTA体育|Now Sports|劲爆体育|ESPN|Sky Sports|beIN Sports|DAZN|Migu Sports/i.test(name)
}
export function sportsCategory(channel){
 const text=String(channel?.name||'')+' '+String(channel?.originalGroup||channel?.group||'')
 if(basketballPattern.test(text))return '篮球'
 if(footballPattern.test(text))return '足球'
 return '其他赛事'
}
