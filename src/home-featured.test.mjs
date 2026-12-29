import test from 'node:test'
import assert from 'node:assert/strict'
import { classifyHomeCategory, dedupeHomeFeatured, loadHomeFeatured, selectHomeFeatured } from './home-featured.js'

test('home categories use only the four approved public categories',()=>{
  assert.equal(classifyHomeCategory('电影'),'电影')
  assert.equal(classifyHomeCategory('最新电视剧'),'电视剧')
  assert.equal(classifyHomeCategory('综艺'),'综艺')
  assert.equal(classifyHomeCategory('动漫'),'动漫')
  for(const name of ['伦理','伦理片','福利','限制级','成人电影','成人综艺','其他'])assert.equal(classifyHomeCategory(name),'')
})

test('home featured dedupe keeps same-title releases from different years',()=>{
  const rows=dedupeHomeFeatured([
    {id:'a1',vodId:'1',title:'同名作品',year:'2022',kind:'电影',group:'电影',popularity:10,poster:'https://img.example/a.jpg'},
    {id:'a2',vodId:'2',title:'同名作品',year:'2024',kind:'电影',group:'电影',popularity:8,poster:'https://img.example/b.jpg'},
    {id:'a3',vodId:'3',title:'同名作品',year:'2022',kind:'电影',group:'电影',popularity:20,poster:'https://img.example/c.jpg'},
    {id:'bad',vodId:'4',title:'不应出现',year:'2024',kind:'电影',group:'伦理',poster:'https://img.example/d.jpg'}
  ])
  assert.equal(rows.length,2)
  assert.deepEqual(rows.map(row=>row.year).sort(),['2022','2024'])
  assert.equal(rows.find(row=>row.year==='2022').vodId,'3')
})

test('home hero selection balances the four approved content types',()=>{
  const kinds=['电影','电影','电影','电视剧','综艺','动漫']
  const rows=kinds.map((kind,index)=>({id:String(index),vodId:String(index),title:'片名'+index,year:'2025',kind,group:kind,poster:'https://img.example/'+index+'.jpg'}))
  const selected=selectHomeFeatured(rows,5)
  assert.equal(selected.length,5)
  assert.deepEqual(selected.reduce((counts,item)=>{counts[item.kind]=(counts[item.kind]||0)+1;return counts},{}),{'电影':2,'电视剧':1,'综艺':1,'动漫':1})
})

test('featured loader uses list then batched detail and excludes edge categories',async()=>{
  const store=new Map()
  globalThis.localStorage={getItem:key=>store.get(key)||null,setItem:(key,value)=>store.set(key,String(value)),removeItem:key=>store.delete(key)}
  const calls=[]
  const categories=[
    ['1','电影'],['2','电视剧'],['3','综艺'],['4','动漫'],['5','伦理'],['6','福利'],['7','限制级']
  ]
  const rowsByCategory={
    '1':[{vod_id:11,vod_name:'同名作品',vod_year:'2022'},{vod_id:12,vod_name:'同名作品',vod_year:'2024'}],
    '2':[{vod_id:21,vod_name:'电视剧样本',vod_year:'2025'}],
    '3':[{vod_id:31,vod_name:'综艺样本',vod_year:'2025'}],
    '4':[{vod_id:41,vod_name:'动漫样本',vod_year:'2025'}],
    '5':[{vod_id:51,vod_name:'伦理样本',vod_year:'2025'}],
    '6':[{vod_id:61,vod_name:'福利样本',vod_year:'2025'}],
    '7':[{vod_id:71,vod_name:'限制样本',vod_year:'2025'}]
  }
  globalThis.fetch=async input=>{
    const url=new URL(String(input));calls.push(url.href)
    const action=url.searchParams.get('ac'),category=url.searchParams.get('t')
    let payload
    if(action==='list'&&!category)payload={class:categories.map(([type_id,type_name])=>({type_id,type_name}))}
    else if(action==='list')payload={list:rowsByCategory[category]||[]}
    else if(action==='detail'){
      const ids=(url.searchParams.get('ids')||'').split(',')
      payload={list:ids.map(id=>{const row=Object.values(rowsByCategory).flat().find(item=>String(item.vod_id)===id);return row?{...row,vod_pic_slide:'https://img.example/'+id+'-wide.jpg',vod_pic:'https://img.example/'+id+'-portrait.jpg',vod_play_url:'线路$https://media.example/'+id+'.m3u8'}:null}).filter(Boolean)}
    }else payload={}
    return new Response(JSON.stringify(payload),{status:200,headers:{'content-type':'application/json'}})
  }
  const source={id:'fixture',name:'Fixture CMS',api:'https://vela.jiegex.workers.dev/vod-source/fixture',upstreamApi:'https://cms.example/api.php',browseOnly:true}
  const now=Date.now()
  const first=await loadHomeFeatured({sources:[source],now})
  assert.equal(first.length,5)
  assert.ok(first.every(item=>['电影','电视剧','综艺','动漫'].includes(item.kind)))
  assert.ok(!first.some(item=>/伦理|福利|限制级/.test(item.group)))
  assert.ok(first.every(item=>item.posterField==='vod_pic_slide'&&item.vodId))
  assert.equal(first.filter(item=>item.title==='同名作品').length,2)
  const before=calls.length
  await loadHomeFeatured({sources:[source],now})
  assert.equal(calls.length,before,'6h list and 24h detail caches should avoid duplicate requests')
  assert.ok(calls.some(url=>new URL(url).searchParams.get('ac')==='list'))
  assert.ok(calls.some(url=>new URL(url).searchParams.get('ac')==='detail'))
})
