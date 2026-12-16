import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {meetingInput,presentationInput,googleEvent,agendaRoute,syncAgenda} from './agenda.mjs';
import {interval,groupRoute} from './group.mjs';
const now=Date.parse('2026-01-01T00:00:00Z');
const t={title:'Teste',abstract:'<script>teste</script>',kind:'Resultados',duration:30,public:true,material:'https://example.org/a'};
test('Terça-feira, capacidade e datas',()=>{
 assert.equal(meetingInput({day:'2030-02-05',start:'14:00',end:'16:00',capacity:120},now).starts,'2030-02-05T17:00:00.000Z');
 for(const bad of [{day:'2030-02-06',start:'14:00',end:'16:00',capacity:120},{day:'2030-02-05',start:'14:00',end:'15:00',capacity:120},{day:'2030-02-31',start:'14:00',end:'16:00',capacity:120}])assert.throws(()=>meetingInput(bad,now),{status:400});
});
test('Consentimento explícito, conteúdo e duração',()=>{
 assert.equal(presentationInput(t).title,'Teste');
 for(const bad of [{...t,public:false},{...t,material:'javascript:alert(1)'},{...t,duration:25},{...t,abstract:''}])assert.throws(()=>presentationInput(bad),{status:400});
});
test('Evento Google segue prefixo público do site e não envia e-mail pessoal',()=>{
 const e=googleEvent({id:'x',revision:3,starts_at:'2030-02-05T17:00:00.000Z',ends_at:'2030-02-05T19:00:00.000Z'},[{...t,presenter:'Pessoa A',email:'secret@example.org'}],'https://meet.google.com/abc-defg-hij');
 assert.equal(e.summary,'fonUFAL: Teste');assert.equal(e.attendees[0].email,'fonufal@googlegroups.com');assert.ok(e.description.includes('&lt;script&gt;'));assert.ok(!JSON.stringify(e).includes('secret@example.org'));assert.equal(e.extendedProperties.private.tempoRevision,'3');
});
test('Intervalos de reservas',()=>{
 assert.deepEqual(interval('2030-02-05T14:00','2030-02-05T15:00',now),['2030-02-05T17:00:00.000Z','2030-02-05T18:00:00.000Z']);
 assert.throws(()=>interval('2030-02-30T14:00','2030-03-01T15:00',now),{status:400});
 assert.throws(()=>interval('2030-02-05T15:00','2030-02-05T14:00',now),{status:400});
});
function db(modern=false){
 const sql=new DatabaseSync(':memory:');
 for(const name of ['0001_initial.sql','0002_notification_outbox.sql','0004_agenda.sql','0005_group.sql',...(modern?['0006_profiles_room.sql','0007_meetings.sql','0008_resources.sql','0009_single_presentation.sql','0010_integrity.sql','0011_stipends.sql','0012_calendar_sync.sql','0013_attendance_correction.sql','0019_planning_provenance.sql']:[])])sql.exec(readFileSync(new URL('./migrations/'+name,import.meta.url),'utf8'));
 const wrap=(q,args=[])=>({bind:(...a)=>wrap(q,a),first:async()=>sql.prepare(q).get(...args)||null,all:async()=>({results:sql.prepare(q).all(...args)}),run:async()=>sql.prepare(q).run(...args)});
 sql.exec("INSERT INTO accounts(email,name) VALUES ('a@example.org','Pessoa A'),('b@example.org','Pessoa B'),('c@example.org','Coordenação')");
 return {sql,prepare:q=>wrap(q),batch:async a=>{for(const x of a)await x.run()}};
}
const u={email:'a@example.org',name:'Pessoa A',admin:false},v={email:'b@example.org',name:'Pessoa B',admin:false},admin={email:'c@example.org',name:'Coordenação',admin:true};
const json=x=>x,body=r=>r.json(),enrollment=()=>true;
const req=(path,method='GET',data)=>new Request('https://example.org/api/'+path,{method,body:data?JSON.stringify(data):undefined});
test('Rotas agenda: autorização, lotação, edição, cancelamento e isolamento de autoria',async()=>{
 const d=db(),env={DB:d,TEMPO_AGENDA_ENABLED:'true'},call=(path,method,user,b)=>agendaRoute(req(path,method,b),env,user,body,json);
 await assert.rejects(call('agenda/meetings','POST',u,{day:'2030-02-05',start:'14:00',end:'15:00',capacity:45}),{status:403});
 const {id}=await call('agenda/meetings','POST',admin,{day:'2030-02-05',start:'14:00',end:'15:00',capacity:45});
 await call('agenda/presentation','PUT',u,{...t,id});
 await assert.rejects(call('agenda/presentation','PUT',v,{...t,id}),{status:409});
 await call('agenda/presentation','PUT',v,{...t,id,duration:15});
 const a=await call('agenda','GET',u),b=await call('agenda','GET',v);
 assert.equal(a.talks.length,2);assert.equal(a.talks.filter(x=>x.mine).length,1);assert.equal(b.talks.find(x=>x.mine).presenter,'Pessoa B');assert.ok(!JSON.stringify(a).includes('a@example.org'));
 await call('agenda/presentation','PUT',u,{...t,id,title:'Revisado'});
 await call('agenda/state','PUT',admin,{id,state:'closed'});
 await assert.rejects(call('agenda/presentation','PUT',v,{...t,id,remove:true}),{status:409});
 await call('agenda/state','PUT',admin,{id,state:'cancelled'});
 assert.equal((await call('agenda','GET',u)).meetings[0].state,'cancelled');
});
test('Reservas sem colisão; orientações só em horários oferecidos e pauta privada',async()=>{
 const d=db(),env={DB:d,TEMPO_AGENDA_ENABLED:'true'},call=(path,method,user,b)=>groupRoute(req(path,method,b),env,user,body,json,enrollment);
 await call('group/resource','POST',admin,{name:'Equipamento A',kind:'equipment'});
 await call('group/resource','POST',admin,{name:'Orientação A',kind:'orientation'});
 const {resources}=await call('group','GET',admin),eq=resources.find(x=>x.kind==='equipment').id,or=resources.find(x=>x.kind==='orientation').id;
 const a={title:'Reserva',start:'2030-02-05T14:00',end:'2030-02-05T15:00',kind:'booking',resource:eq};
 await call('group/activity','POST',u,a);await assert.rejects(call('group/activity','POST',v,a),{status:409});
 const o={...a,kind:'orientation',resource:or,title:'Pauta privada',description:'Texto privado'};
 await assert.rejects(call('group/activity','POST',u,o),{status:409});
 await call('group/availability','POST',admin,{resource:or,start:a.start,end:a.end});
 await call('group/activity','POST',u,o);
 const list=await call('group','GET',v);assert.ok(list.activities.some(x=>x.title==='Horário ocupado'));assert.ok(!JSON.stringify(list).includes('Texto privado'));
 const own=await call('group','GET',u);assert.ok(own.activities.some(x=>x.description==='Texto privado'));
});
test('Sincronização desligada não chama Google',async()=>{await syncAgenda({TEMPO_AGENDA_ENABLED:'true',TEMPO_CALENDAR_MODE:'off'});});

