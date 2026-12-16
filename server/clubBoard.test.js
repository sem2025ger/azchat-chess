const test=require('node:test'), assert=require('node:assert/strict');
const {advance,berlin,leaders,install}=require('./clubBoard');
const {Chess}=require('chess.js');
const fake={fen:new Chess().fen(),moves:['f2f3','e7e5','g2g4','d8h4']};
test('first reply applied, no line disclosure, retry and finish',()=>{
 assert.equal(advance(fake,1,'e7e6'),null);
 const step=advance(fake,1,'e7e5');
 assert.deepEqual(Object.keys(step),['fen','after','from','to']);
 assert.equal(JSON.stringify(step).includes(fake.moves[3]),false);
 assert.deepEqual(advance(fake,3,'d8h4'),{done:true});
});
test('alternate mate and underpromotion',()=>{
 const p={fen:'7k/8/5KQ1/8/8/8/8/8 w - - 0 1',moves:['g6g7']};
 const q={fen:'7k/8/5KQ1/8/8/8/8/R7 w - - 0 1',moves:['g6g7']};
 assert(advance(q,0,'a1a8').done);
 assert.equal(advance(p,0,'g6h6'),null);
 assert(advance({fen:'7k/P7/8/8/8/8/8/K7 w - - 0 1',moves:['a7a8n']},0,'a7a8n').done);
});
test('Berlin month and both DST changes',()=>{
 for(const [time,date] of [['03-28T23','03-29'],['03-29T22','03-30'],['10-24T22','10-25'],['10-25T22','10-25'],['10-25T23','10-26'],['12-31T23','01-01']])
 assert.equal(berlin(new Date('2026-'+time+':00Z')).slice(5),date);
});
test('shared win only after close, no private counts',()=>{
 const rows=[4,4,3].map(solvers=>({solvers,finished:'2026-01-02',name:'fake',board:[]}));
 assert(!leaders(rows,'2026-01-02').some(t=>t.winner));
 assert.deepEqual(leaders(rows,'2026-01-03').map(t=>t.winner),[true,true,false]);
 assert(!JSON.stringify(leaders(rows,'2026-01-03')).includes('solvers'));
});
test('anonymous rejected before database access',async t=>{
 const app=require('express')();
 install(app,null,async()=>({id:'fake',is_anonymous:true}));
 const server=app.listen(0,'127.0.0.1');
 await require('node:events').once(server,'listening');
 t.after(()=>server.close());
 const r=await fetch('http://127.0.0.1:'+server.address().port+'/api/schach-treff/club-board',{method:'POST',headers:{Authorization:'Bearer fake'}});
 assert.equal(r.status,401);
});
test('registration is opt in',()=>{
 const source=require('fs').readFileSync(require.resolve('./index'),'utf8');
 assert.match(source,/if \(process.env.SCHACH_TREFF_CLUB_BOARD === "true" && clubClient\) \{\s+require\("\.\/clubBoard"\)/);
});
test('HTTP session binds user, club and ply; hidden data stays server-side',async t=>{
 const club='11111111-1111-4111-8111-111111111111';
 const secret={type:'r',square:'a8',color:'w'};
 const tables={
  chess_club_members:{role:'member'},chess_clubs:{kind:'room',slug:'test'},
  kb_entries:{club},kb_seasons:{pieces:Array(18).fill(secret),game:{players:'Hidden fixture'}},
  kb_days:{puzzle:fake},kb_players:null
 };
 let awards=0;
 const db={
  from(table){
   return {select(){return this},match(){return this},not(){return this},order(){return {data:[]}},
    maybeSingle(){return {data:tables[table]}}};
  },
  rpc(name,args){
   if(name==='kb_standings'){
    const date=new Date(berlin(new Date()).slice(0,8)+'01T00:00:00Z');
    date.setUTCDate(0);
    const finished=date.toISOString().slice(0,10);
    return {range:()=>({data:args.p_season===finished.slice(0,8)+'01'?
     [{name:'Test winner',board:[],finished,solvers:6}]:[]})};
   }
   assert.equal(name,'kb_award');assert.equal(args.p_actor,'one');assert.equal(args.p_club,club);
   awards++;return {data:'placed'};
  }
 };
 const app=require('express')();
 install(app,db,async id=>({id}));
 const server=app.listen(0,'127.0.0.1');
 t.after(()=>server.close());
 await require('node:events').once(server,'listening');
 async function send(action,fields={},user='one',status=200){
  const res=await fetch('http://127.0.0.1:'+server.address().port+'/api/schach-treff/club-board',
   {method:'POST',headers:{Authorization:'Bearer '+user,'Content-Type':'application/json'},
    body:JSON.stringify({club,action,...fields})});
  assert.equal(res.status,status);
  const text=await res.text();
  assert.doesNotMatch(text,/Hidden fixture|"square"|d8h4|e7e5|"moves"|"pieces"/);
  return status===200?JSON.parse(text):null;
 }
 assert.equal((await send('state')).total,18);
 await send('join',{},'one',403);
 const {id}=await send('start');
 const attempt={id,index:1,move:'e7e5'};
 await send('move',attempt,'two',409);
 await send('move',{...attempt,club:club.replace(/^1/,'2')},'one',409);
 await send('move',{...attempt,index:3,solved:true},'one',409);
 assert((await send('move',{...attempt,move:'a7a6',solved:true})).wrong);
 assert((await send('move',attempt)).after);
 await send('move',attempt,'one',409);
 assert.equal(awards,0);
 assert.equal((await send('move',{id,index:3,move:'d8h4'})).outcome,'placed');
 assert.equal(awards,1);
 for(const kind of ['dm','community']){
  tables.chess_clubs.kind=kind;
  await send('start',{},'one',403);
 }
 tables.chess_clubs.kind='room';
 tables.chess_club_members.role='admin';
 tables.kb_seasons=null;
 for(const action of ['state','join']) assert.deepEqual(await send(action),{available:false});
 tables.chess_clubs={kind:'community',slug:'chessaz-deutsch'};
 assert.deepEqual((await send('state')).winners,['Test winner']);
 tables.chess_club_members=null;
 await send('state',{},'one',403);
});
test('a later finish cannot outrank the first day; unique solvers break ties',()=>{
 const rows=[['01',4],['01',3],['02',5]].map(([d,solvers])=>({name:'Test',board:[],finished:'2026-03-'+d,solvers}));
 assert.deepEqual(leaders(rows,'2026-03-03').map(t=>t.winner),[true,false,false]);
});
