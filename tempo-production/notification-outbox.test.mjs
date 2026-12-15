import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {drainNotificationOutbox} from "./notification-outbox.mjs";
const migrations=["0001_initial.sql","0002_notification_outbox.sql","0003_calendar_notifications.sql"]
  .map(p=>readFileSync(new URL("migrations/"+p,import.meta.url),"utf8"));
function fixture(){
  const sqlite=new DatabaseSync(":memory:");
  const db={prepare(q){const stmt=sqlite.prepare(q); let args=[];return {bind(...v){args=v;return this},
    async first(){return stmt.get(...args)??null},async run(){return {meta:{changes:stmt.run(...args).changes}}}
  }}};
  for(const migration of migrations)sqlite.exec(migration);
  sqlite.exec(migrations[1]);
  sqlite.exec("INSERT INTO accounts(email) VALUES('learner@example.test'); INSERT INTO scopes(id,project,semester) VALUES('fixture','Project example','2027.1'); INSERT INTO memberships(scope_id,email) VALUES('fixture','learner@example.test'); INSERT INTO plans(scope_id,email) VALUES('fixture','learner@example.test');");
  const enable=()=>sqlite.exec("UPDATE tempo_notification_settings SET enabled=1 WHERE id=1");
  const change=(status,slots='{}',keepActive=false)=>sqlite.prepare("UPDATE plans SET status=?,slots=?,active_slots=CASE WHEN ? THEN slots ELSE active_slots END,version=version+1 WHERE scope_id='fixture'").run(status,slots,+keepActive);
  const out=()=>sqlite.prepare("SELECT kind,status,plan_version,id,attempts FROM tempo_notification_outbox ORDER BY plan_version").all();
  const ctx={db,mode:"live",testEmails:"learner@example.test",adminEmails:"coordinator@example.test",adminEmail:"coordinator@example.test",appOrigin:"https://tempo.example.test"};
  return {sqlite,db,enable,change,ctx,out};
}
test("disabled producer and consumer produce no side effects, even with transport present",async()=>{
  const x=fixture();x.change("submitted");
  assert.equal(x.out().length,0);
  const prohibited=new Proxy({}, {get(){throw Error("off must not touch D1 or transport");}});
  assert.equal((await drainNotificationOutbox({db:prohibited,transport:prohibited,mode:"off"})).sent,0);
  assert.equal((await drainNotificationOutbox({...x.ctx,transport:prohibited})).sent,0);
});
test("SQL producer snapshots four notifications only once; ordinary unchanged resubmit is silent",()=>{
  const x=fixture();x.enable();
  x.change("submitted",'{"0-1":"p"}');x.change("submitted",'{"0-1":"p"}');
  x.change("approved",'{"0-1":"p"}',true);
  x.change("submitted",'{"0-2":"p"}');
  x.change("revision",'{"0-2":"p"}');
  assert.deepEqual(x.out().map(e=>[e.kind,e.plan_version]),[["submitted",1],["approved",3],["resubmitted",4],["revision",5]]);
  assert.equal(new Set(x.out().map(e=>e.id)).size,4);
  assert.deepEqual(x.sqlite.prepare("PRAGMA foreign_key_check").all(),[]);
});
test("producer is in the same transaction as the plan change",()=>{
  const x=fixture();x.enable();x.sqlite.exec("BEGIN");
  x.change("submitted");
  assert.equal(x.out().length,1);
  x.sqlite.exec("ROLLBACK");
  assert.equal(x.out().length,0);
});
test("dry-run gives synthetic counts without writes or any registered transport",async()=>{
  const x=fixture();x.enable();x.change("submitted");
  const before=x.out();
  const stats=await drainNotificationOutbox({...x.ctx,mode:"dry-run",transport:new Proxy({},{get(){throw Error("dry-run must not touch transport");}})});
  assert.equal(stats.ready,1);assert.equal(stats.sent,0);
  assert.deepEqual(x.out(),before);
});
test("wrong provider contract or coordinator address cannot send; messages only use fixed copy and authorized recipients",async()=>{
  const x=fixture();x.enable();x.change("submitted");x.change("approved","{}",true);
  const got=[];
  const mock={supportsIdempotency:true,async send(p,{signal}){assert.ok(signal instanceof AbortSignal);got.push(p);}};
  await assert.rejects(drainNotificationOutbox({...x.ctx,transport:{...mock,supportsIdempotency:false}}),/Transporte/);
  await assert.rejects(drainNotificationOutbox({...x.ctx,adminEmail:"unlisted@example.test",transport:mock}),/autorizado/);
  assert.equal(got.length,0);
  const good=await drainNotificationOutbox({...x.ctx,transport:mock});
  assert.equal(good.sent,2);
  assert.equal(new Set(got.map(r=>r.to)).size,2);
  assert.deepEqual(new Set(got.map(r=>r.to)),new Set(["coordinator@example.test","learner@example.test"]));
  for(const r of got){assert.match(r.idempotencyKey,/^tempo-v1-[a-f0-9]{32}$/);assert.match(r.text,/https:\/\/tempo\.example\.test\/$/);assert.doesNotMatch(r.text,/learner|fixture/);}
  assert.equal((await drainNotificationOutbox({...x.ctx,transport:mock})).sent,0);
});
test("claimed rows cannot send twice concurrently; uncertain delivery retries same provider key",async()=>{
  const x=fixture();x.enable();x.change("submitted");
  const seen=[], simulatedProvider=new Set();
  const mocked={supportsIdempotency:true,async send(p){seen.push(p.idempotencyKey);simulatedProvider.add(p.idempotencyKey);if(seen.length===1)throw Error("synthetic uncertain outcome");}};
  let now=Date.now();
  const conf={...x.ctx,transport:mocked,now:()=>now};
  const parallel=await Promise.all([drainNotificationOutbox(conf),drainNotificationOutbox(conf)]);
  assert.equal(parallel.reduce((n,s)=>n+s.deferred,0),1);assert.equal(seen.length,1);
  now+=60001;
  const again=await drainNotificationOutbox(conf);
  assert.equal(again.sent,1);assert.equal(seen.length,2);assert.equal(simulatedProvider.size,1);
  assert.equal(x.out()[0].attempts,2);
});
test("membership revocation and non-test membership suppress queued events while closed",async()=>{
  for(const type of ["revoked","closed"]){
    const x=fixture();x.enable();x.change("submitted");x.change("approved","{}",true);
    if(type==="revoked")x.sqlite.exec("DELETE FROM memberships");
    const mock={supportsIdempotency:true,async send(){throw Error("must not call");}};
    const opt=type==="closed"?{testEmails:"other@example.test",enrollmentOpen:false}:{};
    assert.equal((await drainNotificationOutbox({...x.ctx,...opt,transport:mock})).suppressed,2);
    assert.ok(x.out().every(row=>row.status==="suppressed"));
  }
});