test('Google simulado: cria uma vez, reconcilia revisão, atualiza e cancela',async()=>{
 const d=db(),env={DB:d,TEMPO_AGENDA_ENABLED:'true',TEMPO_CALENDAR_MODE:'live',TEMPO_CALENDAR_REFRESH_TOKEN:'dummy',TEMPO_CALENDAR_CLIENT_ID:'dummy',TEMPO_CALENDAR_CLIENT_SECRET:'dummy',TEMPO_MEET_URL:'https://meet.google.com/abc-defg-hij'};
 const call=(path,method,user,b)=>agendaRoute(req(path,method,b),env,user,body,json);
 const {id}=await call('agenda/meetings','POST',admin,{day:'2030-02-05',start:'14:00',end:'15:00',capacity:45});
 await call('agenda/presentation','PUT',u,{...t,id});
 let item=null,creates=0,patches=0,deletes=0;
 const old=globalThis.fetch;
 globalThis.fetch=async (url,opts={})=>{
  const x=new URL(url),m=opts.method||'GET',payload=opts.body?((x.hostname==='oauth2.googleapis.com')?null:JSON.parse(opts.body)):null;
  const response=(v,status=200)=>new Response(v===null?null:JSON.stringify(v),{status,headers:{'Content-Type':'application/json'}});
  if(x.hostname==='oauth2.googleapis.com')return response({access_token:'dummy'});
  assert.equal(x.hostname,'www.googleapis.com');
  if(m==='GET'&&x.pathname.endsWith('/events'))return response({items:[]});
  if(m==='GET')return item?response(item):response({},404);
  if(m==='POST'){creates++;item={...payload,etag:'1',status:'confirmed'};return response(item);}
  if(m==='PATCH'){patches++;item={...item,...payload,etag:'2'};return response(item);}
  if(m==='DELETE'){deletes++;item=null;return response(null,204);}
  throw Error('unexpected request');
 };
 try{
  await syncAgenda(env);assert.equal(creates,1);assert.equal(item.summary,'fonUFAL: Teste');
  d.sql.prepare("UPDATE agenda_meetings SET synced_revision=0,sync_state='pending' WHERE id=?").run(id);
  await syncAgenda(env);assert.equal(creates,1);assert.equal(patches,0);
  await call('agenda/presentation','PUT',u,{...t,id,title:'Nova pauta'});
  await syncAgenda(env);assert.equal(patches,1);assert.equal(item.summary,'fonUFAL: Nova pauta');
  await call('agenda/state','PUT',admin,{id,state:'cancelled'});
  await syncAgenda(env);assert.equal(deletes,1);assert.equal(item,null);
 }finally{globalThis.fetch=old;}
});

