import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {readFileSync,readdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {waitUntil,getJSON} from './cd-check.mjs'

const ref='refs/remotes/origin/gh-pages'
const site='https://basketball.curry.xin/'
const git=(cwd,...args)=>execFileSync('git',args,{cwd,encoding:'utf8'}).trim()

export function stagePages(root){
  const parent=git(root,'rev-parse',ref)
  const dir=execFileSync(process.execPath,['cloud/pages.mjs','--release'],{cwd:root,encoding:'utf8'}).trim()
  const hash=createHash('sha256')
  for(const file of readdirSync(dir,{recursive:true}).sort()){
    if(/\.(html|css|js)$/.test(file)){
      hash.update(file.replaceAll('\\','/')).update('\0').update(readFileSync(join(dir,file)))
    }
  }
  const version=hash.digest('hex')
  writeFileSync(join(dir,'site-version.json'),JSON.stringify({version})+'\n')

  // Work in an isolated index based on the current publication. Keep the entire
  // media history, even older thumbnails still referenced by upload records.
  const index=dir+'.index'
  const env={...process.env,GIT_INDEX_FILE:index}
  const staged=(...args)=>execFileSync('git',args,{cwd:root,env,encoding:'utf8'}).trim()
  staged('read-tree',parent)
  staged('-c','core.autocrlf=false','--work-tree='+dir,'add','--ignore-removal','-f','--','.')
  const tree=staged('write-tree')
  if(tree===git(root,'rev-parse',parent+'^{tree}'))return {version,commit:null}
  const changes=git(root,'diff','--name-only',parent,tree,'--','data','images','gifs',
    ':(exclude)images/basketball-placeholder.svg')
  if(changes)throw Error('Refusing to replace published player data or media: '+changes)
  const commit=git(root,'commit-tree',tree,'-p',parent,'-m','Deploy site from '+git(root,'rev-parse','--short','HEAD'))
  return {version,commit}
}

async function publish(){
  if(process.env.GITHUB_REF!=='refs/heads/master')throw Error('Deploy from master only')
  const root=process.cwd()
  for(let attempt=1;attempt<=3;attempt++){
    git(root,'fetch','--no-tags','--depth=1','origin',
      '+refs/heads/master:refs/remotes/origin/master','+refs/heads/gh-pages:'+ref)
    if(git(root,'rev-parse','origin/master')!==git(root,'rev-parse','HEAD')){
      console.log('Superseded by a newer master commit')
      return
    }
    const {version,commit}=stagePages(root)
    const live=async()=> (await getJSON(site+'site-version.json?v='+version)).version===version
    if(commit){
      try{git(root,'push','origin',commit+':refs/heads/gh-pages')}
      catch(error){
        if(attempt===3)throw error
        console.log('Push failed. Rebuilding from the latest published assets.')
        continue
      }
    }else if(await live().catch(()=>false)){
      console.log('Pages already current')
      return
    }
    // A push authenticated by GITHUB_TOKEN does not itself schedule a Pages build.
    execFileSync('gh',['api','--method','POST','repos/{owner}/{repo}/pages/builds','--silent'],{stdio:'inherit'})
    await waitUntil('GitHub Pages',live,40,6000)
    const response=await fetch(site+'?v='+version,{redirect:'error',signal:AbortSignal.timeout(12000)})
    if(!response.ok||!(await response.text()).includes('js/main.js'))throw Error('Homepage unavailable')
    console.log('Pages verified: '+version)
    return
  }
}
if(import.meta.main)await publish()
