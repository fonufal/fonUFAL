import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {loanRoute,loanAccess,TERMS_VERSION} from './loans.mjs';
const a={email:'a@example.org',name:'Pessoa A',admin:false},b={email:'b@example.org',name:'Pessoa B',admin:false},outsider={email:'outside@example.org',name:'Pessoa C',admin:false},manager={email:'owner@example.org',name:'Coordenação',admin:true},otherAdmin={email:'other@example.org',name:'Outra coordenação',admin:true};
function setup(){
 const sql=new DatabaseSync(':memory:');
 for(const n of ['0001_initial.sql','0004_agenda.sql','0005_group.sql','0014_loans.sql','0015_loan_physical_unit.sql'])sql.exec(readFileSync(new URL('./migrations/'+n,import.meta.url),'utf8'));
 for(const u of [a,b,outsider,manager,otherAdmin])sql.prepare('INSERT INTO accounts(email,name) VALUES (?,?)').run(u.email,u.name);
 for(const u of [a,b])sql.prepare('INSERT INTO agenda_members(email) VALUES(?)').run(u.email);
 sql.exec("INSERT INTO scopes(id,project,semester) VALUES ('scope','Projeto','2027.1');INSERT INTO memberships(scope_id,email) VALUES ('scope','outside@example.org')");
 const wrap=(q,args=[])=>({bind:(...x)=>wrap(q,x),first:async()=>sql.prepare(q).get(...args)||null,all:async()=>({results:sql.prepare(q).all(...args)}),run:async()=>{const before=sql.prepare('SELECT total_changes() n').get().n;const result=sql.prepare(q).run(...args);return {...result,success:true,meta:{changes:sql.prepare('SELECT total_changes() n').get().n-before}}}});
 const env={DB:{prepare:q=>wrap(q)},CALENDAR_V2_ENABLED:'true',CALENDAR_LOANS_ENABLED:'true',CALENDAR_LOANS_ADMIN_EMAIL:manager.email};
 const call=(u,path='',method='GET',data)=>loanRoute(new Request('https://example.org/api/loans'+path,{method,body:data?JSON.stringify(data):undefined}),env,u,r=>r.json(),x=>x);
 const day=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Maceio',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const due=new Date(Date.parse(day+'T12:00:00Z')+3*86400000).toISOString().slice(0,10);
 const request={kind:'equipment',item_id:'lf-013',pickup:day,due,reason:'Coleta de dados',accepted:true,terms_version:TERMS_VERSION};
 return {sql,env,call,request,day,due};
}
test('Empréstimos: grupo autorizado e coordenação exclusiva; projeto e outros admins não bastam',async()=>{
 const {call,env,sql}=setup();assert.deepEqual(await loanAccess(env,a),{member:true,manage:false});assert.deepEqual(await loanAccess(env,manager),{member:true,manage:true});
 assert.equal((await loanAccess({...env,CALENDAR_LOANS_ENABLED:'false'},a)).member,false);
 assert.equal((await loanAccess(env,otherAdmin)).manage,false);
 await assert.rejects(call(outsider),{status:403});await assert.rejects(call(otherAdmin),{status:403});
 const c=await call(a),all=await call(manager);assert.equal(all.catalog.length,59);assert.ok(c.catalog.length<59);assert.ok(c.catalog.every(x=>x.enabled===1));
 assert.ok(all.catalog.some(x=>x.name.includes('DPA')&&x.enabled===0));assert.ok(!c.catalog.some(x=>x.name.includes('DPA')));
 sql.prepare('DELETE FROM agenda_members WHERE email=?').run(a.email);
 await assert.rejects(call(a),{status:403});
});
test('Solicitação: aceite explícito/versionado, datas válidas, justificativa e livro por título livre',async()=>{
 const {call,sql,request}=setup();
 for(const invalid of [{...request,accepted:false},{...request,terms_version:'old'},{...request,reason:''},{...request,due:'2020-01-01'},{...request,pickup:'2030-02-31'},{...request,kind:'other'}])await assert.rejects(call(a,'','POST',invalid),{status:400});
 await assert.rejects(call(a,'','POST',{...request,item_id:'lf-014'}),{status:404});
 const x=await call(a,'','POST',request),y=await call(b,'','POST',{...request,kind:'book',title:'Manual de fonética',reason:''});
 assert.equal((await call(a)).records.length,1);assert.equal((await call(b)).records[0].title,'Manual de fonética');assert.equal((await call(manager)).records.length,2);
 assert.equal(sql.prepare('SELECT terms_version FROM loans WHERE id=?').get(x.id).terms_version,TERMS_VERSION);
 assert.ok(sql.prepare('SELECT accepted_at FROM loans WHERE id=?').get(x.id).accepted_at);
 assert.throws(()=>sql.exec("UPDATE loan_terms SET body='alterado'"),/immutable_terms/);
 assert.throws(()=>sql.prepare('UPDATE loans SET borrower=? WHERE id=?').run(b.email,x.id),/immutable_loan/);
 await assert.rejects(call(b,'/history?id='+x.id),{status:404});
 assert.equal((await call(a,'/history?id='+x.id)).history[0].status,'requested');
 assert.ok(y.id);
});
test('Aprovação exige unidade identificada; conflito de períodos e retirada/devolução auditadas',async()=>{
 const {call,request,sql}=setup();
 const x=await call(a,'','POST',request),y=await call(b,'','POST',request);
 const change=(u,id,status,note='')=>call(u,'/status','PUT',{id,status,note});
 await assert.rejects(change(a,x.id,'approved'),{status:409});
 await assert.rejects(change(manager,x.id,'approved'),{status:409});
 const item=(await call(manager)).catalog.find(x=>x.id===request.item_id);
 await assert.rejects(call(a,'/catalog','PUT',{...item,unit:'LF-TESTE-01',enabled:true}),{status:403});
 await call(manager,'/catalog','PUT',{...item,unit:'LF-TESTE-01',enabled:true});
 await change(manager,x.id,'approved');
 assert.equal(sql.prepare('SELECT confirmed_unit FROM loans WHERE id=?').get(x.id).confirmed_unit,'LF-TESTE-01');
 await assert.rejects(change(manager,y.id,'approved'),{status:409});
 await assert.rejects(call(manager,'/catalog','PUT',{...item,unit:'OUTRA',enabled:true}),{status:409});
 await change(manager,x.id,'collected','Conferido na retirada');
 await assert.rejects(change(b,x.id,'cancelled'),{status:404});
 await change(manager,x.id,'returned','Conferido na devolução');
 await change(manager,y.id,'approved');
 assert.deepEqual((await call(a,'/history?id='+x.id)).history.map(x=>x.status),['requested','approved','collected','returned']);
 assert.throws(()=>sql.exec('DELETE FROM loan_history'),/immutable_history/);
 assert.throws(()=>sql.prepare('DELETE FROM loans WHERE id=?').run(x.id),/immutable_loan/);
});
test('Empréstimos: cancelamento pelo titular, recusa motivada e ausência de acesso a gestão delegada',async()=>{
 const {call,request}=setup();
 const x=await call(a,'','POST',request),y=await call(b,'','POST',request);
 await assert.rejects(call(b,'/status','PUT',{id:x.id,status:'cancelled'}),{status:404});
 await call(a,'/status','PUT',{id:x.id,status:'cancelled'});
 await assert.rejects(call(manager,'/status','PUT',{id:y.id,status:'rejected',note:''}),{status:400});
 await call(manager,'/status','PUT',{id:y.id,status:'rejected',note:'Item em manutenção'});
 assert.equal((await call(b)).records[0].status,'rejected');
});

