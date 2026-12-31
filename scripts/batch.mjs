/** TV02–12 and the 2021 film. Run at project root with the original VCB files. */
import {mkdirSync,writeFileSync,readFileSync,statSync,renameSync,appendFileSync} from 'node:fs'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import assert from 'node:assert/strict'
import {source,parseCues} from './subtitles.mjs'
import {headers,appendEnglish,correctStills} from './stills.mjs'

const [root,...opts]=process.argv.slice(2)
if(!root)throw Error('Usage: node scripts/batch.mjs <root> [ep02 ... movie] [--cpu] [--force] [--plan]')
const entries=Array.from({length:11},(_,i)=>'ep'+String(i+2).padStart(2,'0')).concat('movie')
const episodes=opts.filter(o=>!o.startsWith('--'))
for(const e of episodes) assert(entries.includes(e),'Unknown episode '+e)
const fps=24000/1001, width=1920
mkdirSync('.cache',{recursive:true})

function log(...args){
  const line=[new Date().toISOString(),...args].join(' ')
  console.log(line)
  appendFileSync('.cache/batch.log',line+'\n')
}

function progress(data){
  writeFileSync('.cache/progress.tmp',JSON.stringify({updated:new Date(),...data}))
  renameSync('.cache/progress.tmp','.cache/progress.json')
}

// A balanced decision tree avoids thousands of comparisons on every film frame.
function select(indices){
  if(indices.length<=8)return indices.map(i=>'eq(n,'+i+')').join('+')
  const mid=Math.floor(indices.length/2)
  return 'if(lt(n,'+indices[mid]+'),'+select(indices.slice(0,mid))+','+select(indices.slice(mid))+')'
}

function valid(cues,output){
  try{
    const saved=JSON.parse(readFileSync(output+'/index.json','utf8')).filter(c=>!c.original)
    return saved.length===cues.length && cues.every(({id,text,start,end,kind},i)=>{
      const c=saved[i]
      // Movie classifications are rebuilt in appendEnglish even on a cached run.
      return id===c.id && text===c.text && (kind===c.kind || output==='public/movie') && start===c.start && end===c.end &&
        start<=c.at && c.at<end && ['', 'thumb/'].every(d=>statSync(output+'/'+d+id+'.webp').size>100)
    })
  }catch{return false}
}

function stamp(s){return '0:'+String(Math.floor(s/60)).padStart(2,'0')+':'+String(s%60).padStart(2,'0')+'.00'}
// Score light and local contrast on a sparse grid to avoid fades, flashes and blurry frames.
function score(buf,height) {
  let y=0,sq=0,edge=0,n=0
  for(let r=40;r<height-40;r+=7) for(let x=45;x<width-45;x+=7){
    const i=r*width+x,v=buf[i]
    y+=v; sq+=v*v; edge+=Math.abs(v-buf[i+2])+Math.abs(v-buf[i+width*2]); n++
  }
  const mean=y/n,sd=Math.sqrt(Math.max(0,sq/n-mean*mean))
  return Math.log1p(edge/n)+.55*Math.log1p(sd)-Math.max(0,40-mean,mean-210)/10
}