test('Calendário v2: uma única apresentação ativa por terça, inclusive em disputa simultânea',async()=>{
 const d=db(true),env={DB:d,TEMPO_AGENDA_ENABLED:'true',CALENDAR_V2_ENABLED:'true'},call=(path,method,user,b)=>agendaRoute(req(path,method,b),env,user,body,json);
 const create=async day=>(await call('agenda/meetings','POST',admin,{day,start:'14:00',end:'16:00',capacity:120})).id;
 const a=await create('2030-02-05'),b=await create('2030-02-12'),c=await create('2030-02-19');
 const result=await Promise.allSettled([call('agenda/presentation','PUT',u,{...t,id:a,duration:15}),call('agenda/presentation','PUT',v,{...t,id:a,duration:15,visibility:'internal',public:false})]);
 assert.equal(result.filter(x=>x.status==='fulfilled').length,1);
 const failure=result.find(x=>x.status==='rejected');assert.equal(failure.reason.status,409);
 const winner=result[0].status==='fulfilled'?u:v,loser=winner===u?v:u;
 const own={...t,id:a,visibility:'internal',public:false,duration:15};
 let listing=await call('agenda','GET',winner);assert.equal(listing.meetings.find(m=>m.id===a).booking,'booked');assert.equal(listing.talks.filter(t=>t.meeting_id===a&&t.outcome==='scheduled').length,1);
 await call('agenda/presentation','PUT',winner,{...own,title:'Editada'});
 await assert.rejects(call('agenda/presentation','PUT',loser,{id:a,remove:true}),{status:404});
 await call('agenda/presentation','PUT',loser,{...t,id:b});
 await assert.rejects(call('agenda/move','PUT',winner,{from:a,to:b}),{status:409});
 assert.equal(d.sql.prepare("SELECT outcome FROM agenda_presentations WHERE meeting_id=? AND email=?").get(a,winner.email).outcome,'scheduled');
 await call('agenda/move','PUT',winner,{from:a,to:c});
 assert.equal(d.sql.prepare("SELECT outcome FROM agenda_presentations WHERE meeting_id=? AND email=?").get(a,winner.email).outcome,'postponed');
 listing=await call('agenda','GET',winner);assert.equal(listing.meetings.find(m=>m.id===a).booking,'available');assert.equal(listing.meetings.find(m=>m.id===c).booking,'booked');
 await call('agenda/move','PUT',winner,{from:c,to:a});
 await call('agenda/presentation','PUT',winner,{id:a,remove:true});
 assert.equal(d.sql.prepare("SELECT outcome FROM agenda_presentations WHERE meeting_id=? AND email=?").get(a,winner.email).outcome,'cancelled');
 await call('agenda/presentation','PUT',loser,{...t,id:a,duration:15});
 await assert.rejects(call('agenda/presentation','PUT',winner,own),{status:409});
 assert.throws(()=>d.sql.prepare("UPDATE agenda_presentations SET outcome='scheduled' WHERE meeting_id=? AND email=?").run(a,winner.email),/agenda_booked/);
 await call('agenda/state','PUT',admin,{id:a,state:'closed'});
 await call('agenda/presentation','PUT',loser,{id:a,remove:true});
 await assert.rejects(call('agenda/presentation','PUT',winner,own),{status:409});
 await call('agenda/state','PUT',admin,{id:a,state:'open'});
 await call('agenda/presentation','PUT',winner,own);
 assert.equal(d.sql.prepare("SELECT COUNT(*) n FROM agenda_presentations WHERE meeting_id=? AND outcome='scheduled'").get(a).n,1);
});

