import {v2} from './calendar-v2.mjs';
const err=(status,message)=>{throw Object.assign(new Error(message),{status})};
export const TERMS_VERSION='2026-12-v1';
const rows=async q=>(await q.all()).results;
const clean=(s,max,min=0)=>{if(typeof s!=='string')err(400,'Campo inválido.');s=s.trim();if(s.length<min||s.length>max)err(400,'Confira o preenchimento dos campos.');return s};
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Maceio',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const date=s=>{if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))err(400,'Data inválida.');const d=new Date(s+'T12:00:00Z');if(!Number.isFinite(+d)||d.toISOString().slice(0,10)!==s)err(400,'Data inválida.');return s};
export async function loanAccess(env,u){
 if(!v2(env)||env.CALENDAR_LOANS_ENABLED!=='true'||!String(env.CALENDAR_LOANS_ADMIN_EMAIL||'').trim())return {member:false,manage:false};
 const manage=u.admin===true&&u.email===String(env.CALENDAR_LOANS_ADMIN_EMAIL||'').trim().toLowerCase();
 const member=manage||!!await env.DB.prepare('SELECT 1 FROM agenda_members WHERE email=?').bind(u.email).first();
 return {member,manage};
}
export async function loanRoute(r,env,u,body,json){
 const a=await loanAccess(env,u),db=env.DB,p=new URL(r.url).pathname,m=r.method;
 if(!a.member)err(403,'Empréstimos restritos aos integrantes autorizados do fonUFAL.');
 if(p==='/api/loans/summary'&&m==='GET'){
  const base=a.manage?'':' AND borrower=?',bind=q=>a.manage?db.prepare(q):db.prepare(q).bind(u.email);
  const summary=await bind("SELECT COUNT(*) AS pending FROM loans WHERE status='requested'"+base).first();
  const records=await rows(bind("SELECT id,kind,title,status,pickup,due"+(a.manage?",borrower_name":"")+" FROM loans WHERE status IN('requested','approved','collected')"+base+" ORDER BY CASE status WHEN 'requested' THEN 0 WHEN 'collected' THEN 1 ELSE 2 END, due, id LIMIT 3"));
  return json({pending:summary.pending,records,manage:a.manage});
 }
 if(p==='/api/loans'&&m==='GET'){
  const catalog=await rows(db.prepare('SELECT id,category,name,unit,note,enabled FROM loan_items '+(a.manage?'':'WHERE enabled=1 ')+'ORDER BY category,name,unit'));
  const records=await rows(a.manage?db.prepare('SELECT * FROM loans ORDER BY created_at DESC,id DESC'):db.prepare('SELECT * FROM loans WHERE borrower=? ORDER BY created_at DESC,id DESC').bind(u.email));
  const terms=await db.prepare('SELECT version,body FROM loan_terms WHERE version=?').bind(TERMS_VERSION).first();
  return json({catalog,records,terms,manage:a.manage,today:today()});
 }
 if(p==='/api/loans'&&m==='POST'){
  const b=await body(r),kind=b.kind;if(!['equipment','book'].includes(kind))err(400,'Selecione equipamento ou livro.');
  if(b.accepted!==true||b.terms_version!==TERMS_VERSION)err(400,'Leia e aceite a versão vigente do termo.');
  const pickup=date(b.pickup),due=date(b.due);if(pickup<today()||due<pickup)err(400,'Confira as datas de retirada e devolução.');
  let item=null,title,unit='',reason=clean(b.reason??'',600,kind==='equipment'?3:0);
  if(kind==='equipment'){
   item=await db.prepare('SELECT * FROM loan_items WHERE id=? AND enabled=1').bind(clean(b.item_id,80,1)).first();
   if(!item)err(404,'Equipamento indisponível.');title=item.name;unit=item.unit;
  }else{title=clean(b.title,300,2);}
  const id=crypto.randomUUID();await db.prepare('INSERT INTO loans(id,borrower,borrower_name,kind,item_id,title,unit,pickup,due,reason,terms_version,actor) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').bind(id,u.email,u.name||u.email,kind,item?.id||null,title,unit,pickup,due,reason,TERMS_VERSION,u.email).run();
  return json({ok:true,id});
 }
 if(p==='/api/loans/history'&&m==='GET'){
  const id=clean(new URL(r.url).searchParams.get('id'),80,1),l=await db.prepare('SELECT borrower FROM loans WHERE id=?').bind(id).first();
  if(!l||(!a.manage&&l.borrower!==u.email))err(404,'Empréstimo não encontrado.');
  return json({history:await rows(db.prepare('SELECT actor,status,note,at FROM loan_history WHERE loan_id=? ORDER BY id').bind(id))});
 }
 if(p==='/api/loans/status'&&m==='PUT'){
  const b=await body(r),id=clean(b.id,80,1),l=await db.prepare('SELECT * FROM loans WHERE id=?').bind(id).first();
  if(!l||(!a.manage&&l.borrower!==u.email))err(404,'Empréstimo não encontrado.');
  const action=b.status,allowed=a.manage?{requested:['approved','rejected','cancelled'],approved:['collected','cancelled'],collected:['returned']}:{requested:['cancelled']};
  if(!['approved','rejected','cancelled','collected','returned'].includes(action))err(409,'Transição não permitida.');
  const note=clean(b.note??'',600,action==='rejected'?3:0);
  // A repeated identical decision is a confirmation, never another mutation.
  const same=row=>row&&row.status===action&&row.actor===u.email&&row.note===note&&(a.manage||action==='cancelled');
  if(same(l))return json({ok:true,id,status:action,alreadyApplied:true});
  if(!allowed[l.status]?.includes(action))err(409,'Transição não permitida.');
  if(action==='approved'&&l.due<today())err(409,'O prazo solicitado já terminou.');
  if(action==='collected'&&(l.pickup>today()||l.due<today()))err(409,'A retirada ainda não está prevista para hoje.');
  let confirmed=l.confirmed_unit;if(action==='approved'&&l.kind==='equipment'){const item=await db.prepare('SELECT unit FROM loan_items WHERE id=? AND enabled=1').bind(l.item_id).first();if(!item||item.unit==='Unidade a conferir')err(409,'Identifique a unidade física no catálogo antes de aprovar.');confirmed=item.unit;}
  try{
   // RETURNING identifies the target row, not the aggregate changes including history triggers.
   const result=await db.prepare("UPDATE loans SET status=?,actor=?,note=?,confirmed_unit=?,updated_at=CURRENT_TIMESTAMP,collected_at=CASE WHEN ?='collected' THEN CURRENT_TIMESTAMP ELSE collected_at END,returned_at=CASE WHEN ?='returned' THEN CURRENT_TIMESTAMP ELSE returned_at END WHERE id=? AND status=? RETURNING id,status").bind(action,u.email,note,confirmed,action,action,id,l.status).first();
   if(!result){
    const latest=await db.prepare('SELECT status,actor,note FROM loans WHERE id=?').bind(id).first();
    if(same(latest))return json({ok:true,id,status:action,alreadyApplied:true});
    err(409,'O registro mudou. Atualize a página.');
   }
  }catch(e){if(/loan_conflict/.test(e.message))err(409,'Há outro empréstimo aprovado ou não devolvido para este equipamento no período.');if(/loan_disabled/.test(e.message))err(409,'Equipamento desativado.');if(/loan_unverified/.test(e.message))err(409,'Identifique a unidade física no catálogo antes de aprovar.');if(/loan_transition/.test(e.message))err(409,'O registro mudou.');throw e}
  return json({ok:true,id,status:action,alreadyApplied:false});
 }
 if(p==='/api/loans/catalog'&&m==='PUT'){
  if(!a.manage)err(403,'Catálogo restrito à coordenação.');
  const b=await body(r),name=clean(b.name,180,2),category=clean(b.category,80,2),rawUnit=clean(b.unit,100,1),unit=rawUnit.toLowerCase()==='unidade a conferir'?'Unidade a conferir':rawUnit,note=clean(b.note??'',600),enabled=b.enabled===true?1:0;
  const id=b.id?clean(b.id,80,1):crypto.randomUUID();
  try{if(b.id){const old=await db.prepare('SELECT id FROM loan_items WHERE id=?').bind(id).first();if(!old)err(404,'Equipamento não encontrado.');await db.prepare('UPDATE loan_items SET name=?,category=?,unit=?,note=?,enabled=? WHERE id=?').bind(name,category,unit,note,enabled,id).run()}else await db.prepare('INSERT INTO loan_items(id,category,name,unit,note,enabled) VALUES(?,?,?,?,?,?)').bind(id,category,name,unit,note,enabled).run()}
  catch(e){if(/loan_catalog_busy/.test(e.message))err(409,'Há empréstimo aprovado ou em uso; preserve a identificação e o estado do item.');if(/UNIQUE/i.test(e.message))err(409,'Já existe um registro com esta identificação física. Localize a unidade no catálogo antes de criar outra.');throw e}
  return json({ok:true,id});
 }
 err(404,'Recurso não encontrado.');
}
