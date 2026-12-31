<script setup lang="ts">
import { ref, computed, nextTick, watch, onMounted, onBeforeUnmount } from 'vue'
import { Heart, Sun, Moon, Search, X, Shuffle, ArrowUpDown, ChevronDown, Copy, Download,
  Music2, ChevronLeft, ChevronRight, Check, ArrowUp, Expand, TextQuote,
  SearchX, MessageCircle, LayoutGrid, Captions, Tv } from '@lucide/vue'
import { createIndex, clock, unpackCatalog, type Sort, type Cue } from './search'

const cues = unpackCatalog(__CUES__)
const picks = [
  'ep01:282','ep02:026','movie:1424','ep07:224','ep12:254','ep05:286','ep03:234','ep04:159',
  'ep10:187','movie:420','ep08:221','ep06:286','ep09:246','ep11:257','ep01:294','movie:1567',
  'ep01:039','ep12:195','ep05:289','ep02:028','movie:398','ep09:289','ep04:108','ep01:258',
  'movie:1610','movie:1540','movie:985','movie:423','movie:1490',
  ...['120','275','246','290','035','043','114','286','264','243','201','068','150','205','281','191','270','038','279','125'].map(id=>'ep01:'+id)
]
const search = createIndex(cues,picks)
const img = (c:Cue,thumb=false) => './'+c.episode+'/'+(thumb?'thumb/':'')+c.file+'.webp'
const scopeNames:Record<string,string>={
  all:'全部作品', tv:'TV 全 12 集',
  ...Object.fromEntries(Array.from({length:12},(_,i)=>['ep'+String(i+1).padStart(2,'0'),'TV 第 '+(i+1)+' 集'])),
  movie:'2021 剧场版'
}
const params=new URLSearchParams(location.search)
const initialScope=params.get('ep')??'all'
const scope=ref(Object.hasOwn(scopeNames,initialScope)?initialScope:'all')
const initialType=params.get('type')
function read(key:string) { try{return localStorage.getItem('revue:'+key)}catch{return null} }
function save(key:string,value:string) { try{localStorage.setItem('revue:'+key,value)}catch{notify('当前浏览器无法保存设置')} }
function readFavs():string[]{
  try{
    const library=read('library')
    const ids=new Set<string>(library?JSON.parse(library):JSON.parse(read('ep01')||'[]').map((id:string)=>'ep01:'+id))
    return cues.map(c=>c.id).filter(id=>ids.has(id))
  }catch{return []}
}
const dark = ref(read('appearance')==='dark')
const saved = ref(readFavs())
const onlySaved = ref(false)
const sort = ref<Sort>('smart')
const category = ref<'all' | Cue['kind']>(initialType==='song'||initialType==='title'||initialType==='line'?initialType:'all')
const query = ref(params.get('q')??'')
const input = ref<HTMLInputElement>()
const gridTop = ref<HTMLElement>()
const dropdown = ref<HTMLElement>()
const popup = ref<HTMLDialogElement>()
const current = ref<Cue>()
const sortOpen = ref(false)
const showTop = ref(false)
const toast = ref('')
const toastError = ref(false)
const shown = ref(24)
const sentinel = ref<HTMLDivElement>()
const examples = ['舞台少女','我懂的','再生产','约定','Starlight']
const labels={line:'对白',song:'歌词',title:'字卡'}
const matches=computed(()=>search(query.value,sort.value,scope.value))
const results = computed(()=>onlySaved.value?matches.value.filter(({cue})=>saved.value.includes(cue.id)):matches.value)
const tabs = computed(()=>[
  {value:'all',label:'全部',icon:LayoutGrid,count:results.value.length},
  {value:'line',label:'对白',icon:MessageCircle,count:results.value.filter(r=>r.cue.kind==='line').length},
  {value:'song',label:'歌词',icon:Music2,count:results.value.filter(r=>r.cue.kind==='song').length},
  {value:'title',label:'字卡',icon:Captions,count:results.value.filter(r=>r.cue.kind==='title').length}
] as const)
const sorts = computed(()=>[
  {key:'smart',label:query.value.trim()?'相关度优先':'精选优先'},
  {key:'early',label:'剧情正序'}, {key:'late',label:'剧情倒序'}
] as const)
const filtered = computed(()=>results.value.filter(({cue})=>category.value==='all'||category.value===cue.kind))
const visible = computed(()=>filtered.value.slice(0,shown.value))
const activeIndex=computed(()=>cues.findIndex(c=>c.id===current.value?.id))
function neighbor(n:number){
  const c=cues[activeIndex.value+n]
  return c?.episode===current.value?.episode ? c : undefined
}
let timer:ReturnType<typeof setTimeout>
function notify(text:string,error=false) {
  clearTimeout(timer);toast.value=text;toastError.value=error
  timer=setTimeout(()=>toast.value='',2400)
}
function favorite(c:Cue) {
  const had=saved.value.includes(c.id)
  saved.value=had?saved.value.filter(id=>id!==c.id):[...saved.value,c.id]
  notify(had?'已取消收藏':'已加入我的收藏')
  save('library',JSON.stringify(saved.value))
}
function setQuery(q:string) {
  query.value=q
  input.value?.focus({preventScroll:true})
}
function home(toSaved=false) {
  onlySaved.value=toSaved;query.value='';category.value='all';sort.value='smart';scope.value='all'
  window.scrollTo({top:0})
}
function submit(){
  if(!query.value.trim()){input.value?.focus();return}
  input.value?.blur()
  if(innerWidth<740)gridTop.value?.scrollIntoView({behavior:'smooth'})
}
function open(c:Cue){
  current.value=c
  nextTick(()=>{ if(!popup.value?.open)popup.value?.showModal() })
}
function random(){
  const pool=filtered.value
  if(pool.length)open(pool[Math.floor(Math.random()*pool.length)].cue)
}
function step(n:number) {
  const c=neighbor(n)
  if(c)open(c)
}
async function copyText(c:Cue){
  try{await navigator.clipboard.writeText(c.text);notify('已复制台词')}
  catch{notify('请选中台词后手动复制',true)}
}
async function png(c:Cue) {
  const source=new Image()
  source.src=img(c);await source.decode()
  const canvas=document.createElement('canvas')
  canvas.width=source.naturalWidth;canvas.height=source.naturalHeight
  canvas.getContext('2d')!.drawImage(source,0,0)
  return new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('PNG')), 'image/png'))
}
async function copyImage(c:Cue) {
  try {
    if(!navigator.clipboard?.write || !window.ClipboardItem)throw Error('Unsupported')
    await navigator.clipboard.write([new ClipboardItem({'image/png':png(c)})])
    notify('已复制高清截图')
  } catch {
    open(c); notify('请长按或右键复制原图，也可以点击下载',true)
  }
}
const filename=(c:Cue)=>'Revue-'+(c.episode==='movie'?'Movie2021':'TV'+c.episode.slice(2))+'-'+clock(c.start).replaceAll(':','-')+'-'+c.file+'.webp'
function handleKey(e:KeyboardEvent) {
  if(e.isComposing||e.ctrlKey||e.altKey||e.metaKey)return
  if(popup.value?.open){
    if(e.key==='ArrowLeft')step(-1)
    if(e.key==='ArrowRight')step(1)
    return
  }
  if(e.key==='Escape'){sortOpen.value=false;input.value?.blur()}
  if(e.key==='/'&&document.activeElement!==input.value){e.preventDefault();input.value?.focus()}
}
function closeMenu(e:Event){if(!dropdown.value?.contains(e.target as Node))sortOpen.value=false}
function homeScroll(){window.scrollTo({top:0,behavior:'smooth'})}
function onScroll(){showTop.value=scrollY>540}
let observer:IntersectionObserver
onMounted(()=>{
  document.addEventListener('keydown',handleKey)
  document.addEventListener('click',closeMenu)
  window.addEventListener('scroll',onScroll,{passive:true})
  observer=new IntersectionObserver(([entry])=>{if(entry?.isIntersecting)shown.value+=24},{rootMargin:'450px'})
  observer.observe(sentinel.value!)
})
onBeforeUnmount(()=>{
  document.removeEventListener('keydown',handleKey)
  document.removeEventListener('click',closeMenu)
  window.removeEventListener('scroll',onScroll)
  observer?.disconnect();clearTimeout(timer)
})
watch(dark,v=>save('appearance',v?'dark':'light'))
watch([query,category,sort,onlySaved,scope],()=>{shown.value=24})
watch([query,scope,category],([q,ep,type])=>{
  if(location.protocol==='file:')return
  const url=new URL(location.href)
  if(q)url.searchParams.set('q',q);else url.searchParams.delete('q')
  if(ep!=='all')url.searchParams.set('ep',ep);else url.searchParams.delete('ep')
  if(type!=='all')url.searchParams.set('type',type);else url.searchParams.delete('type')
  history.replaceState(null,'',url)
})
</script>

