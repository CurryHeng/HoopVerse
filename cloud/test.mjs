import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { PGlite } from '@electric-sql/pglite'

const schema = new URL('schema.sql', import.meta.url)
test('database locks records, imports once and changes a player only on approval', async t => {
  const db = new PGlite()
  t.after(() => db.close())
  await db.exec('create role anon; create role authenticated; create role service_role bypassrls;')
  await db.exec(fs.existsSync(schema) ? fs.readFileSync(schema,'utf8') : '')
  await db.exec("insert into ball_game_photos(title,file_path) values ('old','old.png')")
  const upgrade=fs.readFileSync(new URL('review.sql',import.meta.url),'utf8')
  await db.exec(upgrade)
  await db.exec("insert into ball_game_photos(title,file_path) values ('new','new.png')")
  await db.exec(upgrade)
  assert.deepEqual((await db.query('select status from ball_game_photos order by id')).rows,
    [{status:'approved'},{status:'pending'}])
  const q = async (sql, args=[]) => (await db.query(sql,args)).rows
  const tables = await q("select tablename from pg_tables where schemaname='public' and rowsecurity")
  assert.ok(tables.some(x => x.tablename === 'ball_users'))
  await db.exec('set role anon')
  await assert.rejects(q('select * from ball_users'), /permission denied/)
  await db.exec('set role service_role')
  const seed = {users:[{id:1,username:'tester',password_hash:'blank',is_admin:true}],
    players:[{id:2,name:'Test',profileImage:'images/a.png'}]}
  await q('select ball_import($1)', [JSON.stringify(seed)])
  await assert.rejects(q('select ball_import($1)',[JSON.stringify(seed)]),/already/)
  await db.exec("insert into ball_image_uploads (player_id,player_name,image_type,file_path,uploaded_by) values (2,'Test','profile','cloud:test.jpg',1)")
  const image = async () => (await q("select info->>'profileImage' as src from ball_players"))[0].src
  assert.equal(await image(), 'images/a.png')
  await q('select ball_approve_image(1)')
  assert.equal(await image(), 'cloud:test.jpg')
  assert.equal((await q('select ball_approve_image(1) result'))[0].result,null)
  await q("select ball_publish_image(2,'profileImage','cloud:stale.jpg','images/stale.jpg')")
  assert.equal(await image(),'cloud:test.jpg')
  await q("select ball_publish_image(2,'profileImage','cloud:test.jpg','images/test.jpg')")
  assert.equal(await image(),'images/test.jpg')
  assert.equal((await q("select file_path from ball_image_uploads"))[0].file_path,'images/test.jpg')
  await db.exec(`insert into ball_image_uploads (player_id,player_name,image_type,file_path)
    values (2,'Test','profile','cloud:new.jpg'),(2,'Test','profile','cloud:pending.jpg')`)
  await q('select ball_approve_image(2)')
  assert.equal(await image(),'cloud:new.jpg')
  assert.deepEqual(await q(`select file_path from ball_image_uploads
    where player_id=2 and status='approved' and image_type='profile' order by id desc`),
    [{file_path:'cloud:new.jpg'},{file_path:'images/test.jpg'}])
  const data = {nickname:'guard',height:175,weight:70,position:'PG',playStyle:['投射']}
  const result = {scores:{shooting:91},totalScore:80,matchedStar:'Tester'}
  await q('select ball_analyze(1,$1,$2)',[JSON.stringify(data),JSON.stringify(result)])
  assert.equal((await q('select total_score from ball_rankings'))[0].total_score,80)
  await db.exec('delete from ball_user_profiles')
  assert.equal((await q('select * from ball_rankings')).length,0)
})
