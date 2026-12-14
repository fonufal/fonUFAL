import test from "node:test";
import assert from "node:assert/strict";
import worker,{validateSlots,canReview} from "./worker.mjs";
const slots=Object.fromEntries(Array.from({length:40},(_,i)=>["0-"+i,"p"]));
test("20h accepted; 19.5h and empty submission rejected",()=>{assert.equal(Object.keys(JSON.parse(validateSlots(slots,true))).length,40);assert.throws(()=>validateSlots(Object.fromEntries(Object.entries(slots).slice(0,39)),true),{status:400});assert.throws(()=>validateSlots({},true),{status:400});assert.equal(validateSlots({},false),"{}")});
test("invalid day, time, mode, arrays",()=>{for(let bad of [{"7-1":"p"},{"0-48":"r"},{"0-1":"x"},[]])assert.throws(()=>validateSlots(bad,false),{status:400})});
test("only valid submitted plans can be approved",()=>{assert.equal(canReview("submitted","approve",JSON.stringify(slots)),true);assert.equal(canReview("draft","approve",JSON.stringify(slots)),false);assert.equal(canReview("submitted","approve","{}"),false);assert.equal(canReview("submitted","return","{}"),true)});
test("API denies anonymous read and foreign origin mutation",async()=>{const env={APP_ORIGIN:"https://tempo.example.org"};let res=await worker.fetch(new Request(env.APP_ORIGIN+"/api/me"),env);assert.equal(res.status,401);res=await worker.fetch(new Request(env.APP_ORIGIN+"/api/plan?scope=x",{method:"PUT",headers:{Origin:"https://evil.example.org"}}),env);assert.equal(res.status,403)});
function fakeEnv(){return {APP_ORIGIN:"https://tempo.example.org",ADMIN_EMAILS:"admin@example.org",TEMPO_TEST_EMAILS:"student@example.org",DB:{prepare(sql){let args=[];return {bind(...a){args=a;return this},async first(){if(sql.includes("FROM sessions"))return {email:"student@example.org",name:"Student Test"};if(sql.includes("FROM memberships WHERE email="))return {ok:1};if(sql.includes("FROM scopes WHERE id="))return {id:args[0],open:1};if(sql.includes("FROM memberships WHERE scope_id="))return args[0]==="own"&&args[1]==="student@example.org"?{ok:1}:null;if(sql.includes("FROM plans WHERE")){assert.deepEqual(args,["own","student@example.org"]);return null}throw Error("Unexpected SQL: "+sql)},async all(){assert.deepEqual(args,["own","student@example.org"]);return {results:[]}}}}}}}
test("student cannot read admin data or another scope; own plan scoped by authenticated email",async()=>{let env=fakeEnv(),headers={Cookie:"__Host-tempo="+"a".repeat(64)};for(let path of ["admin/team?scope=own","admin/history?scope=own"]){let r=await worker.fetch(new Request(env.APP_ORIGIN+"/api/"+path,{headers}),env);assert.equal(r.status,403)}let r=await worker.fetch(new Request(env.APP_ORIGIN+"/api/plan?scope=other",{headers}),env);assert.equal(r.status,404);r=await worker.fetch(new Request(env.APP_ORIGIN+"/api/plan?scope=own&email=other@example.org",{headers}),env);assert.equal(r.status,200);assert.deepEqual(await r.json(),{plan:null,history:[]})});

test("homologation gate denies an existing student session by default; explicit test-only and explicit enrollment modes remain scoped",async()=>{
 let path="/api/plan?scope=own", headers={Cookie:"__Host-tempo="+"a".repeat(64)};
 for(let env of [{...fakeEnv(),TEMPO_TEST_EMAILS:""},{...fakeEnv(),TEMPO_TEST_EMAILS:"other@example.org",TEMPO_ENROLLMENT_OPEN:"TRUE"}]){
   const r=await worker.fetch(new Request(env.APP_ORIGIN+path,{headers}),env);
   assert.equal(r.status,401);
 }
 for(let env of [fakeEnv(),{...fakeEnv(),TEMPO_TEST_EMAILS:"",TEMPO_ENROLLMENT_OPEN:"true"}]){
   const r=await worker.fetch(new Request(env.APP_ORIGIN+path,{headers}),env);
   assert.equal(r.status,200);
 }
});
test("homologation gate refuses non-test enrollment before recording a verified OAuth identity",async()=>{
 const old=globalThis.fetch;
 let count=0,dbReads=0;
 globalThis.fetch=async(url,init)=>{
   assert.equal(init.redirect,"error");
   if(++count===1)return Response.json({access_token:"synthetic-only"});
   return Response.json({email:"student@example.org",email_verified:true,sub:"synthetic-student-id"});
 };
 try {
   let env={...fakeEnv(),TEMPO_TEST_EMAILS:"other@example.org",DB:{prepare(){dbReads++; throw Error("DB must remain untouched");}}};
   const h={Cookie:"__Host-tempo-state=fixture; __Host-tempo-pkce=fixture"};
   let r=await worker.fetch(new Request(env.APP_ORIGIN+"/auth/callback?state=fixture&code=fixture",{headers:h}),env);
   assert.equal(r.status,403); assert.equal(count,2); assert.equal(dbReads,0);
 } finally{globalThis.fetch=old;}
});
function enrollmentEnv(){
 const env={...fakeEnv(),TEMPO_TEST_EMAILS:"student@example.org"};
 let batches=[];
 env.DB={prepare(sql){let args=[];return {sql,bind(...a){args=a;this.args=a;return this},
 async first(){if(sql.includes("FROM sessions"))return {email:"admin@example.org",name:"Synthetic Admin"};if(sql.includes("FROM scopes WHERE id="))return {id:args[0],open:1};throw Error("Unexpected");}}},
 async batch(stmts){batches.push(stmts.map(s=>s.sql));}
 };
 return {env,batches};
}
test("administrator can manage test memberships and revoke anyone while closed, but cannot admit a non-test email",async()=>{
 const {env,batches}=enrollmentEnv();
 const add=(email,remove=false)=>worker.fetch(new Request(env.APP_ORIGIN+"/api/admin/members?scope=fixture",{method:"POST",headers:{Cookie:"__Host-tempo="+"a".repeat(64),Origin:env.APP_ORIGIN,"Content-Type":"application/json"},body:JSON.stringify({email,remove})}),env);
 assert.equal((await add("other@example.org")).status,403);assert.equal(batches.length,0);
 assert.equal((await add("student@example.org")).status,200);assert.equal(batches.length,1);
 assert.equal((await add("other@example.org",true)).status,200);assert.equal(batches.length,2);assert.match(batches[1][1],/DELETE FROM sessions/);
 env.TEMPO_ENROLLMENT_OPEN="true";
 assert.equal((await add("other@example.org")).status,200);assert.equal(batches.length,3);
});
test("only configured HTTPS origin accepts requests; invalid local configuration fails closed",async()=>{
 const env=fakeEnv();
 for(const p of ["/","/api/me","/auth/login"])assert.equal((await worker.fetch(new Request("https://unconfigured.example.org"+p),env)).status,404);
 assert.equal((await worker.fetch(new Request(env.APP_ORIGIN+"/api/me"),{...env,APP_ORIGIN:undefined})).status,503);
 assert.equal((await worker.fetch(new Request(env.APP_ORIGIN+"/api/me"),{...env,APP_ORIGIN:env.APP_ORIGIN+"/"})).status,503);
});
