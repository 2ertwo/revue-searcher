import {execFileSync} from 'node:child_process'
import {mkdirSync, readFileSync, writeFileSync, renameSync} from 'node:fs'
import {movieEnglish,parseCues,source} from './subtitles.mjs'
import assert from 'node:assert/strict'

// A fade-in becomes visible only in the last few frames of this cue.
export const stillTimes={'ep12:207':1155154}

export const headers=height=>[
  '[Script Info]','ScriptType: v4.00+','PlayResX: 1920','PlayResY: '+height,'ScaledBorderAndShadow: yes',
  '[V4+ Styles]',
  'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
  'Style: Default,Microsoft YaHei,70,&H00FFFFFF,&H00FFFFFF,&H0014141B,&H88000000,-1,0,0,0,100,100,0,0,1,3.7,1,2,42,42,38,1',
  '[Events]','Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text'
]

export function renderStill(movie,episode,cue){
  const height=episode==='movie'?804:1080
  const dir='public/'+episode
  const ass='.cache/'+episode+'-single.ass'
  assert(cue.start<=cue.at && cue.at<cue.end)
  mkdirSync(dir+'/thumb',{recursive:true})
  writeFileSync(ass,headers(height).concat(
    'Dialogue: 0,0:00:00.00,0:00:02.00,Default,,0,0,0,,'+cue.text).join('\n')+'\n')
  execFileSync('ffmpeg',['-nostdin','-v','error','-y','-ss',String(cue.at/1000),'-i',movie,
    '-filter_complex','[0:v:0]format=yuv420p,ass='+ass+',split=2[full][s];[s]scale=480:'+
      (height===804?202:270)+':flags=lanczos[thumb]',
    ...['full','thumb'].flatMap((tag,i)=>['-map','['+tag+']','-frames:v','1','-c:v','libwebp',
      '-quality',i?'75':'82','-compression_level','4',dir+(i?'/thumb/':'/')+cue.id+'.webp'])],
    {windowsHide:true})
}

export function appendEnglish(root,force=false){
  const {movie,sub}=source(root,'movie')
  const path='public/movie/index.json'
  const existing=JSON.parse(readFileSync(path,'utf8'))
  // Regenerate search metadata even when the existing screenshots are reusable.
  const times=new Map(existing.map(c=>[c.id,c.at]))
  const main=parseCues(sub,'movie').map(c=>{
    const at=times.get(c.id)
    assert(c.start<=at && at<c.end,'Unmatched screenshot '+c.id)
    return {...c,at}
  })
  const extras=movieEnglish(sub,main)
  for(const c of extras){
    const prev=existing.find(row=>row.id===c.id)
    if(!force && prev && prev.text===c.text && prev.at===c.at &&
      ['','thumb/'].every(dir=>{
        try{return readFileSync('public/movie/'+dir+c.id+'.webp').length>100}catch{return false}
      }))continue
    console.log('Rendering movie',c.id)
    renderStill(movie,'movie',c)
  }
  writeFileSync('.cache/movie.extra.json',JSON.stringify(main.concat(extras).sort((a,b)=>a.start-b.start)))
  renameSync('.cache/movie.extra.json',path)
}

export function correctStills(root,episode){
  const path='public/'+episode+'/index.json'
  const rows=JSON.parse(readFileSync(path,'utf8'))
  let changed=false
  for(const c of rows){
    const at=stillTimes[episode+':'+c.id]
    if(at===undefined || at===c.at)continue
    c.at=at
    renderStill(source(root,episode).movie,episode,c)
    changed=true
    console.log('Corrected',episode,c.id,at)
  }
  if(changed){
    const temp='.cache/'+episode+'.corrected.json'
    writeFileSync(temp,JSON.stringify(rows))
    renameSync(temp,path)
  }
}
