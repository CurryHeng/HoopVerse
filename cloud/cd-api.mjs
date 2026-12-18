import {execFileSync,spawnSync} from 'node:child_process'
import {writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {getJSON,waitUntil} from './cd-check.mjs'
import config from './config.cjs'

const {envId}=config
const name='basketball-api'
const api='https://basketball-d2gqfnno6445cd25f-1563337457.ap-shanghai.app.tcloudbase.com/api/'

export function apiReady(health,revision){
  return health?.success===true && health.service===name && health.revision===revision
}

// Same API Key -> temporary credentials exchange as CloudBase CLI 3.10.1.
// Keep both credentials out of command arguments and local CLI login files.
async function credentials(){
  const key=process.env.CLOUDBASE_DEPLOY_KEY
  if(!key)throw Error('Missing CLOUDBASE_DEPLOY_KEY in hoopverse-production')
  const r=await fetch('https://'+envId+'.ap-shanghai.tcb-api.tencentcloudapi.com/capi/credential',{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),
    headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
    body:JSON.stringify({env:envId})
  })
  const data=r.ok && (await r.json()).data
  if(!data?.TmpSecretId||!data.TmpSecretKey||!data.Token)throw Error('CloudBase authentication failed')
  const env={...process.env,TENCENTCLOUD_SECRETID:data.TmpSecretId,
    TENCENTCLOUD_SECRETKEY:data.TmpSecretKey,TENCENTCLOUD_SESSIONTOKEN:data.Token}
  delete env.CLOUDBASE_DEPLOY_KEY
  return env
}

function deploy(revision,env){
  const path=join(process.env.RUNNER_TEMP,'cloudbaserc.json')
  writeFileSync(path,JSON.stringify({envId,functionRoot:'cloud',functions:[
    {name,dir:'api',type:'HTTP',runtime:'Nodejs24.11',installDependency:false,
      ignore:['.git','.env','**/.env*','**/*.db']}
  ]}))
  writeFileSync('cloud/api/release.txt',revision+'\n')
  const result=spawnSync(process.execPath,[process.env.TCB_CLI_BIN,'fn','code','update',name,
    '--config-file',path,'--dir','cloud/api','-e',envId,'-r','ap-shanghai','--yes','--json'],
    {env,encoding:'utf8',timeout:180000})
  // CLI diagnostics may contain credential-bearing URLs. Only surface the error code.
  if(result.status!==0){
    const code=result.stdout?.match(/"code"\s*:\s*"([A-Za-z.]{1,60})"/)?.[1]
    throw Error('CloudBase code update failed: '+(code||result.error?.code||result.status))
  }
}

export async function syncApi(revision,update=deploy){
  const ready=async()=>apiReady(await getJSON(api+'health'),revision)
  if(await ready().catch(()=>false))console.log('CloudBase already current')
  else{
    console.log('Updating CloudBase code to '+revision)
    await update(revision,await credentials())
    await waitUntil('CloudBase',ready)
  }
  const players=await getJSON(api+'players')
  if(!players.success||!players.data?.length)throw Error('Player API returned no players')
  console.log('API verified: '+revision)
}

if(import.meta.main){
  if(process.argv.includes('--check-access')){
    const env=await credentials()
    const result=spawnSync(process.execPath,[process.env.TCB_CLI_BIN,'fn','detail',name,
      '-e',envId,'-r','ap-shanghai','--json'],{env,stdio:['ignore','pipe','ignore'],timeout:30000})
    if(result.status!==0)throw Error('CloudBase access denied or service unreachable')
    const detail=JSON.parse(result.stdout).data
    if(detail?.Status!=='Active'||detail.FunctionName!==name)throw Error('Function unavailable')
    console.log('CloudBase access verified')
  }else{
    if(process.env.GITHUB_REF!=='refs/heads/master')throw Error('Deploy from master only')
    await syncApi(execFileSync('git',['rev-parse','HEAD:cloud/api'],{encoding:'utf8'}).trim())
  }
}