test('Projeto interno não aparece para integrantes de outros projetos; recurso privado só mostra ocupação',async()=>{
 const d=db(true),env={DB:d,TEMPO_AGENDA_ENABLED:'true',CALENDAR_V2_ENABLED:'true'},call=(path,method,user,b)=>groupRoute(req(path,method,b),env,user,body,json,enrollment);
 d.sql.exec("INSERT INTO scopes(id,project,semester) VALUES('s','Projeto reservado','2030.1');INSERT INTO memberships(scope_id,email) VALUES('s','a@example.org');");
 const b={kind:'scientific',title:'Segredo experimental',description:'Pauta restrita',scope:'s',start:'2030-02-05T14:00',end:'2030-02-05T15:00'};
 await call('group/activity','POST',admin,b);
 assert.ok((await call('group','GET',u)).activities.some(x=>x.title===b.title));
 assert.ok(!(await call('group','GET',v)).activities.some(x=>x.title===b.title));
 d.sql.exec("INSERT INTO calendar_delegates(email,capability,object_id) VALUES('b@example.org','project','s')");
 assert.ok((await call('group','GET',v)).activities.some(x=>x.title===b.title));
});
test('Histórico de apresentação conserva versões anteriores a cancelamento e nova reserva',async()=>{
 const d=db(true),env={DB:d,TEMPO_AGENDA_ENABLED:'true',CALENDAR_V2_ENABLED:'true'},call=(path,method,user,b)=>agendaRoute(req(path,method,b),env,user,body,json);
 const {id}=await call('agenda/meetings','POST',admin,{day:'2030-02-05',start:'14:00',end:'16:00',capacity:120});
 await call('agenda/presentation','PUT',u,{...t,id,title:'Versão original'});
 await call('agenda/presentation','PUT',u,{id,remove:true});
 await call('agenda/presentation','PUT',u,{...t,id,title:'Nova reserva'});
 const versions=d.sql.prepare('SELECT snapshot FROM presentation_versions WHERE meeting_id=? ORDER BY id').all(id).map(x=>JSON.parse(x.snapshot));
 assert.deepEqual(versions.map(x=>x.outcome),['scheduled','cancelled','scheduled']);
 assert.equal(versions[0].title,'Versão original');assert.equal(versions[2].title,'Nova reserva');
 assert.throws(()=>d.sql.exec('DELETE FROM presentation_versions'),/immutable_history/);
});

