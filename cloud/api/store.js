const env = process.env.BASKETBALL_ENV || process.env.TCB_ENV
const origin = 'https://' + env + '.api.tcloudbasegateway.com'
const bucket='basketball-media'

async function request(path,method='GET',body,type='application/json') {
  const key = process.env.CLOUDBASE_APIKEY
  if(!key || !/^[a-z0-9-]+$/.test(env) || !env) throw Error('Missing CloudBase settings')
  const headers={Authorization:'Bearer '+key,'Content-Type':type}
  if(method!=='GET' && path.startsWith('rdb/rest/ball_')) headers.Prefer='return=representation'
  const response=await fetch(origin+'/v1/'+path,{
    method,headers,body:Buffer.isBuffer(body)?body:JSON.stringify(body),
    signal:AbortSignal.timeout(15000),redirect:'error'
  })
  const text=await response.text()
  let result
  try { result=text ? JSON.parse(text) : null } catch { throw Error('Bad response: '+response.status) }
  if(!response.ok){
    const err=Error('CloudBase '+response.status)
    err.code=String(result?.code || result?.Code || response.status).slice(0,64)
    throw err
  }
  return result
}
export const rest=(path,...args)=>request('rdb/rest/'+path,...args)
export const upload=(name,body,type)=>request('storages/object/'+bucket+'/'+name,'POST',body,type)
export const remove=name=>request('storages/object/'+bucket+'/'+name,'DELETE')
export async function sign(paths) {
  const keys=[...new Set(paths.filter(p=>p?.startsWith('cloud:')).map(p=>p.slice(6)))]
  if (!keys.length) return p=>p
  const rows=await request('storages/object/sign/'+bucket,'POST',{expiresIn:3600,paths:keys})
  const urls=new Map()
  for (const row of rows) {
    const link=row.signedURL || row.signedUrl
    if(!link) continue
    const url=new URL(link.startsWith('/object/')?'/v1/storages'+link:link,origin)
    if(url.protocol==='https:') urls.set('cloud:'+row.path,url.href)
  }
  return p=>p?.startsWith('cloud:') ? urls.get(p)||'' : p
}
