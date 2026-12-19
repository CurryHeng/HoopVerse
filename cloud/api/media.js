import multer from 'multer'
import {randomUUID} from 'node:crypto'
import {rest,sign,upload,remove} from './store.js'
import {fail,field} from './talent.js'
import {coach} from './coach.js'

const parse=multer({limits:{fileSize:5*1024*1024,files:1,fields:8,fieldSize:2048}}).single('file')
function ext(b){
  if(!b||b.length<12)fail('请上传有效图片')
  if(b.subarray(0,8).toString('hex')==='89504e470d0a1a0a')return 'png'
  if(b.subarray(0,3).toString('hex')==='ffd8ff')return 'jpeg'
  if(/^GIF8[79]a/.test(b.toString('ascii',0,6)))return 'gif'
  if(b.toString('ascii',0,4)==='RIFF'&&b.toString('ascii',8,12)==='WEBP')return 'webp'
  fail('图片仅支持 JPG、PNG、WebP、GIF')
}
async function save(req,table,fields){
  const b=req.file?.buffer,type=ext(b),name=randomUUID()+'.'+type
  await upload(name,b,'image/'+type)
  try{
    const [row]=await rest(table,'POST',{...fields,uploaded_by:req.user.id,file_path:'cloud:'+name,
      original_name:req.file.originalname.slice(0,200)})
    return row
  }catch(e){
    if(e.code==='23503'||e.code==='23505')await remove(name)
    throw e
  }
}
async function listed(table){
  const rows=await rest(table)
  const signed=await sign(rows.map(r=>r.file_path))
  return rows.map(({ball_users,...r})=>({...r,uploaded_by_name:ball_users?.username||'球友',file_path:signed(r.file_path)}))
}

