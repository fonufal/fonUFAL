import test from "node:test";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
const mfPkg=createRequire(import.meta.url)(process.env.TEMPO_D1_DEPS+'/node_modules/miniflare');
const {Miniflare}=mfPkg;
import {readFileSync} from "node:fs";
import worker from "./worker.mjs";
const hostname="https://tempo-homologation.example.test";
const users={
  admin:{email:"coord@example.test",sub:"coord-fixture",name:"Coordenação Fictícia"},
  a:{email:"a@example.test",sub:"a-fixture",name:"Bolsista Fictício A"},
  b:{email:"b@example.test",sub:"b-fixture",name:"Bolsista Fictício B"},
  guest:{email:"guest@example.test",sub:"guest-fixture",name:"Visitante Fictício"}
};
const migration=readFileSync(new URL("./migrations/0001_initial.sql",import.meta.url),"utf8");
const outboxMigration=readFileSync(new URL("./migrations/0002_notification_outbox.sql",import.meta.url),"utf8");
const calendarMigration=readFileSync(new URL("./migrations/0003_calendar_notifications.sql",import.meta.url),"utf8");
async function setup(){
  const options={modules:true,script:"export default {fetch(){return new Response('local emulator fixture');}}",d1Databases:{DB:"tempo-d1-fixture"},host:"127.0.0.1",port:0,unsafeRegisterWorker:false};
  const mf=new Miniflare(typeof mfPkg.convertV4MiniflareOptions==="function"?{...mfPkg.convertV4MiniflareOptions(options),enableDevRegistry:false,telemetry:{enabled:false}}:options);
  const db=await mf.getD1Database("DB");
  // D1's single prepared statements preserve whole SQL trigger bodies.
  for(const file of [migration,outboxMigration,calendarMigration]){
    let q="", trigger=false;
    for(const line of file.split("\n")){
      const item=line.trim();
      if(!item||item.startsWith("--")||item==="PRAGMA foreign_keys=ON;")continue;
      if(!q&&/^CREATE TRIGGER/i.test(item))trigger=true;
      q+=(q?"\n":"")+item;
      if((trigger&&/\bEND;$/i.test(item))||(!trigger&&item.endsWith(";"))){await db.prepare(q).run();q="";trigger=false;}
    }
    assert.equal(q,"");
  }
  const env={DB:db,APP_ORIGIN:hostname,GOOGLE_CLIENT_ID:"oauth-client-fixture",GOOGLE_CLIENT_SECRET:"oauth-secret-fixture",
    TEMPO_ENROLLMENT_OPEN:"false",ADMIN_EMAILS:users.admin.email,TEMPO_TEST_EMAILS:[users.a.email,users.b.email].join(","),
    ASSETS:{async fetch(){return new Response("static synthetic asset");}}};
  return {mf,db,env};
}
class Browser{
  constructor(env){this.env=env;this.jar=new Map();}
  async request(path,method="GET",body){
    const headers=new Headers();
    if(this.jar.size)headers.set("Cookie",[...this.jar].map(([n,v])=>n+"="+v).join("; "));
    if(method!=="GET"&&method!=="HEAD")headers.set("Origin",hostname);
    if(body!==undefined)headers.set("Content-Type","application/json");
    const r=await worker.fetch(new Request(hostname+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)}),this.env);
    for(const cookie of r.headers.getSetCookie()){
      const i=cookie.indexOf("="),n=cookie.slice(0,i),v=cookie.slice(i+1,cookie.indexOf(";"));
      if(cookie.includes("Max-Age=0"))this.jar.delete(n);else this.jar.set(n,v);
    }
    return r;
  }
}
async function request(client,path,status,method,body){
  const res=await client.request(path,method,body);
  assert.equal(res.status,status,[method??"GET",path].join(" "));
  return res;
}
const grade=n=>Object.fromEntries(Array.from({length:n},(_,i)=>[Math.floor(i/8)+"-"+(18+i%8),"p"]));
const cloneGrade=(g,k,v)=>({...g,[k]:v});
const scope=(p,id)=>p+"?scope="+encodeURIComponent(id);
function googleFixture(){
  let previous=globalThis.fetch, n=0;
  const expected=new Map(), validTokens=new Map();
  const exchanges=[];
  globalThis.fetch=async(url,init)=>{
    if(url==="https://oauth2.googleapis.com/token"){
      assert.equal(init.method,"POST");
      assert.equal(init.redirect,"error");
      const code=init.body.get("code"), req=expected.get(code);
      if(!req)return Response.json({error:"fixture-not-authorized"},{status:400});
      expected.delete(code);
      assert.equal(init.body.get("client_id"),"oauth-client-fixture");
      assert.equal(init.body.get("grant_type"),"authorization_code");
      assert.equal(init.body.get("redirect_uri"),hostname+"/auth/callback");
      const hash=Buffer.from(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(init.body.get("code_verifier")))).toString("base64url");
      assert.equal(hash,req.challenge);
      const token="synthetic-token-"+n++;
      validTokens.set(token,req.person);
      exchanges.push(req.person.sub);
      return Response.json({access_token:token});
    }
    if(url==="https://openidconnect.googleapis.com/v1/userinfo"){
      assert.equal(init.redirect,"error");
      const token=init.headers.Authorization.replace(/^Bearer /,""), person=validTokens.get(token);
      if(!person)return new Response(null,{status:401});
      validTokens.delete(token);
      return Response.json({...person,email_verified:true});
    }
    throw new Error("No external request permitted by the harness.");
  };
  return {
    async login(browser,person,status=303){
      const begin=await request(browser,"/auth/login",303);
      for(const cookie of begin.headers.getSetCookie())assert.match(cookie,/Path=\/; Secure; HttpOnly; SameSite=Lax/);
      const u=new URL(begin.headers.get("Location"));
      assert.equal(u.origin,"https://accounts.google.com");
      assert.equal(u.searchParams.get("scope"),"openid email profile");
      assert.equal(u.searchParams.get("code_challenge_method"),"S256");
      const code="synthetic-"+(++n);
      expected.set(code,{person,challenge:u.searchParams.get("code_challenge")});
      const out=await request(browser,"/auth/callback?"+new URLSearchParams({code,state:u.searchParams.get("state")}),status);
      if(status===303){
        assert.equal(out.headers.get("Location"),"/");
        assert.match(out.headers.getSetCookie().join(" "),/__Host-tempo=[a-f0-9]{64}; Path=\/; Secure; HttpOnly; SameSite=Lax; Max-Age=28800/);
        assert.equal(browser.jar.has("__Host-tempo-state"),false);
        assert.equal(browser.jar.has("__Host-tempo-pkce"),false);
      }else assert.equal(browser.jar.has("__Host-tempo"),false);
      return out;
    },
    get exchanges(){return exchanges.length;},
    end(){globalThis.fetch=previous;}
  };
}
test("Worker + Miniflare D1: closed enrollment, role and record isolation, real session renewal and plan lifecycle",async()=>{
  const {env,db,mf}=await setup(), oauth=googleFixture();
  const anonymous=new Browser(env), coord=new Browser(env), a1=new Browser(env), a2=new Browser(env), b=new Browser(env);
  try {
    const root=await request(anonymous,"/",200);
    assert.match(root.headers.get("Content-Security-Policy"),/connect-src 'self'/);
    assert.equal((await request(anonymous,"/api/me",401)).headers.get("Cache-Control"),"no-store");
    await oauth.login(coord,users.admin);
    await request(coord,"/api/admin/scopes",200,"POST",{project:"Projeto fictício",semester:"2027.1"});
    await request(coord,"/api/admin/scopes",200,"POST",{project:"Projeto separado",semester:"2027.1"});
    const adminMe=await (await request(coord,"/api/me",200)).json();
    assert.equal(adminMe.user.admin,true);
    const own=adminMe.scopes.find(s=>s.project==="Projeto fictício").id;
    const separate=adminMe.scopes.find(s=>s.project==="Projeto separado").id;
    await request(coord,scope("/api/admin/members",own),403,"POST",{email:users.guest.email});
    const guest=new Browser(env);
    await oauth.login(guest,users.guest,403);
    assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM accounts WHERE email=?").bind(users.guest.email).first()).n,0);
    await request(coord,scope("/api/admin/members",own),200,"POST",{email:users.a.email});
    await request(coord,scope("/api/admin/members",own),200,"POST",{email:users.b.email});
    await oauth.login(a1,users.a);
    await oauth.login(a2,users.a);
    await oauth.login(b,users.b);
    assert.notEqual(a1.jar.get("__Host-tempo"),a2.jar.get("__Host-tempo"));
    assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE email=?").bind(users.a.email).first()).n,2);
    assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE hash=?").bind(a1.jar.get("__Host-tempo")).first()).n,0);
    assert.equal(oauth.exchanges,5);
    const aa=await (await request(a1,"/api/me",200)).json();
    assert.equal(aa.user.admin,false);
    assert.deepEqual(aa.scopes.map(x=>x.id),[own]);
    await request(a1,"/api/me",200,"PUT",{name:"Nome fictício atualizado"});
    assert.equal((await (await request(a2,"/api/me",200)).json()).user.name,"Nome fictício atualizado");
    await request(b,scope("/api/admin/team",own),403);
    await request(b,scope("/api/admin/history",own),403);
    await request(b,scope("/api/admin/open",own),403,"PUT",{open:false});
    await request(a1,scope("/api/plan",separate),404);
    await request(a1,scope("/api/plan",separate),404,"PUT",{version:0,status:"draft",slots:{}});
    let ar=scope("/api/plan",own);
    await request(a1,ar,200,"PUT",{version:0,status:"draft",slots:grade(39)});
    await request(a1,ar,400,"PUT",{version:1,status:"submitted",slots:grade(39)});
    const draft=await (await request(a2,ar,200)).json();
    assert.equal(draft.plan.version,1);
    assert.equal(draft.plan.status,"draft");
    assert.equal(Object.keys(draft.plan.slots).length,39);
    assert.deepEqual(await (await request(b,ar,200)).json(),{plan:null,history:[]});
    await request(a1,ar,200,"PUT",{version:1,status:"submitted",slots:grade(40)});
    const adminTeam=await (await request(coord,scope("/api/admin/team",own),200)).json();
    assert.equal(adminTeam.team.length,2);
    assert.equal(adminTeam.team.find(p=>p.email===users.a.email).status,"submitted");
    assert.equal(adminTeam.team.find(p=>p.email===users.b.email).status,null);
    const review=scope("/api/admin/review",own);
    await request(coord,review,200,"PUT",{email:users.a.email,version:2,action:"approve"});
    const approved=await (await request(a2,ar,200)).json();
    assert.equal(approved.plan.version,3);
    assert.deepEqual(approved.plan.active_slots,grade(40));
    const changed=cloneGrade(grade(40),"0-18","r");
    await request(a1,ar,200,"PUT",{version:3,status:"submitted",slots:changed});
    await request(a2,ar,409,"PUT",{version:3,status:"submitted",slots:grade(40)});
    const inReview=await (await request(a2,ar,200)).json();
    assert.equal(inReview.plan.version,4);
    assert.equal(inReview.plan.slots["0-18"],"r");
    assert.equal(inReview.plan.active_slots["0-18"],"p");
    await request(coord,review,409,"PUT",{email:users.a.email,version:3,action:"approve"});
    await request(coord,review,200,"PUT",{email:users.a.email,version:4,action:"return",note:"Nota de ajuste fictícia"});
    const returned=await (await request(a2,ar,200)).json();
    assert.equal(returned.plan.plan_version,undefined);
    assert.equal(returned.plan.version,5);
    assert.equal(returned.plan.status,"revision");
    assert.equal(returned.plan.active_slots["0-18"],"p");
    assert.equal(returned.plan.note,"Nota de ajuste fictícia");
    await request(a1,ar,200,"PUT",{version:5,status:"submitted",slots:changed});
    await request(coord,review,200,"PUT",{email:users.a.email,version:6,action:"approve"});
    const final=await (await request(a2,ar,200)).json();
    assert.equal(final.plan.version,7);
    assert.equal(final.plan.active_slots["0-18"],"r");
    assert.deepEqual(final.history.map(h=>h.version),[7,6,5,4,3,2,1,0]);
    assert.deepEqual(final.history.map(h=>h.status),["approved","submitted","revision","submitted","approved","submitted","draft","draft"]);
    const history=await (await request(coord,scope("/api/admin/history",own),200)).json();
    assert.equal(history.history.length,8);
    assert.ok(history.history.every(h=>h.email===users.a.email));
    await request(coord,scope("/api/admin/open",own),200,"PUT",{open:false});
    await request(a1,ar,409,"PUT",{version:7,status:"draft",slots:grade(40)});
    await request(a1,ar,200);
    await request(coord,scope("/api/admin/open",own),200,"PUT",{open:true});
    await request(a1,ar,200,"PUT",{version:7,status:"draft",slots:grade(38)});
    await request(a1,"/api/logout",303,"POST");
    await request(a1,"/api/me",401);
    assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE email=?").bind(users.a.email).first()).n,1);
    await request(a2,ar,200);
    await request(coord,scope("/api/admin/members",own),200,"POST",{email:users.a.email,remove:true});
    await request(a2,ar,401);
    assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE email=?").bind(users.a.email).first()).n,0);
    const after=await (await request(coord,scope("/api/admin/history",own),200)).json();
    assert.equal(after.history.length,9);
    await request(b,ar,200);
    assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM tempo_notification_outbox").first()).n,0);
    assert.deepEqual((await db.prepare("PRAGMA foreign_key_check").all()).results,[]);
  }finally{oauth.end();await mf.dispose();}
});
