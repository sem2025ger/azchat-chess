'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { isolatedPostgres } = require('./test-support/durablePostgres.cjs');

const url = process.env.DURABLE_TEST_DATABASE_URL;
test('Klubbrett RPCs and RLS under actual roles', { skip: !url, timeout: 30000 }, async (t) => {
  const db = await isolatedPostgres(url);
  t.after(() => db.close());
  async function as(role, user, sql, args = []) {
    const client = await db.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SET LOCAL ROLE ' + role);
      await client.query("SELECT set_config('request.jwt.claim.sub', $1, true)", [user ?? '']);
      const result = await client.query(sql, args);
      await client.query('COMMIT');
      return result.rows;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
  await db.pool.query(`
    ALTER TABLE public.profiles ADD COLUMN username text;
    CREATE SCHEMA extensions;
    CREATE EXTENSION pgcrypto WITH SCHEMA extensions;
    CREATE SCHEMA auth;
    GRANT USAGE ON SCHEMA auth TO authenticated;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
      SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  `);
  for (const file of [
    '20261021000000_chessaz_deutsch_community_foundation.sql',
    '20261026140945_schach_treff_challenges.sql',
    '20261026142707_schach_treff_private_rooms.sql',
    '20261026145050_schach_treff_summary_and_challenge_recovery.sql',
    '20261026145100_schach_treff_invite_limits.sql',
    '20261105154705_schach_treff_moderation.sql',
    '20261112050000_schach_treff_v2_reactions_threads_feedback.sql',
    '20261112070000_schach_treff_v2_stage2_dm_positions_results.sql',
  ])
    await db.pool.query(readFileSync(join(__dirname, '../supabase/migrations', file), 'utf8'));

  await db.pool.query(`
    create schema storage;
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table storage.objects(bucket_id text,name text primary key);
    grant usage on schema storage to authenticated,anon;
    grant select,insert,update,delete on storage.objects to authenticated,anon;
    alter table storage.objects enable row level security;
  `);

  for (const file of ['20261214230000_world_chat_room.sql','20261215010000_schach_treff_voice_review.sql','20261216010000_klubbrett.sql'])
    await db.pool.query(readFileSync(join(__dirname,'../supabase/migrations',file),'utf8'));
  // Supabase service grants on pre-existing chat tables (KEY SHARE also requires UPDATE).
  await db.pool.query('grant select,update on public.chess_clubs, public.chess_club_members to service_role');
  const {DAILY,leaders}=require('./clubBoard');
  const pool=db.pool;
  const rows=async(sql,args)=>(await pool.query(sql,args)).rows;
  const service=(sql,args)=>as('service_role',null,sql,args);
  const people=Array.from({length:7},randomUUID);
  for(const id of people) await rows('insert into profiles(id,username) values($1,$2)',[id,'Test-'+id]);
 const [{day,s}]=await rows("select d::text as day,date_trunc('month',d)::date::text s from (select (now() at time zone 'Europe/Berlin')::date d) t");
 const pieces=Array.from({length:18},(_,i)=>({square:'abcdefgh'[i%8]+(1+Math.floor(i/8)),type:'p',color:'w'}));
 await rows("insert into kb_seasons values($1,'{}',$2)",[s,JSON.stringify(pieces)]);
 await rows("insert into kb_days values($1,'{}')",[day]);
 const clubs=[];
 for(const suffix of ['a','b']){
  const [{id}]=await rows("insert into chess_clubs(slug,name,country_code,is_open,kind) values($1,$1,'DE',false,'room') returning id",['fake-'+suffix]);
  clubs.push(id);
  for(const [i,p] of people.slice(0,5).entries()) await rows('insert into chess_club_members values($1,$2,$3,now())',[id,p,i?'member':'admin']);
  for(const i of [1,0]){
   await service('select kb_join($1,$2)',[people[i],id]);
   assert.equal((await rows('select * from kb_entries where club=$1',[id])).length,1-i);
  }
 }
 const award=async(i,c=0,d=day)=>(await service('select kb_award($1,$2,$3,$4) result',[people[i],clubs[c],d,DAILY]))[0].result;
 await assert.rejects(award(5));
 await assert.rejects(award(1,0,'2000-01-01'));
 assert.deepEqual((await Promise.all([award(0),award(0)])).sort(),['placed','repeat']);
 assert.equal(await award(0,1),'practice');
 assert.deepEqual((await Promise.all([1,2,3,4].map(i=>award(i)))).sort(),['participant','participant','placed','placed']);
 assert.deepEqual((await rows('select piece from kb_solves where slot is not null order by slot')).map(r=>r.piece),pieces.slice(0,3));
 assert.equal((await rows('select * from kb_solves')).length,5);
 assert.equal((await rows("select * from chess_club_messages where kind='club_board'")).length,3);
 // Seed synthetic past seasons without changing the server or database clock.
 for(const month of ['1998-01-01','1998-02-01']){
  await rows("insert into kb_seasons values($1,'{}',$2)",[month,JSON.stringify(pieces)]);
  const end=month==='1998-01-01'?'1998-01-31':'1998-02-28';
  for(const [j,c] of clubs.entries()){
   await rows('insert into kb_entries values($1,$2)',[month,c]);
   const players=people.slice(j*3,j*3+3);
   for(const p of players)await rows('insert into kb_players values($1,$2,$3)',[month,p,c]);
   for(const [i,piece] of pieces.entries()){
    await rows('insert into kb_solves values($7::date-5+$2::int,$3,$4,$1,$5,$6)',
      [month,Math.floor(i/3),players[i%3],c,i+1,piece,end]);
   }
  }
  const standings=await service("select name,board,finished::text,solvers::int from kb_standings($1)",[month]);
  assert.equal(standings.length,2);
  assert(standings.every(t=>t.solvers===3 && t.board.length===18));
  assert.equal(standings[0].finished,standings[1].finished);
  assert.equal(standings[0].finished,end);
  assert(!leaders(standings,end).some(t=>t.winner));
  assert(leaders(standings,month==='1998-01-01'?'1998-02-01':'1998-03-01').every(t=>t.winner));
 }
 // The second club starts this case full, with no free slot.
 await rows("insert into chess_club_members(club_id,user_id) values($1,$2)",[clubs[1],people[6]]);
 for(const [i,piece] of pieces.entries()){
  const id=randomUUID();
  await rows('insert into kb_players values($1,$2,$3)',[s,id,clubs[1]]);
  await rows('insert into kb_solves values(greatest($4::date,$1::date-$7::integer),$2,$3,$4,$5,$6)',
    [day,id,clubs[1],s,i+1,piece,6-Math.floor(i/3)]);
 }
 assert.equal(await award(6,1),'participant');
 assert.equal((await rows('select * from kb_solves where club=$1 and season=$2 and slot is not null',[clubs[1],s])).length,18);
 assert.equal((await rows("select * from chess_club_messages where kind='club_board'")).length,3);
 for(const i of [0,5,null]){
  const db=await pool.connect();
  try{
   await db.query('begin');
   await db.query(i===null?'set local role anon':'set local role authenticated');
   if(i!==null) await db.query("select set_config('request.jwt.claim.sub',$1,true)",[people[i]]);
   if(i!==null) assert.equal((await db.query("select * from chess_club_messages where kind='club_board'")).rowCount,i===0?3:0);
   for(const sql of [...(i===null?['select * from chess_club_messages']:[]),
    ...['seasons','days','players','entries','solves'].map(t=>'select * from kb_'+t),"insert into chess_club_messages(club_id,author_id,kind,body) values('"+clubs[0]+"','"+people[0]+"','club_board','fake')"]){
    await db.query('savepoint denied');
    await assert.rejects(db.query(sql),{code:'42501'});
    await db.query('rollback to denied');
   }
  } finally {await db.query('rollback');db.release()}
 }

 for(const role of ['anon','authenticated']){
  for(const [sql,args] of [
   ['select kb_join($1,$2)',[people[0],clubs[0]]],
   ['select kb_award($1,$2,$3,$4)',[people[0],clubs[0],day,DAILY]],
   ['select * from kb_standings($1)',[s]],
  ])await assert.rejects(as(role,people[0],sql,args),{code:'42501'});
 }
});
