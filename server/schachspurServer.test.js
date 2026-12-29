'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {fork}=require('node:child_process');
const {once}=require('node:events');
const {resolve}=require('node:path');
const {randomUUID}=require('node:crypto');
const {setTimeout:delay}=require('node:timers/promises');
const {io}=require('socket.io-client');
const {isolatedPostgres}=require('./test-support/durablePostgres.cjs');
const {prepareSchachspur,migrateSchachspur}=require('./test-support/schachspurMigrations.cjs');
const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222';
const url=process.env.DURABLE_TEST_DATABASE_URL;
const event=(socket,name)=>once(socket,name,{signal:AbortSignal.timeout(10000)}).then(([data])=>data);
async function until(fn){for(let i=0;i<180;i++){const value=await fn();if(value)return value;await delay(100);}throw Error('Timed out waiting for durable state');}

test('Schachspur actual Socket.IO persistence, recovery and rolling schema compatibility',{skip:!url,timeout:120000},async t=>{
  const db=await isolatedPostgres(url);
  const children=new Set(),sockets=new Set();
  t.after(async()=>{for(const socket of sockets)socket.disconnect();for(const child of children){const done=once(child,'exit');child.kill('SIGKILL');await done;}await db.close();});
  await prepareSchachspur(db.pool);
  const club=(await db.pool.query("SELECT id FROM public.chess_clubs WHERE slug='chessaz-deutsch'")).rows[0].id;
  await db.pool.query("UPDATE public.profiles SET username=CASE WHEN id=$1 THEN 'Alice' ELSE 'Bob' END",[A]);
  for(const id of [A,B])await db.pool.query('INSERT INTO public.chess_club_members(club_id,user_id) VALUES($1,$2)',[club,id]);
  async function launch(old=false){
    const child=fork(resolve(__dirname,'test-support/durableServer.cjs'),[],{env:{
      PATH:process.env.PATH, NODE_ENV:'test', SUPABASE_URL:db.url,SUPABASE_ANON_KEY:'local-test-anon-key',
      SUPABASE_SERVICE_KEY:'local-test-service-key',DURABLE_ACTIVE_GAMES:'true',SENTRY_DSN:'',
      SCHACHSPUR_OLD_SERVER_TEST:String(old)
    },silent:true});
    children.add(child);let output='';child.stdout.on('data',d=>output+=d);child.stderr.on('data',d=>output+=d);
    const msg=await Promise.race([once(child,'message',{signal:AbortSignal.timeout(15000)}),once(child,'exit').then(()=>{throw Error(output);})]);
    return {child,port:msg[0].port};
  }
  async function kill(proc){const done=once(proc.child,'exit');proc.child.kill('SIGKILL');await done;children.delete(proc.child);}
  async function connect(proc,token){const s=io('http://127.0.0.1:'+proc.port,{transports:['websocket'],auth:{accessToken:token},reconnection:false});sockets.add(s);await event(s,'connect');return s;}
  async function start(proc,mode){
    const a=await connect(proc,'white'),b=await connect(proc,'black');
    const pa=event(a,'match_found'),pb=event(b,'match_found');
    let challengeId;
    if(mode==='matchmaking'){a.emit('join_queue');b.emit('join_queue');}
    else if(mode==='challenge'){
      assert.equal((await a.timeout(10000).emitWithAck('club_challenge_create',{clubId:club,timeControl:'3+2',targetUserId:B})).ok,true);
      challengeId=(await db.pool.query("SELECT id FROM public.chess_club_challenges WHERE created_by=$1 AND status='open' ORDER BY created_at DESC LIMIT 1",[A])).rows[0].id;
      assert.equal((await b.timeout(10000).emitWithAck('club_challenge_accept',{challengeId})).ok,true);
    }else{
      if(mode==='invitation'){
        const presence=event(a,'lobby_presence');a.emit('lobby_presence_enter');b.emit('lobby_presence_enter');b.emit('lobby_ready_set',{ready:true});await presence;await delay(100);
      }
      const created=event(a,'private_room_created');a.emit('create_private_room',{timeControl:'3+2'});const {roomId}=await created;
      if(mode==='invitation'){
        const invite=event(b,'lobby_game_invitation');a.emit('invite_lobby_player',{roomId,targetUserId:B});await invite;
      }
      b.emit('join_private_room',{roomId});
    }
    const [ra,rb]=await Promise.all([pa,pb]);assert.equal(ra.roomId,rb.roomId);
    return {a,b,roomId:ra.roomId,w:ra.color==='w'?a:b,bk:ra.color==='b'?a:b,whiteToken:ra.color==='w'?'white':'black',blackToken:ra.color==='b'?'white':'black',challengeId};
  }
  const row=async room=>(await db.pool.query('SELECT * FROM public.durable_games WHERE room_id=$1',[room])).rows[0];
  const saved=async room=>(await db.pool.query('SELECT * FROM public.matches WHERE source_room_id=$1',[room])).rows[0];
  async function move(game,san='e4'){const update=event(game.w,'update_board');game.w.emit('make_move',{roomId:game.roomId,move:san});return update;}
  async function finish(game){const end=event(game.w,'game_over');game.bk.emit('resign_game',{roomId:game.roomId});await end;const match=await until(()=>saved(game.roomId));game.a.disconnect();game.b.disconnect();return match;}
  let proc=await launch();
  await t.test('new server with old schema starts and stores a challenge, then backfills it',async()=>{
    const game=await start(proc,'challenge');
    assert.equal((await row(game.roomId)).state.isPrivate,'challenge');
    await move(game);const result=await finish(game);assert.equal(result.game_kind,undefined);
    await migrateSchachspur(db.pool);
    assert.equal((await saved(game.roomId)).game_kind,'challenge');
  });
  await t.test('matchmaking, friend link, lobby invitation and failed challenge link update',async()=>{
    for(const [mode,expected] of [['matchmaking','matchmaking'],['friend','private'],['invitation','private'],['challenge','challenge']]){
      db.controls.failChallengeRoomUpdate=mode==='challenge';
      const game=await start(proc,mode);
      const state=(await row(game.roomId)).state;
      assert.equal(state.isPrivate,mode==='matchmaking'?undefined:mode==='challenge'?'challenge':true);
      if(mode==='challenge')assert.equal((await db.pool.query('SELECT room_id FROM public.chess_club_challenges WHERE id=$1',[game.challengeId])).rows[0].room_id,null);
      await move(game);const result=await finish(game);assert.equal(result.game_kind,expected);
    }
    db.controls.failChallengeRoomUpdate=false;
  });
  await t.test('crash recovery of challenge preserves kind; lost complete acknowledgement and repeated complete remain idempotent',async()=>{
    const game=await start(proc,'challenge');await move(game);
    const before=await row(game.roomId);await kill(proc);
    // Expire the dead owner's lease on this disposable DB, then recover.
    await db.pool.query("UPDATE public.durable_games SET lease_until=now()-interval '1 second' WHERE room_id=$1",[game.roomId]);
    proc=await launch();
    await until(async()=>{const r=await row(game.roomId);return r.owner_id!==before.owner_id;});
    game.a=game.w=await connect(proc,game.whiteToken);game.b=game.bk=await connect(proc,game.blackToken);
    for(const s of [game.w,game.bk]){const re=event(s,'reconnect_success');s.emit('reconnect_game',{roomId:game.roomId});assert.deepEqual((await re).history,['e4']);}
    assert.equal((await row(game.roomId)).state.isPrivate,'challenge');
    db.controls.loseCompleteAcknowledgement=true;
    const match=await finish(game);assert.equal(match.game_kind,'challenge');
    const tomb=await until(async()=>{const r=await row(game.roomId);return r.result_saved&&r;});
    const repeated=(await db.pool.query('SELECT public.durable_game_transition($1,$2,$3,$4,$5,$6,$7,$8) AS v',['complete',tomb.room_id,tomb.match_id,tomb.owner_id,tomb.fence,tomb.revision,randomUUID(),{finalFen:match.final_fen,pgn:match.pgn}])).rows[0].v;
    assert.equal(repeated.ok,true);
    assert.equal((await db.pool.query('SELECT count(*)::int n FROM public.matches WHERE id=$1',[match.id])).rows[0].n,1);
    assert.equal((await saved(game.roomId)).game_kind,'challenge');
  });
  await t.test('old server on new schema stores challenge as private, ordinary results still save',async()=>{
    await kill(proc);proc=await launch(true);
    const game=await start(proc,'challenge');assert.equal((await row(game.roomId)).state.isPrivate,true);
    await move(game);assert.equal((await finish(game)).game_kind,'private');
    const queue=await start(proc,'matchmaking');await move(queue);assert.equal((await finish(queue)).game_kind,'matchmaking');
  });
});
