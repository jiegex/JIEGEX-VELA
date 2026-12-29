import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const read = path => readFile(new URL(path, import.meta.url), 'utf8')

test('Phase B navigation contract is the approved five-entry structure', async () => {
  const [root, visual, plan] = await Promise.all([
    read('../docs/00-永久核心根本-体验内功与普通人优先.md'),
    read('../docs/03-视觉系统与首页规范.md'),
    read('../docs/phase-b-playback-and-opera-plan.md'),
  ])
  for (const label of ['电视直播', '影视点播', '戏曲', 'YouTube', 'KTV']) {
    assert.ok(root.includes(label), `permanent product contract must include ${label}`)
    assert.ok(visual.includes(label), `visual contract must include ${label}`)
    assert.ok(plan.includes(label), `Phase B plan must include ${label}`)
  }
  assert.match(root, /首页 Dock 固定且仅有以下五项/)
  assert.match(visual, /五大 Dock 固定顺序/)
  assert.match(plan, /## 3\. 产品结构归位/)
  assert.match(plan, /电影、电视剧、综艺、动漫、短剧、电影解说/)
  assert.match(plan, /设置 → 我的资源 → 云盘/)
})

test('decoder and aspect-ratio controls are application-level only', async () => {
  const [nav, player, plan] = await Promise.all([
    read('../docs/02-遥控器与交互规范.md'),
    read('../docs/PLAYER-CONTRACT.md'),
    read('../docs/phase-b-playback-and-opera-plan.md'),
  ])
  for (const value of ['自动', '硬件解码', '软件解码', '原始比例', '适应屏幕', '铺满屏幕', '拉伸画面']) {
    assert.ok(nav.includes(value), `remote-control contract must define ${value}`)
    assert.ok(plan.includes(value), `Phase B plan must define ${value}`)
  }
  assert.match(player, /setDecoderMode/)
  assert.match(player, /setAspectRatio/)
  assert.match(plan, /不得.*Media3、libmpv、FFmpeg 解码内核源码/s)
  assert.match(plan, /请求的模式.*实际生效引擎|用户选择的模式.*当前实际生效引擎/s)
})

test('opera plan requires Qin and Puju, bounded sampling and real playback proof', async () => {
  const plan = await read('../docs/phase-b-playback-and-opera-plan.md')
  assert.match(plan, /秦腔[\s\S]{0,80}蒲剧/)
  assert.match(plan, /Range 0–65,535/)
  assert.match(plan, /最多读取 256 KiB/)
  assert.match(plan, /连续播放 3 分钟/)
  assert.match(plan, /字节抽样只能标记「结构初筛通过」/)
  assert.match(plan, /不发布空壳页面/)
  assert.match(plan, /戏台主视觉/)
})
