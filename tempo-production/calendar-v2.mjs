import {semesterReport} from "./reports.mjs";
import {can,grants,log} from "./permissions.mjs";
const err=(status,message)=>{throw Object.assign(new Error(message),{status})};
const rows=async q=>(await q.all()).results;
const roleNames={ic:'Bolsista IC',postgraduate:'Pós-graduação',researcher:'Pesquisador',collaborator:'Colaborador'};
export const roles=Object.keys(roleNames);
export const minimum=role=>role==='ic'?40:0;
export const profileLabel=role=>roleNames[role]||'Vínculo a classificar';
export const v2=env=>env.CALENDAR_V2_ENABLED==='true';
export async function policy(db,scope,email){const p=await db.prepare('SELECT role FROM calendar_profiles WHERE scope_id=? AND email=?').bind(scope,email).first();return {role:p?.role||null,min_slots:minimum(p?.role)};}
export async function sharedPlan(db,scope,email){
 const p=await db.prepare("SELECT c.role,c.stipend_id,b.primary_scope,s.semester FROM calendar_profiles c JOIN scopes s ON s.id=c.scope_id LEFT JOIN calendar_stipends b ON b.id=c.stipend_id WHERE c.scope_id=? AND c.email=?").bind(scope,email).first();
 if(!p||p.role!=='ic')return {scope,unclassified:false};
 if(p.stipend_id&&p.primary_scope){
  const valid=await db.prepare("SELECT 1 FROM calendar_profiles c JOIN memberships m ON m.scope_id=c.scope_id AND m.email=c.email JOIN scopes s ON s.id=c.scope_id WHERE c.scope_id=? AND c.email=? AND c.role='ic' AND c.stipend_id=? AND s.open=1").bind(p.primary_scope,email,p.stipend_id).first();
  return {scope:valid?p.primary_scope:scope,unclassified:!valid};
 }
 const n=await db.prepare("SELECT COUNT(*) n FROM calendar_profiles c JOIN scopes s ON s.id=c.scope_id WHERE c.email=? AND c.role='ic' AND s.semester=? AND s.open=1").bind(email,p.semester).first();
 return {scope,unclassified:n.n>1};
}
export const dayKey=(now=Date.now())=>new Date(now-10800000).toISOString().slice(0,10);
function date(d){if(typeof d!=='string'||!/^20\d{2}-\d{2}-\d{2}$/.test(d))err(400,'Data inválida.');const t=new Date(d+'T12:00:00Z');if(!Number.isFinite(+t)||t.toISOString().slice(0,10)!==d)err(400,'Data inválida.');return t}
const shift=(d,n)=>new Date(+date(d)+n*86400000).toISOString().slice(0,10);
const dayIndex=d=>(date(d).getUTCDay()+6)%7;
const monday=d=>shift(d,-dayIndex(d));
function checkedDate(d,now=Date.now()){date(d);const today=dayKey(now);if(d<shift(today,-365)||d>shift(today,180))err(400,'Data fora do período de consulta.');return d}
export function roomSlots(x,weekly=false){if(!x||typeof x!=='object'||Array.isArray(x))err(400,'Horários inválidos.');const keys=Object.keys(x);const re=weekly?/^[0-6]-(?:[0-9]|[1-3][0-9]|4[0-7])$/:/^(?:[0-9]|[1-3][0-9]|4[0-7])$/;if(keys.length>(weekly?336:48)||keys.some(k=>!re.test(k)||x[k]!=='p'))err(400,'Horário presencial inválido.');return JSON.stringify(Object.fromEntries(keys.map(k=>[k,'p'])))}
export function occupancy(plans,weekly,overrides,start){
 const names=new Map(),base=new Map();
 const add=(p,slot)=>{if(!p.name?.trim())return;names.set(p.email,p.name.trim());const set=base.get(p.email)||new Set();for(const [k,v] of Object.entries(JSON.parse(slot||'{}')))if(v==='p')set.add(k);base.set(p.email,set)};
 for(const p of plans)add(p,p.active_slots);
 // Standalone schedules apply only to members without an open project schedule.
 const scoped=new Set(plans.map(p=>p.email));
 for(const p of weekly)if(!scoped.has(p.email))add(p,p.slots);
 const exceptions=new Map();
 for(const p of overrides){if(!p.name?.trim())continue;names.set(p.email,p.name.trim());exceptions.set(p.email+'|'+p.day,new Set(Object.keys(JSON.parse(p.slots||'{}')).map(Number)));}
 return Array.from({length:7},(_,i)=>{
  const day=shift(start,i),people=[];
  for(const [email,name] of names){
   const ex=exceptions.get(email+'|'+day),set=ex||new Set([...base.get(email)||[]].filter(k=>k.startsWith(i+'-')).map(k=>Number(k.split('-')[1])));
   const ranges=[];for(const n of [...set].sort((a,b)=>a-b)){const last=ranges.at(-1);if(last&&last.end===n)last.end=n+1;else ranges.push({start:n,end:n+1});}
   if(ranges.length)people.push({name,ranges});
  }
  people.sort((a,b)=>a.name.localeCompare(b.name,'pt-BR'));const counts=Array.from({length:48},(_,n)=>people.filter(p=>p.ranges.some(r=>r.start<=n&&n<r.end)).length);
  return {day,people,counts};
 });
}
const audit=(db,u,operation,id)=>db.prepare('INSERT INTO calendar_audit(actor,operation,object_id) VALUES(?,?,?)').bind(u.email,operation,String(id)).run();
const admin=u=>{if(!u.admin)err(403,'Acesso restrito à coordenação.')};
const memberSql="(EXISTS(SELECT 1 FROM memberships m JOIN scopes s ON s.id=m.scope_id WHERE m.email=a.email AND s.open=1) OR EXISTS(SELECT 1 FROM agenda_members g WHERE g.email=a.email))";
export async function calendarRoute(r,env,u,body,json,enrollmentAllows){
 if(!v2(env)||env.TEMPO_AGENDA_ENABLED!=='true')err(404,'Calendário indisponível.');
 const db=env.DB,url=new URL(r.url),p=url.pathname,m=r.method;
 if(p==='/api/calendar/report'&&m==='GET')return json(await semesterReport(db,u,url.searchParams.get('semester'),url.searchParams.get('scope')||''));
 if(p==='/api/calendar/stipends'&&m==='GET'){
  admin(u);return json({stipends:await rows(db.prepare("SELECT b.*,a.name,s.project FROM calendar_stipends b JOIN accounts a ON a.email=b.email LEFT JOIN scopes s ON s.id=b.primary_scope ORDER BY b.semester DESC,a.name")),profiles:await rows(db.prepare("SELECT c.email,c.scope_id,s.project,s.semester,c.stipend_id FROM calendar_profiles c JOIN scopes s ON s.id=c.scope_id WHERE c.role='ic' AND s.open=1 ORDER BY c.email,s.project"))});
 }
 if(p==='/api/calendar/stipends'&&m==='PUT'){
  admin(u);const b=await body(r),email=String(b.email||'').trim().toLowerCase(),label=String(b.label||'').trim(),primary=String(b.primary||''),ids=[...new Set(Array.isArray(b.scopes)?b.scopes:[])];
  if(b.remove===true){const old=await db.prepare('SELECT id FROM calendar_stipends WHERE id=?').bind(b.id).first();if(!old)err(404,'Bolsa indisponível.');await db.batch([db.prepare('UPDATE calendar_profiles SET stipend_id=NULL WHERE stipend_id=?').bind(b.id),db.prepare("INSERT INTO calendar_audit(actor,operation,object_id) VALUES(?,?,?)").bind(u.email,'stipend_unlink',b.id)]);return json({ok:true});}
  if(!label||label.length>100||ids.length<1||ids.length>20||!ids.includes(primary)||ids.some(x=>typeof x!=='string'||x.length>80))err(400,'Selecione os projetos da bolsa e o planejamento principal.');
  const profiles=await rows(db.prepare("SELECT c.scope_id,c.stipend_id,s.semester,p.slots,p.active_slots FROM calendar_profiles c JOIN scopes s ON s.id=c.scope_id LEFT JOIN plans p ON p.scope_id=c.scope_id AND p.email=c.email WHERE c.email=? AND c.role='ic' AND s.open=1").bind(email));
  const selected=profiles.filter(x=>ids.includes(x.scope_id));if(selected.length!==ids.length||selected.some(x=>x.semester!==selected[0].semester))err(400,'Vínculos IC do mesmo semestre são necessários.');
  const existing=await db.prepare("SELECT * FROM calendar_stipends WHERE email=? AND semester=? AND label=?").bind(email,selected[0].semester,label).first();
  if(existing&&existing.primary_scope!==primary)err(409,'A alteração do planejamento principal exige reconciliação dos registros.');
  if(selected.some(x=>x.stipend_id&&x.stipend_id!==existing?.id))err(409,'Já existe outra bolsa associada ao vínculo.');
  if(selected.some(x=>x.scope_id!==primary&&(Object.keys(JSON.parse(x.slots||'{}')).length||Object.keys(JSON.parse(x.active_slots||'{}')).length)))err(409,'Há horários em projetos secundários. Reconcilie os registros antes de associar a bolsa.');
  const id=existing?.id||crypto.randomUUID();
  await db.batch([db.prepare("INSERT INTO calendar_stipends(id,email,semester,label,primary_scope) VALUES(?,?,?,?,?) ON CONFLICT(id) DO NOTHING").bind(id,email,selected[0].semester,label,primary),...ids.map(x=>db.prepare("UPDATE calendar_profiles SET stipend_id=? WHERE scope_id=? AND email=? AND role='ic'").bind(id,x,email)),db.prepare("INSERT INTO calendar_audit(actor,operation,object_id) VALUES(?,?,?)").bind(u.email,'stipend_link',id)]);
  return json({ok:true});
 }
 if(p==='/api/calendar/delegates'&&m==='GET'){
  admin(u);return json({grants:await rows(db.prepare('SELECT d.email,a.name,d.capability,d.object_id FROM calendar_delegates d JOIN accounts a ON a.email=d.email ORDER BY a.name,d.capability,d.object_id'))});
 }
 if(p==='/api/calendar/delegates'&&m==='PUT'){
  admin(u);const b=await body(r),email=String(b.email||'').trim().toLowerCase(),object=String(b.object||'');
  if(!['project','meetings','resource','orientation'].includes(b.capability)||!object||object.length>80)err(400,'Permissão inválida.');
  if(b.remove===true){await db.prepare('DELETE FROM calendar_delegates WHERE email=? AND capability=? AND object_id=?').bind(email,b.capability,object).run();await log(db,u,'delegate_revoke',email+':'+b.capability+':'+object);return json({ok:true});}
  if(!enrollmentAllows(email,env)||!await db.prepare("SELECT 1 FROM accounts a WHERE a.email=? AND "+memberSql).bind(email).first())err(400,'Integrante não autorizado.');
  if(b.capability==='meetings'){if(object!=='*')err(400,'Selecione Reuniões.');}
  else if(b.capability==='project'){if(!await db.prepare('SELECT 1 FROM scopes WHERE id=? AND open=1').bind(object).first())err(400,'Projeto indisponível.');}
  else if(!await db.prepare('SELECT 1 FROM agenda_resources WHERE id=? AND kind=?').bind(object,b.capability==='orientation'?'orientation':'equipment').first())err(400,'Recurso indisponível.');
  await db.prepare('INSERT OR IGNORE INTO calendar_delegates(email,capability,object_id) VALUES(?,?,?)').bind(email,b.capability,object).run();await log(db,u,'delegate_grant',email+':'+b.capability+':'+object);return json({ok:true});
 }
 if(p==='/api/calendar/presentation-history'&&m==='GET'){
  const id=url.searchParams.get('meeting')||'',manage=await can(db,u,'meetings');
  const versions=await rows(db.prepare('SELECT id,meeting_id,email,operation,snapshot,at FROM presentation_versions WHERE meeting_id=? AND (email=? OR ?=1) ORDER BY id DESC LIMIT 200').bind(id,u.email,+manage));
  return json({versions:versions.map(({email,snapshot,...x})=>({...x,...(manage?{email}:{}),snapshot:JSON.parse(snapshot)}))});
 }
 if(p==='/api/calendar/attendance-range'&&m==='GET'){
  const start=checkedDate(url.searchParams.get('from')||dayKey()),end=checkedDate(url.searchParams.get('to')||start);
  if(end<start||+date(end)-+date(start)>31*86400000)err(400,'Consulte até 32 dias.');
  const records=await rows(db.prepare('SELECT r.id,a.name,r.day,r.start_min,r.end_min,r.email=? mine FROM room_attendance r JOIN accounts a ON a.email=r.email WHERE r.day BETWEEN ? AND ? AND r.voided=0 AND (r.email=? OR ?=1) ORDER BY r.day,a.name,r.start_min').bind(u.email,start,end,u.email,+u.admin));
  return json({start,end,records});
 }
 if(p==='/api/calendar/room'&&m==='GET'){
  const today=dayKey(),start=monday(checkedDate(url.searchParams.get('day')||today)),end=shift(start,6);
  // Filter revoked and non-authorized accounts. Do not expose e-mail, project or remote schedules.
  const plans=(await rows(db.prepare("SELECT a.email,a.name,p.active_slots FROM memberships m JOIN scopes s ON s.id=m.scope_id JOIN accounts a ON a.email=m.email LEFT JOIN plans p ON p.email=m.email AND p.scope_id=m.scope_id WHERE s.open=1"))).filter(x=>enrollmentAllows(x.email,env));
  const weekly=(await rows(db.prepare("SELECT a.email,a.name,w.slots FROM room_weekly w JOIN accounts a ON a.email=w.email WHERE "+memberSql))).filter(x=>enrollmentAllows(x.email,env));
  const overrides=(await rows(db.prepare("SELECT a.email,a.name,o.day,o.slots FROM room_overrides o JOIN accounts a ON a.email=o.email WHERE o.day BETWEEN ? AND ? AND "+memberSql).bind(start,end))).filter(x=>enrollmentAllows(x.email,env));
  const ownWeekly=await db.prepare('SELECT slots FROM room_weekly WHERE email=?').bind(u.email).first();
  const ownOverrides=await rows(db.prepare('SELECT day,slots FROM room_overrides WHERE email=? AND day BETWEEN ? AND ?').bind(u.email,start,end));
  const ownDays=occupancy(plans.filter(x=>x.email===u.email),weekly.filter(x=>x.email===u.email),overrides.filter(x=>x.email===u.email),start);const days=occupancy(plans,weekly,overrides,start).map((d,i)=>({...d,ownSlots:Object.fromEntries(ownDays[i].people.flatMap(p=>p.ranges.flatMap(r=>Array.from({length:r.end-r.start},(_,n)=>[String(r.start+n),'p']))))}));return json({start,today,days,ownWeekly:JSON.parse(ownWeekly?.slots||'{}'),ownOverrides:ownOverrides.map(x=>({day:x.day,slots:JSON.parse(x.slots)})),hasProject:plans.some(x=>x.email===u.email),pastEstimate:start<today});
 }
 if(p==='/api/calendar/room-weekly'&&m==='PUT'){
  if(await db.prepare('SELECT 1 FROM memberships m JOIN scopes s ON s.id=m.scope_id WHERE m.email=? AND s.open=1 LIMIT 1').bind(u.email).first())err(409,'Use Minha semana para os horários recorrentes.');
  const b=await body(r),slots=roomSlots(b.slots,true);
  await db.prepare('INSERT INTO room_weekly(email,slots) VALUES(?,?) ON CONFLICT(email) DO UPDATE SET slots=excluded.slots,updated_at=CURRENT_TIMESTAMP').bind(u.email,slots).run();await audit(db,u,'room_weekly',u.email);return json({ok:true});
 }
 if(p==='/api/calendar/room-day'&&m==='PUT'){
  const b=await body(r),day=checkedDate(b.day);if(day<dayKey())err(400,'Não é possível alterar previsão de dias anteriores.');
  if(b.reset===true)await db.prepare('DELETE FROM room_overrides WHERE email=? AND day=?').bind(u.email,day).run();
  else await db.prepare('INSERT INTO room_overrides(email,day,slots) VALUES(?,?,?) ON CONFLICT(email,day) DO UPDATE SET slots=excluded.slots,updated_at=CURRENT_TIMESTAMP').bind(u.email,day,roomSlots(b.slots)).run();
  await audit(db,u,'room_day',day);return json({ok:true});
 }
 if(p==='/api/calendar/attendance'&&m==='GET'){
  const day=checkedDate(url.searchParams.get('day')||dayKey());const q=u.admin?db.prepare('SELECT r.id,a.name,r.day,r.start_min,r.end_min, r.email=? mine FROM room_attendance r JOIN accounts a ON a.email=r.email WHERE day=? AND r.voided=0 ORDER BY start_min,a.name').bind(u.email,day):db.prepare('SELECT id,day,start_min,end_min,1 mine FROM room_attendance WHERE email=? AND day=? AND voided=0 ORDER BY start_min').bind(u.email,day);
  return json({day,records:await rows(q)});
 }
 if(p==='/api/calendar/attendance'&&m==='POST'){
  const b=await body(r),day=checkedDate(b.day),today=dayKey();if(day>today||day<shift(today,-14))err(400,'Registre apenas os últimos 14 dias.');
  if(!Number.isInteger(b.start)||!Number.isInteger(b.end)||b.start<0||b.end>1440||b.start>=b.end)err(400,'Horário inválido.');
  if(day===today&&b.end>Math.floor((Date.now()-10800000)%86400000/60000))err(400,'O período precisa ter terminado.');
  const id=crypto.randomUUID();try{await db.prepare('INSERT INTO room_attendance(id,email,day,start_min,end_min) VALUES(?,?,?,?,?)').bind(id,u.email,day,b.start,b.end).run()}catch(e){if(String(e.message).includes('room_attendance_overlap'))err(409,'Já existe um registro nesse intervalo.');throw e;}
  await audit(db,u,'attendance_add',id);return json({ok:true});
 }
 if(p==='/api/calendar/attendance'&&m==='PUT'){
  const b=await body(r),reason=String(b.reason||'').trim();if(reason.length<3||reason.length>500)err(400,'Informe o motivo da correção.');
  const old=await db.prepare("SELECT * FROM room_attendance WHERE id=? AND voided=0 AND (email=? OR ?=1)").bind(b.id,u.email,+u.admin).first();if(!old)err(404,'Registro não encontrado.');
  if(!u.admin&&old.day<shift(dayKey(),-14))err(403,'Solicite a correção à coordenação.');
  const start=b.remove===true?old.start_min:b.start,end=b.remove===true?old.end_min:b.end;
  if(!Number.isInteger(start)||!Number.isInteger(end)||start<0||end>1440||start>=end||old.day>dayKey()||old.day===dayKey()&&end>Math.floor((Date.now()-10800000)%86400000/60000))err(400,'Horário inválido.');
  try{const x=await db.prepare("UPDATE room_attendance SET start_min=?,end_min=?,voided=?,correction_actor=?,correction_reason=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND voided=0 AND start_min=? AND end_min=? RETURNING id").bind(start,end,b.remove===true?1:0,u.email,reason,b.id,old.start_min,old.end_min).first();if(!x)err(409,'Registro alterado. Consulte novamente.');}
  catch(e){if(String(e.message).includes('room_attendance_overlap'))err(409,'Já existe um registro nesse intervalo.');throw e;}
  return json({ok:true});
 }
 if(p==='/api/calendar/overview'&&m==='GET'){
  const own=await rows(db.prepare("SELECT s.id,s.project,s.semester,s.open,c.role,p.status,p.slots,p.active_slots,b.primary_scope,b.label stipend_label FROM memberships m JOIN scopes s ON s.id=m.scope_id LEFT JOIN calendar_profiles c ON c.scope_id=m.scope_id AND c.email=m.email LEFT JOIN calendar_stipends b ON b.id=c.stipend_id LEFT JOIN plans p ON p.scope_id=m.scope_id AND p.email=m.email WHERE m.email=? AND s.open=1 AND (b.primary_scope IS NULL OR b.primary_scope=s.id) ORDER BY s.project").bind(u.email));
  const data={own:own.map(x=>({id:x.id,project:x.project,semester:x.semester,role:x.role,stipend_label:x.stipend_label,min_slots:minimum(x.role),status:x.status,slots:Object.keys(JSON.parse(x.slots||'{}')).length,active:Object.keys(JSON.parse(x.active_slots||'{}')).length}))};
  if(u.admin){
   const pending=await rows(db.prepare("SELECT s.id,s.project,COUNT(*) n FROM plans p JOIN memberships m ON m.scope_id=p.scope_id AND m.email=p.email JOIN scopes s ON s.id=p.scope_id WHERE s.open=1 AND p.status='submitted' GROUP BY s.id,s.project"));
   const unclassified=await rows(db.prepare("SELECT s.id,s.project,a.name,a.email FROM memberships m JOIN scopes s ON s.id=m.scope_id JOIN accounts a ON a.email=m.email LEFT JOIN calendar_profiles c ON c.scope_id=m.scope_id AND c.email=m.email WHERE s.open=1 AND c.role IS NULL"));
   const health=await db.prepare('SELECT last_attempt,last_success,error FROM calendar_sync_health WHERE id=1').first();data.admin={pending,unclassified,health,sync:env.TEMPO_CALENDAR_MODE==='live'?'configured':'off'};
  }
  return json(data);
 }
 if(p==='/api/calendar/rsvp'&&m==='PUT'){
  const b=await body(r);if(!['attending','absent'].includes(b.response))err(400,'Resposta inválida.');
  if(!await db.prepare("SELECT id FROM agenda_meetings WHERE id=? AND state<>'cancelled' AND starts_at>strftime('%Y-%m-%dT%H:%M:%fZ','now')").bind(b.id).first())err(404,'Reunião indisponível.');
  await db.prepare('INSERT INTO agenda_rsvp(meeting_id,email,response) VALUES(?,?,?) ON CONFLICT(meeting_id,email) DO UPDATE SET response=excluded.response,updated_at=CURRENT_TIMESTAMP').bind(b.id,u.email,b.response).run();return json({ok:true});
 }
 if(p==='/api/calendar/rsvp'&&m==='GET'){
  const own=await rows(db.prepare('SELECT meeting_id,response FROM agenda_rsvp WHERE email=?').bind(u.email));
  const totals=u.admin?await rows(db.prepare('SELECT meeting_id,response,COUNT(*) n FROM agenda_rsvp GROUP BY meeting_id,response')):[];
  return json({own,totals});
 }
 err(404,'Recurso não encontrado.');
}
