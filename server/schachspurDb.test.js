'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const {isolatedPostgres}=require('./test-support/durablePostgres.cjs');
const url=process.env.DURABLE_TEST_DATABASE_URL;
const FEN='rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const migration=file=>readFileSync(join(__dirname,'../supabase/migrations',file),'utf8');

test('Schachspur stage 1: classification and every public reader on isolated PostgreSQL', {skip:!url,timeout:60000},async t=>{
  const db=await isolatedPostgres(url);
  t.after(()=>db.close());
  const [a,b,c,h,outsider]=Array.from({length:5},randomUUID);
  await db.pool.query(`ALTER TABLE public.profiles ADD COLUMN username text;
    CREATE SCHEMA auth; GRANT USAGE ON SCHEMA auth TO authenticated;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    CREATE SCHEMA extensions; CREATE EXTENSION pgcrypto WITH SCHEMA extensions;`);
  for(const [id,name] of [[a,'Alice'],[b,'Bob'],[c,'Carol'],[h,'Hidden'],[outsider,'Outsider']]){
    await db.pool.query('INSERT INTO public.profiles(id,username) VALUES($1,$2)',[id,name]);
  }
  for(const f of [
    '20261021000000_chessaz_deutsch_community_foundation.sql','20261026140945_schach_treff_challenges.sql',
    '20261026142707_schach_treff_private_rooms.sql','20261026145050_schach_treff_summary_and_challenge_recovery.sql',
    '20261026145100_schach_treff_invite_limits.sql','20261105154705_schach_treff_moderation.sql',
    '20261112050000_schach_treff_v2_reactions_threads_feedback.sql','20261112070000_schach_treff_v2_stage2_dm_positions_results.sql'
  ]) await db.pool.query(migration(f));
  const club=(await db.pool.query("SELECT id FROM public.chess_clubs WHERE slug='chessaz-deutsch'")).rows[0].id;
  for(const user of [a,b,c,h]) await db.pool.query('INSERT INTO public.chess_club_members(club_id,user_id) VALUES($1,$2)',[club,user]);
  async function rpc(actor,name,args,role='authenticated'){
    const client=await db.pool.connect();
    try{
      await client.query('BEGIN');
      await client.query('SET LOCAL ROLE '+role);
      await client.query("SELECT set_config('request.jwt.claim.sub',$1,true)",[actor??'']);
      const result=await client.query('SELECT * FROM public.'+name+'('+args.map((_,i)=>'$'+(i+1)).join(',')+')',args);
      await client.query('COMMIT');
      return result.rows;
    }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
  }
  const value=async(actor,name,...args)=>(await rpc(actor,name,args))[0][name];
  async function challenge(room,creator=a,acceptor=b){
    const message=(await db.pool.query("INSERT INTO public.chess_club_messages(club_id,author_id,body) VALUES($1,$2,'test challenge') RETURNING id",[club,creator])).rows[0].id;
    await db.pool.query(`INSERT INTO public.chess_club_challenges(club_id,message_id,created_by,accepted_by,room_id,time_control,status,accepted_at)
      VALUES($1,$2,$3,$4,$5,'3+2','accepted',now())`,[club,message,creator,acceptor,room]);
  }
  async function match({kind,white=a,black=b,room=randomUUID(),id=randomUUID(),at=new Date().toISOString(),compact=false,old=false,forceKind=null}={}){
    if(kind!==undefined || compact){
      const base={userIds:{w:white,b:black}, status:compact?'ended':'active'};
      const state=compact?{...base,outcome:{result:'1-0'}}:{...base,initialFen:FEN,moves:[],whiteTimeMs:180000,blackTimeMs:180000,lastMoveTimestamp:Date.now(),startedAt:at,timeControl:'3+2',initialTime:180,increment:2,disconnects:{w:{},b:{}}};
      if(kind!=='matchmaking' && kind!==undefined)state.isPrivate=kind;
      await db.pool.query(`INSERT INTO public.durable_games(room_id,match_id,owner_id,lease_until,last_request,state,result_saved)
        VALUES($1,$2,$3,now()+interval '1 minute',$4,$5,$6)`,[room,id,randomUUID(),randomUUID(),state,compact]);
    }
    await db.pool.query(`INSERT INTO public.matches(id,source_room_id,white_id,black_id,winner_id,winner_color,status,result,termination_reason,time_control,initial_time,increment,pgn,created_at,completed_at${old?'':',game_kind'})
        VALUES($1,$2,$3,$4,$3,'w','completed','1-0','checkmate','3+2',180,2,'1. e4 e5', $5, $5${old?'':',$6'})`,old?[id,room,white,black,at]:[id,room,white,black,at,forceKind??'unknown']);
    return {id,room};
  }
  const kindOf=async id=>(await db.pool.query('SELECT game_kind FROM public.matches WHERE id=$1',[id])).rows[0].game_kind;
  const oldProven=await match({old:true});
  await challenge(oldProven.room,b,a);
  const oldMismatch=await match({old:true,black:h});
  await challenge(oldMismatch.room);
  const oldUnknown=await match({old:true});
  await db.pool.query(migration('20261229010000_schachspur_stage1.sql'));

  await t.test('backfill only proven historical challenge, both colour orders',async()=>{
    assert.equal(await kindOf(oldProven.id),'challenge');
    assert.equal(await kindOf(oldMismatch.id),'unknown');
    assert.equal(await kindOf(oldUnknown.id),'unknown');
  });
  const fixtures={};
  await t.test('trigger classifies only live durable state; ignores caller kind',async()=>{
    for(const [name,kind] of [['matchmaking','matchmaking'],['private',true],['challenge','challenge'],['tournament','tournament'],['unexpected','bad']]){
      fixtures[name]=await match({kind,forceKind:'challenge'});
      assert.equal(await kindOf(fixtures[name].id),name==='unexpected'?'unknown':name);
    }
    fixtures.unknown=await match({forceKind:'matchmaking'});
    fixtures.compact=await match({compact:true,forceKind:'matchmaking'});
    assert.equal(await kindOf(fixtures.unknown.id),'unknown');
    assert.equal(await kindOf(fixtures.compact.id),'unknown');
    // Simulate missing durable relation inside the trigger without modifying hosted state.
    await db.pool.query('ALTER TABLE public.durable_games RENAME TO schachspur_durable_temporary');
    try{const row=await match({forceKind:'challenge'});assert.equal(await kindOf(row.id),'unknown');}
    finally{await db.pool.query('ALTER TABLE public.schachspur_durable_temporary RENAME TO durable_games');}
  });
  await t.test('RPC own history, shared membership, hidden state and direct IDs',async()=>{
    const own=await value(a,'schachspur_summary',a);
    assert.equal(own.state,'ok');assert.equal(own.visible_only,false);
    const visible=await value(c,'schachspur_summary',a);
    assert.equal(visible.visible_only,true);
    const page=await value(c,'schachspur_list',a,null,null);
    assert.equal(visible.total,page.rows.length);
    assert.equal(visible.wins+visible.draws+visible.losses,visible.total);
    assert.equal(visible.today,visible.opponents.reduce((n,x)=>n+x.games,0));
    for(const name of ['private','tournament','unknown','compact','unexpected']){
      assert.equal(await value(c,'schachspur_game',a,fixtures[name].id),null);
      assert.equal((await value(a,'schachspur_game',a,fixtures[name].id)).match_id,fixtures[name].id);
    }
    for(const name of ['challenge','matchmaking']) assert.equal((await value(c,'schachspur_game',a,fixtures[name].id)).match_id,fixtures[name].id);
    assert.equal(await value(c,'schachspur_game',a,randomUUID()),null);
    assert.equal((await value(outsider,'schachspur_summary',a)).state,'unavailable');
    assert.equal((await value(outsider,'schachspur_list',a,null,null)).state,'unavailable');
    assert.equal(await value(outsider,'schachspur_game',a,fixtures.challenge.id),null);
    for(const [fn,args] of [['schachspur_summary',[a]],['schachspur_list',[a,null,null]],['schachspur_game',[a,fixtures.challenge.id]],['club_player_summary',[a]],['club_chat_game_results',[club,null]]])
      await assert.rejects(rpc(null,fn,args,'anon'),error=>error.code==='42501');
    await value(b,'set_chat_settings','all',true);
    assert.equal((await value(c,'schachspur_summary',a)).total,0);
    assert.equal((await value(c,'schachspur_list',a,null,null)).rows.length,0);
    assert.equal(await value(c,'schachspur_game',a,fixtures.challenge.id),null);
    assert.equal((await value(c,'club_player_summary',a)).completed_games,0);
    assert.equal((await value(a,'schachspur_summary',a)).total,own.total);
    await value(a,'set_chat_settings','all',true);
    assert.deepEqual(await value(c,'club_player_summary',a),{completed_games:0,last_games:[],hidden:true});
    assert.equal((await value(c,'schachspur_summary',a)).state,'hidden');
    assert.equal((await value(c,'schachspur_list',a,null,null)).state,'hidden');
    assert.equal((await value(outsider,'schachspur_summary',a)).state,'unavailable');
    await value(a,'set_chat_settings','all',false);await value(b,'set_chat_settings','all',false);
  });
  await t.test('chat cards require proven challenge, exactly the two players; leaving club preserves card',async()=>{
    for(const name of ['private','tournament','unknown','matchmaking','challenge']) await challenge(fixtures[name].room);
    const mismatch=await match({kind:'challenge',black:h});await challenge(mismatch.room);
    const cards=()=>rpc(c,'club_chat_game_results',[club,null]);
    assert.deepEqual(new Set((await cards()).map(row=>row.match_id)),new Set([oldProven.id,fixtures.challenge.id]));
    await value(a,'set_chat_settings','all',true);assert.equal((await cards()).length,0);
    await value(a,'set_chat_settings','all',false);
    await db.pool.query('DELETE FROM public.chess_club_members WHERE club_id=$1 AND user_id=$2',[club,b]);
    assert.equal((await cards()).length,2);
    assert.equal((await rpc(outsider,'club_chat_game_results',[club,null])).length,0);
  });
  await t.test('Berlin midnight and both daylight-saving transitions',async()=>{
    for(const [instant,start,end] of [
      ['2026-03-28T22:59:59Z','2026-03-27T23:00:00Z','2026-03-28T23:00:00Z'],
      ['2026-03-28T23:00:00Z','2026-03-28T23:00:00Z','2026-03-29T22:00:00Z'],
      ['2026-03-29T21:59:59Z','2026-03-28T23:00:00Z','2026-03-29T22:00:00Z'],
      ['2026-10-24T22:00:00Z','2026-10-24T22:00:00Z','2026-10-25T23:00:00Z'],
      ['2026-10-25T00:30:00Z','2026-10-24T22:00:00Z','2026-10-25T23:00:00Z'],
      ['2026-10-25T01:30:00Z','2026-10-24T22:00:00Z','2026-10-25T23:00:00Z'],
      ['2026-10-25T23:00:00Z','2026-10-25T23:00:00Z','2026-10-26T23:00:00Z']
    ]){
      const row=(await db.pool.query('SELECT * FROM private.schachspur_berlin_bounds($1)',[instant])).rows[0];
      assert.equal(row.day_start.toISOString(),new Date(start).toISOString());
      assert.equal(row.day_end.toISOString(),new Date(end).toISOString());
    }
    const before=(await value(a,'schachspur_summary',a)).today;
    const day=(await db.pool.query('SELECT * FROM private.schachspur_berlin_bounds(now())')).rows[0];
    await match({at:new Date(day.day_start.getTime()-1).toISOString()});
    await match({at:day.day_start.toISOString()});
    await match({at:new Date(day.day_end.getTime()-1).toISOString()});
    await match({at:day.day_end.toISOString()});
    assert.equal((await value(a,'schachspur_summary',a)).today,before+2);
  });
  await t.test('keyset pagination handles 200+ equal timestamps, no duplicates and exact totals',async()=>{
    const at=new Date(Date.now()-86400000).toISOString();
    await db.pool.query(`INSERT INTO public.matches(id,source_room_id,white_id,black_id,winner_id,winner_color,status,result,termination_reason,time_control,initial_time,increment,pgn,created_at,completed_at)
      SELECT gen_random_uuid(),gen_random_uuid()::text,$1,$2,$1,'w','completed','1-0','checkmate','3+2',180,2,'1. e4 e5',$3,$3 FROM generate_series(1,205)`,[a,b,at]);
    const total=(await value(a,'schachspur_summary',a)).total;
    const ids=new Set();let cursor=null;let pages=0;
    do{
      const page=await value(a,'schachspur_list',a,cursor?.completed_at??null,cursor?.id??null);
      assert.ok(page.rows.length<=25);
      for(const row of page.rows){assert.ok(!ids.has(row.id));ids.add(row.id);}
      pages++;cursor=page.has_more?page.rows.at(-1):null;
    }while(cursor&&pages<20);
    assert.equal(ids.size,total);assert.ok(pages>=9);
  });
});
