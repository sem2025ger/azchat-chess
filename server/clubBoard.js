const { Chess } = require('chess.js');
const { randomUUID } = require('node:crypto');
const DAILY = 3;
const calendar = new Intl.DateTimeFormat('sv-SE', { timeZone:'Europe/Berlin' });
const berlin = date => calendar.format(date);
const season = day => day.slice(0,8)+'01';
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
function advance(puzzle, index, move) {
  const board = new Chess(puzzle.fen);
  for (const step of puzzle.moves.slice(0,index)) board.move(step);
  if (!move) return { fen:board.fen() };
  if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(move)) return null;
  try { if (board.move(move).lan !== move) return null; } catch { return null; }
  const done = index === puzzle.moves.length-1;
  if (move !== puzzle.moves[index] && !(done && board.isCheckmate())) return null;
  const fen = board.fen();
  if (done) return {done:true};
  const reply=board.move(puzzle.moves[index+1]);
  return {fen,after:board.fen(),from:reply.from,to:reply.to};
}
async function read(query) {
  const {data,error}=await query;
  if(error) throw Error('database');
  return data;
}
function leaders(rows,day) {
  const top=rows[0];
  return rows.map(({name,board,finished,solvers})=>({name,board,
    winner:Boolean(finished && finished<day && finished===top.finished && solvers===top.solvers)}));
}
async function overview(db,s,day){
  const rows=[];
  for(;;){
    const page=await read(db.rpc('kb_standings',{p_season:s}).range(rows.length,rows.length+499));
    rows.push(...page);
    if(page.length<500) return leaders(rows,day);
  }
}
function install(app, db, verify) {
  const sessions=new Map(), buckets=new Map();
  function allow(key,max){
    const now=Date.now();
    let bucket=buckets.get(key);
    if(!bucket || bucket.until<=now){
      if(buckets.size>=10000){
        for(const [k,v] of buckets) if(v.until<=now) buckets.delete(k);
        if(buckets.size>=10000) return false;
      }
      bucket={until:now+60000,count:0};
      buckets.set(key,bucket);
    }
    return ++bucket.count<=max;
  }
  app.post('/api/schach-treff/club-board',require('express').json({limit:'1kb'}),async(req,res)=>{
    res.set('Cache-Control','private, no-store');
    try {
      if(!allow('ip:'+req.ip,600)) return res.sendStatus(429);
      const token=/^Bearer (\S+)$/i.exec(req.get('authorization')||'')?.[1];
      const user=token && await verify(token);
      if(!user?.id || user.is_anonymous) return res.sendStatus(401);
      const actor=user.id;
      if(!allow(actor,90)) return res.sendStatus(429);
      const {club,action,move,id,index}=req.body||{};
      if(typeof club!=='string'||!uuid.test(club)) return res.sendStatus(400);
      const one=(table,fields,params)=>read(db.from(table).select(fields).match(params).maybeSingle());
      const member=await one('chess_club_members','role',{club_id:club,user_id:actor});
      if(!member) return res.sendStatus(403);
      const room=await one('chess_clubs','kind,slug,created_by',{id:club});
      const day=berlin(new Date()), s=season(day);
      if(room?.slug==='chessaz-deutsch' && room.kind==='community' && action==='state'){
        const teams=await overview(db,s,day);
        const prior=new Date(s+'T00:00:00Z');
        prior.setUTCMonth(prior.getUTCMonth()-1);
        const winners=teams.some(t=>t.winner)?teams:await overview(db,berlin(prior),day);
        const current=await one('kb_seasons','pieces',{season:s});
        return res.json({teams,total:current?.pieces.length,winners:winners.filter(t=>t.winner).map(t=>t.name)});
      }
      if(room?.kind!=='room'||['world-chat','chessaz-deutsch'].includes(room.slug)) return res.sendStatus(403);
      const game=await one('kb_seasons',action==='state'||action==='join'?'pieces,game':'season',{season:s});
      if(!game) return ['state','join'].includes(action)?res.json({available:false}):res.sendStatus(409);
      const admin=member.role==='admin'||room.created_by===actor;
      if(action==='join'){
        if(!admin) return res.sendStatus(403);
        await read(db.rpc('kb_join',{p_actor:actor,p_club:club}));
      }
      const filter={season:s,club};
      const entry=await one('kb_entries','club',filter);
      if(!entry) return action==='state'?res.json({admin}):res.sendStatus(403);
      if(action==='state'||action==='join'){
        const total=game.pieces.length;
        const placed=await read(db.from('kb_solves').select('day,piece,actor').match(filter).not('slot','is',null).order('slot'));
        const profiles=placed.length?await read(db.from('profiles').select('id,username').in('id',placed.map(p=>p.actor))):[];
        const player=await one('kb_players','club',{season:s,actor});
        return res.json({total,limit:DAILY,today:placed.filter(p=>p.day===day).length,
          mode:!player?'first':player.club===club?'home':'practice',
          board:placed.map(p=>({...p.piece,name:profiles.find(u=>u.id===p.actor)?.username||'—'})),
          ...(placed.length===total && {game:game.game})});
      }
      if(!['start','move'].includes(action)) return res.sendStatus(400);
      const {puzzle}=await one('kb_days','puzzle',{day});
      if(action==='start'){
        if(sessions.size>=5000){
          for(const [key,value] of sessions) if(value.exp<Date.now()) sessions.delete(key);
          if(sessions.size>=5000) return res.sendStatus(429);
        }
        const session={id:randomUUID(),club,day,index:1,exp:Date.now()+1800000};
        sessions.set(actor,session);
        return res.json({id:session.id,...advance(puzzle,1)});
      }
      const session=sessions.get(actor);
      if(!session||session.exp<Date.now()||session.id!==id||session.club!==club||session.day!==day||
         index!==session.index||typeof move!=='string'||!move) return res.sendStatus(409);
      const result=advance(puzzle,index,move);
      if(!result) return res.json({wrong:true});
      if(!result.done){
        session.index+=2;
        return res.json(result);
      }
      const outcome=await read(db.rpc('kb_award',{p_actor:actor,p_club:club,p_day:day,p_limit:DAILY}));
      return res.json({outcome});
    } catch { return res.sendStatus(503); }
  });
}
module.exports={install,advance,berlin,leaders,DAILY};
