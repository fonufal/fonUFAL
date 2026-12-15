import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import worker from './worker.mjs';
import {accessRequestApproved,purgeDeniedAccessRequests,accessQueue,decideAccessRequest,registerAccessRequest,sendAccessRequestNotice,retryAccessRequestNotices} from './access-requests.mjs';
const {Miniflare,convertV4MiniflareOptions}=createRequire(import.meta.url)(process.env.TEMPO_D1_DEPS+'/node_modules/miniflare');
const base='https://fixture.test', coordinator='coord@example.test', candidate='candidate@example.test', second='second@example.test';
const user=(email,sub,name='Equipe de ensaio')=>({email,sub,name,email_verified:true});
function cookieMatch(h,name){return h.getSetCookie().map(c=>c.split(';')[0]).find(c=>c.startsWith(name+'='))}
function cookieJar(h){return h.getSetCookie().map(c=>c.split(';')[0]).join('; ')}
test('OAuth verificado, pedidos, notificação restrita, decisão, reentrada e revogação em D1',async()=>{
 const opts={modules:true,script:"export default {fetch(){return new Response('isolated access fixture')}}",d1Databases:{DB:'access-fixture'},host:'127.0.0.1',port:0,unsafeRegisterWorker:false};
 const mf=new Miniflare(typeof convertV4MiniflareOptions==='function'?{...convertV4MiniflareOptions(opts),enableDevRegistry:false,telemetry:{enabled:false}}:opts);
 const original=globalThis.fetch;
 try{
  const db=await mf.getD1Database('DB');
  for(const q of [
   'CREATE TABLE accounts(email TEXT PRIMARY KEY, sub TEXT UNIQUE, name TEXT NOT NULL DEFAULT \'\')',
   'CREATE TABLE agenda_members(email TEXT PRIMARY KEY REFERENCES accounts(email))',
   'CREATE TABLE memberships(scope_id TEXT,email TEXT)',
   'CREATE TABLE sessions(hash TEXT PRIMARY KEY,email TEXT NOT NULL REFERENCES accounts(email),expires INTEGER NOT NULL)'
  ])await db.prepare(q).run();
  for(const file of ['0016_access_requests.sql','0017_access_request_retry.sql','0018_access_notice_provider_id.sql'])for(const q of readFileSync(new URL('./migrations/'+file,import.meta.url),'utf8').replace(/^--.*$/gm,'').split(';').map(s=>s.trim()).filter(Boolean))await db.prepare(q).run();
  const env={DB:db,APP_ORIGIN:base,ADMIN_EMAILS:coordinator,TEMPO_AGENDA_ENABLED:'true',GOOGLE_CLIENT_ID:'stub',GOOGLE_CLIENT_SECRET:'stub',ACCESS_REQUESTS_ENABLED:'true',ACCESS_REQUESTS_STORAGE_READY:'true'};
  let profile=user(candidate,'sub-candidate','<script>malícia</script>');
  const notices=[];
  globalThis.fetch=async (url,opts)=>{
   if(url==='https://oauth2.googleapis.com/token')return Response.json({access_token:'stub'});
   if(url==='https://openidconnect.googleapis.com/v1/userinfo')return Response.json(profile);
   if(url==='https://api.resend.com/emails'){notices.push({id:opts.headers['Idempotency-Key'],body:JSON.parse(opts.body)});return Response.json({id:'stub-send'})}
   throw Error('Unexpected external endpoint');
  };
  const call=(p,o={},e=env)=>worker.fetch(new Request(base+p,o),e);
  const start=(p)=>call(p);
  const finish=async (p,modify=false)=>{const r=await start(p),q=new URL(r.headers.get('location')).searchParams;
   assert.equal(q.get('scope'),'openid email profile');assert.equal(q.get('code_challenge_method'),'S256');
   return call('/auth/callback?code=stub&state='+q.get('state'),{headers:{Cookie:modify?'':cookieJar(r.headers)}});
  };
  assert.deepEqual(await (await call('/access/availability',{}, {...env,ACCESS_REQUESTS_ENABLED:'false'})).json(),{enabled:false});
  assert.equal((await finish('/auth/request',true)).status,400);
  assert.equal((await finish('/auth/login')).status,403);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM access_requests').first()).n,0);
  profile={...profile,email_verified:false};assert.equal((await finish('/auth/request')).status,403);
  profile={...profile,email_verified:true};
  Object.assign(env,{ACCESS_REQUESTS_EMAIL_MODE:'resend',ACCESS_REQUESTS_RESEND_KEY:'stub-only',ACCESS_REQUESTS_FROM:'onboarding@resend.dev',ACCESS_REQUESTS_NOTIFY_TO:coordinator});
  const request=await finish('/auth/request');assert.equal(request.headers.get('location'),'/access/received');
  assert.equal(cookieMatch(request.headers,'__Host-tempo'),undefined);
  assert.equal((await finish('/auth/request')).headers.get('location'),'/access/received');
  const row=await db.prepare('SELECT * FROM access_requests WHERE email=?').bind(candidate).first();
  assert.equal(row.state,'pending');assert.equal(notices.length,1);
  assert.equal(row.notice_provider_id,'stub-send');
  assert.deepEqual(notices[0].body.to,[coordinator]);
  assert.equal(notices[0].id,'fonufal-access/'+row.id);
  assert.ok(notices[0].body.text.includes('&intent=approve')&&notices[0].body.text.includes('&intent=deny'));
  assert.ok(!notices[0].body.text.includes(candidate));
  assert.match(notices[0].body.text,new RegExp('/access/requests\\?request='+row.id));
  assert.equal(await accessRequestApproved(env,candidate),false);
  const unauth=await call('/access/requests?request='+row.id);
  assert.equal(unauth.status,303);
  profile=user(coordinator,'sub-admin');
  const fromMail=await finish(unauth.headers.get('location'));
  assert.equal(fromMail.headers.get('location'),'/access/requests?request='+row.id);
  const adminCookie=cookieMatch(fromMail.headers,'__Host-tempo');
  const review=await call('/access/requests?request='+row.id,{headers:{Cookie:adminCookie}});
  assert.equal(review.status,200);
  assert.equal(review.headers.get('Referrer-Policy'),'same-origin');
  const reviewText=await review.text();
  assert.match(reviewText,/&lt;script&gt;/);
  assert.match(reviewText,/entrega não verificada pelo Calendário/);
  assert.match(reviewText,/stub-send/);
  assert.equal(await accessRequestApproved(env,candidate),false); // GET is read-only.
  const decide=(action,cookie=adminCookie,origin=base,id=row.id)=>call('/access/requests',{method:'POST',headers:{Cookie:cookie,Origin:origin},body:new URLSearchParams({id,decision:action})});
  assert.equal((await decide('approve',adminCookie,'https://other.test')).status,403);
  assert.equal((await decide('approve',adminCookie,'null')).status,403);
  assert.equal((await decide('approve',adminCookie,'')).status,403);
  assert.equal((await decide('approve','')).status,401);
  assert.equal((await decide('approve')).status,200);
  assert.equal((await decide('approve')).status,200);
  assert.equal(await accessRequestApproved(env,candidate),true);
  assert.equal(await accessRequestApproved({...env,ACCESS_REQUESTS_ENABLED:'false'},candidate),true);
  assert.equal((await call('/access/requests',{headers:{Cookie:adminCookie}},{...env,ACCESS_REQUESTS_ENABLED:'false'})).status,200);
  assert.equal((await call('/auth/request',{}, {...env,ACCESS_REQUESTS_ENABLED:'false'})).status,404);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM agenda_members WHERE email=?').bind(candidate).first()).n,1);
  profile=user(candidate,'sub-candidate');
  const active=await finish('/auth/login');assert.equal(active.headers.get('location'),'/');
  const memberCookie=cookieMatch(active.headers,'__Host-tempo');
  assert.equal((await call('/access/requests',{headers:{Cookie:memberCookie}})).status,403);
  assert.equal((await decide('revoke',memberCookie)).status,403);
  assert.equal((await decide('revoke')).status,200);
  assert.equal(await accessRequestApproved(env,candidate),false);
  assert.equal((await finish('/auth/login')).status,403);
  // A revoked user must explicitly request again; the old link cannot decide the new request.
  assert.equal((await finish('/auth/request')).headers.get('location'),'/access/received');
  const reopened=await db.prepare('SELECT * FROM access_requests WHERE email=?').bind(candidate).first();
  assert.notEqual(reopened.id,row.id);assert.equal(reopened.state,'pending');
  assert.equal((await db.prepare('SELECT id FROM access_request_revocations WHERE id=?').bind(row.id).first()).id,row.id);
  assert.equal(await decideAccessRequest(env,{email:coordinator,admin:true},row.id,'approve'),false);
  assert.equal(await accessRequestApproved(env,candidate),false);
  assert.equal((await accessQueue(env,row.id)).status,200);
  assert.equal(notices.length,2);
  const other=await registerAccessRequest(env,user(second,'sub-second'));
  assert.equal(await sendAccessRequestNotice({...env,ACCESS_REQUESTS_NOTIFY_TO:'unexpected@example.test'},other,{isAdmin:e=>e===coordinator}),false);
  assert.equal(await decideAccessRequest(env,{email:coordinator,admin:true},other.id,'deny'),true);
  assert.equal(await decideAccessRequest(env,{email:coordinator,admin:true},other.id,'approve'),false);
  assert.equal(await accessRequestApproved(env,second),false);
  profile=user(second,'sub-second');
  const refused=await finish('/auth/request');assert.equal(refused.status,200);assert.match(await refused.text(),/Solicitação recusada/);assert.equal(cookieMatch(refused.headers,'__Host-tempo'),undefined);
  const denial=(await db.prepare('SELECT decided_at FROM access_requests WHERE id=?').bind(other.id).first()).decided_at;
  const expiry=denial+90*86400000;
  // Existing denial remains unchanged until expiry; old link is never reused.
  assert.equal((await registerAccessRequest(env,user(second,'sub-second'),{now:expiry-1})).state,'denied');
  const fixtures=[['11111111-1111-1111-1111-111111111111','pending'],['22222222-2222-2222-2222-222222222222','approved'],['33333333-3333-3333-3333-333333333333','denied']];
  for(const [id,state] of fixtures)await db.prepare('INSERT INTO access_requests(id,email,google_sub,state,created_at,decided_at) VALUES (?,?,?,?,?,?)').bind(id,id+'@example.test',id,state,denial-100*86400000,state==='denied'?denial+1:denial-100*86400000).run();
  assert.equal(await purgeDeniedAccessRequests({...env,ACCESS_REQUESTS_STORAGE_READY:'false',ACCESS_REQUESTS_ENABLED:'false'},{now:expiry}),0);
  assert.equal(await purgeDeniedAccessRequests(env,{now:expiry-1}),0);
  assert.equal(await purgeDeniedAccessRequests({...env,ACCESS_REQUESTS_ENABLED:'false',TEMPO_AGENDA_ENABLED:'false'},{now:expiry}),1);
  assert.equal(await db.prepare('SELECT 1 FROM access_requests WHERE id=?').bind(other.id).first(),null);
  assert.equal((await db.prepare("SELECT count(*) AS n FROM access_requests WHERE state IN ('pending','approved','revoked')").first()).n,3);
  assert.equal(await purgeDeniedAccessRequests(env,{now:expiry}),0);

  assert.equal((await accessQueue(env,'not-a-request')).status,200);
  assert.equal(notices.length,2);
  const after=await registerAccessRequest(env,user(second,'sub-second'),{now:expiry+1});assert.notEqual(after.id,other.id);assert.equal(after.state,'pending');
  // Independent cron retries, even if the original browser never returns.
  const now=expiry+1000;
  await db.prepare("UPDATE access_requests SET notice_sent_at=? WHERE state='pending' AND id<>?").bind(now,after.id).run();
  const attempts=[];
  const simulated=async(_url,opts)=>{attempts.push(opts.headers['Idempotency-Key']);return new Response('',{status:attempts.length===1?503:200})};
  const isAdmin=e=>e===coordinator;
  assert.equal(await retryAccessRequestNotices(env,{now,send:simulated,isAdmin}),0);
  assert.equal(attempts.length,1);
  assert.equal(await retryAccessRequestNotices(env,{now:now+599999,send:simulated,isAdmin}),0);
  assert.equal(await retryAccessRequestNotices({...env,ACCESS_REQUESTS_ENABLED:'false'},{now:now+600000,send:simulated,isAdmin}),1);
  assert.equal(attempts.length,2);assert.equal(attempts[0],attempts[1]);
  assert.equal(await retryAccessRequestNotices(env,{now:now+1200000,send:simulated,isAdmin}),0);
  assert.equal(attempts.length,2);
 }finally{globalThis.fetch=original;await mf.dispose()}
});
