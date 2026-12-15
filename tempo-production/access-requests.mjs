const day=86400000, retry=600000, noticeWindow=23*3600000, idPattern=/^[a-f0-9-]{36}$/;
const esc=s=>String(s??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
const fail=(status,message)=>{throw Object.assign(new Error(message),{status})};
// Storage readiness is separate from accepting new requests. The fallback supports
// existing isolated fixtures/configurations that predate the explicit readiness flag.
export const accessStorageReady=env=>env.ACCESS_REQUESTS_STORAGE_READY===undefined?env.ACCESS_REQUESTS_ENABLED==='true':env.ACCESS_REQUESTS_STORAGE_READY==='true';
export const accessAdministrationOn=env=>accessStorageReady(env)&&env.TEMPO_AGENDA_ENABLED==='true';
export const accessRequestsOn=env=>accessAdministrationOn(env)&&env.ACCESS_REQUESTS_ENABLED==='true';
const approvedJoin=" FROM access_requests r JOIN accounts a ON a.email=r.email AND a.sub=r.google_sub JOIN agenda_members m ON m.email=r.email WHERE r.state='approved'";
export async function approvedAccessEmails(env){
 if(!accessAdministrationOn(env))return new Set();
 return new Set((await env.DB.prepare("SELECT r.email"+approvedJoin).all()).results.map(r=>r.email));
}
export function agendaRemovalRevocation(env,actor,email,now=Date.now()){
 return accessStorageReady(env)?[env.DB.prepare("UPDATE access_requests SET state='revoked',decided_at=?,decided_by=? WHERE email=? AND state='approved'").bind(now,actor.email,email)]:[];
}
export async function accessRequestApproved(env,email){
 return accessAdministrationOn(env)&&!!await env.DB.prepare("SELECT 1"+approvedJoin+" AND r.email=?").bind(email).first();
}
export async function purgeDeniedAccessRequests(env,{now=Date.now()}={}){
 if(!accessStorageReady(env))return 0;
 const {meta}=await env.DB.prepare("DELETE FROM access_requests WHERE state='denied' AND decided_at IS NOT NULL AND decided_at<=?").bind(now-90*day).run();
 return meta.changes;
}
export async function registerAccessRequest(env,info,{now=Date.now(),makeId=()=>crypto.randomUUID()}={}){
 if(!accessRequestsOn(env)||info.email_verified!==true||!info.email||!info.sub)fail(403,'Solicitação indisponível.');
 const db=env.DB;
 // Keep the old revocation and its identifier; a new verified request receives a new link.
 // The rate cap counts archived requests too. All writes in this batch are atomic.
 const cap="(SELECT count(*) FROM access_requests WHERE created_at>=?)+(SELECT count(*) FROM access_request_revocations WHERE created_at>=?)<30";
 const cutoff=now-day;
 await db.batch([
  db.prepare("DELETE FROM access_requests WHERE email=? AND google_sub=? AND state='denied' AND decided_at<=?").bind(info.email,info.sub,now-90*day),
  db.prepare("INSERT INTO access_request_revocations(id,email,google_sub,display_name,created_at,decided_at,decided_by,notice_sent_at,notice_provider_id) SELECT id,email,google_sub,display_name,created_at,decided_at,decided_by,notice_sent_at,notice_provider_id FROM access_requests WHERE email=? AND google_sub=? AND state='revoked' AND "+cap).bind(info.email,info.sub,cutoff,cutoff),
  db.prepare("DELETE FROM access_requests WHERE email=? AND google_sub=? AND state='revoked' AND EXISTS(SELECT 1 FROM access_request_revocations h WHERE h.id=access_requests.id)").bind(info.email,info.sub),
  db.prepare("INSERT OR IGNORE INTO access_requests(id,email,google_sub,display_name,created_at) SELECT ?,?,?,?,? WHERE "+cap).bind(makeId(),info.email,info.sub,String(info.name||'').slice(0,160),now,cutoff,cutoff)
 ]);
 return db.prepare("SELECT id,email,display_name,state,decided_at,notice_sent_at,notice_attempts FROM access_requests WHERE email=? AND google_sub=?").bind(info.email,info.sub).first();
}
export async function sendAccessRequestNotice(env,row,{send=fetch,now=Date.now(),isAdmin=()=>false}={}){
 const to=String(env.ACCESS_REQUESTS_NOTIFY_TO||'').trim().toLowerCase();
 if(!row||row.state!=='pending'||row.notice_sent_at||env.ACCESS_REQUESTS_EMAIL_MODE!=='resend'||!env.ACCESS_REQUESTS_RESEND_KEY||!env.ACCESS_REQUESTS_FROM||!isAdmin(to))return false;
 const db=env.DB;
 // Claim before calling the provider; retry only within its idempotency period.
 const claim=await db.prepare("UPDATE access_requests SET notice_attempt_at=?,notice_first_attempt_at=COALESCE(notice_first_attempt_at,?),notice_attempts=notice_attempts+1 WHERE id=? AND state='pending' AND notice_sent_at IS NULL AND notice_attempts<3 AND (notice_attempt_at IS NULL OR (notice_attempt_at<=? AND notice_first_attempt_at>=?)) RETURNING id").bind(now,now,row.id,now-retry,now-noticeWindow).first();
 if(!claim)return false;
 try{
  const link=new URL('/access/requests?request='+encodeURIComponent(row.id),env.APP_ORIGIN).href;
  const reviewText='Uma conta Google verificada pediu acesso ao Calendário. A identidade aparece somente no painel da coordenação.\n\nAprovar: '+link+'&intent=approve\nRecusar: '+link+'&intent=deny\n\nOs links abrem o pedido e exigem confirmação na sua sessão de coordenação. Nada é liberado apenas por abrir o link.';
  const response=await send('https://api.resend.com/emails',{method:'POST',redirect:'error',signal:AbortSignal.timeout(5000),headers:{Authorization:'Bearer '+env.ACCESS_REQUESTS_RESEND_KEY,'Content-Type':'application/json','Idempotency-Key':'fonufal-access/'+row.id},body:JSON.stringify({from:env.ACCESS_REQUESTS_FROM,to:[to],subject:'Calendário fonUFAL: nova solicitação de acesso',text:reviewText})});
  if(!response.ok)return false;
  // HTTP acceptance is not delivery. Preserve the provider correlation ID when
  // present, but do not mark a message as delivered without provider evidence.
  const receipt=await response.json().catch(()=>null);
  const providerId=typeof receipt?.id==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(receipt.id)?receipt.id:null;
  await db.prepare("UPDATE access_requests SET notice_sent_at=?,notice_provider_id=? WHERE id=? AND notice_sent_at IS NULL").bind(now,providerId,row.id).run();
  return true;
 }catch{return false}
}
// Independent, bounded scheduled retry. No duplicate after provider acknowledgement;
 // Resend idempotency key remains stable for the whole 23-hour retry window.
export async function retryAccessRequestNotices(env,{now=Date.now(),send=fetch,isAdmin=()=>false}={}){
 if(!accessAdministrationOn(env)||env.ACCESS_REQUESTS_EMAIL_MODE!=='resend'||!env.ACCESS_REQUESTS_RESEND_KEY||!env.ACCESS_REQUESTS_FROM||!isAdmin(String(env.ACCESS_REQUESTS_NOTIFY_TO||'').trim().toLowerCase()))return 0;
 const rows=(await env.DB.prepare("SELECT id,state,notice_sent_at FROM access_requests WHERE state='pending' AND notice_sent_at IS NULL AND notice_attempts<3 AND (notice_attempt_at IS NULL OR (notice_attempt_at<=? AND notice_first_attempt_at>=?)) ORDER BY created_at LIMIT 10").bind(now-retry,now-noticeWindow).all()).results;
 const results=await Promise.allSettled(rows.map(row=>sendAccessRequestNotice(env,row,{now,send,isAdmin})));
 return results.filter(x=>x.status==='fulfilled'&&x.value).length;
}
export async function decideAccessRequest(env,actor,id,value,{now=Date.now()}={}){
 if(!actor?.admin)fail(403,'Acesso restrito à coordenação.');
 if(!idPattern.test(id)||!['approve','deny','revoke'].includes(value))fail(400,'Decisão inválida.');
 const db=env.DB;
 if(value==='deny'){
  const row=await db.prepare("UPDATE access_requests SET state='denied',decided_at=?,decided_by=? WHERE id=? AND state='pending' RETURNING id").bind(now,actor.email,id).first();
  return !!row;
 }
 if(value==='revoke'){
  const active=await db.prepare("SELECT email FROM access_requests WHERE id=? AND state='approved'").bind(id).first();
  if(!active)return false;
  // Disable the dynamic grant immediately; leave independently authorized memberships intact.
  await db.batch([
   db.prepare("UPDATE access_requests SET state='revoked',decided_at=?,decided_by=? WHERE id=? AND state='approved'").bind(now,actor.email,id),
   db.prepare('DELETE FROM sessions WHERE email=?').bind(active.email)
  ]);return true;
 }
 // Every write uses the same pending request and an identity-consistency check; D1 batch is atomic.
 await db.batch([
  db.prepare("INSERT OR IGNORE INTO accounts(email,sub,name) SELECT email,google_sub,display_name FROM access_requests WHERE id=? AND state='pending'").bind(id),
  db.prepare("UPDATE accounts SET sub=(SELECT google_sub FROM access_requests WHERE id=?) WHERE sub IS NULL AND email=(SELECT email FROM access_requests WHERE id=? AND state='pending') AND NOT EXISTS(SELECT 1 FROM accounts WHERE sub=(SELECT google_sub FROM access_requests WHERE id=?))").bind(id,id,id),
  db.prepare("INSERT OR IGNORE INTO agenda_members(email) SELECT r.email FROM access_requests r JOIN accounts a ON a.email=r.email AND a.sub=r.google_sub WHERE r.id=? AND r.state='pending'").bind(id),
  db.prepare("UPDATE access_requests SET state='approved',decided_at=?,decided_by=? WHERE id=? AND state='pending' AND EXISTS(SELECT 1 FROM accounts a JOIN agenda_members m ON m.email=a.email WHERE a.email=access_requests.email AND a.sub=access_requests.google_sub)").bind(now,actor.email,id)
 ]);
 return !!await db.prepare("SELECT 1 FROM access_requests WHERE id=? AND state='approved'").bind(id).first();
}
export function accessPage(title,markup,status=200){
 // Preserve Origin on same-site native form POSTs; never send a cross-origin Referer.
 return new Response('<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>'+esc(title)+' | Calendário fonUFAL</title><link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/calendar.css"><link rel="stylesheet" href="/clean.css"><body class="calendar-v2"><a class="skip-link" href="#main">Ir para o conteúdo</a><header><div class="top"><div class="brand"><img src="/fonufal.svg" alt="fonUFAL"><span>Calendário</span></div></div></header><main id="main" tabindex="-1"><section class="panel"><h1>'+esc(title)+'</h1>'+markup+'</section></main></body></html>',{status,headers:{'Content-Type':'text/html; charset=UTF-8','Cache-Control':'no-store','Referrer-Policy':'same-origin','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Content-Security-Policy':"default-src 'none'; style-src 'self'; img-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"}});
}
export async function accessQueue(env,id,note=''){
 const db=env.DB;
 const rows=idPattern.test(id||'')?(await db.prepare("SELECT id,email,display_name,state,notice_sent_at,notice_attempts,notice_provider_id FROM access_requests WHERE id=? UNION ALL SELECT id,email,display_name,'revoked' AS state,notice_sent_at,0,notice_provider_id FROM access_request_revocations WHERE id=?").bind(id,id).all()).results:
  (await db.prepare("SELECT id,email,display_name,state,notice_sent_at,notice_attempts,notice_provider_id FROM access_requests WHERE state IN ('pending','approved','denied','revoked') ORDER BY state='pending' DESC,created_at DESC LIMIT 100").all()).results;
 const labels={pending:'Aguardando decisão',approved:'Aprovado',denied:'Recusado',revoked:'Revogado'};
 const records=rows.map(r=>'<article class="panel"><h2>'+esc(r.display_name||'Conta Google verificada')+'</h2><p>'+esc(r.email)+'</p><p>'+labels[r.state]+'</p>'+(r.notice_sent_at?'<p>Aviso aceito pelo provedor de e-mail; entrega não verificada pelo Calendário.</p>'+(r.notice_provider_id?'<p>Identificador para conferência no Resend: <code>'+esc(r.notice_provider_id)+'</code></p>':''):r.state==='pending'?'<p>O provedor ainda não confirmou a aceitação do aviso. Tentativas: '+r.notice_attempts+'/3. O pedido permanece disponível para decisão.</p>':'')+(r.state==='pending'||r.state==='approved'?'<form method="post" action="/access/requests"><input name="id" type="hidden" value="'+esc(r.id)+'">'+(r.state==='pending'?'<button class="primary" name="decision" value="approve">Aprovar</button> <button name="decision" value="deny">Recusar</button>':'<button name="decision" value="revoke">Revogar aprovação</button>')+'</form>':'')+'</article>').join('');
 return accessPage('Solicitações de acesso',(!accessRequestsOn(env)?'<p>Recebimento de novos pedidos pausado. Acessos já aprovados e decisões administrativas continuam disponíveis.</p>':'')+(note?'<p role="status">'+esc(note)+'</p>':'')+(records||'<p>Nenhuma solicitação disponível.</p>')+'<p><a href="/access/requests">Ver solicitações</a> · <a href="/">Voltar ao Calendário</a></p>');
}
