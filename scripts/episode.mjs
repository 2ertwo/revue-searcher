/** EP01 · Node 22 + FFmpeg (libass, libwebp). Run from the project root. */
import { readFileSync, readdirSync, mkdirSync, writeFileSync, existsSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { spawn, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'

const root = process.argv[2]
if (!root) throw Error('Expected the path containing [VCB-Studio] Shoujo Kageki Revue Starlight')
const dir = join(root, '[VCB-Studio] Shoujo Kageki Revue Starlight',
  '[DMG&MH&VCB-Studio] Shoujo Kageki Revue Starlight [Ma10p_1080p]')
const sub = readdirSync(dir).find(f=>f.includes('[01]') && f.endsWith('.sc.ass'))
const movie = join(dir,sub.replace('.sc.ass','.mkv'))
const ass = readFileSync(join(dir, sub),'utf8')
const fps = 24000/1001, width = 1920, height = 1080
const bytes = width*height*1.5
const output = 'public/ep01'
for(const d of ['.cache',output,output+'/thumb']) mkdirSync(d,{recursive:true})
function ms(str) {
  const [h,m,s]=str.split(':').map(Number)
  return Math.round((h*3600+m*60+s)*1000)
}
const cues=[]
const titles=[]
for(const line of ass.split(/\r?\n/)) {
  if(!line.startsWith('Dialogue:')) continue
  const [,start,end,style,,,,,,...body]=line.split(',')
  if(!/^(Default2?|OP-chs|o-chs)$/.test(style)) continue
  const raw=body.join(',')
  // Keep title cards separate from dialogue. Omit the school bulletin and an English gloss.
  if (/\\(?:an5|p1)\b/.test(raw) || (raw.includes('\\an7') && start!=='0:11:08.51')) continue
  const text=raw.replace(/\{[^}]*\}/g,'').replace(/\\[Nnh]/g,' ').replace(/\s+/g,' ').trim()
  if(!text) continue
  if (/\\(?:an7|bord0)\b/.test(raw)) {
    const last=titles.at(-1)
    if(last?.start===ms(start)) last.text+='  '+text
    else titles.push({start:ms(start),end:ms(end),kind:'title',text,id:'t'+(titles.length+1)})
    continue
  }
  cues.push({start:ms(start),end:ms(end),kind:style.includes('chs')?'song':'line',text})
}
cues.sort((a,b)=>a.start-b.start)
const plan=cues.map((c,index)=>{
  c.id=String(index+1).padStart(3,'0')
  const frames=[.25,.5,.75].map(p=>Math.round((c.start+p*(c.end-c.start))*fps/1000))
  return {frames, cue:c}
})
const requested=[...new Set(plan.flatMap(p=>p.frames))].sort((a,b)=>a-b)
const hash=createHash('sha256').update(JSON.stringify(plan)).digest('hex').slice(0,12)
const base='.cache/ep01-'+hash
writeFileSync('.cache/plan.json',JSON.stringify(cues,null,2))
console.log('Cues:',cues.length,'songs:',cues.filter(x=>x.kind==='song').length,'candidate frames:',requested.length)
// Score light and local contrast on a sparse grid to avoid fades, flashes and blurry frames.
function score(buf) {
  let y=0,sq=0,edge=0,n=0
  for(let r=40;r<height-40;r+=7) for(let x=45;x<width-45;x+=7){
    const i=r*width+x,v=buf[i]
    y+=v; sq+=v*v; edge+=Math.abs(v-buf[i+2])+Math.abs(v-buf[i+width*2]); n++
  }
  const mean=y/n,sd=Math.sqrt(Math.max(0,sq/n-mean*mean))
  return Math.log1p(edge/n)+.55*Math.log1p(sd)-Math.max(0,40-mean,mean-210)/10
}
async function extract(){
  const expr=requested.map(i=>'eq(n,'+i+')').join('+')
  writeFileSync('.cache/select.txt',"select='"+expr+"',format=yuv420p")
  const decode=spawn('ffmpeg',['-nostdin','-v','error','-threads','10','-i',movie,'-map','0:v:0',
    '-/filter:v','.cache/select.txt','-fps_mode','passthrough','-f','rawvideo','pipe:1'],
    {stdio:['ignore','pipe','inherit'],windowsHide:true})
  const cache=spawn('ffmpeg',['-y','-nostdin','-v','error','-f','rawvideo','-video_size','1920x1080',
    '-pix_fmt','yuv420p','-framerate','1','-i','pipe:0','-c:v','ffv1','-threads','4',base+'.part.mkv'],
    {stdio:['pipe','ignore','inherit'],windowsHide:true})
  const done=once(decode,'close'), saved=once(cache,'close')
  const held=new Map(),chosen=[]
  const uses=new Map(requested.map(f=>[f,plan.filter(p=>p.frames.includes(f)).length]))
  let buffer=Buffer.allocUnsafe(bytes),offset=0,k=0
  try {
    for await(const chunk of decode.stdout){
      let pos=0
      while(pos<chunk.length){
        const n=chunk.copy(buffer,offset,pos,Math.min(chunk.length,pos+bytes-offset))
        offset+=n;pos+=n
        if(offset!==bytes)continue
        held.set(requested[k++],{buf:buffer,score:score(buffer)})
        buffer=Buffer.allocUnsafe(bytes);offset=0
        while(chosen.length<plan.length){
          const p=plan[chosen.length]
          if(!p.frames.every(f=>held.has(f))) break
          const best=p.frames.map((f,i)=>({f,s:held.get(f).score+(i===1?.2:0)})).sort((a,b)=>b.s-a.s)[0]
          if(!cache.stdin.write(held.get(best.f).buf)) await once(cache.stdin,'drain')
          chosen.push(best.f)
          for(const f of new Set(p.frames)){
            uses.set(f,uses.get(f)-1)
            if(!uses.get(f))held.delete(f)
          }
          if(chosen.length%25===0)console.log('Extracted',chosen.length,'/',plan.length)
        }
      }
    }
    cache.stdin.end()
    assert.equal((await done)[0],0);assert.equal((await saved)[0],0)
    assert.equal(chosen.length,cues.length)
    renameSync(base+'.part.mkv',base+'.mkv')
    writeFileSync(base+'.json', JSON.stringify(chosen))
  } finally {decode.kill(); cache.kill()}
}
if(!existsSync(base+'.json')||!existsSync(base+'.mkv')) await extract()
const chosen=JSON.parse(readFileSync(base+'.json','utf8'))
cues.forEach((c,i)=>c.at=Math.round(chosen[i]*1000/fps))
function stamp(s){return '0:'+String(Math.floor(s/60)).padStart(2,'0')+':'+String(s%60).padStart(2,'0')+'.00'}
const headers=[
  '[Script Info]','ScriptType: v4.00+','PlayResX: 1920','PlayResY: 1080','ScaledBorderAndShadow: yes',
  '[V4+ Styles]',
  'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
  'Style: Default,Microsoft YaHei,70,&H00FFFFFF,&H00FFFFFF,&H0014141B,&H88000000,-1,0,0,0,100,100,0,0,1,3.7,1,2,42,42,38,1',
  '[Events]','Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text'
]
writeFileSync('.cache/captions.ass',headers.concat(cues.map((c,i)=>
  'Dialogue: 0,'+stamp(i)+','+stamp(i+1)+',Default,,0,0,0,,'+c.text)).join('\n')+'\n')
console.log('Rendering WebP...')
// The banner uses the original clean frame, before subtitles are rendered.
execFileSync('ffmpeg',['-y','-v','error','-ss','291','-i',base+'.mkv','-frames:v','1',
  '-c:v','libwebp','-quality','91','public/hero.webp'],{windowsHide:true})
function renderStill(c){
  writeFileSync('.cache/card.ass',headers.concat('Dialogue: 0,0:00:00.00,0:00:02.00,Default,,0,0,0,,'+c.text).join('\n')+'\n')
  execFileSync('ffmpeg',['-y','-v','error','-nostdin','-ss',String(c.at/1000),'-t','0.08','-i',movie,
    '-filter_complex','[0:v:0]format=yuv420p,ass=.cache/card.ass,split=2[full][s];[s]scale=480:270:flags=lanczos[thumb]',
    ...['full','thumb'].flatMap((tag,i)=>['-map','['+tag+']','-frames:v','1','-c:v','libwebp','-quality',i?'75':'82',
      '-compression_level','4',output+(i?'/thumb/':'/')+c.id+'.webp'])],{windowsHide:true})
}
if(!process.argv.includes('--stills-only'))
execFileSync('ffmpeg',['-y','-nostdin','-v','warning','-i',base+'.mkv','-filter_complex',
  '[0:v]ass=.cache/captions.ass,split=2[full][s];[s]scale=480:270:flags=lanczos[thumb]',
  ...['full','thumb'].flatMap((tag,i)=>['-map','['+tag+']','-c:v','libwebp','-quality',i?'75':'82',
   '-compression_level','4','-fps_mode','passthrough','-f','image2',output+(i?'/thumb/':'/')+'%03d.webp'])
],{stdio:'inherit',windowsHide:true})
// A cut, an empty foreground or a closed-eye pose can outscore a better frame.
const overrides = { '035':220460, '127':549420, '282':1291450 }
for(const c of titles){
  c.at=Math.round((c.start+c.end)/2)
  renderStill(c)
}
for(const c of cues){
  if(!Object.hasOwn(overrides,c.id))continue
  c.at=overrides[c.id]
  assert(c.start<=c.at && c.at<c.end)
  renderStill(c)
}
cues.push(...titles)
cues.sort((a,b)=>a.start-b.start)
for(const c of cues)for(const folder of [output,output+'/thumb'])assert(existsSync(folder+'/'+c.id+'.webp'))
writeFileSync(output+'/index.json',JSON.stringify(cues))
console.log('Done:', cues.length)
