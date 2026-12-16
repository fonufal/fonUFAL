import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import worker from './worker.mjs';

const origin='https://planning-fixture.example.test',member='member@example.test',admin='admin@example.test';
const own='/api/plan?scope=a',review='/api/admin/review?scope=a';
const schema=new URL('./migrations/',import.meta.url);
const entries=readdirSync(schema).filter(n=>n.endsWith('.sql')).sort();
const hash=s=>createHash('sha256').update(s).digest('hex');
const slots=n=>Object.fromEntries(Array.from({length:n},(_,i)=>['0-'+i,'p']));
const token={member:'1'.repeat(64),admin:'2'.repeat(64)};
const modern=sql=>{
 const wrap=(q,a=[])=>({bind:(...v)=>wrap(q,v),first:async()=>sql.prepare(q).get(...a)||null,all:async()=>({results:sql.prepare(q).all(...a)}),run:async()=>sql.prepare(q).run(...a)});
 return {DB:{prepare:q=>wrap(q)},APP_ORIGIN:origin,CALENDAR_V2_ENABLED:'true',TEMPO_ENROLLMENT_OPEN:'false',TEMPO_TEST_EMAILS:member,ADMIN_EMAILS:admin};
};
async function call(env,path,status,body,who='member'){
 const headers={Cookie:'__Host-tempo='+token[who]};
 if(body){headers.Origin=origin;headers['Content-Type']='application/json';}
 const result=await worker.fetch(new Request(origin+path,{method:body?'PUT':'GET',headers,body:body&&JSON.stringify(body)}),env);
 const data=await result.json();
 assert.equal(result.status,status,JSON.stringify(data));
 return data;
}
function fixture(){
 const sql=new DatabaseSync(':memory:');
 for(const n of entries.filter(n=>n<'0019'))sql.exec(readFileSync(new URL(n,schema),'utf8'));
 sql.exec("INSERT INTO accounts(email,name) VALUES ('member@example.test','Pessoa Fictícia'),('admin@example.test','Coordenação Fictícia');INSERT INTO scopes(id,project,semester) VALUES ('a','Projeto A','2026.2'),('b','Projeto B','2026.2');INSERT INTO memberships(scope_id,email) VALUES ('a','member@example.test'),('b','member@example.test');INSERT INTO plans(scope_id,email) VALUES ('a','member@example.test');UPDATE plans SET slots='{\"1-10\":\"p\"}',active_slots='{\"1-10\":\"p\"}',status='approved',version=1 WHERE scope_id='a';");
 for(const [who,email] of [['member',member],['admin',admin]])sql.prepare('INSERT INTO sessions(hash,email,expires) VALUES(?,?,?)').run(hash(token[who]),email,Date.now()+600000);
 const orig=sql.prepare('SELECT id,version,slots,active_slots,status,updated,note FROM history').all();
 sql.exec(readFileSync(new URL(entries.find(n=>n.startsWith('0019')),schema),'utf8'));
 assert.deepEqual(sql.prepare('SELECT id,version,slots,active_slots,status,updated,note FROM history').all(),orig);
 return {sql,env:modern(sql),orig};
}
test('vínculo vigente sem perfil confirma, depois IC preserva e homologa apenas a nova grade',async()=>{
 const {sql,env}=fixture();
 const start=await call(env,own,200);assert.equal(start.plan.version,1);assert.equal(start.plan.active_source,null);
 const draft=await call(env,own,200,{version:1,slots:slots(1),status:'draft'});assert.equal(draft.status,'draft');assert.match(draft.updated,/^20\d\d-\d\d-\d\d \d\d:\d\d:\d\d$/);
 assert.deepEqual((await call(env,own,200)).plan.active_slots,start.plan.active_slots);
 const yes=await call(env,own,200,{version:draft.version,slots:slots(1),status:'confirmed'});assert.equal(yes.status,'confirmed');
 const confirmed=await call(env,own,200);assert.equal(confirmed.plan.version_source,'self_confirmed');assert.equal(confirmed.plan.active_source,'self_confirmed');assert.equal(confirmed.plan.active_at,yes.updated);
 await call(env,review,409,{email:member,version:yes.version,action:'approve'},'admin');
 sql.exec("INSERT INTO calendar_profiles(scope_id,email,role) VALUES('a','member@example.test','ic')");
 assert.deepEqual((await call(env,own,200)).plan,confirmed.plan);
 await call(env,own,409,{version:yes.version,slots:slots(40),status:'confirmed'});
 await call(env,own,400,{version:yes.version,slots:slots(39),status:'submitted'});
 const pending=await call(env,own,200,{version:yes.version,slots:slots(40),status:'submitted'});
 const awaiting=await call(env,own,200);assert.equal(awaiting.plan.status,'submitted');assert.equal(awaiting.plan.active_source,'self_confirmed');assert.deepEqual(awaiting.plan.active_slots,slots(1));
 await call(env,review,200,{email:member,version:pending.version,action:'approve'},'admin');
 const end=await call(env,own,200);assert.equal(end.plan.active_source,'coordination_approved');assert.deepEqual(end.plan.active_slots,slots(40));assert.equal(end.history.find(h=>h.version===yes.version).version_source,'self_confirmed');
 assert.equal(sql.prepare("SELECT COUNT(*) n FROM tempo_notification_outbox").get().n,0);
});
test('versão concorrente, vínculo revogado, semestre encerrado e bolsas ambíguas não são contornados',async()=>{
 const {sql,env}=fixture();
 await call(env,own,409,{version:0,slots:{},status:'confirmed'});
 sql.exec("UPDATE scopes SET open=0 WHERE id='a'");
 await call(env,own,409,{version:1,slots:{},status:'confirmed'});
 sql.exec("UPDATE scopes SET open=1 WHERE id='a';INSERT INTO calendar_profiles(scope_id,email,role) VALUES('a','member@example.test','ic'),('b','member@example.test','ic')");
 const draft=await call(env,own,200,{version:1,slots:slots(40),status:'draft'});
 await call(env,own,409,{version:draft.version,slots:slots(40),status:'submitted'});
 sql.exec("DELETE FROM memberships WHERE scope_id='a'");
 await call(env,own,403,{version:draft.version,slots:slots(40),status:'confirmed'});
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM history').get().n,3);
});
test('escritor anterior grava normalmente sem herdar a proveniência da nova versão',async()=>{
 const {sql,env}=fixture();
 const y=await call(env,own,200,{version:1,slots:slots(1),status:'confirmed'});
 assert.equal(sql.prepare("SELECT pending_version_source FROM plans WHERE scope_id='a'").get().pending_version_source,null);
 // Old Worker statements do not supply pending_version_source.
 sql.exec("UPDATE plans SET slots='{}',active_slots='{}',status='approved',version=version+1 WHERE scope_id='a';");
 const r=await call(env,own,200);
 assert.equal(r.plan.version,y.version+1);assert.equal(r.plan.version_source,null);assert.equal(r.plan.active_source,null);
 assert.equal(r.history.find(x=>x.version===y.version).version_source,'self_confirmed');
});

test('confirmação individual nunca enfileira notificação de homologação',async()=>{
 const {sql,env}=fixture();
 // A situação submetida pode anteceder uma correção administrativa do perfil.
 sql.exec("UPDATE plans SET status='submitted',version=2 WHERE scope_id='a';UPDATE tempo_notification_settings SET enabled=1");
 const confirmed=await call(env,own,200,{version:2,slots:slots(1),status:'confirmed'});
 assert.equal(confirmed.status,'confirmed');
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM tempo_notification_outbox').get().n,0);
 assert.equal((await call(env,own,200)).plan.active_source,'self_confirmed');
});
