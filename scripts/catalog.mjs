import {readFileSync} from 'node:fs'
import {join} from 'node:path'

export const episodes=Array.from({length:12},(_,n)=>'ep'+String(n+1).padStart(2,'0')).concat('movie')

// Each episode has its own local WebP filenames. Use a stable global key for
// bookmarks and search results without renaming the original EP01 files.
export function readCatalog(dir='public'){
  return episodes.flatMap(episode=>{
    const cues=JSON.parse(readFileSync(join(dir,episode,'index.json'),'utf8'))
    return cues.map(c=>({...c,episode,file:c.id,id:episode+':'+c.id}))
  })
}

// ASS timestamps are exact centiseconds. Omit the extraction time, repeated
// field names and duplicate path fragments from the browser's first request.
export function packCatalog(cues){
  let previous=0
  return cues.map(({id,start,end,kind,text,original,track})=>{
    const type=['line','song','title'].indexOf(kind)
    if(type<0 || start%10 || end%10)throw Error('Unsupported subtitle record '+id)
    const delta=(start-previous)/10
    previous=start
    const extra=track?[original||'',track]:original?[original]:[]
    return [id,delta,(end-start)/10,type,text,...extra]
  })
}
