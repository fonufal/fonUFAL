// Both integrations run in the existing isolated D1 CI step.
import "./access-requests.miniflare.test.mjs";
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {loanRoute,TERMS_VERSION} from './loans.mjs';
const require=createRequire(import.meta.url);
const pkg=require(process.env.TEMPO_D1_DEPS+'/node_modules/miniflare');
const {Miniflare}=pkg;
function statements(sql){
 let q='',trigger=false;const result=[];
 for(const line of sql.split('\n')){
  const t=line.trim();if(!t||t.startsWith('--'))continue;
  if(!q)trigger=/^CREATE TRIGGER\b/i.test(t);
  q+=(q?'\n':'')+line;
  if(trigger?(/^END;$/i.test(t)||/^CREATE TRIGGER.*\bBEGIN\b.*\bEND;$/i.test(t)):t.endsWith(';')){
   result.push(q);q='';trigger=false;
  }
 }
 assert.equal(q,'');return result;
}
test('Binding D1 local Miniflare: aprovação, retirada, devolução, cancelamento, repetição e unicidade',async()=>{
 const options={modules:true,script:"export default {fetch(){return new Response('isolated loans fixture')}}",d1Databases:{DB:'loans-test'},host:'127.0.0.1',port:0,unsafeRegisterWorker:false};
 const mf=new Miniflare(typeof pkg.convertV4MiniflareOptions==='function'?{...pkg.convertV4MiniflareOptions(options),enableDevRegistry:false,telemetry:{enabled:false}}:options);
 try{
  const db=await mf.getD1Database('DB');
  await db.prepare('CREATE TABLE agenda_members(email TEXT PRIMARY KEY)').run();
  await db.prepare("INSERT INTO agenda_members VALUES ('a@example.test')").run();
  for(const file of ['0014_loans.sql','0015_loan_physical_unit.sql']){
   for(const q of statements(readFileSync(new URL('./migrations/'+file,import.meta.url),'utf8')))await db.prepare(q).run();
  }
  const user={email:'a@example.test',name:'Pessoa fictícia',admin:false},admin={email:'coord@example.test',name:'Coordenação fictícia',admin:true};
  const env={DB:db,CALENDAR_V2_ENABLED:'true',CALENDAR_LOANS_ENABLED:'true',CALENDAR_LOANS_ADMIN_EMAIL:admin.email};
  const call=(u,path='',method='GET',data)=>loanRoute(new Request('https://fixture.test/api/loans'+path,{method,body:data?JSON.stringify(data):undefined}),env,u,r=>r.json(),x=>x);
  const pickup=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Maceio',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const due=new Date(Date.parse(pickup+'T12:00:00Z')+3*86400000).toISOString().slice(0,10);
  const common={pickup,due,accepted:true,terms_version:TERMS_VERSION};
  const item={id:'lf-013',name:'Gravador de ensaio',category:'Áudio',unit:'LF-FICTICIO-001',enabled:true};
  await call(admin,'/catalog','PUT',item);
  await assert.rejects(call(admin,'/catalog','PUT',{...item,id:undefined,name:'Duplicado',unit:' lf-ficticio-001 '}),{status:409});
  const eq=await call(user,'','POST',{...common,kind:'equipment',item_id:item.id,reason:'Ensaio de regressão'});
  const duplicate=await call(user,'','POST',{...common,kind:'equipment',item_id:item.id,reason:'Ensaio de sobreposição'});
  const book=await call(user,'','POST',{...common,kind:'book',title:'Livro fictício'});
  const change=(who,id,status)=>call(who,'/status','PUT',{id,status});
  for(const loan of [eq,book]){
   for(const status of ['approved','collected','returned']){
    assert.deepEqual(await change(admin,loan.id,status),{ok:true,id:loan.id,status,alreadyApplied:false});
    assert.deepEqual(await change(admin,loan.id,status),{ok:true,id:loan.id,status,alreadyApplied:true});
    if(loan===eq&&status==='approved')await assert.rejects(change(admin,duplicate.id,'approved'),{status:409});
   }
   const h=await call(admin,'/history?id='+loan.id);
   assert.deepEqual(h.history.map(x=>x.status),['requested','approved','collected','returned']);
  }
  assert.equal((await change(user,duplicate.id,'cancelled')).alreadyApplied,false);
  assert.equal((await change(user,duplicate.id,'cancelled')).alreadyApplied,true);
  assert.equal((await call(user,'/history?id='+duplicate.id)).history.length,2);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM loan_history').first()).n,10);
 }finally{await mf.dispose()}
});
