const express=require('express'),multer=require('multer'),http=require('http'),crypto=require('crypto');
const {check}=require('./answers');
const app=express(),server=http.createServer(app),io=require('socket.io')(server);
const rooms=new Map(), id=()=>crypto.randomBytes(8).toString('hex');
const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:20e6,files:1}});
app.use(express.static(__dirname+'/public'));

// Remove as etiquetas ID3, que carregam título, artista e capa
function strip(b){
  while(b.length>10&&b.toString('latin1',0,3)==='ID3')
    b=b.subarray(10+((b[6]<<21)|(b[7]<<14)|(b[8]<<7)|b[9])+((b[5]&16)?10:0));
  if(b.length>128&&b.toString('latin1',b.length-128,b.length-125)==='TAG')b=b.subarray(0,-128);
  return b;
}
const find=(code,token)=>{const r=rooms.get(code);return [r,r&&[...r.players.values()].find(p=>p.token===token)];};
app.post('/upload',upload.single('audio'),(req,res)=>{
  const [r,p]=find(req.body.code,req.body.token);
  const title=String(req.body.title||'').trim().slice(0,100), artist=String(req.body.artist||'').trim().slice(0,100);
  const fail=m=>res.status(400).json({error:m});
  if(!p)return fail('Entre na sala novamente.');
  if(!title||!artist||!req.file)return fail('Preencha música, autor e escolha o arquivo.');
  if(!/\.mp3$/i.test(req.file.originalname))return fail('Envie um arquivo MP3.');
  if(r.songs.size>=60)return fail('A sala já atingiu 60 músicas.');
  const s={id:id(),owner:p.id,title,artist,data:strip(req.file.buffer),used:false};
  r.songs.set(s.id,s); sync(r); res.json({ok:true});
});
app.use((err,req,res,next)=>res.status(400).json({error:'Arquivo inválido ou maior que 8 MB.'}));
app.get('/audio/:code/:key',(req,res)=>{
  const r=rooms.get(req.params.code);
  if(!r||r.key!==req.params.key||!r.song)return res.sendStatus(404);
  res.set({'Content-Type':'audio/mpeg','Cache-Control':'no-store'}).send(r.song.data);
});

function view(r,me){
  const reveal=r.phase==='reveal', host=r.host===me.id;
  return {code:r.code,me:me.id,admin:r.admin,phase:r.phase,cfg:r.cfg,round:r.round,host:r.host,
    now:Date.now(),startsAt:r.startsAt,endsAt:r.endsAt,
    players:[...r.players.values()].map(p=>({id:p.id,nick:p.nick,online:p.online,score:p.score,stats:p.stats,
      got:(host||reveal)?p.got:undefined,points:reveal?p.points:undefined,
      songs:[...r.songs.values()].filter(s=>s.owner===p.id&&!s.used).length})),
    mine:me.got,
    songs:[...r.songs.values()].filter(s=>s.owner===me.id).map(({id,title,artist,used})=>({id,title,artist,used})),
    audio:r.phase==='playing'?`/audio/${r.code}/${r.key}`:null,
    answer:reveal||(host&&r.phase==='playing')?{title:r.song.title,artist:r.song.artist}:null};
}
function sync(r){for(const p of r.players.values())if(p.online)io.to(p.sid).emit('state',view(r,p));}

function schedule(r){
  const ids=[...r.players.values()].filter(p=>p.online).map(p=>p.id), {mode,fixed,total,first}=r.cfg;
  if(mode==='fixed'){
    const order=[...new Set([ids.includes(first)?first:r.admin,...ids])];
    return [...Array(total)].map((_,i)=>order[Math.floor(i/fixed)%order.length]);
  }
  const out=[];let bag=[];
  while(out.length<total){
    if(!bag.length){bag=[...ids].sort(()=>crypto.randomInt(3)-1);
      if(bag.length>1&&bag[0]===out.at(-1))bag.push(bag.shift());}
    out.push(bag.shift());
  }
  return out;
}
function nextRound(r){
  clearTimeout(r.timer);
  if(r.round>=r.cfg.total){r.phase='end';return sync(r);}
  r.host=r.plan[r.round];r.round++;r.phase='choosing';r.song=null;
  for(const p of r.players.values()){p.got={};p.points=0;}
  sync(r);
}
function start(r){
  if(r.players.size<2||[...r.players.values()].filter(p=>p.online).length<2)return 'São necessários pelo menos 2 jogadores.';
  const plan=schedule(r),need={};
  plan.forEach(h=>need[h]=(need[h]||0)+1);
  const missing=Object.entries(need).map(([h,n])=>{
    const have=[...r.songs.values()].filter(s=>s.owner===h&&!s.used).length;
    return have<n&&`${r.players.get(h).nick} (faltam ${n-have})`;}).filter(Boolean);
  if(missing.length)return 'Faltam músicas: '+missing.join(', ');
  r.plan=plan;r.round=0;
  for(const p of r.players.values()){p.score=0;p.stats={title:0,artist:0,fast:0,songs:0};}
  nextRound(r);
}
function finish(r){r.phase='reveal';sync(r);r.timer=setTimeout(()=>nextRound(r),8000);}

