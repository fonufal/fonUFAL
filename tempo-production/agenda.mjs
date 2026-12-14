import {reconcileCalendar,syncActivities,sameEvent} from "./calendar-sync-v2.mjs";
import {can,log} from "./permissions.mjs";
// Agenda do fonUFAL. Identity and CSRF are checked by worker.mjs before these routes.
const calendar='gpeffufal@gmail.com', guest='fonufal@googlegroups.com', zone='America/Maceio';
const kinds=['Pesquisa em andamento','Resultados','Discussão de texto','Metodologia','Treinamento','Palestra','Ensaio de defesa','Outro'];
const err=(status,message)=>{throw Object.assign(new Error(message),{status})};
const field=(x,max,min=0)=>{if(typeof x!=='string')err(400,'Campo inválido.');let s=x.trim();if(s.length<min||s.length>max)err(400,'Revise o tamanho dos campos.');return s};
const iso=(day,t)=>{if(!/^20\d\d-\d\d-\d\d$/.test(day)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(t))err(400,'Data ou horário inválido.');let d=new Date(day+'T12:00:00Z');if(!Number.isFinite(+d)||d.toISOString().slice(0,10)!==day||d.getUTCDay()!==2)err(400,'Selecione uma terça-feira.');return new Date(day+'T'+t+':00-03:00').toISOString()};
export function meetingInput(b,now=Date.now()){
 const starts=iso(b.day,b.start),ends=iso(b.day,b.end),minutes=(Date.parse(ends)-Date.parse(starts))/60000;
 if(Date.parse(starts)<=now||!Number.isInteger(b.capacity)||b.capacity<15||b.capacity>240||b.capacity>minutes)err(400,'Horário ou duração disponível inválida.');
 return {day:b.day,starts,ends,capacity:b.capacity};
}
export function presentationInput(b,modern=false){
 const visibility=modern&&b.visibility==='internal'?'internal':'public';if(visibility==='public'&&b.public!==true)err(400,'Confirme a publicação na agenda do grupo e no site.');
 const title=field(b.title,180,1),abstract=field(b.abstract,2400,1),kind=field(b.kind,60),material=field(b.material||'',500);
 if(!kinds.includes(kind)||![15,30,45,60].includes(b.duration))err(400,'Tipo ou duração inválida.');
 if(material){let u;try{u=new URL(material)}catch{err(400,'Link inválido.')}if(u.protocol!=='https:'||u.username||u.password)err(400,'Use um link HTTPS.');}
 return {title,abstract,kind,material,duration:b.duration,visibility,coauthors:modern?field(b.coauthors||'',400):'',reference:modern?field(b.reference||'',500):'',affiliation:modern?field(b.affiliation||'',300):'',public_material:visibility==='public'&&b.publicMaterial===true?1:0};
}
export function seriesInput(b,now=Date.now()){
 const start=new Date(String(b.from)+'T12:00:00Z'),end=new Date(String(b.to)+'T12:00:00Z');
 if(!Number.isFinite(+start)||!Number.isFinite(+end)||start.toISOString().slice(0,10)!==b.from||end.toISOString().slice(0,10)!==b.to||end<start||end-start>366*86400000)err(400,'Período inválido.');
 const excluded=new Set(Array.isArray(b.excluded)?b.excluded:[]);
 const list=[];for(let d=new Date(start);d<=end;d.setUTCDate(d.getUTCDate()+1)){const day=d.toISOString().slice(0,10);if(d.getUTCDay()===2&&!excluded.has(day))list.push(meetingInput({...b,day},now));}
 if(!list.length)err(400,'Nenhuma terça-feira disponível.');return list;
}
const rows=async(q)=>(await q.all()).results;
const byId=async(db,id)=>db.prepare('SELECT * FROM agenda_meetings WHERE id=?').bind(id).first();
export async function agendaRoute(r,env,u,body,json){
 if(env.TEMPO_AGENDA_ENABLED!=='true')err(404,'Agenda indisponível.');
 const db=env.DB,url=new URL(r.url),p=url.pathname,m=r.method,modern=env.CALENDAR_V2_ENABLED==='true',manage=modern?await can(db,u,'meetings'):u.admin;
 if(p==='/api/agenda'&&m==='GET'){
  if(modern){
   const year=url.searchParams.get('year');if(year&&!/^20\d{2}$/.test(year))err(400,'Ano inválido.');
   const condition=year?"substr(day,1,4)=?":"day>=date('now','-90 days')";
   const q=db.prepare("SELECT id,day,starts_at,ends_at,capacity,state,revision,synced_revision,sync_state,publish,last_sync_at,last_sync_error FROM agenda_meetings WHERE "+condition+" ORDER BY day LIMIT 400");
   const meetings=await rows(year?q.bind(year):q);
   const sql="SELECT p.meeting_id,p.presenter,p.title,p.abstract,p.kind,p.duration,p.material,p.visibility,p.outcome,p.coauthors,p.reference,p.affiliation,p.public_material,CASE WHEN p.email=? THEN 1 ELSE 0 END AS mine,CASE WHEN ?=1 THEN p.email ELSE NULL END AS owner FROM agenda_presentations p JOIN agenda_meetings m ON m.id=p.meeting_id WHERE "+condition+" ORDER BY p.updated_at,p.title";
   const t=db.prepare(sql);const talks=await rows(year?t.bind(u.email,+manage,year):t.bind(u.email,+manage));
   const years=await rows(db.prepare("SELECT DISTINCT substr(day,1,4) year FROM agenda_meetings ORDER BY year DESC"));
   const own=await rows(db.prepare("SELECT meeting_id,response FROM agenda_rsvp WHERE email=?").bind(u.email));
   const totals=manage?await rows(db.prepare("SELECT meeting_id,response,COUNT(*) n FROM agenda_rsvp GROUP BY meeting_id,response")):[];
   const external=year?[]:await rows(db.prepare("SELECT google_id,title,description,starts_at,ends_at,url FROM calendar_external_events WHERE ends_at>strftime('%Y-%m-%dT%H:%M:%fZ','now') ORDER BY starts_at LIMIT 250"));
   return json({meetings:meetings.map(m=>({...m,booking:talks.some(t=>t.meeting_id===m.id&&t.outcome==='scheduled')?'booked':m.state==='open'?'available':m.state})),talks,years:years.map(x=>x.year),rsvp:own,rsvpTotals:totals,external,manage,meet:env.TEMPO_MEET_URL&&/^https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}$/.test(env.TEMPO_MEET_URL)?env.TEMPO_MEET_URL:null});
  }
  const meetings=await rows(db.prepare("SELECT id,day,starts_at,ends_at,capacity,state,revision,synced_revision,sync_state FROM agenda_meetings WHERE day>=date('now','-365 days') ORDER BY day LIMIT 400"));
  const talks=await rows(db.prepare("SELECT p.meeting_id,p.presenter,p.title,p.abstract,p.kind,p.duration,p.material,CASE WHEN p.email=? THEN 1 ELSE 0 END AS mine FROM agenda_presentations p JOIN agenda_meetings m ON m.id=p.meeting_id WHERE m.day>=date('now','-365 days') ORDER BY p.updated_at,p.title").bind(u.email));
  return json({meetings,talks,meet:env.TEMPO_MEET_URL&&/^https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}$/.test(env.TEMPO_MEET_URL)?env.TEMPO_MEET_URL:null});
 }
 if(p==='/api/agenda/meetings'&&m==='POST'){
  if(!manage)err(403,'Acesso restrito à coordenação.');
  const raw=await body(r),b=meetingInput(raw);
  const result=await db.prepare('INSERT INTO agenda_meetings(id,day,starts_at,ends_at,capacity) VALUES(?,?,?,?,?) ON CONFLICT(day) DO NOTHING RETURNING id').bind(crypto.randomUUID(),b.day,b.starts,b.ends,b.capacity).first();
  if(!result)err(409,'Já existe uma reunião nesta data.');if(modern){await db.prepare('UPDATE agenda_meetings SET publish=? WHERE id=?').bind(raw.publish===true?1:0,result.id).run();await log(db,u,'meeting_create',result.id)}return json({ok:true,id:result.id});
 }
 if(modern&&p==='/api/agenda/series'&&m==='POST'){
  if(!manage)err(403,'Acesso restrito à coordenação.');
  const b=await body(r),list=seriesInput(b),existing=await rows(db.prepare("SELECT day FROM agenda_meetings WHERE day BETWEEN ? AND ?").bind(b.from,b.to)),used=new Set(existing.map(x=>x.day));
  if(b.preview===true)return json({dates:list.map(x=>({...x,exists:used.has(x.day)}))});
  const statements=list.filter(x=>!used.has(x.day)).map(x=>db.prepare("INSERT INTO agenda_meetings(id,day,starts_at,ends_at,capacity,publish) VALUES(?,?,?,?,?,?) ON CONFLICT(day) DO NOTHING").bind(crypto.randomUUID(),x.day,x.starts,x.ends,x.capacity,b.publish===true?1:0));
  if(statements.length)await db.batch(statements);await log(db,u,'meeting_series',b.from+'-'+b.to);return json({ok:true,requested:statements.length,skipped:list.length-statements.length});
 }
 if(modern&&p==='/api/agenda/edit'&&m==='PUT'){
  if(!manage)err(403,'Acesso restrito à coordenação.');const b=await body(r),x=meetingInput(b);
  const changed=await db.prepare("UPDATE agenda_meetings SET day=?,starts_at=?,ends_at=?,capacity=?,publish=?,revision=revision+1,sync_state='pending' WHERE id=? AND starts_at>strftime('%Y-%m-%dT%H:%M:%fZ','now') AND state<>'cancelled' AND capacity>=0 AND ? >= (SELECT COALESCE(SUM(duration),0) FROM agenda_presentations WHERE meeting_id=? AND outcome='scheduled') AND NOT EXISTS(SELECT 1 FROM agenda_meetings WHERE day=? AND id<>?) RETURNING id").bind(x.day,x.starts,x.ends,x.capacity,b.publish===true?1:0,b.id,x.capacity,b.id,x.day,b.id).first();
  if(!changed)err(409,'Data ocupada ou capacidade insuficiente.');await log(db,u,'meeting_edit',b.id);return json({ok:true});
 }
 if(modern&&p==='/api/agenda/outcome'&&m==='PUT'){
  if(!manage)err(403,'Acesso restrito à coordenação.');const b=await body(r);if(!['completed','postponed','cancelled'].includes(b.outcome))err(400,'Resultado inválido.');
  const x=await db.prepare("UPDATE agenda_presentations SET outcome=? WHERE meeting_id=? AND email=? AND EXISTS(SELECT 1 FROM agenda_meetings WHERE id=? AND starts_at<=strftime('%Y-%m-%dT%H:%M:%fZ','now')) RETURNING email").bind(b.outcome,b.id,b.owner,b.id).first();if(!x)err(409,'Apresentação indisponível.');await log(db,u,'presentation_outcome',b.id+':'+b.owner);return json({ok:true});
 }
 if(modern&&p==='/api/agenda/move'&&m==='PUT'){
  const b=await body(r),from=field(b.from,80,1),to=field(b.to,80,1);if(from===to)err(400,'Selecione outra data.');
  const x=await byId(db,from);if(!x||x.state==='cancelled'||Date.parse(x.starts_at)<=Date.now())err(409,'Data indisponível.');
  try{await db.prepare("INSERT INTO agenda_moves(id,email,old_meeting,new_meeting) VALUES(?,?,?,?)").bind(crypto.randomUUID(),u.email,from,to).run()}catch(e){if(String(e.message).includes('agenda_booked'))err(409,'Esta data já foi reservada. Sua apresentação permanece na data original.');if(String(e.message).includes('agenda_unavailable'))err(409,'Não foi possível reagendar. Sua apresentação permanece na data original.');throw e;}await log(db,u,'presentation_move',from+':'+to);return json({ok:true});
 }
 if(modern&&p==='/api/agenda/retry'&&m==='PUT'){
  if(!manage)err(403,'Acesso restrito à coordenação.');const b=await body(r);await db.prepare("UPDATE agenda_meetings SET sync_state='pending',revision=revision+1,last_sync_error='' WHERE id=? AND sync_lease<?").bind(b.id,Date.now()).run();await log(db,u,'calendar_retry',b.id);return json({ok:true});
 }
 if(p==='/api/agenda/state'&&m==='PUT'){
  if(!u.admin)err(403,'Acesso restrito à coordenação.');
  const b=await body(r);if(!['open','closed','cancelled'].includes(b.state))err(400,'Situação inválida.');
  const x=await db.prepare("UPDATE agenda_meetings SET state=?,revision=revision+1,sync_state='pending' WHERE id=? AND starts_at>strftime('%Y-%m-%dT%H:%M:%fZ','now') AND (state<>'cancelled' OR ?=1) RETURNING id").bind(b.state,b.id,modern?1:0).first();
  if(!x)err(409,'Reunião indisponível.');if(modern)await log(db,u,'meeting_state',b.id);return json({ok:true});
 }
 if(p==='/api/agenda/presentation'&&m==='PUT'){
  const b=await body(r),id=field(b.id,80,1),meeting=await byId(db,id);
  if(!meeting||meeting.state==='cancelled'||Date.parse(meeting.starts_at)<=Date.now())err(409,'Reunião indisponível.');
  if(modern&&b.remove===true){const x=await db.prepare("UPDATE agenda_presentations SET outcome='cancelled',updated_at=CURRENT_TIMESTAMP WHERE meeting_id=? AND email=? AND outcome='scheduled' AND EXISTS(SELECT 1 FROM agenda_meetings WHERE id=? AND state<>'cancelled' AND starts_at>strftime('%Y-%m-%dT%H:%M:%fZ','now')) RETURNING email").bind(id,u.email,id).first();if(!x)err(404,'Apresentação não encontrada.');await log(db,u,'presentation_cancel',id);return json({ok:true});}
  if(meeting.state!=='open')err(409,'Inscrições encerradas.');
  if(b.remove===true){await db.prepare("DELETE FROM agenda_presentations WHERE meeting_id=? AND email=? AND EXISTS(SELECT 1 FROM agenda_meetings WHERE id=? AND state='open' AND starts_at>strftime('%Y-%m-%dT%H:%M:%fZ','now'))").bind(id,u.email,id).run();return json({ok:true});}
  const t=presentationInput(b,modern),name=field(u.name,160,2);
  try{if(modern){await db.prepare("INSERT INTO agenda_presentations(meeting_id,email,presenter,title,abstract,kind,duration,material,visibility,coauthors,reference,affiliation,public_material,consent_at,consent_version) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,CASE WHEN ?='public' THEN CURRENT_TIMESTAMP ELSE NULL END,CASE WHEN ?='public' THEN 'publication-v1' ELSE NULL END) ON CONFLICT(meeting_id,email) DO UPDATE SET presenter=excluded.presenter,title=excluded.title,abstract=excluded.abstract,kind=excluded.kind,duration=excluded.duration,material=excluded.material,visibility=excluded.visibility,coauthors=excluded.coauthors,reference=excluded.reference,affiliation=excluded.affiliation,public_material=excluded.public_material,consent_at=excluded.consent_at,consent_version=excluded.consent_version,outcome='scheduled',updated_at=CURRENT_TIMESTAMP").bind(id,u.email,name,t.title,t.abstract,t.kind,t.duration,t.material,t.visibility,t.coauthors,t.reference,t.affiliation,t.public_material,t.visibility,t.visibility).run();await log(db,u,'presentation_save',id)}else await db.prepare("INSERT INTO agenda_presentations(meeting_id,email,presenter,title,abstract,kind,duration,material) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(meeting_id,email) DO UPDATE SET presenter=excluded.presenter,title=excluded.title,abstract=excluded.abstract,kind=excluded.kind,duration=excluded.duration,material=excluded.material,updated_at=CURRENT_TIMESTAMP").bind(id,u.email,name,t.title,t.abstract,t.kind,t.duration,t.material).run();}
  catch(e){if(String(e.message).includes('agenda_booked'))err(409,'Esta data já foi reservada por outro integrante. Selecione outra terça-feira.');if(String(e.message).includes('agenda_unavailable'))err(409,'A data não está mais disponível ou não há tempo suficiente.');throw e;}
  return json({ok:true});
 }
 err(404,'Recurso não encontrado.');
}
const safe=s=>String(s??'').replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
export function googleEvent(m,talks,meet){
 // This calendar is already public. Only explicitly public fields go to Google.
 const description=talks.map(t=>safe(t.presenter)+' — '+safe(t.title)+' ('+t.duration+' min)\n'+safe(t.kind)+'\n'+safe(t.abstract)+(t.coauthors?'\n'+safe(t.coauthors):'')+(t.reference?'\n'+safe(t.reference):'')+(t.affiliation?'\n'+safe(t.affiliation):'')+(t.material?'\n'+safe(t.material):'')).join('\n\n')||'Pauta a definir.';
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
export function calendarTarget(env){
 if(env.TEMPO_AGENDA_ENABLED!=='true')return null;
 const mode=env.TEMPO_CALENDAR_MODE;
 if(mode==='test'){
  const id=String(env.TEMPO_TEST_CALENDAR_ID||'').trim();
  if(env.CALENDAR_V2_ENABLED!=='true'||env.TEMPO_ENROLLMENT_OPEN!=='false'||! /^[a-z0-9_.+-]+@group\.calendar\.google\.com$/i.test(id))return null;
  return {id,test:true};
 }
 if(mode!=='live'||env.CALENDAR_V2_ENABLED==='true'&&env.CALENDAR_SYNC_APPROVED!=='true')return null;
 return {id:calendar,test:false};
}
export function calendarTestRequest(target,url,method='GET',data){
 const base='https://www.googleapis.com/calendar/v3/calendars/'+encodeURIComponent(target.id)+'/events',u=new URL(url);
 if(u.origin!=='https://www.googleapis.com'||!(u.pathname===new URL(base).pathname||u.pathname.startsWith(new URL(base).pathname+'/')))throw Error('calendar_target');
 if(!target.test)return {url, data};
 if(method!=='GET')u.searchParams.set('sendUpdates','none');
 return {url:u.href,data:data?{...data,summary:'[Homologação] '+String(data.summary||'').replace(/^\[Homologação\]\s*/,'').replace(/^fonUFAL:\s*/,''),visibility:'private',attendees:[],location:''}:data};
}
export async function syncAgenda(env){
 const target=calendarTarget(env);if(!target)return;
 if(!env.TEMPO_CALENDAR_REFRESH_TOKEN||!env.TEMPO_CALENDAR_CLIENT_ID||!env.TEMPO_CALENDAR_CLIENT_SECRET||!/^https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}$/.test(env.TEMPO_MEET_URL||''))return;
 const db=env.DB,access=await token(env),base='https://www.googleapis.com/calendar/v3/calendars/'+encodeURIComponent(target.id)+'/events';
 const request=(url,method='GET',data,etag)=>{const out=calendarTestRequest(target,url,method,data);return fetch(out.url,{method,headers:{Authorization:'Bearer '+access,...(out.data?{'Content-Type':'application/json'}:{}),...(etag?{'If-Match':etag}:{})},body:out.data?JSON.stringify(out.data):undefined,signal:AbortSignal.timeout(15000)});};
 if(env.CALENDAR_V2_ENABLED==='true')await reconcileCalendar(env,request,base);
 const due=await rows(db.prepare("SELECT id FROM agenda_meetings WHERE revision>synced_revision AND sync_lease<? AND sync_state<>'conflict' ORDER BY day LIMIT 5").bind(Date.now()));
 for(const {id} of due){
  const lease=crypto.randomUUID();
  const m=await db.prepare("UPDATE agenda_meetings SET sync_lease=?,sync_token=? WHERE id=? AND revision>synced_revision AND sync_lease<? RETURNING *").bind(Date.now()+180000,lease,id,Date.now()).first();
  if(!m)continue;
  let state='pending',synced=false,remoteEtag=m.remote_etag||null;
  try{
   const gid=m.google_id||googleId(id),url=base+'/'+encodeURIComponent(gid),existing=await request(url);
   if(![200,404,410].includes(existing.status))throw Error('calendar_read');
   const old=existing.status===200?await existing.json():null;
   if(old&&old.extendedProperties?.private?.tempoMeeting!==id){state='conflict';continue;}
   if(m.state==='cancelled'){
    if(old&&old.status!=='cancelled'){const d=await request(url+'?sendUpdates=all','DELETE',undefined,old.etag);if(![204,404,410].includes(d.status))throw Error('calendar_delete');}
    synced=true;continue;
   }
   const talks=await rows(db.prepare('SELECT presenter,title,abstract,kind,duration,material FROM agenda_presentations WHERE meeting_id=? ORDER BY updated_at,title').bind(id));
   const payload=googleEvent(m,talks,env.TEMPO_MEET_URL);
   if(env.CALENDAR_V2_ENABLED==='true'){
    const publicTalks=await rows(db.prepare("SELECT presenter,title,abstract,kind,duration,CASE WHEN public_material=1 THEN material ELSE '' END material,coauthors,reference,affiliation FROM agenda_presentations WHERE meeting_id=? AND visibility='public' AND consent_at IS NOT NULL AND outcome IN('scheduled','completed') ORDER BY updated_at,title").bind(id));
    Object.assign(payload,googleEvent(m,publicTalks,env.TEMPO_MEET_URL));
    if(!m.publish&&!publicTalks.length){payload.summary='Reunião do grupo';payload.description='';payload.visibility='private';}
    if(payload.visibility==='public'&&env.CALENDAR_PUBLIC_MEET!=='true')payload.location='';
   }
   if(target.test)Object.assign(payload,calendarTestRequest(target,url,'PATCH',payload).data);
   if(old){
    if(old.status==='cancelled'){state='conflict';continue;}
    if(env.CALENDAR_V2_ENABLED==='true'&&m.remote_etag&&old.etag!==m.remote_etag&&!sameEvent(old,payload)){state='conflict';continue;}
    if(old.extendedProperties?.private?.tempoRevision===String(m.revision)&&(env.CALENDAR_V2_ENABLED!=='true'||sameEvent(old,payload))){synced=true;remoteEtag=old.etag||null;continue;}
    if((old.attendees||[]).some(a=>a.email===guest))delete payload.attendees;
    const check=await request(url+'?sendUpdates='+(env.CALENDAR_V2_ENABLED==='true'&&sameEvent(old,payload)?'none':'all'),'PATCH',payload,old.etag);if(!check.ok)throw Error('calendar_patch');if(env.CALENDAR_V2_ENABLED==='true')remoteEtag=(await check.json()).etag||null;
   }else{
    // Do not overwrite or duplicate pre-existing calendar bookings.
    const q=new URLSearchParams({timeMin:m.starts_at,timeMax:m.ends_at,singleEvents:'true',showDeleted:'false',maxResults:'250'});
    const overlap=await request(base+'?'+q);if(!overlap.ok)throw Error('calendar_overlap');
    const list=await overlap.json();if(list.nextPageToken||(list.items||[]).some(e=>e.status!=='cancelled'&&e.transparency!=='transparent')){state='conflict';continue;}
    const create=await request(base+'?sendUpdates=all','POST',{...payload,id:gid});
    if(!create.ok)throw Error('calendar_create');if(env.CALENDAR_V2_ENABLED==='true')remoteEtag=(await create.json()).etag||null;
   }
   synced=true;
  }catch(e){state='pending';if(env.CALENDAR_V2_ENABLED==='true')await db.prepare('UPDATE agenda_meetings SET last_sync_error=?,last_sync_at=CURRENT_TIMESTAMP WHERE id=?').bind(['calendar_read','calendar_delete','calendar_patch','calendar_overlap','calendar_create'].includes(e.message)?e.message:'calendar_error',id).run();}
  finally{if(env.CALENDAR_V2_ENABLED==='true'&&synced)await db.prepare("UPDATE agenda_meetings SET last_sync_error='',last_sync_at=CURRENT_TIMESTAMP,remote_etag=? WHERE id=?").bind(remoteEtag,id).run();await db.prepare("UPDATE agenda_meetings SET synced_revision=CASE WHEN ?=1 THEN MAX(synced_revision,?) ELSE synced_revision END,sync_state=CASE WHEN revision<>? THEN 'pending' ELSE ? END,google_id=CASE WHEN ?=1 THEN ? ELSE google_id END,sync_lease=0,sync_token='' WHERE id=? AND sync_token=?").bind(synced?1:0,m.revision,m.revision,synced?'synced':state,synced?1:0,m.google_id||googleId(id),id,lease).run();}
 }
 if(env.CALENDAR_V2_ENABLED==='true')await syncActivities(env,request,base,target.test?(payload=>calendarTestRequest(target,base,'POST',payload).data):undefined);
}
