import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createIndex,clock} from '../src/search.ts'

const cues=JSON.parse(readFileSync('public/ep01/index.json'))
const search=createIndex(cues)
const ids=(q,sort)=>search(q,sort).map(x=>x.cue.id)

test('EP01 metadata and all 624 WebP resources match',()=>{
  assert.equal(cues.length,312)
  assert.equal(new Set(ids('')).size,cues.length)
  assert.equal(cues.filter(c=>c.kind==='line').length,282)
  assert.equal(cues.filter(c=>c.kind==='song').length,23)
  assert.equal(cues.filter(c=>c.kind==='title').length,7)
  for(const [i,c] of cues.entries()){
    assert.ok(c.start<=c.at && c.at<=c.end)
    assert.ok(c.start>=(cues[i-1]?.start??0))
    assert.ok(c.text && !/[{}\\]/.test(c.text))
    for(const thumb of [true,false]){
      const b=readFileSync('public/ep01/'+(thumb?'thumb/':'')+c.id+'.webp')
      assert.equal(b.toString('ascii',0,4),'RIFF')
      assert.equal(b.toString('ascii',8,16),'WEBPVP8 ')
      assert.equal(b.readUInt32LE(4)+8,b.length)
      assert.equal(b.readUInt16LE(26)&16383,thumb?480:1920)
      assert.equal(b.readUInt16LE(28)&16383,thumb?270:1080)
    }
  }
})
test('search preserves repeated lines, prioritizes exact hits, and sorts by time',()=>{
  assert.deepEqual(ids('我懂的'),['243','305','257'])
  assert.deepEqual(ids('我懂的','late'),['305','257','243'])
  assert.equal(clock(cues[0].start),'00:05')
  assert.equal(clock(1440000),'24:00')
})
test('simplified and traditional, punctuation, case, width and multiword',()=>{
  assert.equal(ids('华恋').length,27)
  assert.deepEqual(ids('華戀'),ids('华恋'))
  assert.deepEqual(ids('ＰＯＳＩＴＩＯＮ　０！'),ids('position 0'))
  assert.equal(ids('舞台少女').length,5)
  assert.deepEqual(ids('约定'),['139','203','300'])
  assert.equal(ids('星光 舞台').length,1)
  assert.equal(ids('没有这句台词').length,0)
})
test('title aliases and cross-cue hits are marked, highlights retain original text',()=>{
  assert.deepEqual(ids('再生产'),['t6'])
  assert.deepEqual(ids('アタシ再生産'),['t6'])
  assert.deepEqual(ids('爱城华恋为大家'),['281','282'])
  for(const q of ['舞台 少女','華戀','再生产','爱城华恋为大家']){
    for(const {parts,cue} of search(q)){
      assert.equal(parts.map(p=>p.text).join(''),cue.text)
      assert.ok(parts.some(p=>p.hit))
    }
  }
})
