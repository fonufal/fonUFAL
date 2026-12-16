import {can} from './permissions.mjs';
const err=(status,message)=>{throw Object.assign(new Error(message),{status})};
const rows=async q=>(await q.all()).results;
export function semesterBounds(semester){
 if(typeof semester!=='string'||!/^20\d{2}\.[12]$/.test(semester))err(400,'Semestre inválido.');
 const y=Number(semester.slice(0,4)),first=semester.endsWith('.1');
 return {from:y+(first?'-01-01':'-07-01'),to:first?y+'-07-01':(y+1)+'-01-01'};
}
export async function semesterReport(db,u,semester,scope=''){
 const {from,to}=semesterBounds(semester);
 if(scope&&scope.length>80)err(400,'Projeto inválido.');
 const project=scope?await db.prepare('SELECT id,project FROM scopes WHERE id=? AND semester=?').bind(scope,semester).first():null;
 if(scope&&!project)err(404,'Projeto indisponível neste semestre.');
 const member=scope?await db.prepare('SELECT 1 FROM memberships WHERE scope_id=? AND email=?').bind(scope,u.email).first():null;
 const manage=scope?await can(db,u,'project',scope):!!u.admin;
 if(scope&&!member&&!manage)err(403,'Projeto não autorizado.');
 const talks=scope?[]:await rows(db.prepare("SELECT m.day,p.presenter,p.title,p.kind,p.duration,p.outcome,p.visibility FROM agenda_presentations p JOIN agenda_meetings m ON m.id=p.meeting_id WHERE m.day>=? AND m.day<? AND (p.email=? OR ?=1) ORDER BY m.day,p.title").bind(from,to,u.email,+manage));
 const activities=await rows(db.prepare("SELECT a.kind,a.title,a.starts_at,a.ends_at,a.status,a.approval,a.visibility,s.project FROM agenda_activities a LEFT JOIN scopes s ON s.id=a.scope_id WHERE date(a.starts_at,'-3 hours')>=? AND date(a.starts_at,'-3 hours')<? AND (?='' OR a.scope_id=?) AND (a.owner=? OR ?=1) AND (a.kind NOT IN('orientation','booking') OR a.owner=? OR ?=1) ORDER BY a.starts_at,a.title").bind(from,to,scope,scope,u.email,+manage,u.email,+u.admin));
 const plans=await rows(db.prepare("SELECT a.name,s.project,p.status,p.active_slots,h.version_source,a0.version_source active_source,c.role,b.label stipend,b.primary_scope,s.id scope_id FROM plans p JOIN accounts a ON a.email=p.email JOIN scopes s ON s.id=p.scope_id JOIN memberships m ON m.scope_id=p.scope_id AND m.email=p.email  LEFT JOIN history h ON h.scope_id=p.scope_id AND h.email=p.email AND h.version=p.version LEFT JOIN history a0 ON a0.id=(SELECT id FROM history WHERE scope_id=p.scope_id AND email=p.email AND status='approved' ORDER BY version DESC LIMIT 1) LEFT JOIN calendar_profiles c ON c.scope_id=p.scope_id AND c.email=p.email LEFT JOIN calendar_stipends b ON b.id=c.stipend_id WHERE s.semester=? AND (?='' OR s.id=?) AND (p.email=? OR ?=1) ORDER BY a.name,s.project").bind(semester,scope,scope,u.email,+manage));
 const planning=plans.map(({active_slots,primary_scope,scope_id,...p})=>({...p,hours:primary_scope&&primary_scope!==scope_id?null:Object.keys(JSON.parse(active_slots||'{}')).length/2,shared:!!primary_scope&&primary_scope!==scope_id}));
 const attendance=scope?[]:await rows(db.prepare("SELECT a.name,SUM(r.end_min-r.start_min) minutes,COUNT(*) records FROM room_attendance r JOIN accounts a ON a.email=r.email WHERE r.day>=? AND r.day<? AND r.voided=0 AND (r.email=? OR ?=1) GROUP BY r.email,a.name ORDER BY a.name").bind(from,to,u.email,+manage));
 return {semester,from,to,project:project?.project||null,group:manage,talks,activities,planning,attendance,counts:{presentations:talks.filter(t=>t.outcome==='completed').length,scheduled:talks.filter(t=>t.outcome==='scheduled').length,activities:activities.filter(a=>a.status==='active'&&a.approval==='approved').length,attendanceMinutes:attendance.reduce((n,x)=>n+x.minutes,0)}};
}
