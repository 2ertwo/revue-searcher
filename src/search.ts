import { Converter } from 'opencc-js/t2cn'

export interface Cue {
  id: string
  episode: string
  file: string
  original?: string
  track?: string
  start: number
  end: number
  kind: 'line' | 'song' | 'title'
  text: string
}
export type Sort = 'smart' | 'early' | 'late'

export type PackedCue = [id:string, delta:number, duration:number, type:0|1|2, text:string, original?:string, track?:string]
export function unpackCatalog(packed:PackedCue[]):Cue[]{
  const kinds=['line','song','title'] as const
  let start=0
  return packed.map(([id,delta,duration,type,text,original,track])=>{
    // Signed start-time deltas also encode the reset at each episode boundary.
    start+=delta*10
    const [episode,file]=id.split(':')
    return {id,episode,file,start,end:start+duration*10,kind:kinds[type],text,original:original||undefined,track}
  })
}

const toCN = Converter({from:'tw',to:'cn'})
const characters = new Map<string,string>()
// Carry original character indices through normalization for accurate highlighting.
function fold(text: string) {
  const raw = Array.from(text)
  const map:number[] = []
  let key = ''
  raw.forEach((char,index) => {
    let word=characters.get(char)
    if(word===undefined){
      word=toCN(char.normalize('NFKC')).toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')
      characters.set(char,word)
    }
    key += word
    for(let i=0;i<word.length;i++) map.push(index)
  })
  return {key,raw,map}
}
const aliases = new Map(Object.entries({
  '我明白了':'我懂的','我明白':'我懂的','我懂了':'我懂的','わかります':'我懂的',
  '再生产':'我重造','再生産':'我重造','アタシ再生産':'我重造','アタシ再生产':'我重造',
  '香蕉':'banana','神楽ひかり':'神乐光','我再生产':'我重造','愛城華恋':'爱城华恋',
  'karen':'华恋','hikari':'小光','星光舞台':'星光闪耀的舞台'
}).map(([from,to])=>[fold(from).key,fold(to).key]))
export function clock(time:number){
  const t=Math.floor(time/1000)
  const mmss=[Math.floor(t/60)%60,t%60].map(x=>String(x).padStart(2,'0')).join(':')
  return t<3600 ? mmss : Math.floor(t/3600)+':'+mmss
}
export function inScope(episode:string,scope:string){
  return scope==='all'||(scope==='tv'&&episode.startsWith('ep'))||scope===episode
}
export function createIndex(cues:Cue[],picks:string[]=[]) {
  // The catalog is in episode order, with time stamps local to each episode.
  const all=cues.map((cue,position)=>({cue,position,...fold(cue.text),
    original:cue.original?fold(cue.original).key:'',rank:picks.indexOf(cue.id)}))
  return (query:string,sort:Sort='smart',scope='all')=>{
    const scoped=scope==='all'?all:all.filter(({cue})=>inScope(cue.episode,scope))
    const words = [...new Set(query.trim().split(/\s+/).map(x=>fold(x).key).filter(Boolean))]
    const phrase=words.join('')
    const alias=aliases.get(phrase)??''
    const bridges = new Map<string,string>()
    // A continuous search phrase can span two nearby cues on the same track.
    if(phrase.length>=4){
      const previous = new Map<string,typeof all[number]>()
      for(const entry of scoped){
        const channel=entry.cue.track??entry.cue.kind
        const prev = previous.get(channel)
        previous.set(channel,entry)
        if(!prev || prev.cue.episode!==entry.cue.episode || entry.cue.start-prev.cue.end>3000 || prev.key.includes(phrase) || entry.key.includes(phrase))continue
        const at=(prev.key+entry.key).indexOf(phrase)
        if(at<0) continue
        bridges.set(prev.cue.id,prev.key.slice(at))
        bridges.set(entry.cue.id,entry.key.slice(0,phrase.length-(prev.key.length-at)))
      }
    }
    return scoped.flatMap(({cue,position,raw,key,map,rank,original})=>{
      const direct=words.every(w=>key.includes(w))
      const translated=!direct && !!original && words.every(w=>original.includes(w))
      const related=!direct && !translated && !!alias && key.includes(alias)
      const bridge=!direct&&!related?bridges.get(cue.id):undefined
      if(!direct&&!translated&&!related&&!bridge)return []
      const marks=new Set<number>()
      for(const term of translated?[key]:related?[alias]:bridge?[bridge]:words) {
        for(let i=key.indexOf(term);i>=0;i=key.indexOf(term,i+1)) {
          for(let j=i;j<i+term.length;j++)marks.add(map[j])
        }
      }
      const parts:{text:string,hit:boolean}[]=[]
      raw.forEach((ch,i)=>{
        const hit=marks.has(i)
        if(parts.at(-1)?.hit===hit)parts.at(-1)!.text+=ch
        else parts.push({text:ch,hit})
      })
      const priority=!phrase?(rank<0?picks.length:rank):related?4:bridge?5:
        key===phrase?0:key.startsWith(phrase)?1:key.includes(phrase)?2:3
      return [{cue,position,priority,parts,related,bridge}]
    }).sort((a,b)=> (sort==='smart'?a.priority-b.priority:0) ||
      (a.position-b.position)*(sort==='late'?-1:1))
  }
}
