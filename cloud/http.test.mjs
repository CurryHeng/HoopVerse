import assert from 'node:assert/strict'
import test from 'node:test'
import {existsSync} from 'node:fs'
import {once} from 'node:events'

test('blocks unauthorized uploads, admin bypass, malicious origin and invalid credentials',async t=>{
  assert.ok(existsSync(new URL('api/index.js',import.meta.url)))
  const {app}=await import('./api/index.js')
  const server=app.listen(0,'127.0.0.1')
  t.after(()=>server.close())
  await once(server,'listening')
  const get=(path,options)=>fetch('http://127.0.0.1:'+server.address().port+'/api/'+path,options)
  assert.equal((await get('gallery',{method:'POST'})).status,401)
  assert.equal((await get('admin/users',{headers:{authorization:'Bearer bad'}})).status,401)
  assert.equal((await get('health',{headers:{origin:'https://random.invalid'}})).status,403)
  const insecure = {origin:'http://basketball.curry.xin'}
  const read = await get('players',{method:'OPTIONS',headers:insecure})
  assert.equal(read.status,204)
  assert.equal(read.headers.get('access-control-allow-methods'),'GET, OPTIONS')
  assert.equal((await get('gallery',{method:'POST',headers:insecure})).status,403)
  assert.equal((await get('auth/me',{headers:insecure})).status,403)
  assert.equal((await get('players',{headers:{...insecure,authorization:'Bearer test'}})).status,403)
  assert.equal((await get('auth/register',{method:'POST',headers:{'content-type':'application/json'},body:'{"username":"<x>","password":"a"}'})).status,400)
  assert.equal((await get('auth/me')).status,401)
  assert.equal((await get('admin/ai-status')).status,401)
})
test('school diagnostic never contacts a cleartext API or sends credentials',async t=>{
  const {probeSchool} = await import('./api/coach.js')
  let request
  t.mock.method(globalThis,'fetch',async (url,opts)=>{
    request=new Request(url,opts)
    return new Response('',{status:401})
  })
  assert.equal((await probeSchool()).status,401)
  assert.equal(request.url,'https://aigw.dlut.edu.cn/v1/models')
  assert.equal(request.headers.has('authorization'),false)
  assert.equal(request.redirect,'error')
})
test('scores are bounded and respond to style; invalid measurements rejected',async()=>{
  assert.ok(existsSync(new URL('api/talent.js',import.meta.url)))
  const {analyze,profile}=await import('./api/talent.js')
  assert.throws(()=>profile({height:'x',weight:80}))
  const a=analyze(profile({height:185,weight:78,playStyle:['三分']}))
  assert.ok(a.scores.shooting<=99)
  assert.ok(a.totalScore>0)
  assert.ok(a.matchedStarActive.name)
  assert.notEqual(analyze(profile({height:215,weight:120,playStyle:['防守']})).matchedStar,a.matchedStar)
})
