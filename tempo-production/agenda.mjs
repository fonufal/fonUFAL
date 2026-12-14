// Agenda do fonUFAL. Identity and CSRF are checked by worker.mjs before these routes.
const calendar='gpeffufal@gmail.com', guest='fonufal@fale.ufal.br', zone='America/Maceio';
const kinds=['Pesquisa em andamento','Resultados','Discussão de texto','Metodologia','Outro'];
const err=(status,message)=>{throw Object.assign(new Error(message),{status})};
const field=(x,max,min=0)=>{if(typeof x!=='string')err(400,'Campo inválido.');let s=x.trim();if(s.length<min||s.length>max)err(400,'Revise o tamanho dos campos.');return s};
const iso=(day,t)=>{if(!/^20\d\d-\d\d-\d\d$/.test(day)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(t))err(400,'Data ou horário inválido.');let d=new Date(day+'T12:00:00Z');if(!Number.isFinite(+d)||d.toISOString().slice(0,10)!==day||d.getUTCDay()!==2)err(400,'Selecione uma terça-feira.');return new Date(day+'T'+t+':00-03:00').toISOString()};
export function meetingInput(b,now=Date.now()){
 const starts=iso(b.day,b.start),ends=iso(b.day,b.end),minutes=(Date.parse(ends)-Date.parse(starts))/60000;
 if(Date.parse(starts)<=now||!Number.isInteger(b.capacity)||b.capacity<15||b.capacity>240||b.capacity>minutes)err(400,'Horário ou duração disponível inválida.');
 return {day:b.day,starts,ends,capacity:b.capacity};
}
export function presentationInput(b){
 if(b.public!==true)err(400,'Confirme a publicação na agenda do grupo e no site.');
 const title=field(b.title,180,1),abstract=field(b.abstract,2400,1),kind=field(b.kind,60),material=field(b.material||'',500);
 if(!kinds.includes(kind)||![15,30,45,60].includes(b.duration))err(400,'Tipo ou duração inválida.');
 if(material){let u;try{u=new URL(material)}catch{err(400,'Link inválido.')}if(u.protocol!=='https:'||u.username||u.password)err(400,'Use um link HTTPS.');}
 return {title,abstract,kind,material,duration:b.duration};
}
const rows=async(q)=>(await q.all()).results;
const byId=async(db,id)=>db.prepare('SELECT * FROM agenda_meetings WHERE id=?').bind(id).first();
export async function agendaRoute(r,env,u,body,json){
 if(env.TEMPO_AGENDA_ENABLED!=='true')err(404,'Agenda indisponível.');
 const db=env.DB,p=new URL(r.url).pathname,m=r.method;
 if(p==='/api/agenda'&&m==='GET'){
  const meetings=await rows(db.prepare("SELECT id,day,starts_at,ends_at,capacity,state,revision,synced_revision,sync_state FROM agenda_meetings WHERE day>=date('now','-365 days') ORDER BY day LIMIT 400"));
  const talks=await rows(db.prepare("SELECT p.meeting_id,p.presenter,p.title,p.abstract,p.kind,p.duration,p.material,CASE WHEN p.email=? THEN 1 ELSE 0 END AS mine FROM agenda_presentations p JOIN agenda_meetings m ON m.id=p.meeting_id WHERE m.day>=date('now','-365 days') ORDER BY p.updated_at,p.title").bind(u.email));
  return json({meetings,talks,meet:env.TEMPO_MEET_URL&&/^https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}$/.test(env.TEMPO_MEET_URL)?env.TEMPO_MEET_URL:null});
 }
 if(p==='/api/agenda/meetings'&&m==='POST'){
  if(!u.admin)err(403,'Acesso restrito à coordenação.');
  const b=meetingInput(await body(r));
  const result=await db.prepare('INSERT INTO agenda_meetings(id,day,starts_at,ends_at,capacity) VALUES(?,?,?,?,?) ON CONFLICT(day) DO NOTHING RETURNING id').bind(crypto.randomUUID(),b.day,b.starts,b.ends,b.capacity).first();
  if(!result)err(409,'Já existe uma reunião nesta data.');return json({ok:true,id:result.id});
 }
 if(p==='/api/agenda/state'&&m==='PUT'){
  if(!u.admin)err(403,'Acesso restrito à coordenação.');
  const b=await body(r);if(!['open','closed','cancelled'].includes(b.state))err(400,'Situação inválida.');
  const x=await db.prepare("UPDATE agenda_meetings SET state=?,revision=revision+1,sync_state='pending' WHERE id=? AND starts_at>strftime('%Y-%m-%dT%H:%M:%fZ','now') AND state<>'cancelled' RETURNING id").bind(b.state,b.id).first();
  if(!x)err(409,'Reunião indisponível.');return json({ok:true});
 }
 if(p==='/api/agenda/presentation'&&m==='PUT'){
  const b=await body(r),id=field(b.id,80,1),meeting=await byId(db,id);
  if(!meeting||meeting.state!=='open'||Date.parse(meeting.starts_at)<=Date.now())err(409,'Reunião indisponível.');
  if(b.remove===true){await db.prepare("DELETE FROM agenda_presentations WHERE meeting_id=? AND email=? AND EXISTS(SELECT 1 FROM agenda_meetings WHERE id=? AND state='open' AND starts_at>strftime('%Y-%m-%dT%H:%M:%fZ','now'))").bind(id,u.email,id).run();return json({ok:true});}
  const t=presentationInput(b),name=field(u.name,160,2);
  try{await db.prepare("INSERT INTO agenda_presentations(meeting_id,email,presenter,title,abstract,kind,duration,material) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(meeting_id,email) DO UPDATE SET presenter=excluded.presenter,title=excluded.title,abstract=excluded.abstract,kind=excluded.kind,duration=excluded.duration,material=excluded.material,updated_at=CURRENT_TIMESTAMP").bind(id,u.email,name,t.title,t.abstract,t.kind,t.duration,t.material).run();}
  catch(e){if(String(e.message).includes('agenda_unavailable'))err(409,'A data não está mais disponível ou não há tempo suficiente.');throw e;}
  return json({ok:true});
 }
 err(404,'Recurso não encontrado.');
}
const safe=s=>String(s??'').replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
export function googleEvent(m,talks,meet){
 // This calendar is already public. Only explicitly public fields go to Google.
 const description=talks.map(t=>safe(t.presenter)+' — '+safe(t.title)+' ('+t.duration+' min)\n'+safe(t.kind)+'\n'+safe(t.abstract)+(t.material?'\n'+safe(t.material):'')).join('\n\n')||'Pauta a definir.';
 return {summary:'fonUFAL: '+(talks.length===1?talks[0].title:'Reunião do grupo'),description,
 start:{dateTime:m.starts_at,timeZone:zone},end:{dateTime:m.ends_at,timeZone:zone},
 attendees:[{email:guest}],location:meet,visibility:'public',guestsCanModify:false,guestsCanInviteOthers:false,guestsCanSeeOtherGuests:false,
 extendedProperties:{private:{tempoMeeting:m.id,tempoRevision:String(m.revision)}}};
}
const googleId=id=>'tempo'+id.replace(/-/g,'').toLowerCase();
async function token(env){
 const r=await fetch('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams({grant_type:'refresh_token',refresh_token:env.TEMPO_CALENDAR_REFRESH_TOKEN,client_id:env.TEMPO_CALENDAR_CLIENT_ID,client_secret:env.TEMPO_CALENDAR_CLIENT_SECRET}),signal:AbortSignal.timeout(10000)});
 if(!r.ok)throw Error('calendar_auth');const j=await r.json();if(!j.access_token)throw Error('calendar_auth');return j.access_token;
}
export async function syncAgenda(env){
 if(env.TEMPO_AGENDA_ENABLED!=='true'||env.TEMPO_CALENDAR_MODE!=='live')return;
 if(!env.TEMPO_CALENDAR_REFRESH_TOKEN||!env.TEMPO_CALENDAR_CLIENT_ID||!env.TEMPO_CALENDAR_CLIENT_SECRET||!/^https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}$/.test(env.TEMPO_MEET_URL||''))return;
 const db=env.DB,access=await token(env),base='https://www.googleapis.com/calendar/v3/calendars/'+encodeURIComponent(calendar)+'/events';
 const request=(url,method='GET',data,etag)=>fetch(url,{method,headers:{Authorization:'Bearer '+access,...(data?{'Content-Type':'application/json'}:{}),...(etag?{'If-Match':etag}:{})},body:data?JSON.stringify(data):undefined,signal:AbortSignal.timeout(15000)});
 const due=await rows(db.prepare("SELECT id FROM agenda_meetings WHERE revision>synced_revision AND sync_lease<? AND sync_state<>'conflict' ORDER BY day LIMIT 5").bind(Date.now()));
 for(const {id} of due){
  const lease=crypto.randomUUID();
  const m=await db.prepare("UPDATE agenda_meetings SET sync_lease=?,sync_token=? WHERE id=? AND revision>synced_revision AND sync_lease<? RETURNING *").bind(Date.now()+180000,lease,id,Date.now()).first();
  if(!m)continue;
  let state='pending',synced=false;
  try{
   const gid=googleId(id),url=base+'/'+gid,existing=await request(url);
   if(![200,404,410].includes(existing.status))throw Error('calendar_read');
   const old=existing.status===200?await existing.json():null;
   if(old&&old.extendedProperties?.private?.tempoMeeting!==id){state='conflict';continue;}
   if(m.state==='cancelled'){
    if(old&&old.status!=='cancelled'){const d=await request(url+'?sendUpdates=all','DELETE',undefined,old.etag);if(![204,404,410].includes(d.status))throw Error('calendar_delete');}
    synced=true;continue;
   }
   const talks=await rows(db.prepare('SELECT presenter,title,abstract,kind,duration,material FROM agenda_presentations WHERE meeting_id=? ORDER BY updated_at,title').bind(id));
   const payload=googleEvent(m,talks,env.TEMPO_MEET_URL);
   if(old){
    if(old.status==='cancelled'){state='conflict';continue;}
    if(old.extendedProperties?.private?.tempoRevision===String(m.revision)){synced=true;continue;}
    if((old.attendees||[]).some(a=>a.email===guest))delete payload.attendees;
    const check=await request(url+'?sendUpdates=all','PATCH',payload,old.etag);if(!check.ok)throw Error('calendar_patch');
   }else{
    // Do not overwrite or duplicate pre-existing calendar bookings.
    const q=new URLSearchParams({timeMin:m.starts_at,timeMax:m.ends_at,singleEvents:'true',showDeleted:'false',maxResults:'250'});
    const overlap=await request(base+'?'+q);if(!overlap.ok)throw Error('calendar_overlap');
    const list=await overlap.json();if(list.nextPageToken||(list.items||[]).some(e=>e.status!=='cancelled'&&e.transparency!=='transparent')){state='conflict';continue;}
    const create=await request(base+'?sendUpdates=all','POST',{...payload,id:gid});
    if(!create.ok)throw Error('calendar_create');
   }
   synced=true;
  }catch{/* keep queued; no token, response, or content in logs */}
  finally{await db.prepare("UPDATE agenda_meetings SET synced_revision=CASE WHEN ?=1 THEN MAX(synced_revision,?) ELSE synced_revision END,sync_state=CASE WHEN revision<>? THEN 'pending' ELSE ? END,google_id=CASE WHEN ?=1 THEN ? ELSE google_id END,sync_lease=0,sync_token='' WHERE id=? AND sync_token=?").bind(synced?1:0,m.revision,m.revision,synced?'synced':state,synced?1:0,googleId(id),id,lease).run();}
 }
}
