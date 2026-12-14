// No public route, timer, credentials, vendor SDK, or implicit environment transport.
const day=86400000, lease=120000, maxAttempts=6;
const backoff=[60000,300000,900000,3600000,14400000];
const validEmail=e=>typeof e==="string"&&e.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
const readySql="((status='queued' AND available_ms<=?) OR (status='claimed' AND lease_until_ms<=?))";
const titles={
  submitted:"TEMPO: planejamento enviado para homologação",
  resubmitted:"TEMPO: alteração de planejamento para homologação",
  approved:"TEMPO: planejamento homologado",
  revision:"TEMPO: ajustes solicitados no planejamento"
};
const instructions={
  submitted:"Há um planejamento para revisar no painel da coordenação.",
  resubmitted:"Há uma alteração de planejamento para revisar no painel da coordenação.",
  approved:"Seu planejamento foi homologado. Consulte a grade vigente no painel.",
  revision:"A coordenação solicitou ajustes. Consulte as orientações no painel."
};
const student=x=>x.kind==="approved"||x.kind==="revision";
function config(opts){
  const app=new URL(opts.appOrigin);
  if(app.protocol!=="https:"||app.origin!==opts.appOrigin)throw Error("Origem canônica HTTPS inválida.");
  const admin=String(opts.adminEmail||"").trim().toLowerCase();
  const allow=String(opts.adminEmails||"").toLowerCase().split(",").map(s=>s.trim());
  if(!validEmail(admin)||!allow.includes(admin))throw Error("Destinatário institucional não autorizado.");
  if(opts.transport?.supportsIdempotency!==true||typeof opts.transport.send!=="function")throw Error("Transporte idempotente não configurado.");
  const testing=String(opts.testEmails||"").toLowerCase().split(",").map(s=>s.trim()).filter(validEmail);
  return {appOrigin:app.origin,admin,transport:opts.transport,testing,enrollmentOpen:opts.enrollmentOpen===true};
}
async function finish(db,row,status,ts,available=0){
  const update=await db.prepare("UPDATE tempo_notification_outbox SET status=?,lease_id=NULL,lease_until_ms=NULL,available_ms=?,delivered_ms=? WHERE id=? AND lease_id=? AND status='claimed'")
    .bind(status,available,status==="sent"?ts:null,row.id,row.lease_id).run();
  return update.meta.changes===1;
}
async function claim(db,ts){
  const id=crypto.randomUUID();
  return db.prepare("UPDATE tempo_notification_outbox SET status='claimed',lease_id=?,lease_until_ms=?,attempts=attempts+1 WHERE id=(SELECT id FROM tempo_notification_outbox WHERE "+readySql+" AND attempts<? AND created_ms>? ORDER BY created_ms,id LIMIT 1) AND (SELECT enabled FROM tempo_notification_settings WHERE id=1)=1 RETURNING id,scope_id,student_email,kind,attempts,lease_id")
    .bind(id,ts+lease,ts,ts,maxAttempts,ts-day).first();
}
/**
 * Only an operator-controlled caller may supply opts. "off"/unknown mode never touches
 * D1 or transport. "dry-run" returns counts without claiming, writing, or sending.
 * "live" requires BOTH the D1 enabled flag and an injected transport implementing
 * send({to,subject,text,idempotencyKey},{signal}) with >=24h idempotency retention.
 */
export async function drainNotificationOutbox(opts={}){
  const result={ready:0,claimed:0,sent:0,deferred:0,failed:0,suppressed:0,skipped:0};
  if(opts.mode!=="dry-run"&&opts.mode!=="live")return result;
  const db=opts.db, now=opts.now??Date.now;
  if((await db.prepare("SELECT enabled FROM tempo_notification_settings WHERE id=1").first())?.enabled!==1)return result;
  let ts=now();
  if(opts.mode==="dry-run"){
    const row=await db.prepare("SELECT COUNT(*) AS ready FROM tempo_notification_outbox WHERE "+readySql+" AND attempts<? AND created_ms>?").bind(ts,ts,maxAttempts,ts-day).first();
    result.ready=row?.ready??0;
    return result;
  }
  const cfg=config(opts), limit=Math.min(Math.max(Number.isInteger(opts.limit)?opts.limit:10,1),20);
  await db.prepare("UPDATE tempo_notification_outbox SET status='failed',lease_id=NULL,lease_until_ms=NULL WHERE (status='queued' OR (status='claimed' AND lease_until_ms<=?)) AND (attempts>=? OR created_ms<=?)").bind(ts,maxAttempts,ts-day).run();
  for(let i=0;i<limit;i++){
    ts=now();
    const row=await claim(db,ts);
    if(!row)break;
    result.claimed++;
    const active=(await db.prepare("SELECT enabled FROM tempo_notification_settings WHERE id=1").first())?.enabled===1;
    if(!active){await finish(db,row,"queued",now());result.skipped++;break;}
    const isStudent=student(row), to=isStudent?row.student_email:cfg.admin;
    if(!validEmail(to)||!Object.hasOwn(titles,row.kind)||
        (!cfg.enrollmentOpen&&!cfg.testing.includes(row.student_email))||
        !await db.prepare("SELECT 1 FROM memberships WHERE scope_id=? AND email=?").bind(row.scope_id,row.student_email).first()){
      if(await finish(db,row,"suppressed",now()))result.suppressed++;
      else result.skipped++;
      continue;
    }
    try {
      await cfg.transport.send({to,subject:titles[row.kind],
        text:instructions[row.kind]+"\n\n"+cfg.appOrigin+"/",idempotencyKey:"tempo-v1-"+row.id},
        {signal:AbortSignal.timeout(30000)});
    } catch {
      const exhausted=row.attempts>=maxAttempts, retryAt=now()+(backoff[row.attempts-1]??0);
      if(await finish(db,row,exhausted?"failed":"queued",now(),exhausted?0:retryAt))
        result[exhausted?"failed":"deferred"]++;
      else result.skipped++;
      continue;
    }
    if(await finish(db,row,"sent",now()))result.sent++;
    else result.skipped++;
  }
  return result;
}