const day=86400000, start=Date.UTC(2027,0,10,12);
function calendar(){
  const x=fixture();
  x.sqlite.exec("DELETE FROM plans; DELETE FROM history;");
  x.sqlite.prepare("INSERT INTO tempo_notice_calendar(scope_id,opens_ms,deadline_ms) VALUES('fixture',?,?)").run(start,start+3*day);
  return x;
}
function capture(){
  const got=[];
  return {got, supportsIdempotency:true, async send(p){got.push(p);}};
}
test("calendar notices are per eligible member and once per stage even under concurrent ticks",async()=>{
  const x=calendar(), transport=capture();
  x.sqlite.exec("INSERT INTO accounts(email) VALUES('not-allowed@example.test'); INSERT INTO memberships(scope_id,email) VALUES('fixture','not-allowed@example.test');");
  let t=start-1;
  const cfg={...x.ctx,transport,now:()=>t};
  for(const mode of ["off","dry-run","live"])assert.equal((await drainNotificationOutbox({...cfg,mode})).calendarQueued,0);
  x.enable();
  assert.equal((await drainNotificationOutbox(cfg)).calendarQueued,0);
  t=start;
  const results=await Promise.all([drainNotificationOutbox(cfg),drainNotificationOutbox(cfg)]);
  assert.equal(results.reduce((a,b)=>a+b.sent,0),1);
  assert.equal((await drainNotificationOutbox(cfg)).sent,0);
  t=start+2*day;
  assert.equal((await drainNotificationOutbox(cfg)).sent,1);
  t=start+3*day;
  assert.equal((await drainNotificationOutbox(cfg)).sent,1);
  assert.equal((await drainNotificationOutbox(cfg)).sent,0);
  assert.equal(transport.got.length,3);
  assert.deepEqual(transport.got.map(p=>p.to),Array(3).fill("learner@example.test"));
  assert.deepEqual(transport.got.map(p=>p.subject),["TEMPO: período de planejamento aberto","TEMPO: prazo de submissão próximo","TEMPO: planejamento ainda não submetido"]);
  assert.equal(new Set(transport.got.map(p=>p.idempotencyKey)).size,3);
  assert.ok(transport.got.every(p=>p.idempotencyKey.startsWith("tempo-calendar-v1-")&&!p.text.includes(p.to)));
  assert.deepEqual(x.sqlite.prepare("PRAGMA foreign_key_check").all(),[]);
});
test("queued calendar reminder is suppressed after submission, including subsequent edits in draft",async()=>{
  const x=calendar(); x.enable();
  let t=start+2*day;
  const attempted=capture(), original=attempted.send.bind(attempted);
  attempted.send=async p=>{await original(p);throw Error("synthetic timeout");};
  const cfg={...x.ctx,transport:attempted,now:()=>t};
  assert.equal((await drainNotificationOutbox(cfg)).deferred,1);
  x.sqlite.exec("INSERT INTO plans(scope_id,email) VALUES('fixture','learner@example.test');");
  x.change("submitted"); x.change("draft");
  const good=capture();
  t+=60001;
  assert.equal((await drainNotificationOutbox({...cfg,transport:good})).suppressed,1);
  t=start+3*day;
  assert.equal((await drainNotificationOutbox({...cfg,transport:good})).calendarQueued,0);
  assert.equal(good.got.filter(p=>p.idempotencyKey.startsWith("tempo-calendar-v1-")).length,0);
});
test("closed semesters and expired calendar windows do not produce mail",async()=>{
  const x=calendar(), transport=capture();
  x.enable();x.sqlite.exec("UPDATE scopes SET open=0");
  const cfg={...x.ctx,transport,now:()=>start};
  assert.equal((await drainNotificationOutbox(cfg)).sent,0);
  x.sqlite.exec("UPDATE scopes SET open=1");
  assert.equal((await drainNotificationOutbox({...cfg,now:()=>start+4*day})).sent,0);
  assert.equal(transport.got.length,0);
});
test("real Worker schedule entrypoint stays off; only uses credential-free mock binding after opt-in",async()=>{
  const {default:worker}=await import("./worker.mjs");
  const x=calendar();let job;
  const guard=new Proxy({TEMPO_EMAIL_MODE:"off",TEMPO_AGENDA_ENABLED:"false",ACCESS_REQUESTS_STORAGE_READY:"false"},{get(o,k){if(!Object.hasOwn(o,k))throw Error("Off mode must not touch any dependency.");return o[k];}});
  worker.scheduled({},guard,{waitUntil(p){job=p;}});
  const results=await job;
  assert.equal(results.length,4);
  assert.equal(results[0].sent,0);
  assert.equal(results[1],undefined);
  assert.equal(results[2],0);
  assert.equal(results[3],0);
  // A failing scheduled task must not be reported as successful; no sensitive
  // exception detail is propagated, and the other independent jobs still settle.
  worker.scheduled({}, {...guard,ACCESS_REQUESTS_STORAGE_READY:"true",DB:{prepare(){throw Error("synthetic private detail")}}},{waitUntil(p){job=p;}});
  await assert.rejects(job,e=>e.message==="Scheduled task failed: access_retention");
  const {runScheduledNotifications}=await import("./institutional-notifications.mjs");
  const env={DB:x.db,TEMPO_EMAIL_MODE:"live",APP_ORIGIN:x.ctx.appOrigin,TEMPO_TEST_EMAILS:x.ctx.testEmails,
    ADMIN_EMAILS:x.ctx.adminEmails,TEMPO_NOTIFICATION_ADMIN:x.ctx.adminEmail,TEMPO_ENROLLMENT_OPEN:"false"};
  assert.equal((await runScheduledNotifications(env,()=>start)).sent,0);
  x.enable();
  await assert.rejects(runScheduledNotifications(env,()=>start),/não homologado/);
  const requests=[];
  env.TEMPO_MAILER_IDEMPOTENT="true";
  let ack=false;
  env.TEMPO_MAILER={async fetch(req){
    const p=await req.json();
    assert.equal(req.url,"https://tempo-mailer.internal/send");
    assert.equal(req.method,"POST"); assert.equal(req.redirect,"error");
    assert.equal(req.headers.get("idempotency-key"),p.idempotencyKey);
    assert.equal(req.headers.has("authorization"),false);
    assert.equal(p.to,"learner@example.test");
    requests.push(p);
    return Response.json({accepted:ack,idempotencyKey:p.idempotencyKey});
  }};
  assert.equal((await runScheduledNotifications(env,()=>start)).deferred,1);
  ack=true;
  assert.equal((await runScheduledNotifications(env,()=>start+60001)).sent,1);
  assert.equal(requests.length,2);
  assert.equal(requests[0].idempotencyKey,requests[1].idempotencyKey);
});
