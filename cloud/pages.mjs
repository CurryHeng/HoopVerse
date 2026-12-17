// Explicit allowlist, including only the public images referenced by players.json.
import {readFileSync,copyFileSync,mkdirSync,writeFileSync,existsSync} from 'node:fs'
import {dirname,join} from 'node:path'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
const root=fileURLToPath(new URL('../',import.meta.url))
const preview=process.argv.includes('--preview')
const dest=join(root,'cloud','dist',(preview?'preview-':'pages-')+Date.now())
const players=JSON.parse(readFileSync(join(root,'data','players.json'),'utf8'))
const files=['index.html','contribute.html','image-search.html','js/cloud.js','js/main.js','js/auth.js',
  'js/contribute.js','js/image-search.js','css/style.css','css/contribute.css','css/image-search.css','images/basketball-placeholder.svg']
for(const p of players)for(const path of [p.profileImage,p.actionGif]){
  assert.match(path,/^(images|gifs)\/[\w-]+\.(png|jpg|webp|gif|jpeg|svg)$/i)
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
  } else copyFileSync(join(root,name),target)
}
writeFileSync(join(dest,'CNAME'),'basketball.curry.xin\n')
writeFileSync(join(dest,'.nojekyll'),'')
writeFileSync(join(dest,'image_search.html'),'<meta charset="UTF-8"><meta http-equiv="refresh" content="0; URL=image-search.html">')
console.log(dest)
