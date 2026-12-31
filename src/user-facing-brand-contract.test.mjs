import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFile} from 'node:fs/promises'

const gitBlobSha=bytes=>{
 const header=Buffer.from(`blob ${bytes.length}\0`,'utf8')
 return createHash('sha1').update(Buffer.concat([header,bytes])).digest('hex')
}

test('approved JIEGE symbol keeps its exact normalized Git Blob SHA',async()=>{
 const raw=await readFile(new URL('../public/brand/jiege-symbol.svg',import.meta.url))
 const normalized=Buffer.from(raw.toString('utf8').replace(/\r\n/g,'\n'),'utf8')
 assert.equal(gitBlobSha(normalized),'f062fb26e229112b21efa9e20bed3d79f23368e7')
})

test('all visible KTV entry labels use K歌 while internal identifiers remain ktv',async()=>{
 const main=await readFile(new URL('../src/main.js',import.meta.url),'utf8')
 const ktv=await readFile(new URL('../src/ktv-page.js',import.meta.url),'utf8')
 assert.match(main,/\['KTV','♫','K歌'\]/)
 assert.match(main,/data-home-page="KTV"[\s\S]*?<b>K歌<\/b>/)
 assert.match(ktv,/aria-label="K歌五个入口"/)
 assert.match(ktv,/<h2>K歌点歌台<\/h2>/)
 assert.match(main,/\#ktv-view/)
 assert.match(main,/import\('\.\/ktv-page\.js'\)/)
 assert.match(ktv,/\.\/sources\/ktv\.json/)
 assert.doesNotMatch(main,/<b>KTV<\/b>|KTV 模块加载失败|KTV 暂未开放/)
 assert.match(main,/<b>K歌暂未开放<\/b>/)
 assert.doesNotMatch(ktv,/KTV 点歌台|KTV 五个入口/)
})

test('visual audit scripts expect the visible K歌 label and page heading',async()=>{
 const evidence=await readFile(new URL('../scripts/pr107-evidence.mjs',import.meta.url),'utf8')
 const audit=await readFile(new URL('../scripts/ui-visual-audit.mjs',import.meta.url),'utf8')
 assert.ok((evidence.match(/'YouTube','K歌'\]/g)||[]).length>=2)
 assert.match(audit,/'YouTube','K歌'\]/)
 assert.match(audit,/nav: 'KTV'/)
 assert.match(audit,/includes\('K歌点歌台'\)/)
})
 
test('opera stage uses plain-language actions and follows Settings → My Resources → Cloud',async()=>{
 const main=await readFile(new URL('../src/main.js',import.meta.url),'utf8')
 assert.match(main,/去在线视频找找（需外网）/)
 assert.match(main,/看我存的戏/)
 assert.match(main,/function openOperaCloudFromSettings\(\)/)
 assert.match(main,/void page\('设置'\)\.then/)
 assert.ok(main.includes('#settings-my-resources + .extension-grid [data-home-page="云盘"]'))
 assert.doesNotMatch(main,/CHINESE OPERA COLLECTION|官方 YouTube 搜索|从我的云盘播放/)
})

test('JIEGE attribution is canonical and the legacy creator lockup never returns',async()=>{
 const main=await readFile(new URL('../src/main.js',import.meta.url),'utf8')
 const ktv=await readFile(new URL('../src/ktv-page.js',import.meta.url),'utf8')
 assert.doesNotMatch(ktv,/A product by JIEGE|brand\/jiege-symbol\.svg|jiege\.net/)
 const home=main.split('<section class="hero" id="home-view">')[1]?.split('<section class="section home-spacer"')[0]||''
 assert.doesNotMatch(home,/home-brand-footer|A product by JIEGE|brand\/jiege-symbol\.svg|jiege\.net/)
 assert.match(main,/id="more-view"[\s\S]*?关于 VELA[\s\S]*?class="about-brand-lockup"[\s\S]*?brand\/jiege-symbol\.svg[\s\S]*?A product by JIEGE[\s\S]*?jiege\.net/)
 assert.doesNotMatch(main+'\n'+ktv,/Crafted by JIEGEX/)
})
