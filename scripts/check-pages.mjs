/** Verify the exact, static payload sent to GitHub Pages. No network or source videos. */
import assert from 'node:assert/strict'
import {lstatSync, readFileSync, readdirSync} from 'node:fs'
import {gzipSync} from 'node:zlib'
import {episodes,readCatalog} from './catalog.mjs'

const root='dist/'
const maxBytes=1_000_000_000
const html=readFileSync(root+'index.html','utf8')
const prefix=new URL('https://pages.test/revue-searcher/')
const expected=new Set(['index.html','hero.webp','crown.svg','title.woff2','stars.svg','Third-party.txt','Font-LICENSE.txt'])
const catalog=readCatalog('public')
assert.deepEqual(readCatalog(root),catalog,'Stale or incomplete indexes in dist')
for(const episode of episodes)expected.add(episode+'/index.json')
for(const c of catalog){
  for(const thumb of ['', 'thumb/'])expected.add(c.episode+'/'+thumb+c.file+'.webp')
}

// Absolute URLs rooted at / will lose the repository prefix on a project site.
function relativeFile(url,base=prefix){
  const resolved=new URL(url,base)
  assert(resolved.href.startsWith(prefix.href) && !url.startsWith('/'),'Non-portable URL: '+url)
  return resolved.href.slice(prefix.href.length)
}
let scripts=0,scriptBytes=0,gzipped=0
for(const [,href] of html.matchAll(/(?:href|src)="([^"]+)"/g)){
  const path=relativeFile(href)
  if(path==='crown.svg')continue
  assert(/^assets\/[\w-]+\.(js|css)$/.test(path),'Unexpected resource '+path)
  expected.add(path)
  if(!path.endsWith('.js'))continue
  scripts++
  const js=readFileSync(root+path,'utf8')
  assert(!js.includes('__CUES__'),'Unresolved catalog')
  assert(!/file:\/\/|\b[A-Z]:\\\\/.test(js),'Local URL in bundle')
  const ids=new Set(js.match(/(?:ep\d\d|movie):(?:\d+|t\d+|en\d+)/g))
  for(const c of catalog)assert(ids.has(c.id),'Missing from browser search: '+c.id)
  const assets=new Set(Array.from(js.matchAll(/new URL\("([^"]+)"/g),m=>m[1])
    .filter(u=>/\.(?:webp|svg|woff2)$/.test(u)).map(u=>relativeFile(u,new URL(path,prefix))))
  for(const file of ['hero.webp','stars.svg','title.woff2'])assert(assets.has(file),'Missing relative path to '+file)
  scriptBytes+=Buffer.byteLength(js)
  gzipped+=gzipSync(js).length
}
assert.equal(scripts,1,'Expected the portable, self-contained search script')

const totals={screenshots:0,thumbnails:0,other:0}
const count=expected.size
let largest=0
function visit(folder){
  for(const name of readdirSync(root+folder)){
    const file=folder+name
    const st=lstatSync(root+file)
    assert(!st.isSymbolicLink(),'Link in deployment: '+file)
    if(st.isDirectory()){visit(file+'/');continue}
    assert(st.isFile()&&st.nlink===1,'Not a regular single file: '+file)
    assert(expected.delete(file),'Unexpected file in deployment: '+file)
    assert(st.size>0 && st.size<100_000_000,'Invalid size: '+file)
    if(!file.startsWith('assets/')&&file!=='index.html'){
      assert.equal(st.size,lstatSync('public/'+file).size,'Truncated file: '+file)
    }
    largest=Math.max(largest,st.size)
    const kind=file.includes('/thumb/')?'thumbnails':/^(ep\d\d|movie)\/.*webp$/.test(file)?'screenshots':'other'
    totals[kind]+=st.size
  }
}
visit('')
assert.equal(expected.size,0,'Missing files: '+[...expected].slice(0,6).join(', '))
const used=Object.values(totals).reduce((a,b)=>a+b,0)
assert(used<=maxBytes,'Pages published size over 1 GB')
const mb=n=>(n/1e6).toFixed(2)+' MB'
console.log('Pages preflight passed for',episodes.length,'sources,',catalog.length,'cues,',count,'files')
console.log('Screenshots',mb(totals.screenshots),'· Thumbnails',mb(totals.thumbnails),'· Other',mb(totals.other))
console.log('Largest file',mb(largest),'· Script',mb(scriptBytes),'· Gzip estimate',mb(gzipped))
console.log('Site',used,'bytes /',mb(used),'· Remaining',mb(maxBytes-used))
