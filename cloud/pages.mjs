// Explicit allowlist, including only the public images referenced by players.json.
import {readFileSync,copyFileSync,mkdirSync,writeFileSync,existsSync} from 'node:fs'
import {dirname,join} from 'node:path'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
const root=fileURLToPath(new URL('../',import.meta.url))
const preview=process.argv.includes('--preview')
const dest=join(root,'cloud','dist',(preview?'preview-':'pages-')+Date.now())
// Rebuilds inherit the published snapshot, including assets absent from the source branch.
const git=(...args)=>execFileSync('git',args,{cwd:root,maxBuffer:10*1024*1024})
const snapshot=existsSync(join(root,'.git')) && git('branch','-r','--list','origin/gh-pages').length
  ? git('rev-parse','origin/gh-pages').toString().trim() : null
const published=snapshot && git('ls-tree',snapshot,'data/players.json').length
if(process.argv.includes('--release')){
  assert(!preview && published,'Release requires published gh-pages/data/players.json')
}
const manifest=published?git('show',snapshot+':data/players.json'):readFileSync(join(root,'data','players.json'))
const players=JSON.parse(manifest.toString('utf8'))
if(process.argv.includes('--release'))assert(Array.isArray(players)&&players.length,'Empty published player list')
const files=['index.html','contribute.html','image-search.html','js/cloud.js','js/main.js','js/auth.js','js/review.js',
  'js/contribute.js','js/image-search.js','css/style.css','css/contribute.css','css/image-search.css','images/basketball-placeholder.svg']
const media=new Set()
for(const p of players)for(const path of [p.profileImage,p.actionGif]){
  assert.match(path,/^(images|gifs)\/[\w-]+\.(png|jpg|webp|gif|jpeg|svg)$/i)
  media.add(path)
  files.push(path)
}
assert(!existsSync(dest))
for(const name of new Set(files)){
  const target=join(dest,name)
  mkdirSync(dirname(target),{recursive:true})
  if(preview && name==='js/cloud.js') {
    const source=readFileSync(join(root,name),'utf8')
    const endpoint=source.match(/window\.API_BASE = '(https:\/\/[^']+)';/)[1]
    writeFileSync(target,'window.API_BASE = '+JSON.stringify(endpoint)+';\n'+source)
  } else if(published&&media.has(name))writeFileSync(target,git('show',snapshot+':'+name))
  else copyFileSync(join(root,name),target)
}
mkdirSync(join(dest,'data'))
writeFileSync(join(dest,'data','players.json'),manifest)
writeFileSync(join(dest,'CNAME'),'basketball.curry.xin\n')
writeFileSync(join(dest,'.nojekyll'),'')
writeFileSync(join(dest,'image_search.html'),'<meta charset="UTF-8"><meta http-equiv="refresh" content="0; URL=image-search.html">')
console.log(dest)