<template>
<div class="page" :class="{dark}">
  <header><div class="wrap top">
    <button class="brand" aria-label="回到首页" @click="home()"><img src="/crown.svg" alt="">Revue Searcher</button>
    <nav>
      <button class="favs" :aria-pressed="onlySaved" @click="home(!onlySaved)">
        <Heart :fill="onlySaved?'currentColor':'none'"/>我的收藏<span v-if="saved.length">{{saved.length}}</span>
      </button>
      <i class="divider"></i>
      <button class="icon theme" :aria-label="dark?'切换浅色模式':'切换深色模式'" :title="dark?'切换浅色模式':'切换深色模式'" @click="dark=!dark"><Sun v-if="dark"/><Moon v-else/></button>
    </nav>
  </div></header>
  <section class="hero">
    <div class="art"></div>
    <div class="wrap stage">
      <div class="eyebrow"><span>{{scope==='all'?'TV 全 12 集 ＋ 2021 剧场版':scopeNames[scope]}}</span><i></i><b>REVUE STARLIGHT</b></div>
      <h1>少女<span>☆</span>歌剧<span class="space"></span>台词搜索器</h1>
      <form @submit.prevent="submit">
        <Search class="mag"/>
        <input ref="input" v-model="query" aria-label="搜索台词或歌词" :placeholder="onlySaved?'搜索收藏的台词或歌词…':'输入台词或歌词找截图…'" type="text" inputmode="search" enterkeyhint="search" autocomplete="off">
        <button v-if="query" type="button" class="erase icon" aria-label="清空搜索" @click="setQuery('')"><X/></button>
        <kbd v-else>/</kbd>
        <button class="find" type="submit">搜索</button>
      </form>
      <div class="suggest"><span>试试搜</span><button v-for="e in examples" :key="e" @click="setQuery(e)">{{ e }}</button></div>
    </div>
  </section>

  <main class="wrap" ref="gridTop">
    <div v-if="onlySaved" class="collection"><h2>我的收藏</h2><button @click="home()">查看全部台词 <ChevronRight/></button></div>
    <div class="toolbar">
      <div class="tabs" aria-label="台词类型">
        <button v-for="tab in tabs" :key="tab.value" :aria-pressed="category===tab.value" @click="category=tab.value">
          <component :is="tab.icon"/>{{tab.label}}<span>{{tab.count}}</span>
        </button>
      </div>
      <div class="options">
        <label class="episode" :class="{selected:scope!=='all'}">
          <Tv/>
          <select v-model="scope" aria-label="按集数筛选">
            <option v-for="(label,id) in scopeNames" :key="id" :value="id">{{label}}</option>
          </select>
          <ChevronDown class="caret"/>
        </label>
        <i class="divider"></i>
        <button class="shuffle" title="随机一句" aria-label="随机一句" :disabled="!filtered.length" @click="random"><Shuffle/><span>随机一句</span></button>
        <i class="divider"></i>
        <div ref="dropdown" class="sort">
          <button :aria-expanded="sortOpen" aria-label="切换排序" @click="sortOpen=!sortOpen">
            <ArrowUpDown/><span>{{sorts.find(s=>s.key===sort)?.label}}</span><ChevronDown class="caret"/>
          </button>
          <div v-if="sortOpen" class="menu">
            <button v-for="s in sorts" :key="s.key" :aria-pressed="sort===s.key" @click="sort=s.key;sortOpen=false">{{s.label}}<Check v-if="sort===s.key"/></button>
          </div>
        </div>
      </div>
    </div>
    <section class="grid" aria-label="搜索结果">
      <article v-for="{cue:c,parts,related,bridge} in visible" :key="c.id">
        <button class="shot" :class="{cinema:c.episode==='movie'}" @click="open(c)" :aria-label="'预览 '+scopeNames[c.episode]+' '+c.text">
          <img :src="img(c,true)" :alt="c.text" loading="lazy" width="480" :height="c.episode==='movie'?202:270">
          <span v-if="c.kind!=='line'" class="song"><Music2 v-if="c.kind==='song'"/><Captions v-else/>{{labels[c.kind]}}</span>
          <Expand class="expand"/>
        </button>
        <div class="details">
          <button class="caption" :title="c.text" @click="open(c)">
            <template v-for="(p,i) in parts" :key="i"><mark v-if="p.hit">{{p.text}}</mark><template v-else>{{p.text}}</template></template>
            <span v-if="related||bridge" class="similar">{{bridge?'跨句':'别称'}}</span>
          </button>
          <div class="meta">
            <button class="time" @click="open(c)" :title="scopeNames[c.episode]+' · '+clock(c.start)">
              <span>{{c.episode==='movie'?'剧场版':'EP '+c.episode.slice(2)}}</span><time>{{clock(c.start)}}</time>
            </button>
            <div class="actions">
              <button class="icon" :aria-pressed="saved.includes(c.id)" :title="saved.includes(c.id)?'取消收藏':'收藏'" @click="favorite(c)"><Heart :fill="saved.includes(c.id)?'currentColor':'none'"/></button>
              <button class="icon" title="复制图片" @click="copyImage(c)"><Copy/></button>
              <a class="icon" title="下载原图" :href="img(c)" :download="filename(c)"><Download/></a>
            </div>
          </div>
        </div>
      </article>
    </section>
    <div ref="sentinel" class="end">
      <template v-if="!filtered.length">
        <Heart v-if="onlySaved&&!saved.length"/><SearchX v-else/>
        <h2>{{onlySaved&&!saved.length?'还没有收藏':'没有找到匹配的台词'}}</h2>
        <p>{{onlySaved&&!saved.length?'点击截图下方的爱心，就可以在这里找到它。':'可以换个短一点的关键词，或清除筛选。'}}</p>
        <button @click="home()">查看全部台词</button>
      </template>
      <button v-else-if="visible.length<filtered.length" @click="shown+=24">加载更多</button>
      <span v-else>已显示全部 {{filtered.length}} 条</span>
    </div>
  </main>
  <footer>Revue Searcher &nbsp; · &nbsp; TV 全 12 集 ＋ 2021 剧场版 &nbsp; · &nbsp; 非官方同人项目</footer>
  <button v-show="showTop" class="up icon" aria-label="回到顶部" @click="homeScroll"><ArrowUp/></button>
  <dialog ref="popup" aria-label="原图预览" @click.self="popup?.close()" @close="current=undefined">
    <div v-if="current" class="viewer">
      <div class="viewtop">
        <span>{{scopeNames[current.episode]}}</span> <span>{{labels[current.kind]}}</span>
        <time>{{clock(current.start)}} – {{clock(current.end)}}</time>
        <button class="icon" title="关闭" @click="popup?.close()"><X/></button>
      </div>
      <img class="large" :class="{cinema:current.episode==='movie'}" :key="current.id" :src="img(current)" :alt="current.text">
      <div class="quote">
        {{current.text}}<button class="icon" title="复制台词" @click="copyText(current)"><TextQuote/></button>
        <small v-if="current.original" lang="en">{{current.original}}</small>
      </div>
      <div class="viewactions">
        <button :disabled="!neighbor(-1)" title="上一句（←）" @click="step(-1)"><ChevronLeft/>上一句</button>
        <button :disabled="!neighbor(1)" title="下一句（→）" @click="step(1)">下一句<ChevronRight/></button>
        <div class="spacer"></div>
        <button :aria-pressed="saved.includes(current.id)" title="收藏" @click="favorite(current)"><Heart :fill="saved.includes(current.id)?'currentColor':'none'"/></button>
        <a :href="img(current)" :download="filename(current)" title="下载原图"><Download/><span>下载原图</span></a>
        <button class="primary" title="复制图片" @click="copyImage(current)"><Copy/>复制图片</button>
      </div>
    </div>
    <div v-if="toast" class="toast" role="status"><Check v-if="!toastError"/>{{toast}}</div>
  </dialog>
  <div v-if="toast&&!current" class="toast" role="status"><Check v-if="!toastError"/>{{toast}}</div>
</div>
</template>