test('Uma bolsa IC vinculada a dois projetos utiliza um único planejamento',async()=>{const {sharedPlan,calendarRoute}=await import('./calendar-v2.mjs');const d=db(true),env={DB:d,TEMPO_AGENDA_ENABLED:'true',CALENDAR_V2_ENABLED:'true'};d.sql.exec("INSERT INTO scopes(id,project,semester) VALUES('s','Projeto 1','2030.1'),('t','Projeto 2','2030.1');INSERT INTO memberships(scope_id,email) VALUES('s','a@example.org'),('t','a@example.org');INSERT INTO calendar_profiles(scope_id,email,role) VALUES('s','a@example.org','ic'),('t','a@example.org','ic');");assert.equal((await sharedPlan(d,'s',u.email)).unclassified,true);await calendarRoute(req('calendar/stipends','PUT',{email:u.email,label:'IC 1',primary:'s',scopes:['s','t']}),env,admin,body,json,enrollment);assert.deepEqual(await sharedPlan(d,'t',u.email),{scope:'s',unclassified:false});assert.deepEqual(await sharedPlan(d,'s',u.email),{scope:'s',unclassified:false});});

test('Importação Google ignora conteúdo privado e eventos de propriedade do Calendário',async()=>{
 const {importable,sameEvent,activityEvent}=await import('./calendar-sync-v2.mjs');
 const e={id:'external',summary:'fonUFAL: Seminário',visibility:'public',start:{dateTime:'2030-02-05T14:00:00-03:00'},end:{dateTime:'2030-02-05T15:00:00-03:00'}};
 assert.equal(importable(e).start,'2030-02-05T17:00:00.000Z');assert.equal(importable({...e,visibility:'private'}),null);assert.equal(importable({...e,extendedProperties:{private:{tempoMeeting:'m'}}}),null);
 assert.ok(sameEvent(e,{...e,start:{dateTime:'2030-02-05T17:00:00Z'}}));
 const a=activityEvent({id:'x',title:'Seminário',description:'<script>',starts_at:e.start.dateTime,ends_at:e.end.dateTime,sync_revision:2});
 assert.deepEqual(a.attendees,[{email:'fonufal@googlegroups.com'}]);assert.ok(a.description.includes('&lt;script&gt;'));assert.equal(a.extendedProperties.private.tempoActivity,'x');
});

test('Correção de frequência exige justificativa, conserva histórico e não permite editar outro integrante',async()=>{
 const {calendarRoute}=await import('./calendar-v2.mjs');const d=db(true),env={DB:d,TEMPO_AGENDA_ENABLED:'true',CALENDAR_V2_ENABLED:'true'},call=(path,method,user,b)=>calendarRoute(req(path,method,b),env,user,body,json,enrollment);
 const yesterday=new Date(Date.now()-86400000-10800000).toISOString().slice(0,10);
 d.sql.prepare("INSERT INTO room_attendance(id,email,day,start_min,end_min) VALUES(?,?,?,?,?)").run('r',u.email,yesterday,480,540);
 await assert.rejects(call('calendar/attendance','PUT',v,{id:'r',start:480,end:600,reason:'Ajuste'}),{status:404});
 await assert.rejects(call('calendar/attendance','PUT',u,{id:'r',start:480,end:600}),{status:400});
 await call('calendar/attendance','PUT',u,{id:'r',start:480,end:600,reason:'Horário corrigido'});
 assert.equal(d.sql.prepare("SELECT end_min FROM room_attendance WHERE id='r'").get().end_min,600);
 await call('calendar/attendance','PUT',admin,{id:'r',remove:true,reason:'Registro duplicado'});
 assert.equal(d.sql.prepare("SELECT voided FROM room_attendance WHERE id='r'").get().voided,1);
 assert.equal(d.sql.prepare("SELECT COUNT(*) n FROM attendance_corrections WHERE record_id='r'").get().n,2);
});

