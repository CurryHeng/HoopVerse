import express from 'express'
import {existsSync,readFileSync} from 'node:fs'
import { rateLimit } from 'express-rate-limit'
import {rest} from './store.js'
import {auth,requireUser} from './auth.js'
import {fail} from './talent.js'
import {reports} from './reports.js'
import {media} from './media.js'
import {publications} from './publications.js'
import {probeSchool} from './coach.js'

export const app=express()
app.disable('x-powered-by')
app.use((req,res,next)=>{
  const origin=req.get('origin')
  const readOnly=origin==='http://basketball.curry.xin'
  if(readOnly){
    if(!['GET','OPTIONS'].includes(req.method)||req.get('authorization')||
       !/^\/api\/(players(?:\/\d+\/photos)?|rankings(?:\/lineup)?|user\/\d+|gallery)$/.test(req.path))
      return res.status(403).json({error:'请通过 HTTPS 访问'})
  }else if(origin && !/^https:\/\/basketball\.curry\.xin$|^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin))
    return res.status(403).json({error:'来源不允许'})
  if(origin) res.set('Access-Control-Allow-Origin',origin).vary('Origin')
  res.set({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
    'Access-Control-Allow-Headers':readOnly?'Content-Type':'Content-Type, Authorization',
    'Access-Control-Allow-Methods':readOnly?'GET, OPTIONS':'GET, POST, DELETE, OPTIONS'})
  if(req.method==='OPTIONS')return res.sendStatus(204)
  next()
})
const api=express.Router()
const release=new URL('./release.txt',import.meta.url)
const revision=existsSync(release)?readFileSync(release,'utf8').trim():undefined
const throttle=limit=>rateLimit({windowMs:60000,limit,message:{error:'操作太频繁，请稍候再试'}})
api.use(express.json({limit:'24kb'}))
api.get('/health',async (req,res)=>{
  await rest('ball_players?select=id&limit=1')
  res.json({success:true,service:'basketball-api',revision})
})
auth(api,throttle(25))
api.get('/admin/ai-status',throttle(2),async(req,res)=>res.json(await probeSchool()))
api.get('/admin/users',async(req,res)=>{
  const users=await rest('ball_users?select=id,username,email,is_admin,created_at,ball_user_profiles(count)&order=id.desc')
  res.json({success:true,users:users.map(({ball_user_profiles,...u})=>({...u,analyze_count:ball_user_profiles[0].count}))})
})
api.post('/admin/user/:id/set-admin',async(req,res)=>{
  if(req.user.id===+req.params.id || typeof req.body?.isAdmin!=='boolean')fail('无法更改权限')
  const rows=await rest('ball_users?id=eq.'+req.params.id,'PATCH',{is_admin:req.body.isAdmin})
  if(!rows.length)fail('用户不存在',404)
  res.json({success:true})
})
api.delete('/admin/user/:id',async(req,res)=>{
  if(req.user.id===+req.params.id)fail('不能删除自己')
  await rest('ball_users?id=eq.'+req.params.id+'&is_admin=eq.false','DELETE')
  res.json({success:true})
})
api.param('id',(req,res,next,id)=>{
  if(!/^[1-9]\d{0,8}$/.test(id))fail('编号无效')
  next()
})
reports(api,requireUser,throttle(12))
media(api,requireUser,throttle(15))
publications(api,throttle(30))
app.use('/api',api)
app.use((req,res)=>res.status(404).json({error:'找不到接口'}))
app.use((err,req,res,next)=>{
  if(err.http)return res.status(err.http).json({error:err.message})
  if(err.code==='23505')return res.status(409).json({error:'名称已存在'})
  if(err.code==='LIMIT_FILE_SIZE')return res.status(413).json({error:'图片不能超过5MB'})
  if(err.name==='MulterError'||err.status===400||err.status===413)return res.status(400).json({error:'输入格式不正确'})
  console.error('request failed',err.name,err.code||err.http||'internal')
  res.status(500).json({error:'服务暂时不可用'})
})
if(import.meta.main)app.listen(9000,'0.0.0.0')
