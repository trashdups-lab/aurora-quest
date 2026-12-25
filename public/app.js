const io_=io(), $=q=>document.querySelector(q), app=$('#app');
const token=sessionStorage.token||=Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
const audio=new Audio();
let s,offset=0,screen='',playing='';
const esc=t=>String(t).replace(/[&<>"']/g,c=>`&#${c.charCodeAt(0)};`);
const say=(t,c='')=>{const m=$('#msg');m.className='';void m.offsetWidth;m.className=c;m.textContent=t;};
const now=()=>Date.now()+offset, name_=id=>esc(s.players.find(p=>p.id===id)?.nick??'?');

function home(){
  app.innerHTML=`<section><input id="nick" maxlength="20" placeholder="Seu apelido" value="${esc(sessionStorage.nick||'')}">
  <button id="create">Criar sala</button><input id="code" maxlength="6" placeholder="Código da sala" value="${esc(new URLSearchParams(location.search).get('sala')||'')}">
  <button id="enter">Entrar na sala</button></section><section>Envie músicas em MP3. O Host escolhe uma, e os outros têm 25 segundos para acertar o nome e o autor. Acerto em menos de 5 segundos vale bônus.</section>`;
  $('#create').onclick=()=>join(true);$('#enter').onclick=()=>join(false);
}
function join(create){
  audio.src='data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';audio.play().catch(()=>{}); // libera o som no celular
  const nick=$('#nick')?.value||sessionStorage.nick, code=$('#code')?.value||sessionStorage.code;
  io_.emit('join',{create,nick,code,token},r=>{
    if(r.error){say(r.error);delete sessionStorage.code;return home();}
    sessionStorage.nick=nick;sessionStorage.code=r.code;
  });
}
io_.on('connect',()=>{say('');sessionStorage.code?join(false):home();});
io_.on('disconnect',()=>say('Conexão perdida. Reconectando…'));

const list=()=>[...s.players].sort((a,b)=>b.score-a.score).map((p,i)=>{
  const g=p.got||{};
  return `<li><span>${i+1}. ${esc(p.nick)}${p.id===s.admin?' 👑':''} ${p.online?'🟢':'⚪'}</span><span>${g.title?'🎵':''}${g.artist?'🎤':''} ${s.phase==='lobby'?p.songs+' músicas':p.score+(p.points?` (+${p.points})`:'')}</span></li>`;}).join('');

io_.on('state',state=>{
  s=state;offset=s.now-Date.now();
  const host=s.host===s.me, admin=s.admin===s.me;
  $('#add').hidden=false;
  $('#mine').innerHTML=s.songs.map(x=>`<li>${esc(x.title)}, de ${esc(x.artist)}<span>${x.used?'usada':''}</span></li>`).join('');
  const key=[s.phase,s.round,s.host,admin,s.phase==='lobby'?JSON.stringify(s.cfg)+s.players.length:'',s.phase==='choosing'?s.songs.length:''].join();
  if(key!==screen){screen=key;draw(host,admin);}
  $('#rank').innerHTML=list();
  if(s.mine)for(const f of ['title','artist'])if(s.mine[f]){const i=$('#'+f);if(i){i.className='yes';i.readOnly=true;}}
  if(s.audio&&s.audio!==playing){playing=s.audio;play();}
  if(s.phase!=='playing')audio.pause();
});

function draw(host,admin){
  say('');let h='';
  if(s.phase==='lobby'){
    const c=s.cfg,d=admin?'':'disabled';
    h=`<h2>Sala ${s.code}</h2><button id="copy">Copiar convite</button>
    <label>Sistema de Host<select id="mode" ${d}><option value="rotate">Host rotativo: um novo a cada rodada</option><option value="fixed">Host fixo: o mesmo por várias rodadas</option></select></label>
    <div ${c.mode==='fixed'?'':'hidden'}><label>Primeiro Host<select id="first" ${d}>${s.players.map(p=>`<option value="${p.id}">${esc(p.nick)}</option>`).join('')}</select></label>
    <label>Rodadas seguidas por Host (1 a 20)<input id="fixed" type="number" min="1" max="20" value="${c.fixed}" ${d}></label></div>
    <label>Total de rodadas (1 a 30)<input id="total" type="number" min="1" max="30" value="${c.total}" ${d}></label>
    ${admin?'<button id="start">Iniciar partida</button>':'<p>Aguardando o administrador iniciar.</p>'}`;
  }else if(s.phase==='choosing'){
    h=`<h2>Rodada ${s.round} de ${s.cfg.total}</h2>`+(host?`<p>Escolha a música. Se faltar, envie uma abaixo.</p>${s.songs.filter(x=>!x.used).map(x=>`<button data-id="${x.id}">${esc(x.title)}, de ${esc(x.artist)}</button>`).join('')}`:`<p>${name_(s.host)} está escolhendo a música.</p>`)+(admin?'<button id="skip">Passar a vez do Host</button>':'');
  }else if(s.phase==='playing'){
    h=`<h2>Rodada ${s.round}, Host: ${name_(s.host)}</h2><div class="time" id="time"></div><progress id="bar" max="25"></progress><div class="waves" id="waves">${'<b></b>'.repeat(14)}</div><button id="sound" hidden>Tocar som</button>`+
    (host?`<p>Tocando: <b>${esc(s.answer.title)}</b>, de ${esc(s.answer.artist)}</p>`:`<input id="title" placeholder="Nome da música" autocomplete="off"><input id="artist" placeholder="Autor" autocomplete="off">`);
  }else if(s.phase==='reveal'){
    h=`<h2>Era ${esc(s.answer.title)}</h2><p>de ${esc(s.answer.artist)}</p><p>Próxima rodada em instantes.</p>`;
  }else{
    const r=[...s.players].sort((a,b)=>b.score-a.score);
    h=`<div class="win">🏆 ${esc(r[0].nick)} venceu!</div>${r.slice(0,3).map((p,i)=>`<p>${'🥇🥈🥉'.match(/./gu)[i]} ${esc(p.nick)}: ${p.score}</p>`).join('')}
    <ul>${r.map(p=>`<li>${esc(p.nick)}<span>${p.stats.songs} músicas, ${p.stats.title} títulos, ${p.stats.artist} autores, ${p.stats.fast} rápidas</span></li>`).join('')}</ul>${admin?'<button id="again">Jogar novamente</button>':''}`;
  }
  app.innerHTML=`<section>${h}</section><section><h3>${s.players.length} jogadores</h3><ul id="rank"></ul></section>`;
  const on=(q,f)=>{const e=$(q);if(e)e.onclick=f;};
  on('#copy',()=>navigator.clipboard?.writeText(location.origin+'/?sala='+s.code).then(()=>say('Convite copiado'),()=>say('Código: '+s.code))||say('Código: '+s.code));
  on('#start',()=>io_.emit('start',say));on('#skip',()=>io_.emit('skip'));on('#again',()=>io_.emit('again'));on('#sound',play);
  app.querySelectorAll('[data-id]').forEach(b=>b.onclick=()=>io_.emit('pick',b.dataset.id));
  if(s.phase==='lobby'){
    $('#mode').value=s.cfg.mode;if(s.cfg.first)$('#first').value=s.cfg.first;
    ['mode','first','fixed','total'].forEach(k=>$('#'+k).onchange=()=>io_.emit('config',Object.fromEntries(['mode','first','fixed','total'].map(x=>[x,$('#'+x).value]))));
  }
  for(const f of ['title','artist']){const i=$('#'+f);if(!i)continue;
    i.oninput=()=>io_.emit('guess',{field:f,text:i.value},res=>{
      i.className=res==='no'?'':res;
      if(res==='near')say('Quase!');else if(res==='yes')now()-s.startsAt<5000?say('FOI DUPS!','dups'):say('Acertou!');else say('');
    });
    i.onkeydown=e=>{if(e.key==='Enter')$(f==='title'?'#artist':'#title').focus();};
  }
  $('#title')?.focus();
}
function play(){
  const url=playing;audio.src=url;
  setTimeout(()=>{if(s.audio!==url)return;
    audio.currentTime=Math.max(0,(now()-s.startsAt)/1000);
    audio.play().then(()=>{if($('#sound'))$('#sound').hidden=true;},()=>{if($('#sound'))$('#sound').hidden=false;});
  },Math.max(0,s.startsAt-now()));
}
document.addEventListener('keydown',e=>{ // começar a digitar já preenche o campo
  if(e.key.length===1&&!/INPUT|SELECT/.test(document.activeElement.tagName))($('#title:not([readonly])')||$('#artist'))?.focus();
});
setInterval(()=>{
  if(s?.phase!=='playing'||!$('#time'))return;
  const wait=(s.startsAt-now())/1000,left=Math.max(0,(s.endsAt-now())/1000);
  $('#time').textContent=wait>0?'Prepare-se: '+Math.ceil(wait):Math.ceil(left);
  $('#bar').value=wait>0?0:25-left;
  $('#waves').classList.toggle('on',wait<=0&&left>0);
  if(!left){audio.pause();app.querySelectorAll('#title,#artist').forEach(i=>i.readOnly=true);}
},100);
$('#song').onsubmit=async e=>{
  e.preventDefault();const form=e.target,b=form.querySelector('button'),d=new FormData();
  d.append('code',s.code);d.append('token',token);for(const [k,v] of new FormData(form))d.append(k,v);
  b.disabled=true;say('Enviando…');
  try{const r=await (await fetch('/upload',{method:'POST',body:d})).json();say(r.error||'Música enviada');if(r.ok)form.reset();}
  catch{say('Não foi possível enviar. Tente de novo.');}
  b.disabled=false;
};
