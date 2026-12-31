import {readFileSync,readdirSync} from 'node:fs'
import {join} from 'node:path'
import assert from 'node:assert/strict'

export function source(root, episode) {
  const film=episode==='movie'
  const dir=join(root,'[VCB-Studio] Shoujo Kageki Revue Starlight',
    film?'[VCB-Studio] Gekijouban Shoujo Kageki Revue Starlight [Ma10p_1080p]':
      '[DMG&MH&VCB-Studio] Shoujo Kageki Revue Starlight [Ma10p_1080p]')
  const matched=readdirSync(dir).filter(name=>film ? name.endsWith('[x265_flac].ass') :
    name.includes('['+episode.slice(2)+']') && name.endsWith('.sc.ass'))
  assert.equal(matched.length,1,'Expected one matching subtitle for '+episode)
  const path=join(dir,matched[0])
  return {movie:path.replace(/(?:\.sc)?\.ass$/,'.mkv'),sub:readFileSync(path,'utf8')}
}

function ms(s){
  const [h,m,t]=s.split(':').map(Number)
  return Math.round((h*3600+m*60+t)*1000)
}

// In the movie, several conversations are placed above or beside the main dialogue.
// Times are specific to this ASS edition. Keep stage names and signs distinct.
function movieKind(style,start,text,spoken){
  if(style.includes('中文歌词')) return 'song'
  // In this edition every primary spoken line has a paired Japanese event.
  // The seven unpaired bottom entries translate screen text, including the acts.
  if(style==='默认底部')return spoken?'line':'title'
  if(style==='特殊左下1'||style.startsWith('志愿')||style.startsWith('特殊小字顶部'))return 'title'
  if(!/^默认(左上|右上|左下|右下|顶部)$/.test(style))return
  if(/Revue|^给华恋$|^我们已然|^狂野银屏|最后的台词/i.test(text))return 'title'
  const s=start/1000
  if((s>=400&&s<548)||(s>=990&&s<1005)||(s>=1330&&s<1435)||start===2204600||start===3196200||
    (s>=3109&&s<=3127)||(s>=7060&&s<7187)||(s>=7195))return 'line'
  return 'title'
}

function tvKind(style,raw,text,episode,start){
  if(/^(?:o-chs\d*|OP-chs\d*|ED)$/.test(style))return 'song'
  if(!/^Default2?$|^title$/.test(style))return
  if(/\\p[1-9]/.test(raw) || /^m \d/.test(text))return
  // Keep the translation of foreign speech, not the duplicate language layer.
  if(raw.includes('\\an5')&&!/\p{Script=Han}/u.test(text))return
  if(episode==='ep03'&&((start>=565000&&start<566000)||(start>=600000&&start<601000))&&/\\(?:an7|bord0)/.test(raw))return
  if(style==='title'||/\\(?:an7|bord0)\b/.test(raw)||(episode==='ep09'&&/第\d+届/.test(text)))return 'title'
  return 'line'
}

export function parseCues(ass,episode){
  const rows=[]
  const speech=episode==='movie'?
    new Set([...ass.matchAll(/^Dialogue:\s*\d+,([^,]+),[^,]+,默认底部日语,/gm)].map(m=>m[1])):null
  if(speech)assert(speech.size>0,'Missing Japanese timing reference for movie')
  for(const line of ass.split(/\r?\n/)){
    if(!line.startsWith('Dialogue:'))continue
    const [,from,to,style,,,,,,...body]=line.split(',')
    const raw=body.join(',')
    const text=raw.replace(/\{[^}]*\}/g,'').replace(/\\[Nnh]/g,' ').replace(/\s+/g,' ').trim()
    const start=ms(from),end=ms(to)
    const kind=speech?movieKind(style,start,text,speech.has(from)):tvKind(style,raw,text,episode,start)
    if(!kind || !text)continue
    assert(start>=0 && start<end,episode+' invalid cue '+from+' '+to)
    assert(!/[{}\\]/.test(text),episode+' unparsed ASS at '+from)
    rows.push({kind,start,end,text,style,raw})
  }
  const cues=[]
  for(const row of rows.sort((a,b)=>a.start-b.start)){
    const {style,raw,...c}=row
    // Several conversations run concurrently in the film. Keep independently
    // positioned dialogue apart when matching phrases across cue boundaries.
    if(episode==='movie' && c.kind==='line' && style!=='默认底部')c.track=style.slice(2)
    if(c.kind==='line' && !/\p{Script=Han}/u.test(c.text) && !raw.includes('\\an5') &&
      rows.some(o=>o.start===c.start && o.end===c.end && o.raw.includes('\\an5') && /\p{Script=Han}/u.test(o.text)))continue
    // Merge ASS fade layers only when they describe the very same occurrence.
    const dup=cues.find(o=>o.kind===c.kind && o.text===c.text &&
      ((c.start===o.start && c.end===o.end) ||
       (c.kind==='title' && c.start<=o.end+80) ||
       (c.kind==='song' && c.end===o.end && c.start<o.end)))
    if(dup){dup.end=Math.max(dup.end,c.end);continue}
    cues.push(c)
  }
  for(const [index,c] of cues.entries()) c.id=String(index+1).padStart(3,'0')
  return cues
}

// These lines only have an English track. Other scenes in the same ASS file
// have the corresponding Chinese performance, including the refrain.
export function movieEnglish(ass,main){
  const translatedAt=new Map([
    [701550,[556420]],[704600,[559800]],[707490,[561550]],[710600,[725110]],
    [712730,[580210,582880]],[1579700,[1547110]],[1690670,[1547110]]
  ])
  const extra=[]
  for(const line of ass.split(/\r?\n/)){
    if(!line.startsWith('Dialogue:'))continue
    const [,from,to,style,,,,,,...body]=line.split(',')
    if(style!=='默认底部英语'&&style!=='特殊英文歌词左上')continue
    const start=ms(from),end=ms(to)
    const original=body.join(',').replace(/\{[^}]*\}/g,'').trim().replace(/^l'm /,"I'm ")
    const text=translatedAt.get(start).map(t=>main.find(c=>c.start===t && c.kind==='line').text).join(' ')
    extra.push({id:'en'+(extra.length+1),kind:style.includes('歌词')?'song':'line',
      original,text,start,end,at:Math.round((start+end)/2)})
  }
  assert.equal(extra.length,translatedAt.size)
  return extra
}
