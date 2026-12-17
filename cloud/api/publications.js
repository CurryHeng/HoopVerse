import {createHash} from 'node:crypto'
import {isDeepStrictEqual} from 'node:util'
import {rest,sign,remove} from './store.js'
import {fail} from './talent.js'

const repo='https://api.github.com/repos/CurryHeng/HoopVerse'
const site='https://basketball.curry.xin/'
const manifest='data/players.json'
const slots={profileImage:'images/',actionGif:'gifs/'}
const fields=['name','nameCn','nickname','team','teamAbbr','position','height','weight',
  'honors','actionDescription','profileSummary','visualSource']
const waiting='静态站尚未同步，请稍后重新验证'

// Only publish the effective player records. No submission, account or storage metadata.
function project({id,info}){
  const player={id},files=[]
  for(const k of fields)if(typeof info[k]==='string')player[k]=info[k]
  for(const [slot,folder] of Object.entries(slots)){
    const path=info[slot]
    if(/^cloud:[a-f0-9-]{36}\.(png|jpeg|gif|webp)$/.test(path)){
      player[slot]=folder+path.slice(6)
      files.push({pid:id,slot,source_path:path,target_path:player[slot]})
    }else if(/^(images|gifs)\/[\w-]+\.(png|jpe?g|webp|gif|svg)$/i.test(path))player[slot]=path
    else fail('球星图片路径异常，无法静态化',409)
  }
  const revision=createHash('sha256').update(JSON.stringify(player)).digest('hex')
  return {player,revision,files}
}

async function github(path,method='GET',body){
  const token=process.env.BALL_GITHUB_TOKEN
  if(!token)fail('云函数尚未配置 GitHub 发布凭证',503)
  const r=await fetch(repo+path,{method,redirect:'error',signal:AbortSignal.timeout(12000),
    headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json','Content-Type':'application/json'},
    body:JSON.stringify(body)})
  if([409,422].includes(r.status))fail('分支有更新或提交被拒绝，请刷新后重试',409)
  if(!r.ok)fail('GitHub 请求失败（'+r.status+'），请检查凭证、分支与静态资料文件',502)
  return r.json()
}

async function snapshot(){
  const head=await github('/commits/gh-pages')
  const data=await github('/contents/'+manifest+'?ref='+head.sha)
  if(!data.content)fail('无法读取静态资料，请检查文件大小与格式',502)
  const previous=JSON.parse(Buffer.from(data.content,'base64').toString())
  const published=new Map(previous.map(p=>[p.id,p]))
  if(!published.size||published.size!==previous.length)fail('静态资料为空或编号重复',409)
  const rows=await rest('ball_players?order=id.asc')
  const items=rows.map(project)
  for(const item of items){
    const old=published.get(item.player.id)
    if(old&&old.name!==item.player.name)fail('静态资料与云端球员编号冲突',409)
    item.changed=!isDeepStrictEqual(old,item.player)
  }
  return {head,published,items}
}

function select(items,players){
  if(!Array.isArray(players)||!players.length||players.length>5||
     new Set(players.map(p=>p?.id)).size!==players.length)fail('每批请选择 1 到 5 位球星')
  return players.map(p=>{
    const item=items.find(i=>i.player.id===p?.id)
    if(!item||item.revision!==p.revision)fail('审核结果已更新，请刷新后确认',409)
    return item
  })
}

async function download(url){
  if(!url)fail('无法读取云端图片',502)
  const r=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(10000)})
  if(!r.ok)fail(url.startsWith(site)?waiting:'云端图片下载失败',409)
  const bytes=Buffer.from(await r.arrayBuffer())
  if(!bytes.length||bytes.length>5*1024*1024)fail('图片大小异常',409)
  return bytes
}

async function publish({head,published},selected){
  const changed=selected.filter(i=>i.changed)
  if(!changed.length)return {count:0,sha:head.sha}
  const files=changed.flatMap(i=>i.files)
  const signed=await sign(files.map(f=>f.source_path))
  const tree=await Promise.all(files.map(async f=>{
    const bytes=await download(signed(f.source_path))
    const blob=await github('/git/blobs','POST',{encoding:'base64',content:bytes.toString('base64')})
    return {path:f.target_path,mode:'100644',type:'blob',sha:blob.sha}
  }))
  for(const {player} of changed)published.set(player.id,player)
  const content=JSON.stringify([...published.values()].sort((a,b)=>a.id-b.id),null,2)+'\n'
  if(Buffer.byteLength(content)>1000000)fail('静态资料超过当前发布容量',409)
  tree.push({path:manifest,mode:'100644',type:'blob',content})
  const next=await github('/git/trees','POST',{base_tree:head.commit.tree.sha,tree})
  const commit=await github('/git/commits','POST',{parents:[head.sha],tree:next.sha,
    message:'Publish '+changed.length+' approved player updates'})
  await github('/git/refs/heads/gh-pages','PATCH',{sha:commit.sha,force:false})
  return {count:changed.length,sha:commit.sha}
}

async function verify(selected){
  if(selected.some(i=>i.changed))fail('请先发布最新的审核结果',409)
  const live=JSON.parse((await download(site+manifest+'?verify='+Date.now())).toString())
  if(selected.some(i=>!isDeepStrictEqual(live.find(p=>p.id===i.player.id),i.player)))fail(waiting,409)
  const files=selected.flatMap(i=>i.files)
  const signed=await sign(files.map(f=>f.source_path))
  await Promise.all(files.map(async f=>{
    const [source,publicImage]=await Promise.all([download(signed(f.source_path)),download(site+f.target_path)])
    if(!source.equals(publicImage))fail('静态图片与云端不一致，已保留云端原图',409)
  }))
  let warning
  for(const f of files){
    const unused=await rest('rpc/ball_publish_image','POST',f)
    if(unused!==true){warning='部分图片已变更或仍被引用，已保留云端文件';continue}
    try{await remove(f.source_path.slice(6))}
    catch{warning='已切换至静态图片，部分云端原图清理失败'}
  }
  return {count:selected.length,warning}
}

export function publications(api,limit){
  api.get('/admin/publications',async(req,res)=>{
    const {items}=await snapshot()
    res.json({success:true,players:items.map(({player,revision,files,changed})=>({
      id:player.id,name:player.name,revision,images:files.map(f=>f.slot),
      status:changed?'pending':files.length?'verify':'published'
    }))})
  })
  for(const action of ['','/verify']){
    api.post('/admin/publications'+action,limit,async(req,res)=>{
      const state=await snapshot()
      const selected=select(state.items,req.body?.players)
      const result=action?await verify(selected):await publish(state,selected)
      res.json({success:true,...result})
    })
  }
}
