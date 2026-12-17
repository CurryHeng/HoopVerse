import {readFileSync,existsSync,copyFileSync,mkdirSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import {execFileSync} from 'node:child_process'
import {join,dirname,resolve} from 'node:path'
test('preview build uses only cloud endpoints without serving local files or secrets',()=>{
  const dir = execFileSync(process.execPath,['cloud/pages.mjs','--preview'],{
    cwd:new URL('../',import.meta.url),encoding:'utf8'
  }).trim()
  for(const name of ['.env','uploads','data/basketball.db','cloud','backend'])assert.equal(existsSync(join(dir,name)),false)
  const players=JSON.parse(readFileSync(join(dir,'data','players.json')))
  assert.ok(players.length)
  for(const p of players)for(const key of ['profileImage','actionGif'])assert.ok(existsSync(join(dir,p[key])))
  const context={location:{hostname:'127.0.0.1',protocol:'http:'},window:{}}
  vm.runInNewContext(readFileSync(join(dir,'js','cloud.js'),'utf8'),context)
  assert.match(context.window.API_BASE,/^https:\/\/basketball-.*\.app\.tcloudbase\.com$/)
})
test('rebuilding Pages preserves the deployed manifest and image bytes even with stale local data',t=>{
  const parent=resolve(tmpdir())
  const cwd=mkdtempSync(join(parent,'hoopverse-pages-'))
  t.after(()=>{
    assert.equal(dirname(cwd),parent)
    rmSync(cwd,{recursive:true,force:true})
  })
  const git=(...args)=>execFileSync('git',args,{cwd,encoding:'utf8'}).trim()
  git('init','-q')
  for(const name of ['data','images','cloud','js','css'])mkdirSync(join(cwd,name))
  const asset=Buffer.from([255,216,255,0,13,10,0,20,10])
  const players=[{id:51,name:'New star',profileImage:'images/new.jpg',actionGif:'images/new.jpg'}]
  writeFileSync(join(cwd,'data/players.json'),JSON.stringify(players))
  writeFileSync(join(cwd,'images/new.jpg'),asset)
  git('add','data/players.json','images/new.jpg')
  const tree=git('write-tree')
  const sha=git('-c','user.name=Tester','-c','user.email=test@example.org','commit-tree',tree,'-m','fixture')
  git('update-ref','refs/remotes/origin/gh-pages',sha)
  writeFileSync(join(cwd,'data/players.json'),'[]')
  writeFileSync(join(cwd,'images/new.jpg'),'wrong file')
  for(const file of ['cloud/pages.mjs','index.html','contribute.html','image-search.html','js/cloud.js','js/main.js',
    'js/auth.js','js/review.js','js/contribute.js','js/image-search.js','css/style.css','css/contribute.css',
    'css/image-search.css','images/basketball-placeholder.svg']){
    copyFileSync(new URL('../'+file,import.meta.url),join(cwd,file))
  }
  const dest=execFileSync(process.execPath,['cloud/pages.mjs'],{cwd,encoding:'utf8'}).trim()
  assert.deepEqual(JSON.parse(readFileSync(join(dest,'data/players.json'))),players)
  assert.deepEqual(readFileSync(join(dest,'images/new.jpg')),asset)
})
test('use fresh approvals when available, recover from cloud outage using public JSON',async()=>{
  const ctx={location:{hostname:'basketball.curry.xin',protocol:'https:'},window:{},AbortSignal,
    fetch:async url=>url==='data/players.json'?Response.json([{id:1}]):new Response('',{status:503})}
  vm.runInNewContext(readFileSync(new URL('../js/cloud.js',import.meta.url),'utf8'),ctx)
  assert.equal((await ctx.fetchPlayers())[0].id,1)
  ctx.fetch=async()=>Response.json({success:true,data:[{id:2}]})
  assert.equal((await ctx.fetchPlayers())[0].id,2)
})
test('public pages use HTTPS, local pages still use Flask and media URLs stay valid',()=>{
  const url=new URL('../js/cloud.js',import.meta.url)
  assert.ok(existsSync(url))
  for(const hostname of ['basketball.curry.xin','localhost']){
    const context={location:{hostname,protocol:'https:'},window:{}}
    vm.runInNewContext(readFileSync(url,'utf8'),context)
    if(hostname==='localhost')assert.ok(!context.window.API_BASE)
    else assert.match(context.window.API_BASE,/^https:\/\/basketball-.*\.app\.tcloudbase\.com$/)
    const link='https://example.test/a.jpg?token=123'
    assert.equal(context.mediaSrc(link),link)
    assert.equal(context.mediaSrc('images/a.jpg'),'images/a.jpg')
    assert.equal(context.mediaSrc('javascript:alert(1)'),'')
    assert.equal(context.escapeHTML('<img>'),'&lt;img&gt;')
  }
})