async function render({episode,movie,cues,output},gpu){
  const height=episode==='movie'?804:1080
  const bytes=width*height*1.5
  const plan=cues.map(cue=>({cue,frames:[.25,.5,.75].map(p=>
    Math.round((cue.start+p*(cue.end-cue.start))*fps/1000))}))
  const uses=new Map()
  for(const p of plan)for(const f of new Set(p.frames))uses.set(f,(uses.get(f)||0)+1)
  const requested=[...uses.keys()].sort((a,b)=>a-b)
  const prefix='.cache/'+episode
  const started=Date.now()
  const report=count=>progress({episode,count,total:cues.length,gpu,elapsed:Math.round((Date.now()-started)/1000)})
  report(0)
  log('START',episode,cues.length,'cues,',requested.length,'candidates,',gpu?'NVDEC':'CPU')
  mkdirSync(output+'/thumb',{recursive:true})
  writeFileSync(prefix+'.ass',headers(height).concat(cues.map((c,i)=>
    'Dialogue: 0,'+stamp(i)+','+stamp(i+1)+',Default,,0,0,0,,'+c.text)).join('\n')+'\n')
  writeFileSync(prefix+'.txt',"select='"+select(requested)+"',"+(gpu?'hwdownload,format=p010le,':'')+'format=yuv420p')
  const decode=spawn('ffmpeg',['-nostdin','-v','error',
    ...(gpu?['-hwaccel','cuda','-hwaccel_output_format','cuda']:['-threads','10']),
    '-i',movie,'-map','0:v:0','-/filter:v',prefix+'.txt',
    '-fps_mode','passthrough','-f','rawvideo','pipe:1'],
    {stdio:['ignore','pipe','inherit'],windowsHide:true})
  const encoder=spawn('ffmpeg',['-y','-nostdin','-v','error','-f','rawvideo','-video_size',width+'x'+height,
    '-pix_fmt','yuv420p','-framerate','1','-i','pipe:0','-filter_complex',
    '[0:v]ass='+prefix+'.ass,split=2[full][s];[s]scale=480:'+(height===804?202:270)+':flags=lanczos[thumb]',
    ...['full','thumb'].flatMap((tag,i)=>['-map','['+tag+']','-c:v','libwebp','-quality',i?'75':'82',
      '-compression_level','4','-fps_mode','passthrough','-f','image2',output+(i?'/thumb/':'/')+'%03d.webp'])],
    {stdio:['pipe','ignore','inherit'],windowsHide:true})
  let failure
  encoder.stdin.on('error',e=>{failure=e;decode.kill()})
  const closed=child=>once(child,'close').catch(e=>{failure=e;return [-1]})
  const done=closed(decode), saved=closed(encoder)
  const held=new Map(),chosen=[]
  let buffer=Buffer.allocUnsafe(bytes),offset=0,k=0
  try {
    for await(const chunk of decode.stdout){
      let pos=0
      while(pos<chunk.length){
        const n=chunk.copy(buffer,offset,pos,Math.min(chunk.length,pos+bytes-offset))
        offset+=n;pos+=n
        if(offset!==bytes)continue
        held.set(requested[k++],{buf:buffer,score:score(buffer,height)})
        buffer=Buffer.allocUnsafe(bytes);offset=0
        while(chosen.length<plan.length){
          const p=plan[chosen.length]
          if(!p.frames.every(f=>held.has(f))) break
          const best=p.frames.map((f,i)=>({f,s:held.get(f).score+(i===1?.2:0)})).sort((a,b)=>b.s-a.s)[0]
          if(failure)throw failure
          if(!encoder.stdin.write(held.get(best.f).buf))await once(encoder.stdin,'drain')
          chosen.push(best.f)
          for(const f of new Set(p.frames)){
            uses.set(f,uses.get(f)-1)
            if(!uses.get(f))held.delete(f)
          }
          if(chosen.length===1||chosen.length%10===0)report(chosen.length)
          if(chosen.length%100===0)log(episode,chosen.length+'/'+plan.length)
        }
      }
    }
    encoder.stdin.end()
    if(failure)throw failure
    assert.equal(k,requested.length)
    assert.equal((await done)[0],0);assert.equal((await saved)[0],0)
    assert.equal(chosen.length,cues.length)
  } finally {
    decode.kill()
    encoder.kill()
    await Promise.all([done,saved])
  }
  cues.forEach((c,i)=>{
    c.at=Math.round(chosen[i]*1000/fps)
    assert(c.start<=c.at && c.at<c.end,episode+'/'+c.id+' outside cue')
    for(const dir of [output,output+'/thumb'])assert(statSync(dir+'/'+c.id+'.webp').size>100)
  })
  writeFileSync(prefix+'.index.json',JSON.stringify(cues))
  renameSync(prefix+'.index.json',output+'/index.json')
  assert(valid(cues,output))
  report(cues.length)
  log('DONE',episode,cues.length,'images in',Math.round((Date.now()-started)/1000),'s')
}

const jobs=(episodes.length?[...new Set(episodes)]:entries).map(episode=>{
  const {movie,sub}=source(root,episode)
  const cues=parseCues(sub,episode)
  assert(cues.length>0 && statSync(movie).size>0)
  writeFileSync('.cache/'+episode+'.plan.json',JSON.stringify(cues))
  return {episode,cues,movie,output:'public/'+episode}
})
log('PLAN',jobs.map(j=>j.episode+'='+j.cues.length).join(' '))
if(!opts.includes('--plan')){
  const failed=[]
  let gpu=!opts.includes('--cpu')
  for(const job of jobs){
    if(!opts.includes('--force') && valid(job.cues,job.output)){log('SKIP',job.episode);continue}
    try{
      if(gpu){
        try{await render(job,true);continue}
        catch(err){log('NVDEC failed, retrying on CPU',job.episode,err.message);gpu=false}
      }
      await render(job,false)
    }catch(error){failed.push(job.episode);log('ERROR',job.episode,error.stack)}
  }
  if(jobs.some(j=>j.episode==='movie')&&!failed.includes('movie')){
    try{appendEnglish(root,opts.includes('--force'))}
    catch(error){failed.push('movie');log('ERROR','movie English cues',error.stack)}
  }
  for(const {episode} of jobs){
    if(failed.includes(episode))continue
    try{correctStills(root,episode)}
    catch(error){failed.push(episode);log('ERROR',episode,'shot selection',error.stack)}
  }
  progress({complete:!failed.length,failed})
  log(failed.length?'FAILED '+failed.join(' '):'FINISHED')
  if(failed.length)process.exitCode=1
}
