import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,readdirSync} from 'node:fs'
import {packCatalog,readCatalog,episodes} from '../scripts/catalog.mjs'
import {createIndex,clock,unpackCatalog} from '../src/search.ts'

const cues=readCatalog()
const browser=unpackCatalog(packCatalog(cues))
const search=createIndex(browser)
const counts=[312,320,255,299,307,309,306,276,314,292,291,261,1686]
const songs=[23,41,39,18,57,34,9,43,26,54,43,25,230]

test('full series, movie and episode filter counts, including every lyric',()=>{
  assert.deepEqual(browser,cues.map(({at,original,track,...rest})=>({...rest,original,track})))
  assert.equal(cues.length,5228)
  assert.equal(new Set(cues.map(c=>c.id)).size,cues.length)
  assert.deepEqual(['line','song','title'].map(k=>cues.filter(c=>c.kind===k).length),[4401,642,185])
  for(const [i,ep] of episodes.entries()){
    const found=search('','smart',ep)
    assert.equal(found.length,counts[i],ep)
    assert.equal(found.filter(r=>r.cue.kind==='song').length,songs[i],ep)
    assert(found.every(r=>r.cue.episode===ep))
    assert.deepEqual(search('華戀','early',ep).map(r=>r.cue.id),
      search('华恋','early').filter(r=>r.cue.episode===ep).map(r=>r.cue.id))
  }
  assert.equal(search('','early','tv').length,3542)
  assert.equal(search('','late','tv')[0].cue.episode,'ep12')
  assert.equal(search('','late')[0].cue.episode,'movie')
  assert.equal(search('','early')[0].cue.episode,'ep01')
  assert.equal(clock(3599999),'59:59')
  assert.equal(clock(3600010),'1:00:00')
  assert.equal(clock(7216910),'2:00:16')
})

test('no cross-episode results, namespaced bookmarks and English search',()=>{
  assert.equal(search('wild screen baroque','smart','movie').filter(r=>r.cue.kind==='song').length,2)
  assert.equal(search('jesters','smart','movie')[0].cue.id,'movie:en1')
  assert(search('再生产','smart','movie').some(r=>r.cue.text.replaceAll(' ','')==='我再生产'))
  assert(search('再生产','smart','ep01').some(r=>r.cue.id==='ep01:t6'))
  const sample=[{...cues[0],text:'第一集的末尾'}, {...cues.find(c=>c.episode==='ep02'),text:'第二集的开头',start:0}]
  assert.equal(createIndex(sample)('末尾第二').length,0)
  // Movie cues 309 and 311 are a conversation in the upper-left. 310 is
  // another line spoken concurrently, not the next half of either phrase.
  assert.deepEqual(search('激动呢那当然','early','movie').map(r=>r.cue.id),['movie:309','movie:311'])
  assert.equal(search('激动呢果然很','early','movie').length,0)
  assert.equal(search('制作新的背景幕板','early','movie')[0].cue.kind,'line')
  assert.equal(search('第一幕序章','early','movie')[0].cue.kind,'title')
  for(const {cue,parts} of search('舞台少女')){
    assert.equal(parts.map(p=>p.text).join(''),cue.text)
    assert(parts.some(p=>p.hit))
  }
})

test('each cue has a valid local time and two matching WebP images in the original aspect ratio',()=>{
  for(const [i,ep] of episodes.entries()){
    const rows=cues.filter(c=>c.episode===ep)
    const dir='public/'+ep+'/'
    const film=ep==='movie'
    for(const part of ['','thumb/']){
      assert.equal(readdirSync(dir+part).filter(f=>f.endsWith('.webp')).length,counts[i],ep+part)
    }
    for(const [j,c] of rows.entries()){
      assert(c.start<=c.at && c.at<c.end,c.id)
      assert(c.start>=(rows[j-1]?.start??0))
      assert(c.text.trim().length && !/[{}\\]/.test(c.text))
      assert(c.id===ep+':'+c.file)
      for(const thumb of [false,true]){
        const path=dir+(thumb?'thumb/':'')+c.file+'.webp'
        const b=readFileSync(path)
        assert.equal(b.toString('ascii',0,4),'RIFF',path)
        assert.equal(b.toString('ascii',8,16),'WEBPVP8 ',path)
        assert.equal(b.readUInt32LE(4)+8,b.length,path)
        assert.equal(b.readUInt16LE(26)&16383,thumb?480:1920,path)
        assert.equal(b.readUInt16LE(28)&16383,film?(thumb?202:804):(thumb?270:1080),path)
      }
    }
  }
})
