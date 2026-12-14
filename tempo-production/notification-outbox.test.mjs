import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {drainNotificationOutbox} from "./notification-outbox.mjs";
const migrations=["0001_initial.sql","0002_notification_outbox.sql"]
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