export function media(api,requireUser,limiter){
  api.get('/players',async(req,res)=>{
    const rows=await rest('ball_players?order=id.asc')
    const signed=await sign(rows.flatMap(r=>[r.info.profileImage,r.info.actionGif]))
    res.json({success:true,data:rows.map(({id,info})=>({...info,id,
      profileImage:signed(info.profileImage),actionGif:signed(info.actionGif)}))})
  })
  api.get('/players/:id/photos',async(req,res)=>{
    // Read the cover and its approved uploads together, including already published paths.
    const [player]=await rest('ball_players?id=eq.'+req.params.id+
      '&select=info->>profileImage,ball_image_uploads(file_path)'+
      '&ball_image_uploads.status=eq.approved&ball_image_uploads.image_type=eq.profile'+
      '&ball_image_uploads.order=id.desc')
    if(!player)fail('找不到球员',404)
    const paths=[...new Set([player.profileImage,...player.ball_image_uploads.map(r=>r.file_path)])]
      .filter(path=>path && !path.endsWith('.svg'))
    const signed=await sign(paths)
    res.json({success:true,photos:paths.map(signed).filter(Boolean)})
  })
  api.get('/gallery',async(req,res)=>{
    const photos=await listed('ball_game_photos?status=eq.approved&select=title,game_date,location,description,file_path,ball_users(username)&order=id.desc&limit=100')
    res.json({success:true,photos})
  })
  api.post('/gallery',requireUser,limiter,parse,async(req,res)=>{
    const title=field(req.body?.title,60),date=field(req.body?.gameDate,10)
    if(!title)fail('请填写标题')
    if(date&&(!/^\d{4}-\d\d-\d\d$/.test(date)||!Number.isFinite(Date.parse(date))||
      new Date(date).toISOString().slice(0,10)!==date||date>new Date(Date.now()+28800000).toISOString().slice(0,10)))fail('日期不正确')
    const r=await save(req,'ball_game_photos',{title,status:'pending',game_date:date||null,location:field(req.body.location),description:field(req.body.description,500)})
    res.status(201).json({success:true,photoId:r.id,status:'pending'})
  })
  api.get('/admin/gallery',async(req,res)=>{
    const photos=await listed('ball_game_photos?status=eq.pending&select=id,title,game_date,location,description,file_path,ball_users(username)&order=id.asc&limit=100')
    res.json({success:true,photos})
  })
  for(const [action,status] of [['approve','approved'],['reject','rejected']]){
    api.post('/admin/gallery/:id/'+action,async(req,res)=>{
      const [row]=await rest('ball_game_photos?status=eq.pending&id=eq.'+req.params.id,'PATCH',{status})
      if(!row)fail('照片不存在或已经审核',409)
      if(status==='rejected'&&row.file_path.startsWith('cloud:')){
        try{await remove(row.file_path.slice(6))}
        catch{return res.json({success:true,warning:'已拒绝，云端原图清理失败'})}
      }
      res.json({success:true})
    })
  }
  api.post('/images/upload',requireUser,limiter,parse,async(req,res)=>{
    const id=Number(req.body?.playerId),type=req.body?.imageType
    if(!Number.isSafeInteger(id)||!['profile','action'].includes(type))fail('图片类型或球员错误')
    const [p]=await rest('ball_players?select=name&id=eq.'+id)
    if(!p)fail('找不到球员',404)
    const r=await save(req,'ball_image_uploads',{player_id:id,player_name:p.name,image_type:type})
    res.json({success:true,id:r.id})
  })
  api.get('/admin/uploads',async(req,res)=>{
    const uploads=await listed('ball_image_uploads?select=*,ball_users(username)&order=id.desc')
    res.json({success:true,uploads})
  })
  api.post('/admin/uploads/:id/approve',async(req,res)=>{
    const path=await rest('rpc/ball_approve_image','POST',{upload_id:+req.params.id})
    if(!path)fail('记录不存在或已审核',409)
    res.json({success:true})
  })
  api.delete('/admin/uploads/:id',async(req,res)=>{
    const [r]=await rest('ball_image_uploads?id=eq.'+req.params.id,'DELETE')
    if(r && r.status!=='approved' && r.file_path.startsWith('cloud:'))await remove(r.file_path.slice(6))
    res.json({success:true})
  })
  api.post('/players/submit',requireUser,limiter,async(req,res)=>{
    const p=req.body||{}, name=field(p.name)
    if(!name)fail('请填写球员姓名')
    const [r]=await rest('ball_player_submissions','POST',{name,name_cn:field(p.nameCn,40),nickname:field(p.nickname),
      team:field(p.team),team_abbr:field(p.teamAbbr,10),position:field(p.position),height:field(p.height),
      weight:field(p.weight),honors:field(p.honors,500),action_description:field(p.actionDescription,500),submitted_by:req.user.id})
    res.json({success:true,id:r.id})
  })
  api.get('/admin/player-submissions',async(req,res)=>{
    const rows=await rest('ball_player_submissions?select=*,ball_users(username)&order=id.desc')
    res.json({success:true,submissions:rows.map(({ball_users,...s})=>({...s,submitted_by_name:ball_users?.username}))})
  })
  api.post('/admin/player-submissions/:id/approve',async(req,res)=>{
    const [s]=await rest('ball_player_submissions?status=eq.pending&id=eq.'+req.params.id)
    if(!s)fail('没有待审申请',409)
    const ai=await coach('补齐球星资料。字段 nameCn,nickname,team,teamAbbr,position,height,weight,honors,actionDescription,profileSummary。未知项留空。',
      {name:s.name,team:s.team}).catch(()=>null)
    const details={name:s.name,nameCn:s.name_cn,nickname:s.nickname,team:s.team,teamAbbr:s.team_abbr,position:s.position,
      height:s.height,weight:s.weight,honors:s.honors,actionDescription:s.action_description,profileSummary:''}
    for(const k of Object.keys(details)) if(!details[k]&&typeof ai?.[k]==='string')details[k]=ai[k].replace(/[<>]/g,'').slice(0,300)
    details.profileImage='images/basketball-placeholder.svg'
    details.actionGif=details.profileImage
    const id=await rest('rpc/ball_approve_player','POST',{sub_id:s.id,details})
    if(!id)fail('申请已处理',409)
    res.json({success:true,player:{...details,id},message:'资料库已更新，可继续投稿补充图片。'})
  })
  api.post('/admin/player-submissions/:id/reject',async(req,res)=>{
    await rest('ball_player_submissions?status=eq.pending&id=eq.'+req.params.id,'PATCH',{status:'rejected'})
    res.json({success:true})
  })
  api.delete('/admin/player-submissions/:id',async(req,res)=>{
    await rest('ball_player_submissions?id=eq.'+req.params.id,'DELETE')
    res.json({success:true})
  })
}
