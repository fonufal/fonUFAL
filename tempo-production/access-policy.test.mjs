import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import worker from './worker.mjs';

test('Admissão pausada: vínculos, delegação explícita, virada de semestre, presença e revogação',async()=>{
 const sqlite=new DatabaseSync(':memory:');
 try{
  const dir=new URL('./migrations/',import.meta.url);
  for(const file of readdirSync(dir).filter(x=>x.endsWith('.sql')).sort())sqlite.exec(readFileSync(new URL(file,dir),'utf8'));
  const db={
   prepare(sql){const statement=sqlite.prepare(sql);let args=[];return {
    bind(...a){args=a;return this},async first(){return statement.get(...args)??null},async all(){return {results:statement.all(...args)}},async run(){return {meta:{changes:statement.run(...args).changes}}}
   }},
   async batch(stmts){sqlite.exec('BEGIN');try{const result=[];for(const s of stmts)result.push(await s.all());sqlite.exec('COMMIT');return result}catch(e){sqlite.exec('ROLLBACK');throw e}}
  };
  const coord='coord@example.test',candidate='candidate@example.test',legacy='legacy@example.test',pending='pending@example.test',revoked='revoked@example.test',base='https://fixture.test';
  const id='11111111-1111-1111-1111-111111111111',now=Date.now();
  const env={DB:db,APP_ORIGIN:base,ADMIN_EMAILS:coord,TEMPO_TEST_EMAILS:legacy,TEMPO_ENROLLMENT_OPEN:'false',TEMPO_AGENDA_ENABLED:'true',CALENDAR_V2_ENABLED:'true',ACCESS_REQUESTS_STORAGE_READY:'true',ACCESS_REQUESTS_ENABLED:'false'};
  const tokens={};
  for(const [i,email] of [coord,candidate,legacy,pending,revoked].entries()){
   const name=email===candidate?'Candidata fictícia':email;
   sqlite.prepare('INSERT INTO accounts(email,sub,name) VALUES(?,?,?)').run(email,'sub-'+email,name);
   if(email!==coord)sqlite.prepare('INSERT INTO agenda_members(email) VALUES(?)').run(email);
   const token=String(i+1).repeat(64),hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))),x=>x.toString(16).padStart(2,'0')).join('');
   tokens[email]=token;sqlite.prepare('INSERT INTO sessions(hash,email,expires) VALUES(?,?,?)').run(hash,email,now+3600000);
  }
  for(const [request,email,state] of [[id,candidate,'approved'],['22222222-2222-2222-2222-222222222222',pending,'pending'],['33333333-3333-3333-3333-333333333333',revoked,'revoked']])sqlite.prepare('INSERT INTO access_requests(id,email,google_sub,state,created_at) VALUES(?,?,?,?,?)').run(request,email,'sub-'+email,state,now);
  const call=async(email,path,status=200,method='GET',data)=>{
   const headers={Cookie:'__Host-tempo='+tokens[email],Origin:base};
   if(data!==undefined)headers['Content-Type']='application/json';
   const response=await worker.fetch(new Request(base+path,{method,headers,body:data===undefined?undefined:JSON.stringify(data)}),env);
   assert.equal(response.status,status,method+' '+path+' '+await response.clone().text());
   return response;
  };
  const me=async email=>(await (await call(email,'/api/me')).json());
  assert.deepEqual((await me(candidate)).scopes,[]);
  assert.equal((await me(candidate)).user.admin,false);
  assert.equal((await me(coord)).accessRequestsAdmin,true);
  await call(pending,'/api/me',401);await call(revoked,'/api/me',401);await me(legacy);
  await call(candidate,'/api/admin/scopes',403,'POST',{project:'Projeto',semester:'2026.2'});
  await call(coord,'/api/admin/scopes',200,'POST',{project:'Projeto',semester:'2026.2'});
  const old=(await me(coord)).scopes[0].id;
  const memberPath='/api/admin/members?scope='+old;
  await call(coord,memberPath,403,'POST',{email:pending,role:'ic'});
  await call(coord,memberPath,403,'POST',{email:revoked,role:'ic'});
  await call(coord,memberPath,200,'POST',{email:candidate,role:'ic'});
  await call(candidate,memberPath,403,'POST',{email:legacy,role:'ic'});
  assert.equal((await me(candidate)).scopes[0].role,'ic');
  const plan='/api/plan?scope='+old,slots=Object.fromEntries(Array.from({length:40},(_,i)=>['0-'+i,'p']));
  await call(candidate,plan,200,'PUT',{version:0,status:'submitted',slots});
  await call(coord,'/api/admin/review?scope='+old,200,'PUT',{email:candidate,version:1,action:'approve'});
  const approved=await (await call(candidate,plan)).json();
  assert.equal(approved.plan.status,'approved');
  const room=await (await call(legacy,'/api/calendar/room')).json();
  assert.ok(room.days.some(d=>d.people.some(p=>p.name==='Candidata fictícia')));
  const audit=await (await call(coord,'/api/admin/membership-audit')).json();
  assert.ok(audit.rows.find(r=>r.email===candidate).authorized);
  assert.equal(audit.rows.find(r=>r.email===pending).authorized,false);
  await call(coord,'/api/calendar/delegates',200,'PUT',{email:candidate,capability:'project',object:old});
  assert.ok((await me(candidate)).user.grants.some(g=>g.object_id===old));
  await call(coord,'/api/admin/open?scope='+old,200,'PUT',{open:false});
  await call(candidate,plan,409,'PUT',{version:2,status:'draft',slots:{}});
  await call(coord,'/api/admin/scopes',200,'POST',{project:'Projeto',semester:'2027.1'});
  const next=(await me(coord)).scopes.find(s=>s.semester==='2027.1').id;
  assert.notEqual(next,old);
  assert.equal((await me(candidate)).scopes.length,1);
  await call(coord,'/api/admin/members?scope='+next,200,'POST',{email:candidate,role:'ic'});
  assert.equal((await (await call(candidate,'/api/plan?scope='+next)).json()).plan,null);
  assert.deepEqual(await (await call(candidate,plan)).json(),approved);
  assert.equal(sqlite.prepare('SELECT count(*) n FROM memberships WHERE email=?').get(candidate).n,2);
  const decision=await worker.fetch(new Request(base+'/access/requests',{method:'POST',headers:{Cookie:'__Host-tempo='+tokens[coord],Origin:base},body:new URLSearchParams({id,decision:'revoke'})}),env);
  assert.equal(decision.status,200);
  await call(candidate,'/api/me',401);await me(legacy);
  assert.equal(sqlite.prepare('SELECT count(*) n FROM memberships WHERE email=?').get(candidate).n,2);
  assert.equal(sqlite.prepare('SELECT count(*) n FROM sessions WHERE email=?').get(candidate).n,0);
  assert.deepEqual(sqlite.prepare('PRAGMA foreign_key_check').all(),[]);
 }finally{sqlite.close()}
});
