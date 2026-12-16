// Validation is offline by default. Import only into an approved, already provisioned database.
// node server/importClubBoard.cjs /private/pack.json YYYY-MM [--import]
const {readFileSync}=require('node:fs');
const {Chess}=require('chess.js');
function check(valid){if(!valid)throw Error('invalid content')}
function prepare({games,puzzles},start){
 check(/^20\d\d-(0[1-9]|1[0-2])$/.test(start));
 check(Array.isArray(games)&&games.length===3&&Array.isArray(puzzles)&&puzzles.length>=60);
 const sources=new Set(), ids=new Set(), positions=new Set(), themes=new Set();
 const cursor=new Date(start+'-01T00:00:00Z');
 const iso=()=>cursor.toISOString().slice(0,10);
 const seasons=games.map(({players,event,year,moves,ply,order,idea,source})=>{
  check([players,event,source].every(v=>typeof v==='string'&&v.trim())&&/^https:\/\//.test(source));
  check(!sources.has(source)&&Number.isInteger(year)&&year>=1400&&year<=new Date().getUTCFullYear());
  sources.add(source);
  check(Array.isArray(moves)&&Number.isInteger(ply)&&ply>0&&ply<moves.length);
  check(Array.isArray(order)&&order.length>=18&&order.length<=24&&new Set(order).size===order.length);
  const text={};
  for(const lang of ['en','de','ru','ua','az','tr']){
   const value=idea[lang];
   check(typeof value==='string'&&/^[^.!?]+[.!?]\s+[^.!?]+[.!?]$/u.test(value));
   text[lang]=value;
  }
  let pieces;
  const b=new Chess();
  moves.forEach((move,i)=>{
   check(typeof move==='string'&&!b.isGameOver()&&b.move(move,{strict:true}).san===move);
   if(i+1!==ply)return;
   check(b.board().flat().filter(Boolean).length===order.length);
   pieces=order.map(square=>{
    check(/^[a-h][1-8]$/.test(square));
    const {color,type}=b.get(square);
    return {square,color,type};
   });
   const first=pieces.findIndex(p=>!'kp'.includes(p.type));
   check(first>=2&&pieces.slice(first).every(p=>!'kp'.includes(p.type)));
  });
  check(b.isCheckmate());
  const season=iso();
  cursor.setUTCMonth(cursor.getUTCMonth()+1);
  return {season,pieces,game:{players,event,year,moves,ply,idea:text}};
 });
 const days=puzzles.map(({id,fen,moves,rating,popularity,themes:tags,source})=>{
  check(typeof id==='string'&&/^[a-zA-Z0-9]{5}$/.test(id)&&!ids.has(id));
  check(typeof source==='string'&&/^https:\/\/lichess\.org\//.test(source));
  check(Number.isInteger(rating)&&rating>=1200&&rating<=1900&&Number.isInteger(popularity)&&popularity>=90&&popularity<=100);
  check(typeof tags==='string'&&tags.trim()&&Array.isArray(moves)&&[4,6,8].includes(moves.length));
  tags.split(' ').forEach(tag=>themes.add(tag));
  ids.add(id);
  check(typeof fen==='string'&&fen.split(' ').length===6);
  const board=new Chess(fen);
  for(const [index,move] of moves.entries()){
   check(typeof move==='string'&&!board.isGameOver()&&board.move(move).lan===move);
   if(index===0){
    const key=board.fen().split(' ').slice(0,4).join(' ');
    check(!positions.has(key));positions.add(key);
   }
  }
  check(!board.isDraw());
  return {puzzle:{fen,moves}};
 });
 check(themes.size>=6);
 const date=new Date(start+'-01T00:00:00Z');
 const schedule=[];
 while(date<cursor){
  check(schedule.length<days.length);
  schedule.push({day:date.toISOString().slice(0,10),...days[schedule.length]});
  date.setUTCDate(date.getUTCDate()+1);
 }
 return {seasons,schedule};
}
async function run(){
 const [path,start,mode]=process.argv.slice(2);
 const {seasons,schedule}=prepare(JSON.parse(readFileSync(path,'utf8')),start);
 console.log('Validated seasons:',seasons.length,'scheduled days:',schedule.length);
 if(!mode)return;
 check(mode==='--import'&&process.env.KB_IMPORT_DATABASE_URL);
 const db=new (require('pg').Client)({connectionString:process.env.KB_IMPORT_DATABASE_URL});
 await db.connect();
 try{
  await db.query('begin');
  for(const {season,pieces,game} of seasons)
   await db.query('insert into public.kb_seasons(season,pieces,game) values($1,$2,$3)',[season,JSON.stringify(pieces),game]);
  for(const {day,puzzle} of schedule)
   await db.query('insert into public.kb_days(day,puzzle) values($1,$2)',[day,puzzle]);
  await db.query('commit');
 }catch{await db.query('rollback');throw Error('import failed')}
 finally{await db.end()}
}
if(require.main===module)run().catch(()=>{console.error('Club Board validation or import failed');process.exitCode=1});
module.exports={prepare};