test('Relatório semestral: delimitação de período, registros próprios e autorização por projeto',async()=>{
 const {semesterReport,semesterBounds}=await import('./reports.mjs');const d=db(true);
 assert.deepEqual(semesterBounds('2030.2'),{from:'2030-07-01',to:'2031-01-01'});
 d.sql.exec("INSERT INTO scopes(id,project,semester) VALUES('s','Projeto reservado','2030.1');INSERT INTO memberships(scope_id,email) VALUES('s','a@example.org');INSERT INTO calendar_profiles(scope_id,email,role) VALUES('s','a@example.org','ic');");
 const env={DB:d,TEMPO_AGENDA_ENABLED:'true',CALENDAR_V2_ENABLED:'true'};
 await groupRoute(req('group/activity','POST',{kind:'scientific',title:'Atividade reservada',scope:'s',start:'2030-02-05T14:00',end:'2030-02-05T15:00'}),env,admin,body,json,enrollment);
 const a=await semesterReport(d,admin,'2030.1','s');assert.equal(a.activities.length,1);assert.equal(a.attendance.length,0);
 await assert.rejects(semesterReport(d,v,'2030.1','s'),{status:403});
 assert.equal((await semesterReport(d,v,'2030.1')).activities.length,0);
 assert.equal((await semesterReport(d,admin,'2030.2')).activities.length,0);
 d.sql.exec("INSERT INTO calendar_delegates(email,capability,object_id) VALUES('b@example.org','project','s')");
 assert.equal((await semesterReport(d,v,'2030.1','s')).activities.length,1);
});

