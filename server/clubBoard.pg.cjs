// Run only against an already provisioned disposable local database with synthetic profiles.
const {DAILY}=require('./clubBoard');
const {Pool}=require('pg'), assert=require('node:assert/strict');
const url=new URL(process.env.KB_DISPOSABLE_URL);
assert(['localhost','127.0.0.1'].includes(url.hostname)&&url.pathname==='/klubbrett_test');
const pool=new Pool({connectionString:url.href});
const rows=async(sql,args)=>(await pool.query(sql,args)).rows;
async function run(){
 const people=(await rows('select id from profiles limit 6')).map(p=>p.id);
 assert.equal(people.length,6);
 const [{day,s}]=await rows("select d::text day,date_trunc('month',d)::date::text s from (select (now() at time zone 'Europe/Berlin')::date d) t");
 const pieces=Array.from({length:18},(_,i)=>({square:'abcdefgh'[i%8]+(1+Math.floor(i/8)),type:'p',color:'w'}));
 await rows("insert into kb_seasons values($1,'{}',$2)",[s,JSON.stringify(pieces)]);
 await rows("insert into kb_days values($1,'{}')",[day]);
 const clubs=[];
 for(const suffix of ['a','b']){
  const [{id}]=await rows("insert into chess_clubs(slug,name,country_code,is_open,kind) values($1,$1,'DE',false,'room') returning id",['fake-'+suffix]);
  clubs.push(id);
  for(const [i,p] of people.slice(0,5).entries()) await rows('insert into chess_club_members values($1,$2,$3,now())',[id,p,i?'member':'admin']);
  for(const i of [1,0]){
   await rows('select kb_join($1,$2)',[people[i],id]);
   assert.equal((await rows('select * from kb_entries where club=$1',[id])).length,1-i);
  }
 }
 const award=async(i,c=0,d=day)=>(await rows('select kb_award($1,$2,$3,$4) result',[people[i],clubs[c],d,DAILY]))[0].result;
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
  for(const [j,c] of clubs.entries()){
   await rows('insert into kb_entries values($1,$2)',[month,c]);
   const players=people.slice(j*3,j*3+3);
   for(const p of players)await rows('insert into kb_players values($1,$2,$3)',[month,p,c]);
   for(const [i,piece] of pieces.entries()){
    await rows('insert into kb_solves values($1::date+$2::int,$3,$4,$1,$5,$6)',
      [month,Math.floor(i/3),players[i%3],c,i+1,piece]);
   }
  }
  const standings=await rows("select name,board,finished::text,solvers::int from kb_standings($1)",[month]);
  assert.equal(standings.length,2);
  assert(standings.every(t=>t.solvers===3 && t.board.length===18));
  assert.equal(standings[0].finished,standings[1].finished);
  assert(require('./clubBoard').leaders(standings,day).every(t=>t.winner));
 }
 for(const i of [0,5,null]){
  const db=await pool.connect();
  try{
   await db.query('begin');
   await db.query(i===null?'set local role anon':'set local role authenticated');
   if(i!==null) await db.query("select set_config('request.jwt.claim.sub',$1,true)",[people[i]]);
   if(i!==null) assert.equal((await db.query("select * from chess_club_messages where kind='club_board'")).rowCount,i===0?3:0);
   for(const sql of ['select * from kb_seasons','select * from kb_days',"insert into chess_club_messages(club_id,author_id,kind,body) values('"+clubs[0]+"','"+people[0]+"','club_board','fake')"]){
    await db.query('savepoint denied');
    await assert.rejects(db.query(sql),{code:'42501'});
    await db.query('rollback to denied');
   }
  } finally {await db.query('rollback');db.release()}
 }
}
run().finally(()=>pool.end());
