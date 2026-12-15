import {can,log} from "./permissions.mjs";
import {agendaRemovalRevocation} from "./access-requests.mjs";
const err=(status,message)=>{throw Object.assign(new Error(message),{status})};
const field=(x,max,min=0)=>{if(typeof x!=='string')err(400,'Campo inválido.');let s=x.trim();if(s.length<min||s.length>max)err(400,'Revise os campos.');return s};
const emailOk=e=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)&&e.length<=254;
const all=async q=>(await q.all()).results;
const admin=u=>{if(!u.admin)err(403,'Acesso restrito à coordenação.');};
export function interval(start,end,now=Date.now()){
 const date=x=>{if(typeof x!=='string'||!/^20\d\d-\d\d-\d\dT[0-2]\d:[0-5]\d$/.test(x))err(400,'Data ou horário inválido.');let d=new Date(x+':00-03:00');if(!Number.isFinite(+d)||new Date(+d-10800000).toISOString().slice(0,16)!==x)err(400,'Data ou horário inválido.');return d.toISOString();};
 let s=date(start),e=date(end);if(Date.parse(s)<=now||e<=s||Date.parse(e)-Date.parse(s)>7*86400000)err(400,'Período inválido.');return [s,e];
}
export async function groupRoute(r,env,u,body,json,enrollmentAllows){
 if(env.TEMPO_AGENDA_ENABLED!=='true')err(404,'Agenda indisponível.');
 const db=env.DB,p=new URL(r.url).pathname,m=r.method,modern=env.CALENDAR_V2_ENABLED==='true';
 if(modern)return modernGroup(r,env,u,body,json,enrollmentAllows);
 if(p==='/api/group'&&m==='GET'){
  const activities=await all(db.prepare("SELECT id,kind,CASE WHEN kind='orientation' AND owner<>? AND ?=0 THEN 'Horário ocupado' ELSE title END title,CASE WHEN kind='orientation' AND owner<>? AND ?=0 THEN '' ELSE description END description,CASE WHEN kind='orientation' AND owner<>? AND ?=0 THEN '' ELSE material END material,CASE WHEN kind='orientation' AND owner<>? AND ?=0 THEN '' ELSE project END project,starts_at,ends_at,resource_id,status,owner=? mine FROM agenda_activities WHERE starts_at>=strftime('%Y-%m-%dT%H:%M:%fZ','now','-365 days') AND status='active' ORDER BY starts_at LIMIT 1000").bind(u.email,+u.admin,u.email,+u.admin,u.email,+u.admin,u.email,+u.admin,u.email));
  const resources=await all(db.prepare('SELECT id,name,kind FROM agenda_resources ORDER BY name'));
  const availability=await all(db.prepare("SELECT id,resource_id,starts_at,ends_at FROM agenda_availability WHERE ends_at>strftime('%Y-%m-%dT%H:%M:%fZ','now') ORDER BY starts_at LIMIT 500"));
  const minutes=await all(db.prepare('SELECT meeting_id,notes,decisions,updated_at FROM agenda_minutes ORDER BY updated_at DESC LIMIT 400'));
  const members=u.admin?await all(db.prepare('SELECT email FROM agenda_members ORDER BY email')):[];
  return json({activities,resources,availability,minutes,members});
 }
 if(p==='/api/group/member'&&m==='POST'){admin(u);let b=await body(r),e=field(b.email,254,3).toLowerCase();if(!emailOk(e))err(400,'E-mail inválido.');if(b.remove===true){await db.batch([...agendaRemovalRevocation(env,u,e),db.prepare('DELETE FROM agenda_members WHERE email=?').bind(e),db.prepare('DELETE FROM sessions WHERE email=?').bind(e)]);}else{if(!enrollmentAllows(e,env))err(403,'Cadastro fechado.');await db.batch([db.prepare('INSERT OR IGNORE INTO accounts(email) VALUES(?)').bind(e),db.prepare('INSERT OR IGNORE INTO agenda_members(email) VALUES(?)').bind(e)]);}return json({ok:true});}
 if(p==='/api/group/resource'&&m==='POST'){admin(u);let b=await body(r),name=field(b.name,120,2);if(!['equipment','orientation'].includes(b.kind))err(400,'Tipo inválido.');await db.prepare('INSERT INTO agenda_resources(id,name,kind) VALUES(?,?,?) ON CONFLICT(name) DO NOTHING').bind(crypto.randomUUID(),name,b.kind).run();return json({ok:true});}
 if(p==='/api/group/availability'&&m==='POST'){admin(u);let b=await body(r),[s,e]=interval(b.start,b.end);let x=await db.prepare("SELECT id FROM agenda_resources WHERE id=? AND kind='orientation'").bind(b.resource).first();if(!x)err(400,'Orientação indisponível.');await db.prepare('INSERT INTO agenda_availability(id,resource_id,starts_at,ends_at) VALUES(?,?,?,?) ON CONFLICT(resource_id,starts_at) DO NOTHING').bind(crypto.randomUUID(),b.resource,s,e).run();return json({ok:true});}
 if(p==='/api/group/activity'&&m==='POST'){
  let b=await body(r),kind=b.kind;if(!['seminar','scientific','deadline','booking','orientation'].includes(kind))err(400,'Tipo inválido.');
  if(['scientific','deadline'].includes(kind))admin(u);
  let [s,e]=interval(b.start,b.end),title=field(b.title,180,1),desc=field(b.description||'',3000),project=field(b.project||'',120),material=field(b.material||'',500),resource=null;
  if(material){let x;try{x=new URL(material)}catch{err(400,'Link inválido.')}if(x.protocol!=='https:'||x.username||x.password)err(400,'Use um link HTTPS.');}
  if(['booking','orientation'].includes(kind)){resource=field(b.resource,80,1);let x=await db.prepare('SELECT kind FROM agenda_resources WHERE id=?').bind(resource).first();if(!x||x.kind!==(kind==='booking'?'equipment':'orientation'))err(400,'Recurso indisponível.');if(Date.parse(e)-Date.parse(s)>8*3600000)err(400,'Reserva de até oito horas.');if(kind==='orientation'&&!await db.prepare('SELECT id FROM agenda_availability WHERE resource_id=? AND starts_at<=? AND ends_at>=?').bind(resource,s,e).first())err(409,'Horário não disponibilizado.');}
  try{await db.prepare('INSERT INTO agenda_activities(id,kind,title,description,material,project,starts_at,ends_at,owner,resource_id) VALUES(?,?,?,?,?,?,?,?,?,?)').bind(crypto.randomUUID(),kind,title,desc,material,project,s,e,u.email,resource).run();}catch(e){if(String(e.message).includes('resource_conflict'))err(409,'Horário já reservado.');throw e;}return json({ok:true});
 }
 if(p==='/api/group/cancel'&&m==='PUT'){let b=await body(r);let x=await db.prepare("UPDATE agenda_activities SET status='cancelled' WHERE id=? AND (owner=? OR ?=1) AND starts_at>strftime('%Y-%m-%dT%H:%M:%fZ','now') AND status='active' RETURNING id").bind(b.id,u.email,+u.admin).first();if(!x)err(404,'Atividade indisponível.');return json({ok:true});}
 if(p==='/api/group/minutes'&&m==='PUT'){admin(u);let b=await body(r);let x=await db.prepare("SELECT id FROM agenda_meetings WHERE id=? AND starts_at<=strftime('%Y-%m-%dT%H:%M:%fZ','now') AND state<>'cancelled'").bind(b.id).first();if(!x)err(404,'Reunião indisponível.');await db.prepare('INSERT INTO agenda_minutes(meeting_id,notes,decisions) VALUES(?,?,?) ON CONFLICT(meeting_id) DO UPDATE SET notes=excluded.notes,decisions=excluded.decisions,updated_at=CURRENT_TIMESTAMP').bind(b.id,field(b.notes||'',6000),field(b.decisions||'',6000)).run();return json({ok:true});}
 if(p==='/api/group/availability-map'&&m==='GET'){
  const people=await all(db.prepare("SELECT p.email,p.active_slots FROM plans p JOIN memberships m ON p.email=m.email AND p.scope_id=m.scope_id JOIN scopes s ON p.scope_id=s.id WHERE p.active_slots IS NOT NULL AND s.open=1"));
  const members=new Map();for(const p of people){if(!enrollmentAllows(p.email,env))continue;const keys=members.get(p.email)||new Set();for(const k of Object.keys(JSON.parse(p.active_slots)))keys.add(k);members.set(p.email,keys);}
  const heat={};for(const ks of members.values())for(const k of ks)heat[k]=(heat[k]||0)+1;
  return json({total:members.size,slots:Object.fromEntries(Object.entries(heat).filter(([k,v])=>v>=3))});
 }
 err(404,'Recurso não encontrado.');
}