io.on('connection',sock=>{
  let r,p;
  sock.on('join',({code,nick,token,create}={},ack)=>{
    if(typeof ack!=='function')return;
    nick=String(nick||'').trim().slice(0,20);
    if(!nick||typeof token!=='string'||token.length<16)return ack({error:'Escolha um apelido.'});
    if(create){
      do code=crypto.randomBytes(3).toString('hex').toUpperCase();while(rooms.has(code));
      rooms.set(code,{code,players:new Map(),songs:new Map(),phase:'lobby',round:0,cfg:{mode:'rotate',fixed:3,total:5}});
    }
    r=rooms.get(String(code).toUpperCase());
    if(!r)return ack({error:'Sala não encontrada.'});
    p=[...r.players.values()].find(x=>x.token===token);
    if(!p){
      if(r.players.size>=12)return ack({error:'Sala cheia.'});
      p={id:id(),token,score:0,points:0,got:{},stats:{title:0,artist:0,fast:0,songs:0}};r.players.set(p.id,p);
    }
    Object.assign(p,{nick,online:true,sid:sock.id});r.admin??=p.id;clearTimeout(r.expire);
    ack({code:r.code});sync(r);
  });
  sock.on('config',c=>{
    if(!p||r.admin!==p.id||r.phase!=='lobby'||!c)return;
    const n=(v,max)=>Math.min(max,Math.max(1,parseInt(v)||1));
    r.cfg={mode:c.mode==='fixed'?'fixed':'rotate',fixed:n(c.fixed,20),total:n(c.total,30),first:c.first};sync(r);
  });
  sock.on('start',ack=>{if(p&&r.admin===p.id&&r.phase==='lobby'){const e=start(r);if(e)ack?.(e);}});
  sock.on('pick',sid=>{
    const s=r?.songs.get(sid);
    if(!s||r.phase!=='choosing'||r.host!==p.id||s.owner!==p.id||s.used)return;
    s.used=true;Object.assign(r,{song:s,key:id(),phase:'playing',startsAt:Date.now()+3000});
    r.endsAt=r.startsAt+25000;r.timer=setTimeout(()=>finish(r),28000);sync(r);
  });
  sock.on('skip',()=>{ // admin passa a vez para quem está conectado e tem música
    if(!p||r.admin!==p.id||r.phase!=='choosing')return;
    const c=[...r.players.values()].filter(x=>x.online&&x.id!==r.host&&[...r.songs.values()].some(s=>s.owner===x.id&&!s.used));
    if(c.length){r.host=c[crypto.randomInt(c.length)].id;sync(r);}
  });
  sock.on('guess',({field,text}={},ack)=>{
    const t=Date.now();
    if(!p||r.phase!=='playing'||r.host===p.id||t<r.startsAt||t>r.endsAt||!['title','artist'].includes(field)||p.got[field])return;
    const res=check(String(text).slice(0,120),r.song[field],field==='artist');
    ack?.(res);
    if(res!=='yes')return;
    const fast=t-r.startsAt<5000, pts=fast?75:50;
    if(!p.got.title&&!p.got.artist)p.stats.songs++;
    p.got[field]=fast?'fast':'yes';p.score+=pts;p.points+=pts;p.stats[field]++;if(fast)p.stats.fast++;
    sync(r);
  });
  sock.on('again',()=>{
    if(!p||r.admin!==p.id||r.phase!=='end')return;
    r.phase='lobby';r.songs.forEach(s=>s.used=false);r.players.forEach(x=>{x.score=0;x.got={};});sync(r);
  });
  sock.on('disconnect',()=>{
    if(!p||p.sid!==sock.id)return;
    p.online=false;
    const on=[...r.players.values()].filter(x=>x.online);
    if(r.admin===p.id&&on[0])r.admin=on[0].id;
    if(!on.length)r.expire=setTimeout(()=>{clearTimeout(r.timer);rooms.delete(r.code);},600000);
    sync(r);
  });
});
server.listen(process.env.PORT||3000,()=>console.log('Aurora Quest em http://localhost:'+(process.env.PORT||3000)));
