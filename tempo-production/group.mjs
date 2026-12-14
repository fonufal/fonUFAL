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
 const db=env.DB,p=new URL(r.url).pathname,m=r.method;
 if(p==='/api/group'&&m==='GET'){
  const activities=await all(db.prepare("SELECT id,kind,CASE WHEN kind='orientation' AND owner<>? AND ?=0 THEN 'Horário ocupado' ELSE title END title,CASE WHEN kind='orientation' AND owner<>? AND ?=0 THEN '' ELSE description END description,CASE WHEN kind='orientation' AND owner<>? AND ?=0 THEN '' ELSE material END material,CASE WHEN kind='orientation' AND owner<>? AND ?=0 THEN '' ELSE project END project,starts_at,ends_at,resource_id,status,owner=? mine FROM agenda_activities WHERE starts_at>=strftime('%Y-%m-%dT%H:%M:%fZ','now','-365 days') AND status='active' ORDER BY starts_at LIMIT 1000").bind(u.email,+u.admin,u.email,+u.admin,u.email,+u.admin,u.email,+u.admin,u.email));
  const resources=await all(db.prepare('SELECT id,name,kind FROM agenda_resources ORDER BY name'));
  const availability=await all(db.prepare("SELECT id,resource_id,starts_at,ends_at FROM agenda_availability WHERE ends_at>strftime('%Y-%m-%dT%H:%M:%fZ','now') ORDER BY starts_at LIMIT 500"));
  const minutes=await all(db.prepare('SELECT meeting_id,notes,decisions,updated_at FROM agenda_minutes ORDER BY updated_at DESC LIMIT 400'));
  const members=u.admin?await all(db.prepare('SELECT email FROM agenda_members ORDER BY email')):[];
  return json({activities,resources,availability,minutes,members});
 }
 if(p==='/api/group/member'&&m==='POST'){admin(u);let b=await body(r),e=field(b.email,254,3).toLowerCase();if(!emailOk(e))err(400,'E-mail inválido.');if(b.remove===true){await db.batch([db.prepare('DELETE FROM agenda_members WHERE email=?').bind(e),db.prepare('DELETE FROM sessions WHERE email=?').bind(e)]);}else{if(!enrollmentAllows(e,env))err(403,'Cadastro fechado.');await db.batch([db.prepare('INSERT OR IGNORE INTO accounts(email) VALUES(?)').bind(e),db.prepare('INSERT OR IGNORE INTO agenda_members(email) VALUES(?)').bind(e)]);}return json({ok:true});}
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
  const members=new Map();for(const p of people){const keys=members.get(p.email)||new Set();for(const k of Object.keys(JSON.parse(p.active_slots)))keys.add(k);members.set(p.email,keys);}
  const heat={};for(const ks of members.values())for(const k of ks)heat[k]=(heat[k]||0)+1;
  return json({total:members.size,slots:Object.fromEntries(Object.entries(heat).filter(([k,v])=>v>=3))});
 }
 err(404,'Recurso não encontrado.');
}