async function modernGroup(r,env,u,body,json,enrollmentAllows){
 const db=env.DB,p=new URL(r.url).pathname,m=r.method;
 const getResource=async id=>db.prepare("SELECT * FROM agenda_resources WHERE id=?").bind(id).first();
 const responsible=async x=>!!x&&(u.admin||x.manager===u.email||await can(db,u,x.kind==='orientation'?'orientation':'resource',x.id));
 const projectAllowed=async id=>!id||u.admin||!!await db.prepare("SELECT 1 FROM memberships m JOIN scopes s ON s.id=m.scope_id WHERE m.scope_id=? AND m.email=? AND s.open=1").bind(id,u.email).first()||await can(db,u,'project',id);
 const projectWrite=async id=>u.admin||!!id&&await can(db,u,'project',id);
 const link=x=>{let s=field(x||'',500);if(s){let y;try{y=new URL(s)}catch{err(400,'Link inválido.')}if(y.protocol!=='https:'||y.username||y.password)err(400,'Use um link HTTPS.');}return s};
 if(p==='/api/group'&&m==='GET'){
  const resources=await all(db.prepare('SELECT * FROM agenda_resources ORDER BY unit,name'));
  const allowedResources=new Set();for(const x of resources)if(await responsible(x))allowedResources.add(x.id);
  const activities=await all(db.prepare("SELECT a.*,s.project AS project_name FROM agenda_activities a LEFT JOIN scopes s ON s.id=a.scope_id WHERE a.ends_at>=strftime('%Y-%m-%dT%H:%M:%fZ','now','-90 days') AND a.status='active' ORDER BY a.starts_at LIMIT 1000"));
  const visible=[];
  const permittedProjects=new Map();
  for(const a of activities){
   if(a.scope_id&&!permittedProjects.has(a.scope_id))permittedProjects.set(a.scope_id,await projectAllowed(a.scope_id));
   const own=a.owner===u.email,manage=u.admin||allowedResources.has(a.resource_id)||(!a.resource_id&&!!a.scope_id&&await projectWrite(a.scope_id));
   const privateResource=a.kind==='orientation'||a.kind==='booking';
   if(!privateResource&&a.scope_id&&a.visibility!=='public'&&!permittedProjects.get(a.scope_id))continue;
   const confidential=privateResource&&!own&&!manage;
   const {owner,google_id,remote_etag,consent_at,...rest}=a;
   visible.push({...rest,project:a.project_name||a.project,mine:own,manage,owner:manage?owner:null,...(confidential?{title:'Horário ocupado',description:'',material:'',project:'',project_name:'',scope_id:null}:{}),...(!manage?{last_sync_error:''}:{})});
  }
  const projects=await all(db.prepare("SELECT id,project,semester,open FROM scopes WHERE open=1 ORDER BY project,semester"));
  const choices=[];for(const x of projects)if(await projectAllowed(x.id))choices.push({...x,manage:await projectWrite(x.id)});
  const meetings=await can(db,u,'meetings');
  const year=new URL(r.url).searchParams.get('year');if(year&&!/^20\d{2}$/.test(year))err(400,'Ano inválido.');const minutes=await all(year?db.prepare("SELECT n.meeting_id,n.notes,n.decisions,n.updated_at,n.restricted FROM agenda_minutes n JOIN agenda_meetings m ON m.id=n.meeting_id WHERE (n.restricted=0 OR ?=1) AND substr(m.day,1,4)=? ORDER BY m.day DESC").bind(+meetings,year):db.prepare("SELECT meeting_id,notes,decisions,updated_at,restricted FROM agenda_minutes WHERE restricted=0 OR ?=1 ORDER BY updated_at DESC LIMIT 400").bind(+meetings));
  const availability=await all(db.prepare("SELECT v.id,v.resource_id,v.starts_at,v.ends_at FROM agenda_availability v WHERE v.ends_at>strftime('%Y-%m-%dT%H:%M:%fZ','now') ORDER BY v.starts_at LIMIT 500"));
  const members=u.admin?await all(db.prepare("SELECT a.email,a.name FROM accounts a WHERE EXISTS(SELECT 1 FROM memberships m WHERE m.email=a.email) OR EXISTS(SELECT 1 FROM agenda_members g WHERE g.email=a.email) ORDER BY a.name,a.email")):[];
  return json({activities:visible,resources:resources.map(({manager,...r})=>({...r,manage:allowedResources.has(r.id),manager:allowedResources.has(r.id)?manager:null})),availability,minutes,members,projects:choices,manageMeetings:meetings});
 }
 if(p==='/api/group/member'&&m==='POST'){
  admin(u);let b=await body(r),e=field(b.email,254,3).toLowerCase();if(!emailOk(e))err(400,'E-mail inválido.');
  if(b.remove===true){await db.batch([...agendaRemovalRevocation(env,u,e),db.prepare('DELETE FROM agenda_members WHERE email=?').bind(e),db.prepare('DELETE FROM calendar_delegates WHERE email=?').bind(e),db.prepare('DELETE FROM sessions WHERE email=?').bind(e)]);}
  else{if(!enrollmentAllows(e,env))err(403,'Cadastro fechado.');await db.batch([db.prepare('INSERT OR IGNORE INTO accounts(email) VALUES(?)').bind(e),db.prepare('INSERT OR IGNORE INTO agenda_members(email) VALUES(?)').bind(e)]);}
  await log(db,u,'member_change',e);return json({ok:true});
 }
 if(p==='/api/group/resource'&&m==='POST'){
  admin(u);let b=await body(r),name=field(b.name,120,2),unit=field(b.unit||'fonUFAL',100,2),manager=b.manager?field(b.manager,254,3).toLowerCase():null,buffer=Number(b.buffer||0);
  if(!['equipment','orientation'].includes(b.kind)||!Number.isInteger(buffer)||buffer<0||buffer>180)err(400,'Recurso inválido.');
  if(manager&&!await db.prepare('SELECT email FROM accounts WHERE email=?').bind(manager).first())err(400,'Responsável não cadastrado.');
  if(b.kind==='orientation'&&!manager)err(400,'Indique o orientador.');
  await db.prepare("INSERT INTO agenda_resources(id,name,kind,unit,restricted,buffer_min,manager) VALUES(?,?,?,?,?,?,?) ON CONFLICT(name) DO NOTHING").bind(crypto.randomUUID(),name,b.kind,unit,b.restricted===true||b.kind==='orientation'||unit!=='fonUFAL'?1:0,buffer,manager).run();await log(db,u,'resource_create',name);return json({ok:true});
 }
 if(p==='/api/group/availability'&&m==='POST'){
  const b=await body(r),x=await getResource(b.resource),[s,e]=interval(b.start,b.end);
  if(!x||x.kind!=='orientation'||!await responsible(x))err(403,'Orientador não autorizado.');
  await db.prepare('INSERT INTO agenda_availability(id,resource_id,starts_at,ends_at) VALUES(?,?,?,?) ON CONFLICT(resource_id,starts_at) DO NOTHING').bind(crypto.randomUUID(),b.resource,s,e).run();await log(db,u,'orientation_hours',b.resource);return json({ok:true});
 }
 if(p==='/api/group/qualification'&&m==='PUT'){
  const b=await body(r),x=await getResource(b.resource),e=field(b.email,254,3).toLowerCase();if(!x||!await responsible(x))err(403,'Recurso não autorizado.');
  if(!await db.prepare("SELECT email FROM accounts WHERE email=?").bind(e).first())err(400,'Integrante não cadastrado.');
  if(x.kind==='orientation'){if(b.remove)await db.prepare("DELETE FROM orientation_members WHERE resource_id=? AND email=?").bind(x.id,e).run();else await db.prepare("INSERT OR IGNORE INTO orientation_members(resource_id,email) VALUES(?,?)").bind(x.id,e).run();}
  else{if(!await db.prepare("SELECT 1 FROM memberships WHERE scope_id=? AND email=?").bind(b.scope,e).first())err(400,'Vínculo de projeto necessário.');if(b.remove)await db.prepare("DELETE FROM resource_qualifications WHERE resource_id=? AND email=? AND scope_id=?").bind(x.id,e,b.scope).run();else await db.prepare("INSERT OR IGNORE INTO resource_qualifications(resource_id,email,scope_id) VALUES(?,?,?)").bind(x.id,e,b.scope).run();}
  await log(db,u,'resource_access',x.id+':'+e);return json({ok:true});
 }
 if(p==='/api/group/block'&&m==='POST'){
  const b=await body(r),x=await getResource(b.resource),[s,e]=interval(b.start,b.end);if(!x||!await responsible(x))err(403,'Recurso não autorizado.');
  try{await db.prepare("INSERT INTO resource_blocks(id,resource_id,starts_at,ends_at,reason) VALUES(?,?,?,?,?)").bind(crypto.randomUUID(),x.id,s,e,field(b.reason||'',300)).run()}catch(e){if(String(e.message).includes('resource_conflict'))err(409,'Existem reservas no período.');throw e;}await log(db,u,'resource_block',x.id);return json({ok:true});
 }
 if(p==='/api/group/activity'&&['POST','PUT'].includes(m)){
  const b=await body(r),kind=b.kind;if(!['seminar','scientific','deadline','booking','orientation'].includes(kind))err(400,'Tipo inválido.');
  const [s,e]=interval(b.start,b.end),title=field(b.title,180,1),desc=field(b.description||'',3000),material=link(b.material),scope=b.scope||null;
  if(scope&&!await projectAllowed(scope))err(403,'Projeto não autorizado.');
  if(['scientific','deadline'].includes(kind)&&!await projectWrite(scope))err(403,'Acesso restrito à coordenação do projeto.');
  let resource=null,approval='approved';
  if(['booking','orientation'].includes(kind)){
   const x=await getResource(b.resource);if(!x||x.kind!==(kind==='booking'?'equipment':'orientation'))err(400,'Recurso indisponível.');
   resource=x.id;if(Date.parse(e)-Date.parse(s)>8*3600000)err(400,'Reserva de até oito horas.');
   if(kind==='orientation'){
    if(!await responsible(x)&&!await db.prepare("SELECT 1 FROM orientation_members WHERE resource_id=? AND email=?").bind(x.id,u.email).first())err(403,'Orientando não autorizado.');
    if(!await db.prepare('SELECT id FROM agenda_availability WHERE resource_id=? AND starts_at<=? AND ends_at>=?').bind(resource,s,e).first())err(409,'Horário não disponibilizado.');
   }else if(x.restricted){
    if(!scope||!await db.prepare("SELECT 1 FROM resource_qualifications WHERE resource_id=? AND email=? AND scope_id=?").bind(x.id,u.email,scope).first())err(403,'Treinamento e projeto autorizados são necessários.');
    approval='pending';
   }
  }
  const visibility=['scientific','seminar'].includes(kind)&&b.public===true?'public':'internal';
  if(visibility==='public'&&!await projectWrite(scope))err(403,'Publicação restrita à coordenação.');
  let id=crypto.randomUUID();
  try{
   if(m==='PUT'){
    id=field(b.id,80,1);const old=await db.prepare("SELECT * FROM agenda_activities WHERE id=? AND status='active' AND starts_at>strftime('%Y-%m-%dT%H:%M:%fZ','now')").bind(id).first();
    if(!old||!(old.owner===u.email||u.admin||(!old.resource_id&&old.scope_id&&await can(db,u,'project',old.scope_id)))||old.kind!==kind||old.resource_id!==resource)err(403,'Atividade não editável.');
    await db.prepare("UPDATE agenda_activities SET title=?,description=?,material=?,scope_id=?,starts_at=?,ends_at=?,approval=?,visibility=?,consent_at=CASE WHEN ?='public' THEN CURRENT_TIMESTAMP ELSE NULL END WHERE id=?").bind(title,desc,material,scope,s,e,approval,visibility,visibility,id).run();
   }else await db.prepare("INSERT INTO agenda_activities(id,kind,title,description,material,scope_id,starts_at,ends_at,owner,resource_id,approval,visibility,consent_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,CASE WHEN ?='public' THEN CURRENT_TIMESTAMP ELSE NULL END)").bind(id,kind,title,desc,material,scope,s,e,u.email,resource,approval,visibility,visibility).run();
  }catch(e){if(String(e.message).includes('resource_conflict'))err(409,'Horário já reservado ou bloqueado.');throw e;}await log(db,u,'activity_save',id);return json({ok:true,id});
 }
 if(p==='/api/group/approve'&&m==='PUT'){
  const b=await body(r),x=await db.prepare("SELECT * FROM agenda_activities WHERE id=? AND status='active' AND approval='pending' AND starts_at>strftime('%Y-%m-%dT%H:%M:%fZ','now')").bind(b.id).first();
  if(!x||!await responsible(await getResource(x.resource_id)))err(403,'Reserva não autorizada.');if(!['approved','denied'].includes(b.approval))err(400,'Decisão inválida.');
  if(b.approval==='approved'&&!await db.prepare("SELECT 1 FROM resource_qualifications WHERE resource_id=? AND email=? AND scope_id=?").bind(x.resource_id,x.owner,x.scope_id).first())err(403,'Qualificação revogada.');
  await db.prepare("UPDATE agenda_activities SET approval=? WHERE id=? AND approval='pending'").bind(b.approval,x.id).run();await log(db,u,'reservation_review',x.id);return json({ok:true});
 }
 if(p==='/api/group/cancel'&&m==='PUT'){
  const b=await body(r),x=await db.prepare("SELECT * FROM agenda_activities WHERE id=? AND status='active' AND starts_at>strftime('%Y-%m-%dT%H:%M:%fZ','now')").bind(b.id).first();
  if(!x||!(u.admin||x.owner===u.email||x.resource_id&&await responsible(await getResource(x.resource_id))||x.scope_id&&await can(db,u,'project',x.scope_id)))err(404,'Atividade indisponível.');
  await db.prepare("UPDATE agenda_activities SET status='cancelled' WHERE id=?").bind(x.id).run();await log(db,u,'activity_cancel',x.id);return json({ok:true});
 }
 if(p==='/api/group/minutes'&&m==='PUT'){
  if(!await can(db,u,'meetings'))err(403,'Acesso restrito à coordenação.');let b=await body(r);
  if(!await db.prepare("SELECT id FROM agenda_meetings WHERE id=? AND starts_at<=strftime('%Y-%m-%dT%H:%M:%fZ','now') AND state<>'cancelled'").bind(b.id).first())err(404,'Reunião indisponível.');
  await db.prepare("INSERT INTO agenda_minutes(meeting_id,notes,decisions,restricted) VALUES(?,?,?,?) ON CONFLICT(meeting_id) DO UPDATE SET notes=excluded.notes,decisions=excluded.decisions,restricted=excluded.restricted,updated_at=CURRENT_TIMESTAMP").bind(b.id,field(b.notes||'',6000),field(b.decisions||'',6000),b.restricted?1:0).run();await log(db,u,'minutes_save',b.id);return json({ok:true});
 }
 if(p==='/api/group/availability-map'&&m==='GET'){
  const people=await all(db.prepare("SELECT p.email,p.active_slots FROM plans p JOIN memberships m ON p.email=m.email AND p.scope_id=m.scope_id JOIN scopes s ON p.scope_id=s.id WHERE p.active_slots IS NOT NULL AND s.open=1"));
  const members=new Map();for(const p of people){if(!enrollmentAllows(p.email,env))continue;const keys=members.get(p.email)||new Set();for(const k of Object.keys(JSON.parse(p.active_slots)))keys.add(k);members.set(p.email,keys);}
  const heat={};for(const ks of members.values())for(const k of ks)heat[k]=(heat[k]||0)+1;return json({total:members.size,slots:members.size>=5?Object.fromEntries(Object.entries(heat).filter(([k,v])=>v>=3)):{}});
 }
 err(404,'Recurso não encontrado.');
}
