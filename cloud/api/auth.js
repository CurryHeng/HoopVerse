import {randomBytes,createHash,timingSafeEqual,scrypt} from 'node:crypto'
import {promisify} from 'node:util'
import {rest} from './store.js'
import {field,fail} from './talent.js'
const digest=s=>createHash('sha256').update(s).digest('hex')
const derive=(password,salt)=>promisify(scrypt)(password,salt,64,{N:32768,r:8,p:1,maxmem:67108864})
const userInfo=u=>({id:u.id,username:u.username,email:u.email,isAdmin:u.is_admin,createdAt:u.created_at})
export async function requireUser(req,res,next) {
  const token=/^Bearer ([0-9a-f]{64})$/i.exec(req.headers.authorization||'')?.[1]
  if(!token) fail('请先登录',401)
  const [session]=await rest('ball_sessions?select=ball_users(id,username,email,is_admin,created_at)&token_hash=eq.'+
    digest(token)+'&expires_at=gt.'+encodeURIComponent(new Date().toISOString()))
  if(!session?.ball_users) fail('登录已过期',401)
  req.user=session.ball_users
  next()
}
export function auth(api,limiter){
  api.post('/auth/register',limiter,async(req,res)=>{
    const username=field(req.body?.username,40),email=field(req.body?.email,128)
    const password=req.body?.password
    if(!/^[\p{L}\p{N}_. -]{2,40}$/u.test(username)||typeof password!=='string'||password.trim().length<8||password.length>128)
      fail('用户名至少2个字符，密码至少8位')
    const salt=randomBytes(16).toString('hex')
    const hash=(await derive(password.trim(),salt)).toString('hex')
    const [u]=await rest('ball_users','POST',{username,email,password_hash:'scrypt:32768:8:1$'+salt+'$'+hash})
    res.json({success:true,userId:u.id})
  })
  api.post('/auth/login',limiter,async(req,res)=>{
    const username=field(req.body?.username,40)
    const password=req.body?.password
    if(!username||typeof password!=='string'||password.length>128)fail('请输入账号和密码')
    const [u]=await rest('ball_users?username=eq.'+encodeURIComponent(username))
    const [algo,salt,hex]=(u?.password_hash||'').split('$')
    const buf=await derive(password.trim(),salt||'unknown')
    if(algo!=='scrypt:32768:8:1'||hex?.length!==128||!timingSafeEqual(buf,Buffer.from(hex,'hex')))fail('用户名或密码错误',401)
    const token=randomBytes(32).toString('hex')
    await rest('ball_sessions','POST',{user_id:u.id,token_hash:digest(token),expires_at:new Date(Date.now()+604800000)})
    res.json({success:true,token,user:userInfo(u)})
  })
  api.get('/auth/me',requireUser,(req,res)=>res.json({success:true,user:userInfo(req.user)}))
  api.use('/admin',requireUser,(req,res,next)=>{
    if(!req.user.is_admin)fail('需要管理员权限',403)
    next()
  })
}
