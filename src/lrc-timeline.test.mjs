import test from 'node:test'
import assert from 'node:assert/strict'
import {activeLrcIndex,parseLrc} from './lrc-timeline.mjs'
test('parses centisecond LRC timestamps and sorts timeline',()=>{
 const rows=parseLrc('[00:02.50]第二句\n[00:01.05]第一句')
 assert.deepEqual(rows,[{time:1.05,text:'第一句'},{time:2.5,text:'第二句'}])
})
test('supports multiple timestamps on one lyric line',()=>{
 assert.deepEqual(parseLrc('[00:01.00][00:03.00]重复句'),[{time:1,text:'重复句'},{time:3,text:'重复句'}])
})
test('selects current lyric by binary search',()=>{
 const rows=parseLrc('[00:01.00]A\n[00:02.00]B')
 assert.equal(activeLrcIndex(rows,0),-1)
 assert.equal(activeLrcIndex(rows,1.9),0)
 assert.equal(activeLrcIndex(rows,2),1)
})