test('Delegação de reuniões: concessão e revogação, prévia semestral e criação idempotente',async()=>{
 const {calendarRoute}=await import('./calendar-v2.mjs');const d=db(true),env={DB:d,TEMPO_AGENDA_ENABLED:'true',CALENDAR_V2_ENABLED:'true'};
 const ag=(p,m,w,b)=>agendaRoute(req(p,m,b),env,w,body,json),cal=(p,m,w,b)=>calendarRoute(req(p,m,b),env,w,body,json,enrollment);
 d.sql.exec("INSERT INTO agenda_members(email) VALUES('a@example.org'),('b@example.org')");
 const series={from:'2030-02-01',to:'2030-02-28',start:'14:00',end:'16:00',capacity:120,excluded:['2030-02-12']};
 await assert.rejects(ag('agenda/series','POST',u,series),{status:403});
 await assert.rejects(cal('calendar/delegates','PUT',u,{email:u.email,capability:'meetings',object:'*'}),{status:403});
 await cal('calendar/delegates','PUT',admin,{email:u.email,capability:'meetings',object:'*'});
 const preview=await ag('agenda/series','POST',u,{...series,preview:true});assert.deepEqual(preview.dates.map(x=>x.day),['2030-02-05','2030-02-19','2030-02-26']);
 assert.equal(d.sql.prepare('SELECT COUNT(*) n FROM agenda_meetings').get().n,0);
 await ag('agenda/series','POST',u,series);await ag('agenda/series','POST',u,series);
 assert.equal(d.sql.prepare('SELECT COUNT(*) n FROM agenda_meetings').get().n,3);
 await cal('calendar/delegates','PUT',admin,{email:u.email,capability:'meetings',object:'*',remove:true});
 await assert.rejects(ag('agenda/series','POST',u,series),{status:403});
});
test('Reserva técnica: qualificação, aprovação, intervalo, cancelamento e bloqueio de manutenção',async()=>{
 const d=db(true),env={DB:d,TEMPO_AGENDA_ENABLED:'true',CALENDAR_V2_ENABLED:'true'},call=(p,m,w,b)=>groupRoute(req(p,m,b),env,w,body,json,enrollment);
 d.sql.exec("INSERT INTO scopes(id,project,semester) VALUES('s','Projeto','2030.1');INSERT INTO memberships(scope_id,email) VALUES('s','a@example.org'),('s','b@example.org');");
 await call('group/resource','POST',admin,{name:'Equipamento teste',kind:'equipment',unit:'Laboratório fictício',manager:admin.email,buffer:15,restricted:true});
 const resource=d.sql.prepare('SELECT id FROM agenda_resources').get().id;
 const booking={kind:'booking',title:'Ensaio',scope:'s',resource,start:'2030-02-05T14:00',end:'2030-02-05T15:00'};
 await assert.rejects(call('group/activity','POST',u,booking),{status:403});
 await assert.rejects(call('group/qualification','PUT',u,{resource,email:u.email,scope:'s'}),{status:403});
 await call('group/qualification','PUT',admin,{resource,email:u.email,scope:'s'});
 const {id}=await call('group/activity','POST',u,booking);
 assert.equal(d.sql.prepare('SELECT approval FROM agenda_activities WHERE id=?').get(id).approval,'pending');
 await assert.rejects(call('group/approve','PUT',v,{id,approval:'approved'}),{status:403});
 await call('group/approve','PUT',admin,{id,approval:'approved'});
 assert.equal(d.sql.prepare('SELECT approval FROM agenda_activities WHERE id=?').get(id).approval,'approved');
 await assert.rejects(call('group/activity','POST',u,{...booking,start:'2030-02-05T15:05',end:'2030-02-05T16:00'}),{status:409});
 assert.equal((await call('group','GET',v)).activities.find(x=>x.id===id).title,'Horário ocupado');
 await call('group/cancel','PUT',u,{id});
 await call('group/block','POST',admin,{resource,start:booking.start,end:booking.end,reason:'Manutenção'});
 await assert.rejects(call('group/activity','POST',u,booking),{status:409});
});
test('Reconciliação Google simulada: paginação, falha parcial, privacidade e conflito remoto',async()=>{
 const {reconcileCalendar}=await import('./calendar-sync-v2.mjs');const d=db(true),base='https://calendar.invalid/events',env={DB:d};
 const start=new Date(Date.now()+7*86400000).toISOString(),end=new Date(Date.now()+7*86400000+3600000).toISOString();
 const publicEvent={id:'p',summary:'fonUFAL: Evento',visibility:'public',start:{dateTime:start},end:{dateTime:end}};
 const hidden={...publicEvent,id:'h',visibility:'private'};
 const owned={...publicEvent,id:'managed',etag:'new',extendedProperties:{private:{tempoMeeting:'m'}}};
 d.sql.prepare("INSERT INTO agenda_meetings(id,day,starts_at,ends_at,capacity,revision,synced_revision,sync_state,google_id,remote_etag) VALUES(?,?,?,?,60,1,1,'synced','managed','old')").run('m',start.slice(0,10),start,end);
 let n=0;
 await reconcileCalendar(env,async()=>{n++;return Response.json(n===1?{items:[publicEvent,hidden],nextPageToken:'p2'}:{items:[owned]})},base);
 assert.equal(n,2);assert.deepEqual(d.sql.prepare('SELECT google_id FROM calendar_external_events').all().map(x=>x.google_id),['p']);
 assert.equal(d.sql.prepare("SELECT sync_state FROM agenda_meetings WHERE id='m'").get().sync_state,'conflict');
 n=0;await reconcileCalendar(env,async()=>{n++;return n===1?Response.json({items:[],nextPageToken:'next'}):new Response('',{status:503})},base);
 assert.equal(d.sql.prepare('SELECT COUNT(*) n FROM calendar_external_events').get().n,1);
 assert.equal(d.sql.prepare('SELECT error FROM calendar_sync_health WHERE id=1').get().error,'calendar_read');
});
test('Publicação de atividade simulada: criação única, atualização e retirada',async()=>{
 const {syncActivities}=await import('./calendar-sync-v2.mjs');const d=db(true),env={DB:d,TEMPO_AGENDA_ENABLED:'true',CALENDAR_V2_ENABLED:'true'},base='https://calendar.invalid/events';
 const {id}=await groupRoute(req('group/activity','POST',{kind:'scientific',title:'Evento público',start:'2030-02-05T14:00',end:'2030-02-05T15:00',public:true}),env,admin,body,json,enrollment);
 const remote=new Map(),writes=[];let revision=0;
 const request=async(url,method='GET',payload,etag)=>{
  const u=new URL(url),key=u.pathname.split('/').at(-1),list=key==='events';
  if(method==='GET')return list?Response.json({items:[]}):remote.has(key)?Response.json(remote.get(key)):new Response('',{status:404});
  writes.push(method);
  if(method==='DELETE'){assert.equal(etag,remote.get(key).etag);remote.delete(key);return new Response(null,{status:204})}
  if(method==='POST'){assert.equal(list,true);const x={...payload,etag:'v'+(++revision)};remote.set(x.id,x);return Response.json(x)}
  if(method==='PATCH'){assert.equal(etag,remote.get(key).etag);const x={...remote.get(key),...payload,etag:'v'+(++revision)};remote.set(key,x);return Response.json(x)}
  throw Error('unexpected method');
 };
 await syncActivities(env,request,base);await syncActivities(env,request,base);assert.deepEqual(writes,['POST']);assert.equal(remote.size,1);
 d.sql.prepare("UPDATE agenda_activities SET title='Evento atualizado' WHERE id=?").run(id);
 await syncActivities(env,request,base);assert.deepEqual(writes,['POST','PATCH']);assert.equal([...remote.values()][0].summary,'fonUFAL: Evento atualizado');
 d.sql.prepare("UPDATE agenda_activities SET status='cancelled' WHERE id=?").run(id);
 await syncActivities(env,request,base);assert.deepEqual(writes,['POST','PATCH','DELETE']);assert.equal(remote.size,0);
});

