import {setTimeout as sleep} from 'node:timers/promises'

export async function waitUntil(label,check,attempts=24,delay=5000){
  for(let i=1;i<=attempts;i++){
    try{if(await check())return}catch{/* deployment and gateway may still be restarting */}
    if(i<attempts)await sleep(delay)
  }
  throw Error(label+' did not reach the expected version')
}

export async function getJSON(url){
  const r=await fetch(url,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000)})
  if(!r.ok)throw Error('Unexpected HTTP '+r.status)
  return r.json()
}
