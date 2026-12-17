import {mkdtempSync,writeFileSync,unlinkSync,rmdirSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {spawnSync} from 'node:child_process'
import config from './config.cjs'
if(!process.env.BALL_SERVICE_KEY||!process.env.TCB_CLI_BIN) throw Error('Missing deploy configuration')
const dir=mkdtempSync(join(tmpdir(),'ball-deploy-'))
const file=join(dir,'cloudbaserc.json')
const fn=config.functions[0]
writeFileSync(file,JSON.stringify(config),{flag:'wx',mode:0o600})
try {
  const r=spawnSync(process.execPath,[process.env.TCB_CLI_BIN,'fn','deploy',fn.name,'--httpFn',
    '--runtime',fn.runtime,'--dir','cloud/api','-e',config.envId,'--install-dependency','false',
    '--config-file',file,'--yes','--json',...process.argv.slice(2)],{encoding:'utf8',timeout:160000})
  let output=r.stdout+' '+r.stderr
  for(const secret of Object.values(fn.envVariables))output=output.replaceAll(secret,'[private]')
  console.log(output.replace(/[a-zA-Z0-9_\-+/=]{48,}/g,'[masked]').slice(-1400))
  process.exitCode=r.status??1
} finally {
  unlinkSync(file)
  rmdirSync(dir)
}