test('Homologação Google: calendário separado, sem convidados, sem divulgação e produção bloqueada por padrão',async()=>{
 const {calendarTarget,calendarTestRequest}=await import('./agenda.mjs');
 const e={TEMPO_AGENDA_ENABLED:'true',CALENDAR_V2_ENABLED:'true',TEMPO_ENROLLMENT_OPEN:'false',TEMPO_CALENDAR_MODE:'test'};
 assert.equal(calendarTarget({...e,TEMPO_TEST_CALENDAR_ID:'gpeffufal@gmail.com'}),null);
 assert.equal(calendarTarget({...e,TEMPO_TEST_CALENDAR_ID:'teste@group.calendar.google.com',TEMPO_ENROLLMENT_OPEN:'true'}),null);
 assert.equal(calendarTarget({...e,TEMPO_CALENDAR_MODE:'live'}),null);
 assert.equal(calendarTarget({...e,TEMPO_CALENDAR_MODE:'live',CALENDAR_SYNC_APPROVED:'true'}).test,false);
 const target=calendarTarget({...e,TEMPO_TEST_CALENDAR_ID:'teste@group.calendar.google.com'});
 const base='https://www.googleapis.com/calendar/v3/calendars/'+encodeURIComponent(target.id)+'/events';
 const x=calendarTestRequest(target,base+'?sendUpdates=all','POST',{summary:'fonUFAL: Exemplo',visibility:'public',attendees:[{email:'fonufal@googlegroups.com'}],location:'https://meet.google.com/abc-defg-hij'});
 assert.equal(new URL(x.url).searchParams.get('sendUpdates'),'none');
 assert.deepEqual(x.data.attendees,[]);assert.equal(x.data.visibility,'private');assert.equal(x.data.location,'');
 assert.equal(x.data.summary,'[Homologação] Exemplo');
 assert.deepEqual(calendarTestRequest(target,base,'PATCH',x.data).data,x.data);
 assert.throws(()=>calendarTestRequest(target,'https://www.googleapis.com/calendar/v3/calendars/gpeffufal%40gmail.com/events','POST',{}),/calendar_target/);
 assert.equal(new URL(calendarTestRequest(target,base+'/x?sendUpdates=all','DELETE').url).searchParams.get('sendUpdates'),'none');
});
