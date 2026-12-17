import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'

const root = new URL('../',import.meta.url)
const data = {players:JSON.parse(readFileSync(new URL('data/players.json',root),'utf8'))}
const sqlite = new DatabaseSync(fileURLToPath(new URL('data/basketball.db',root)),{readOnly:true})
sqlite.exec('BEGIN')
for (const name of ['users','user_profiles','talent_scores','rankings','image_uploads','player_submissions','game_photos','video_uploads','duel_comparisons']) {
  data[name]=sqlite.prepare('select * from '+name).all()
  for (const r of data[name]) {
    if ('is_admin' in r) r.is_admin=!!r.is_admin
    if(name==='game_photos')r.status??='approved'
    for(const field of ['play_style','matched_star_active','matched_star_fun','scores','comments','ai_report','comparison_data'])
      if(r[field]) r[field]=JSON.parse(r[field])
    if(name==='image_uploads' && r.status==='approved') {
      const p=data.players.find(p=>p.id===r.player_id)
      r.file_path=p[r.image_type==='profile'?'profileImage':'actionGif']
    }
    if(r.file_path?.startsWith('/uploads/')) throw Error('Migrate local media before importing')
  }
}
sqlite.close()
const db=new PGlite()
try {
  await db.exec('create role anon;create role authenticated;create role service_role bypassrls;')
  await db.exec(readFileSync(new URL('schema.sql',import.meta.url),'utf8'))
  await db.exec(readFileSync(new URL('review.sql',import.meta.url),'utf8'))
  await db.query('select ball_import($1)',[JSON.stringify(data)])
  for(const [name,rows] of Object.entries(data)) {
    const {rows:[{n}]}=await db.query('select count(*) n from ball_'+name)
    if(n!==rows.length) throw Error('Count mismatch: '+name)
    console.log(name,n)
  }
} catch(e) {console.error('Import verification failed',e.code,e.message); process.exit(1)}
await db.close()
if(process.argv.includes('--apply')){
  const {rest}=await import('./api/store.js')
  await rest('rpc/ball_import','POST',{payload:data})
  console.log('Import committed')
}
