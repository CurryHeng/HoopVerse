import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdirSync,writeFileSync,readFileSync,mkdtempSync,rmSync,copyFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,dirname} from 'node:path'

test('CD requires a published source, preserves admin changes and never rewinds a newer publication',async t=>{
  const root=mkdtempSync(join(tmpdir(),'hoopverse-cd-'))
  t.after(()=>{
    assert.equal(dirname(root),tmpdir())
    rmSync(root,{recursive:true,force:true})
  })
  const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8',stdio:'pipe'}).trim()
  git('init','-q','-b','master')
  git('config','user.name','Test')
  git('config','user.email','cd@example.org')
  git('config','core.autocrlf','false')
  for(const folder of ['cloud','images','data','css','js'])mkdirSync(join(root,folder))
  copyFileSync(new URL('pages.mjs',import.meta.url),join(root,'cloud/pages.mjs'))
  const put=(file,value)=>writeFileSync(join(root,file),value)
  for(const file of ['index.html','contribute.html','image-search.html','js/cloud.js','js/main.js',
    'js/auth.js','js/review.js','js/contribute.js','js/image-search.js','css/style.css','css/contribute.css',
    'css/image-search.css','images/basketball-placeholder.svg'])put(file,'new site')
  put('data/players.json','[]')
  put('.env','secret')
  git('add','cloud/pages.mjs','index.html')
  git('commit','-qm','source')
  const source=git('rev-parse','HEAD')
  git('update-ref','refs/remotes/origin/master',source)
  const build=()=>execFileSync(process.execPath,['cloud/pages.mjs','--release'],{cwd:root,stdio:'pipe'})
  assert.throws(build,/published|gh-pages/)
  const {stagePages}=await import('./cd-pages.mjs')
  const publish=(title)=>{
    put('data/players.json',JSON.stringify([{id:1,name:title,profileImage:'images/new.jpg',actionGif:'images/new.jpg'}]))
    put('images/new.jpg',title)
    git('add','data/players.json','images/new.jpg')
    const rev=git('commit-tree',git('write-tree'),'-m',title)
    git('update-ref','refs/remotes/origin/gh-pages',rev)
    return rev
  }
  const first=publish('Admin one')
  git('update-ref','refs/heads/gh-pages',first)
  const saved=git('write-tree')
  const initial=stagePages(root)
  assert.equal(git('write-tree'),saved)
  assert.equal(git('rev-parse',initial.commit+'^'),first)
  assert.equal(git('show',initial.commit+':js/main.js'),'new site')
  assert.equal(git('show',initial.commit+':images/new.jpg'),'Admin one')
  assert.equal(git('show',initial.commit+':CNAME'),'basketball.curry.xin')
  assert.ok(!git('ls-tree','-r','--name-only',initial.commit).includes('.env'))
  const second=publish('Admin two')
  git('update-ref','refs/heads/gh-pages',second)
  assert.throws(()=>git('push','.',initial.commit+':refs/heads/gh-pages'),/rejected/)
  const retry=stagePages(root)
  assert.equal(initial.version,retry.version)
  assert.equal(git('show',retry.commit+':images/new.jpg'),'Admin two')
  assert.equal(JSON.parse(git('show',retry.commit+':data/players.json'))[0].name,'Admin two')
  git('update-ref','refs/remotes/origin/gh-pages',retry.commit)
  assert.equal(stagePages(root).commit,null)
  put('js/main.js','updated javascript')
  assert.notEqual(stagePages(root).version,retry.version)
  assert.equal(readFileSync(join(root,'.env'),'utf8'),'secret')
})

test('CD updates only code with short-lived credentials and skips an identical revision',async t=>{
  const {syncApi}=await import('./cd-api.mjs')
  const requests=[]
  let revision='previous'
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    if(url.endsWith('/health'))return Response.json({service:'basketball-api',success:true,revision})
    if(url.endsWith('/players'))return Response.json({success:true,data:[{id:1}]})
    if(!url.endsWith('/capi/credential'))throw Error('unexpected network request')
    requests.push(options.method)
    return Response.json({data:{TmpSecretId:'id',TmpSecretKey:'secret',Token:'temporary'}})
  })
  const run=async(next,env)=>{
    assert.equal(env.CLOUDBASE_DEPLOY_KEY,undefined)
    assert.equal(env.TENCENTCLOUD_SESSIONTOKEN,'temporary')
    revision=next
  }
  process.env.CLOUDBASE_DEPLOY_KEY='fake'
  t.after(()=>{delete process.env.CLOUDBASE_DEPLOY_KEY})
  await syncApi('updated',run)
  await syncApi('updated',run)
  assert.deepEqual(requests,['POST'])
  await assert.rejects(syncApi('failed',async()=>{throw Error('upload failed')}),/upload failed/)
  assert.equal(revision,'updated')
})

test('API release checks the actual running revision and never accepts a failed health response',async()=>{
  const {apiReady}=await import('./cd-api.mjs')
  const health={success:true,service:'basketball-api',revision:'new'}
  assert.equal(apiReady(health,'new'),true)
  assert.equal(apiReady(health,'old'),false)
  assert.equal(apiReady({...health,success:false},'new'),false)
  assert.equal(apiReady({...health,service:'other'},'new'),false)
})

test('a failed deployment check times out, transient failures can recover',async()=>{
  const {waitUntil}=await import('./cd-check.mjs')
  let n=0
  await waitUntil('test',async()=>{if(++n===1)throw Error('offline');return n===3},3,1)
  assert.equal(n,3)
  await assert.rejects(waitUntil('test',async()=>false,2,1),/test/)
})
