import {readFileSync,existsSync} from 'node:fs'
import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import {execFileSync} from 'node:child_process'
import {join} from 'node:path'
test('preview build uses only cloud endpoints without serving local files or secrets',()=>{
  const dir = execFileSync(process.execPath,['cloud/pages.mjs','--preview'],{
    cwd:new URL('../',import.meta.url),encoding:'utf8'
  }).trim()
  for(const name of ['.env','uploads','data','cloud','backend'])assert.equal(existsSync(join(dir,name)),false)
  const context={location:{hostname:'127.0.0.1',protocol:'http:'},window:{}}
  vm.runInNewContext(readFileSync(join(dir,'js','cloud.js'),'utf8'),context)
  assert.match(context.window.API_BASE,/^https:\/\/basketball-.*\.app\.tcloudbase\.com$/)
})
test('public pages use HTTPS, local pages still use Flask and media URLs stay valid',()=>{
  const url=new URL('../js/cloud.js',import.meta.url)
  assert.ok(existsSync(url))
  for(const hostname of ['basketball.curry.xin','localhost']){
    const context={location:{hostname,protocol:'https:'},window:{}}
    vm.runInNewContext(readFileSync(url,'utf8'),context)
    if(hostname==='localhost')assert.ok(!context.window.API_BASE)
    else assert.match(context.window.API_BASE,/^https:\/\/basketball-.*\.app\.tcloudbase\.com$/)
    const link='https://example.test/a.jpg?token=123'
    assert.equal(context.mediaSrc(link),link)
    assert.equal(context.mediaSrc('images/a.jpg'),'images/a.jpg')
    assert.equal(context.mediaSrc('javascript:alert(1)'),'')
    assert.equal(context.escapeHTML('<img>'),'&lt;img&gt;')
  }
})