test('Resumo da Agenda: somente pedidos próprios, sem e-mails, justificativas ou termos de terceiros',async()=>{
 const {call,request}=setup();
 await call(a,'','POST',request);await call(b,'','POST',{...request,kind:'book',title:'Livro reservado de outra pessoa',reason:''});
 const own=await call(a,'/summary'),all=await call(manager,'/summary');
 assert.equal(own.pending,1);assert.equal(all.pending,2);
 assert.ok(!JSON.stringify(own).includes('Livro reservado'));assert.ok(!JSON.stringify(own).includes('@'));
 assert.equal(own.records[0].reason,undefined);assert.equal(own.records[0].borrower_name,undefined);
 assert.ok(all.records.some(x=>x.borrower_name==='Pessoa B'));
 await assert.rejects(call(outsider,'/summary'),{status:403});
});

test('D1: confirmação da linha com histórico, sem falso 409 nem novo histórico em repetição',async()=>{
 const {call,request,sql}=setup(),x=await call(a,'','POST',{...request,kind:'book',title:'Livro de teste',reason:''});
 const change=(u,id,status,note='')=>call(u,'/status','PUT',{id,status,note});
 for(const status of ['approved','collected','returned']){
  const before=sql.prepare('SELECT total_changes() n').get().n;
  assert.deepEqual(await change(manager,x.id,status),{ok:true,id:x.id,status,alreadyApplied:false});
  assert.equal(sql.prepare('SELECT total_changes() n').get().n-before,2);
  assert.deepEqual(await change(manager,x.id,status),{ok:true,id:x.id,status,alreadyApplied:true});
  assert.equal(sql.prepare('SELECT total_changes() n').get().n-before,2);
 }
 assert.deepEqual((await call(manager,'/history?id='+x.id)).history.map(x=>x.status),['requested','approved','collected','returned']);
 await assert.rejects(change(manager,x.id,'approved'),{status:409});
 await assert.rejects(change(a,x.id,'returned'),{status:409});
 const y=await call(a,'','POST',request);
 assert.equal((await change(a,y.id,'cancelled')).alreadyApplied,false);
 assert.equal((await change(a,y.id,'cancelled')).alreadyApplied,true);
 assert.equal((await call(a,'/history?id='+y.id)).history.length,2);
});
test('Catálogo: a mesma identificação física não pode ser duplicada com nome diferente, inclusive inativa',async()=>{
 const {call,sql}=setup();
 const data={name:'Gravador de teste',category:'Áudio',unit:'LF-UNIDADE-01',note:'',enabled:false};
 const x=await call(manager,'/catalog','PUT',data);
 await assert.rejects(call(manager,'/catalog','PUT',{...data,name:'Outro nome',unit:' lf-unidade-01 ',enabled:true}),{status:409});
 await assert.rejects(call(manager,'/catalog','PUT',{...data,id:'lf-013',unit:'LF-UNIDADE-01',enabled:true}),{status:409});
 await call(manager,'/catalog','PUT',{...data,id:x.id,enabled:true});
 assert.equal(sql.prepare("SELECT count(*) n FROM loan_items WHERE lower(trim(unit))='lf-unidade-01'").get().n,1);
});
test('Migração 0015 não apaga registros quando encontra duplicidade física preexistente',()=>{
 const sql=new DatabaseSync(':memory:');
 sql.exec(readFileSync(new URL('./migrations/0001_initial.sql',import.meta.url),'utf8'));
 sql.exec(readFileSync(new URL('./migrations/0014_loans.sql',import.meta.url),'utf8'));
 sql.exec("UPDATE loan_items SET unit='LF-DUP' WHERE id IN ('lf-001','lf-002')");
 assert.throws(()=>sql.exec(readFileSync(new URL('./migrations/0015_loan_physical_unit.sql',import.meta.url),'utf8')),/UNIQUE/i);
 assert.equal(sql.prepare("SELECT count(*) n FROM loan_items WHERE unit='LF-DUP'").get().n,2);
});
