// Read-only, coordinator-only reconciliation. A missing academic profile is not
// evidence that a person is a scholarship recipient. No automatic grants.
export function classifyMemberships({members,profiles,explicit,admins,dynamic=[],open=false}){
 const result=new Map(),allowed=new Set(explicit),adminSet=new Set(admins),dynamicSet=new Set(dynamic);
 for(const m of members)result.set(m.email,{email:m.email,name:m.name||'',agenda:!!m.agenda,projects:[]});
 for(const email of [...explicit,...admins,...dynamic])if(!result.has(email))result.set(email,{email,name:'',agenda:false,projects:[]});
 for(const p of profiles){if(result.has(p.email))result.get(p.email).projects.push({scope:p.scope_id,project:p.project,semester:p.semester,open:!!p.open,role:p.role||null,stipend:p.stipend_id||null,primary:p.primary_scope||null});}
 const rows=[];
 for(const x of result.values()){
  const current=x.projects.filter(p=>p.open),ic=current.filter(p=>p.role==='ic');
  const authorized=adminSet.has(x.email)||dynamicSet.has(x.email)||((open||allowed.has(x.email))&&(x.agenda||x.projects.length>0));
  if(!authorized&&!allowed.has(x.email)&&!adminSet.has(x.email)&&!dynamicSet.has(x.email)&&!x.agenda&&!current.length)continue;
  const flags=[];
  if(!authorized)flags.push('Acesso não confirmado');
  if(!current.length&&!adminSet.has(x.email))flags.push('Sem vínculo vigente (pode ser intencional)');
  if(current.some(p=>!p.role))flags.push('Perfil acadêmico a classificar');
  if(ic.some(p=>p.stipend&&(!p.primary||!ic.some(q=>q.scope===p.primary&&q.stipend===p.stipend&&q.semester===p.semester))))flags.push('Bolsa sem vínculo principal vigente');
  const semesters=new Set(ic.map(p=>p.semester));
  for(const semester of semesters){const same=ic.filter(p=>p.semester===semester);if(same.length>1&&same.some(p=>!p.stipend||!p.primary)){flags.push('IC em múltiplos projetos: conferir associação por bolsa');break}}
  rows.push({...x,authorized,admin:adminSet.has(x.email),flags});
 }
 return rows.sort((a,b)=>a.email.localeCompare(b.email));
}
export async function membershipAudit(env,{explicit,admins,open,requestsOn}){
 const db=env.DB;
 const result=await db.batch([
  db.prepare('SELECT a.email,a.name,EXISTS(SELECT 1 FROM agenda_members m WHERE m.email=a.email) agenda FROM accounts a'),
  db.prepare('SELECT m.email,m.scope_id,s.project,s.semester,s.open,c.role,c.stipend_id,b.primary_scope FROM memberships m JOIN scopes s ON s.id=m.scope_id LEFT JOIN calendar_profiles c ON c.scope_id=m.scope_id AND c.email=m.email LEFT JOIN calendar_stipends b ON b.id=c.stipend_id'),
  ...(requestsOn?[db.prepare("SELECT r.email FROM access_requests r JOIN accounts a ON a.email=r.email AND a.sub=r.google_sub JOIN agenda_members m ON m.email=r.email WHERE r.state='approved'")]:[])
 ]);
 return classifyMemberships({members:result[0].results,profiles:result[1].results,explicit,admins,open,dynamic:result[2]?.results.map(r=>r.email)||[]});
}
