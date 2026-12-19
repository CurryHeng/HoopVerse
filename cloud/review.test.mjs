import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
process.env.BASKETBALL_ENV='mock'
process.env.CLOUDBASE_APIKEY='mock'
process.env.BALL_GITHUB_TOKEN='mock-git'
const {app}=await import('./api/index.js')
const nativeFetch=fetch
async function client(t,handle,isAdmin=true){
  const server=app.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>server.close())
  t.mock.method(globalThis,'fetch',async(url,opts={})=>{
    const u=new URL(url)
    if(u.pathname.includes('/ball_sessions'))return Response.json([{ball_users:{id:1,is_admin:isAdmin}}])
    const body=typeof opts.body==='string'?JSON.parse(opts.body):opts.body
    return handle(u,opts.method||'GET',body,opts.headers)
  })
  return async(path,body)=>nativeFetch('http://127.0.0.1:'+server.address().port+'/api/'+path,{
    headers:{authorization:'Bearer '+'a'.repeat(64),...(body instanceof FormData?{}:{'content-type':'application/json'})},
    method:body?'POST':'GET',body:body instanceof FormData?body:JSON.stringify(body)})
}
const image=Buffer.from('89504e470d0a1a0a01020304','hex')
test('player album only signs approved portraits and keeps the current cover first',async t=>{
  const api=await client(t,(url,method,body)=>{
    if(url.pathname.includes('/object/sign/')){
      assert.deepEqual(body.paths,['cover.jpg','older.jpg'])
      return Response.json(body.paths.map(path=>({path,signedURL:'https://example.test/'+path})))
    }
    assert.ok(url.pathname.endsWith('/ball_players'))
    const query=url.searchParams
    assert.equal(query.get('ball_image_uploads.status'),'eq.approved')
    assert.equal(query.get('ball_image_uploads.image_type'),'eq.profile')
    assert.equal(query.get('ball_image_uploads.order'),'id.desc')
    assert.equal(query.get('select'),'info->>profileImage,ball_image_uploads(file_path)')
    if(query.get('id')==='eq.2')return Response.json([])
    if(query.get('id')==='eq.3')return Response.json([{profileImage:'images/basketball-placeholder.svg',ball_image_uploads:[]}])
    assert.equal(query.get('id'),'eq.1')
    return Response.json([{profileImage:'cloud:cover.jpg',ball_image_uploads:[
      {file_path:'images/published.png'},{file_path:'cloud:cover.jpg'},
      {file_path:'cloud:older.jpg'},{file_path:'images/published.png'}
    ]}])
  },false)
  assert.deepEqual(await (await api('players/1/photos')).json(),{success:true,photos:[
    'https://example.test/cover.jpg','images/published.png','https://example.test/older.jpg'
  ]})
  assert.equal((await api('players/2/photos')).status,404)
  assert.deepEqual((await (await api('players/3/photos')).json()).photos,[])
  assert.equal((await api('players/bad/photos')).status,400)
})
test('normal users cannot read pending photos, approve, publish or remove cloud copies',async t=>{
  const api=await client(t,()=>assert.fail('should stop at the admin check'),false)
  for(const path of ['admin/gallery','admin/publications'])assert.equal((await api(path)).status,403)
  for(const path of ['admin/gallery/1/approve','admin/gallery/1/reject','admin/publications','admin/publications/verify'])
    assert.equal((await api(path,{})).status,403)
})
test('missing publication token does not fall back to unrelated credentials',async t=>{
  delete process.env.BALL_GITHUB_TOKEN
  t.after(()=>{process.env.BALL_GITHUB_TOKEN='mock-git'})
  const api=await client(t,()=>assert.fail('unexpected external call'))
  assert.equal((await api('admin/publications')).status,503)
})
test('public gallery only signs approved photos and moderation is conditional',async t=>{
  let photo
  const api=await client(t,(url,method,body)=>{
    if(url.pathname.includes('/storages/object/sign/'))return Response.json(body.paths.map(path=>({path,signedURL:'https://example.test/photo'})))
    if(url.pathname.includes('/storages/'))return Response.json({})
    if(!url.pathname.endsWith('/ball_game_photos'))throw Error('unexpected call')
    if(method==='POST')photo={...body,id:1}
    const filter=url.searchParams.get('status')
    if(filter&&filter!=='eq.'+photo.status)return Response.json([])
    if(method==='PATCH')Object.assign(photo,body)
    return Response.json([photo])
  })
  const form=new FormData()
  form.set('file',new Blob([image]),'test.png')
  form.set('title','Game')
  assert.equal((await api('gallery',form)).status,201)
  assert.equal(photo.status,'pending')
  assert.deepEqual((await (await api('gallery')).json()).photos,[])
  assert.equal((await (await api('admin/gallery')).json()).photos.length,1)
  assert.equal((await api('admin/gallery/1/approve',{})).status,200)
  assert.equal((await api('admin/gallery/1/reject',{})).status,409)
  assert.equal((await (await api('gallery')).json()).photos.length,1)
  photo.status='pending'
  assert.equal((await api('admin/gallery/1/reject',{})).status,200)
  assert.deepEqual((await (await api('gallery')).json()).photos,[])
})
test('publishing merges selected stars, retains cloud copy on conflict or Pages delay, retries without duplicating',async t=>{
  const key='12345678-1234-1234-1234-123456789abc.png'
  const info={name:'Star',profileImage:'cloud:'+key,actionGif:'images/a.gif',email:'private'}
  let manifest=[{id:7,name:'Existing',profileImage:'images/a.jpg',actionGif:'gifs/b.gif'}]
  let tree,conflict=true,live=false,commits=0,deleted=false,switched=false,wrongBytes=true
  const api=await client(t,(url,method,body,headers)=>{
    const path=url.pathname
    if(path.endsWith('/ball_players'))return Response.json([{id:1,info},{id:2,info:{...info,name:'Other'}}])
    if(path.includes('/object/sign/'))return Response.json([{path:key,signedURL:'https://example.test/file'}])
    if(url.hostname==='example.test')return new Response(image)
    if(url.hostname==='basketball.curry.xin')return live?(path.endsWith('.json')?Response.json(manifest):new Response(wrongBytes?'mismatch':image)):new Response('',{status:404})
    if(path.endsWith('/rpc/ball_publish_image')){switched=true;return Response.json(true)}
    if(method==='DELETE'&&path.endsWith('/'+key)){deleted=true;return Response.json({})}
    if(url.hostname!=='api.github.com')throw Error('unexpected request')
    if(path.endsWith('/commits/gh-pages'))return Response.json({sha:'head',commit:{tree:{sha:'base'}}})
    if(path.endsWith('/contents/data/players.json'))return Response.json({content:Buffer.from(JSON.stringify(manifest)).toString('base64')})
    if(path.endsWith('/git/blobs')){assert.deepEqual(Buffer.from(body.content,'base64'),image);return Response.json({sha:'blob'})}
    if(path.endsWith('/git/trees')){tree=body;return Response.json({sha:'tree'})}
    if(path.endsWith('/git/commits')){commits++;return Response.json({sha:'new'})}
    if(path.endsWith('/git/refs/heads/gh-pages')&&method==='PATCH'&&!body.force){
      if(conflict)return Response.json({},{status:409})
      manifest=JSON.parse(tree.tree.find(f=>f.path==='data/players.json').content)
      return Response.json({})
    }
    throw Error('unexpected request')
  })
  const list=async()=> (await (await api('admin/publications')).json()).players
  const first=await list()
  assert.ok(first?.length)
  const selection={players:[{id:1,revision:first[0].revision}]}
  assert.equal((await api('admin/publications',{players:[{id:1,revision:'old'}]})).status,409)
  assert.equal((await api('admin/publications',selection)).status,409)
  assert.equal(deleted,false)
  conflict=false
  assert.equal((await api('admin/publications',selection)).status,200)
  assert.equal(tree.base_tree,'base')
  assert.equal(manifest.length,2)
  assert.equal(manifest.find(p=>p.id===7).name,'Existing')
  assert.equal(manifest.find(p=>p.id===1).profileImage,'images/'+key)
  assert.doesNotMatch(JSON.stringify(manifest),/cloud:|private|example.test|Other/)
  assert.equal((await api('admin/publications',selection)).status,200)
  assert.equal(commits,2)
  assert.equal((await api('admin/publications/verify',selection)).status,409)
  assert.equal(switched||deleted,false)
  live=true
  assert.equal((await api('admin/publications/verify',selection)).status,409)
  assert.equal(switched||deleted,false)
  wrongBytes=false
  assert.equal((await api('admin/publications/verify',selection)).status,200)
  assert.ok(switched&&deleted)
})
