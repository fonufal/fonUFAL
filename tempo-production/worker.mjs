import {accessRequestsOn,accessAdministrationOn,approvedAccessEmails,purgeDeniedAccessRequests,retryAccessRequestNotices,accessRequestApproved,registerAccessRequest,sendAccessRequestNotice,decideAccessRequest,accessPage,accessQueue} from "./access-requests.mjs";
import {can,grants} from "./permissions.mjs";
import {membershipAudit} from "./membership-audit.mjs";
import {loanRoute,loanAccess} from "./loans.mjs";
import { calendarRoute, v2, policy, roles, minimum, sharedPlan } from "./calendar-v2.mjs";
import { groupRoute } from "./group.mjs";
import { agendaRoute, syncAgenda } from "./agenda.mjs";
import { runScheduledNotifications } from "./institutional-notifications.mjs";
const MIN=40;
const enc=new TextEncoder();
const random=()=>[...crypto.getRandomValues(new Uint8Array(32))].map(x=>x.toString(16).padStart(2,"0")).join("");
const hash=async s=>[...new Uint8Array(await crypto.subtle.digest("SHA-256",enc.encode(s)))].map(x=>x.toString(16).padStart(2,"0")).join("");
const challenge=async s=>btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest("SHA-256",enc.encode(s))))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
const headers={"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer","X-Frame-Options":"DENY"};
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{...headers,"Content-Type":"application/json;charset=UTF-8"}});
// Standalone navigation fallback; request and upstream error details never enter this document.
const authErrorPage = `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>Não foi possível entrar | Calendário fonUFAL</title>
<link rel="stylesheet" href="/style.css">
<link rel="stylesheet" href="/agenda.css">
<link rel="stylesheet" href="/calendar.css">
<link rel="stylesheet" href="/clean.css">
</head>
<body class="calendar-v2">
<a class="skip-link" href="#main">Ir para o conteúdo</a>
<header><div class="top"><div class="brand"><img src="/fonufal.svg" alt="fonUFAL"><span>Calendário</span></div></div></header>
<main id="main" tabindex="-1">
<section class="panel login">
<div class="eyebrow">fonUFAL</div>
<h1>Não foi possível entrar</h1>
<p>Volte à tela de login e tente novamente com a conta Google autorizada.</p>
<a href="/">Voltar à tela de login</a>
</section>
</main>
</body>
</html>`;
const authError=(status)=>new Response(authErrorPage,{status,headers:{
 ...headers,
 "Content-Type":"text/html; charset=UTF-8",
 "Content-Security-Policy":"default-src 'none'; style-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
}});
const fail=(status,message)=>{throw Object.assign(new Error(message),{status})};
const cookie=(name,val,age)=>name+"="+val+"; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age="+age;
const cookies=r=>Object.fromEntries((r.headers.get("Cookie")||"").split(";").map(x=>x.trim().split("=")).filter(x=>x.length===2));
const redirect=(to,cs=[])=>{let h=new Headers({...headers,Location:to});for(const c of cs)h.append("Set-Cookie",c);return new Response(null,{status:303,headers:h})};
const emailValid=e=>typeof e==="string"&&e.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
const emails=value=>String(value||"").toLowerCase().split(",").map(s=>s.trim()).filter(emailValid);
const admin=(email,env)=>emails(env.ADMIN_EMAILS).includes(email);
const enrollmentOpen=env=>env.TEMPO_ENROLLMENT_OPEN==="true";
const enrollmentAllows=(email,env)=>enrollmentOpen(env)||admin(email,env)||emails(env.TEMPO_TEST_EMAILS).includes(email);
export function validateSlots(s,submit=false,min=MIN){if(!s||typeof s!=="object"||Array.isArray(s))fail(400,"Grade inválida.");let entries=Object.entries(s);if(entries.length>336||entries.some(([k,v])=>!(/^[0-6]-(?:[0-9]|[1-3][0-9]|4[0-7])$/.test(k)&&["p","r","f"].includes(v))))fail(400,"Bloco inválido.");if(submit&&entries.length<min)fail(400,"Carga mínima: "+(min/2)+" horas.");return JSON.stringify(Object.fromEntries(entries.sort(([a],[b])=>a.localeCompare(b))))}
export function canReview(status,action,slots,min=MIN){return status==="submitted"&&action==="approve"&&Object.keys(JSON.parse(slots)).length>=min||status==="submitted"&&action==="return"}
const row=p=>p?{...p,slots:JSON.parse(p.slots),active_slots:p.active_slots?JSON.parse(p.active_slots):null}:null;
async function permitted(db,email,scope){return !!await db.prepare("SELECT 1 FROM memberships WHERE scope_id=? AND email=?").bind(scope,email).first()}
async function allowed(db,email,env){return (enrollmentAllows(email,env)&&(admin(email,env)||(!!await db.prepare("SELECT 1 FROM memberships WHERE email=? LIMIT 1").bind(email).first()||(env.TEMPO_AGENDA_ENABLED==="true"&&!!await db.prepare("SELECT 1 FROM agenda_members WHERE email=?").bind(email).first()))))||await accessRequestApproved(env,email)}
// Resolve the dynamic grants once per route, not one D1 query per displayed member.
async function effectiveEnrollment(env){const dynamic=await approvedAccessEmails(env);return (email,e=env)=>enrollmentAllows(email,e)||dynamic.has(email)}
async function identity(r,env){let token=cookies(r)["__Host-tempo"];if(!token||!/^[a-f0-9]{64}$/.test(token))fail(401,"Entre com sua conta Google.");let u=await env.DB.prepare("SELECT a.email,a.name FROM sessions s JOIN accounts a ON a.email=s.email WHERE s.hash=? AND s.expires>?").bind(await hash(token),Date.now()).first();if(!u||!await allowed(env.DB,u.email,env))fail(401,"Sessão inválida ou acesso revogado.");return {...u,admin:admin(u.email,env),...(v2(env)?{grants:await grants(env.DB,u)}:{})}}
async function body(r){if(!r.headers.get("Content-Type")?.startsWith("application/json"))fail(415,"Formato inválido.");const t=await r.text();if(t.length>24000)fail(413,"Solicitação muito grande.");try{return JSON.parse(t)}catch{fail(400,"JSON inválido.")}}
function requireAdmin(u){if(!u.admin)fail(403,"Acesso restrito à coordenação.")}
async function scopeCheck(db,u,id,open=false){let s=await db.prepare("SELECT * FROM scopes WHERE id=?").bind(id).first();if(!s||(!u.admin&&!await permitted(db,u.email,id)&&!u.grants?.some(g=>g.capability==='project'&&g.object_id===id)))fail(404,"Projeto ou semestre indisponível.");if(open&&!s.open)fail(409,"Semestre encerrado.");return s}
async function handle(r,env){const url=new URL(r.url),p=url.pathname,method=r.method,db=env.DB;
let configuredOrigin;
try{configuredOrigin=new URL(env.APP_ORIGIN)}catch{fail(503,"Origem da aplicação ainda não configurada.")}
if(configuredOrigin.protocol!=="https:"||configuredOrigin.origin!==env.APP_ORIGIN)fail(503,"Origem HTTPS da aplicação ainda não configurada.");
if(url.origin!==configuredOrigin.origin)fail(404,"Recurso não encontrado.");
if(p==="/access/availability"&&method==="GET")return json({enabled:accessRequestsOn(env)});
if(p==="/access/received"&&method==="GET"&&accessRequestsOn(env))return accessPage("Solicitação registrada","<p>Se a conta estiver apta, seu pedido será encaminhado à coordenação. Nenhum acesso é concedido até a aprovação.</p><a href=\"/\">Voltar ao Calendário</a>");
if(p==="/access/requests"&&accessAdministrationOn(env)){
 let operator;try{operator=await identity(r,env)}catch(e){if(method==="GET"&&e.status===401)return redirect("/auth/login?continue=access-requests"+(/^[a-f0-9-]{36}$/.test(url.searchParams.get("request")||"")?"&request="+url.searchParams.get("request"):""));throw e}
 requireAdmin(operator);
 if(method==="GET")return accessQueue(env,url.searchParams.get("request"),url.searchParams.get("intent")==="approve"?"Confirme a aprovação abaixo.":url.searchParams.get("intent")==="deny"?"Confirme a recusa abaixo.":"");
 if(method!=="POST"||r.headers.get("Origin")!==env.APP_ORIGIN)fail(403,"Origem não autorizada.");
 if(!r.headers.get("Content-Type")?.startsWith("application/x-www-form-urlencoded"))fail(415,"Formato inválido.");
 const raw=await r.text();if(raw.length>2048)fail(400,"Solicitação muito grande.");
 const form=new URLSearchParams(raw);
 const ok=await decideAccessRequest(env,operator,form.get("id")||"",form.get("decision"));
 return accessQueue(env,form.get("id"),ok?"Decisão registrada.":"Nenhuma alteração: o pedido já foi decidido ou a identidade não corresponde.");
}
if((p==="/auth/login"||p==="/auth/request")&&method==="GET"){
 if(p==="/auth/request"&&!accessRequestsOn(env))fail(404,"Recurso não encontrado.");
 const intent=p==="/auth/request"?"request":url.searchParams.get("continue")==="access-requests"?"review":"login";
if(!env.GOOGLE_CLIENT_ID||!env.GOOGLE_CLIENT_SECRET||!env.ADMIN_EMAILS||!env.APP_ORIGIN||url.origin!==env.APP_ORIGIN)fail(503,"Autenticação ainda não configurada.");let state=random(),verifier=random();let q=new URLSearchParams({client_id:env.GOOGLE_CLIENT_ID,redirect_uri:env.APP_ORIGIN+"/auth/callback",response_type:"code",scope:"openid email profile",state,code_challenge:await challenge(verifier),code_challenge_method:"S256",prompt:"select_account"});return redirect("https://accounts.google.com/o/oauth2/v2/auth?"+q,[cookie("__Host-tempo-state",state,600),cookie("__Host-tempo-pkce",verifier,600),...(accessAdministrationOn(env)?[cookie("__Host-tempo-intent",intent,600),cookie("__Host-tempo-review",intent==="review"&&/^[a-f0-9-]{36}$/.test(url.searchParams.get("request")||"")?url.searchParams.get("request"):"",600)]:[])])}
if(p==="/auth/callback"&&method==="GET"){const c=cookies(r),state=url.searchParams.get("state"),code=url.searchParams.get("code");if(!env.APP_ORIGIN||url.origin!==env.APP_ORIGIN||!state||state!==c["__Host-tempo-state"]||!code||!c["__Host-tempo-pkce"])fail(400,"Autenticação inválida. Volte e tente novamente.");let t=await fetch("https://oauth2.googleapis.com/token",{method:"POST",redirect:"error",body:new URLSearchParams({code,client_id:env.GOOGLE_CLIENT_ID,client_secret:env.GOOGLE_CLIENT_SECRET,redirect_uri:env.APP_ORIGIN+"/auth/callback",grant_type:"authorization_code",code_verifier:c["__Host-tempo-pkce"]})});if(!t.ok)fail(401,"Falha na autenticação Google.");let tok=await t.json();if(!tok.access_token)fail(401,"Falha na autenticação Google.");let f=await fetch("https://openidconnect.googleapis.com/v1/userinfo",{redirect:"error",headers:{Authorization:"Bearer "+tok.access_token}});if(!f.ok)fail(401,"Conta não verificada.");let info=await f.json(),email=String(info.email||"").toLowerCase();if(info.email_verified!==true||!emailValid(email)||typeof info.sub!=="string"||!info.sub||info.sub.length>256)fail(403,"E-mail não autorizado pela coordenação.");if(!await allowed(db,email,env)){
 if(c["__Host-tempo-intent"]!=="request"||!accessRequestsOn(env))fail(403,"E-mail não autorizado pela coordenação.");
 const requestRow=await registerAccessRequest(env,{...info,email});
 if(!requestRow)fail(429,"Não foi possível receber a solicitação agora. Tente novamente mais tarde.");
 const cleared=[cookie("__Host-tempo-state","",0),cookie("__Host-tempo-pkce","",0),cookie("__Host-tempo-intent","",0),cookie("__Host-tempo-review","",0)];
 if(requestRow.state!=="pending"){
  const refused=requestRow.state==="denied";
  const page=accessPage(refused?"Solicitação recusada":"Solicitação indisponível",refused?"<p>A coordenação já recusou este pedido. Para esclarecimentos, utilize o contato indicado na política de privacidade. O registro recusado é eliminado do banco ativo após 90 dias da decisão.</p><p><a href=\"/privacidade\">Política de privacidade e contato</a></p><p><a href=\"/\">Voltar ao Calendário</a></p>":"<p>Não foi possível criar um novo pedido para esta conta. Contate a coordenação.</p><a href=\"/\">Voltar ao Calendário</a>");
  for(const c of cleared)page.headers.append("Set-Cookie",c);
  return page;
 }
 await sendAccessRequestNotice(env,requestRow,{isAdmin:e=>admin(e,env)});
 return redirect("/access/received",cleared);
}await db.prepare("INSERT OR IGNORE INTO accounts(email) VALUES(?)").bind(email).run();let up=await db.prepare("UPDATE accounts SET sub=?,name=CASE WHEN name='' THEN ? ELSE name END WHERE email=? AND (sub IS NULL OR sub=?)").bind(info.sub,String(info.name||"").slice(0,160),email,info.sub).run();if(up.meta.changes!==1)fail(403,"Identidade não corresponde ao cadastro.");let token=random(),expiry=Date.now()+8*3600000;await db.batch([db.prepare("DELETE FROM sessions WHERE expires<=?").bind(Date.now()),db.prepare("INSERT INTO sessions(hash,email,expires) VALUES(?,?,?)").bind(await hash(token),email,expiry)]);return redirect(c["__Host-tempo-intent"]==="review"&&admin(email,env)&&accessAdministrationOn(env)?"/access/requests"+(/^[a-f0-9-]{36}$/.test(c["__Host-tempo-review"]||"")?"?request="+c["__Host-tempo-review"]:""):"/",[cookie("__Host-tempo-review","",0),cookie("__Host-tempo",token,28800),cookie("__Host-tempo-state","",0),cookie("__Host-tempo-pkce","",0),cookie("__Host-tempo-intent","",0)])}
if(!p.startsWith("/api/")){if(method!=="GET"&&method!=="HEAD")fail(405,"Método inválido.");let asset=await env.ASSETS.fetch(r),h=new Headers(asset.headers);for(let [k,v] of Object.entries(headers))h.set(k,v);h.set("Content-Security-Policy","default-src 'none'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");return new Response(asset.body,{status:asset.status,headers:h})}
if(!["GET","POST","PUT"].includes(method))fail(405,"Método inválido.");if(method!=="GET"&&(!env.APP_ORIGIN||r.headers.get("Origin")!==env.APP_ORIGIN||url.origin!==env.APP_ORIGIN))fail(403,"Origem não autorizada.");
const u=await identity(r,env);
if(p==="/api/admin/membership-audit"&&method==="GET"){
 requireAdmin(u);
 if(!v2(env)||env.TEMPO_AGENDA_ENABLED!=="true")fail(404,"Calendário indisponível.");
 return json({rows:await membershipAudit(env,{explicit:emails(env.TEMPO_TEST_EMAILS),admins:emails(env.ADMIN_EMAILS),open:enrollmentOpen(env),requestsOn:accessAdministrationOn(env)})});
}
if(p==="/api/loans"||p.startsWith("/api/loans/"))return loanRoute(r,env,u,body,json);
if(p.startsWith("/api/calendar/"))return calendarRoute(r,env,u,body,json,await effectiveEnrollment(env));
if(p==="/api/agenda"||p.startsWith("/api/agenda/"))return agendaRoute(r,env,u,body,json);
if(p==="/api/group"||p.startsWith("/api/group/"))return groupRoute(r,env,u,body,json,await effectiveEnrollment(env));
if(p==="/api/logout"&&method==="POST"){await db.prepare("DELETE FROM sessions WHERE hash=?").bind(await hash(cookies(r)["__Host-tempo"])).run();return redirect("/",[cookie("__Host-tempo","",0)])}
if(p==="/api/me"&&method==="GET"){let q=u.admin?db.prepare("SELECT * FROM scopes ORDER BY semester DESC,project"):v2(env)?db.prepare("SELECT s.*,c.role,CASE WHEN c.role='ic' THEN 40 ELSE 0 END min_slots,b.primary_scope,b.label stipend_label FROM scopes s JOIN memberships m ON m.scope_id=s.id LEFT JOIN calendar_profiles c ON c.scope_id=m.scope_id AND c.email=m.email LEFT JOIN calendar_stipends b ON b.id=c.stipend_id WHERE m.email=? ORDER BY s.semester DESC,s.project").bind(u.email):db.prepare("SELECT s.* FROM scopes s JOIN memberships m ON m.scope_id=s.id WHERE m.email=? ORDER BY s.semester DESC,s.project").bind(u.email);const list=(await q.all()).results;if(v2(env)&&!u.admin){for(const g of u.grants||[]){if(g.capability!=='project'||list.some(s=>s.id===g.object_id))continue;const x=await db.prepare('SELECT * FROM scopes WHERE id=?').bind(g.object_id).first();if(x)list.push({...x,delegated:true});}}return json({user:u,scopes:list,agenda:env.TEMPO_AGENDA_ENABLED==="true",calendarV2:v2(env),loans:await loanAccess(env,u),accessRequestsAdmin:u.admin&&accessAdministrationOn(env)})}
if(p==="/api/me"&&method==="PUT"){let b=await body(r),name=typeof b.name==="string"?b.name.trim():"";if(name.length<2||name.length>160)fail(400,"Informe o nome completo.");await db.prepare("UPDATE accounts SET name=? WHERE email=?").bind(name,u.email).run();return json({ok:true})}
if(p==="/api/admin/scopes"&&method==="POST"){requireAdmin(u);let b=await body(r),project=typeof b.project==="string"?b.project.trim():"";if(!project||project.length>120||!/^20[0-9]{2}\.[12]$/.test(b.semester))fail(400,"Projeto ou semestre inválido.");await db.prepare("INSERT INTO scopes(id,project,semester) VALUES(?,?,?) ON CONFLICT(project,semester) DO NOTHING").bind(crypto.randomUUID(),project,b.semester).run();return json({ok:true})}
let id=url.searchParams.get("scope");if(!id||id.length>80)fail(400,"Selecione um projeto e semestre.");let shared=null;if(v2(env)&&p==='/api/plan'){if(!await permitted(db,u.email,id))fail(403,'Sem vínculo para planejamento.');shared=await sharedPlan(db,id,u.email);if(shared.scope!==id){if(method==='PUT')fail(409,'Use o planejamento principal da bolsa.');id=shared.scope;}}
if(p==="/api/admin/members"&&method==="POST"){requireAdmin(u);await scopeCheck(db,u,id);let b=await body(r),e=String(b.email||"").trim().toLowerCase();if(!emailValid(e))fail(400,"E-mail inválido.");if(b.remove!==true&&!enrollmentAllows(e,env)&&!await accessRequestApproved(env,e))fail(403,"Cadastro restrito às contas autorizadas.");if(v2(env)&&b.remove!==true&&!roles.includes(b.role))fail(400,"Selecione o perfil acadêmico.");if(b.remove===true){await db.batch([db.prepare("DELETE FROM memberships WHERE scope_id=? AND email=?").bind(id,e),db.prepare("DELETE FROM sessions WHERE email=?").bind(e)]);}else{await db.batch([db.prepare("INSERT OR IGNORE INTO accounts(email) VALUES(?)").bind(e),db.prepare("INSERT OR IGNORE INTO memberships(scope_id,email) VALUES(?,?)").bind(id,e),...(v2(env)?[db.prepare("INSERT INTO calendar_profiles(scope_id,email,role) VALUES(?,?,?) ON CONFLICT(scope_id,email) DO UPDATE SET role=excluded.role,stipend_id=CASE WHEN excluded.role='ic' THEN calendar_profiles.stipend_id ELSE NULL END,updated_at=CURRENT_TIMESTAMP").bind(id,e,b.role),db.prepare("INSERT INTO calendar_audit(actor,operation,object_id) VALUES(?,?,?)").bind(u.email,"profile_update",id+":"+e)]:[])])}return json({ok:true})}
if(p==="/api/admin/open"&&method==="PUT"){requireAdmin(u);await scopeCheck(db,u,id);let b=await body(r);if(typeof b.open!=="boolean")fail(400,"Estado inválido.");await db.prepare("UPDATE scopes SET open=? WHERE id=?").bind(b.open?1:0,id).run();return json({ok:true})}
if(p==="/api/plan"&&method==="GET"){await scopeCheck(db,u,id);if(!await permitted(db,u.email,id))fail(403,"Sem vínculo para planejamento.");let x=await db.prepare(v2(env)?"SELECT p.*,h.version_source,a0.version_source active_source,a0.updated active_at FROM plans p LEFT JOIN history h ON h.scope_id=p.scope_id AND h.email=p.email AND h.version=p.version LEFT JOIN history a0 ON a0.id=(SELECT id FROM history WHERE scope_id=p.scope_id AND email=p.email AND status='approved' ORDER BY version DESC LIMIT 1) WHERE p.scope_id=? AND p.email=?":"SELECT * FROM plans WHERE scope_id=? AND email=?").bind(id,u.email).first();return json({plan:row(x),history:(await db.prepare("SELECT * FROM history WHERE scope_id=? AND email=? ORDER BY id DESC LIMIT 200").bind(id,u.email).all()).results.map(row)})}
if(p==="/api/plan"&&method==="PUT"){
 await scopeCheck(db,u,id,true);if(!await permitted(db,u.email,id))fail(403,"Sem vínculo para planejamento.");
 const b=await body(r),modern=v2(env),pol=modern?await policy(db,id,u.email):{role:"ic",min_slots:MIN};
 if(!Number.isInteger(b.version)||b.version<0||!(modern?["draft","confirmed","submitted"]:["draft","submitted"]).includes(b.status))fail(400,"Versão ou situação inválida.");
 if(u.name.trim().length<2)fail(400,"Cadastre seu nome completo.");
 const ic=!modern||pol.role==="ic";
 if(ic&&b.status==="confirmed")fail(409,"Bolsistas de IC devem submeter o planejamento à coordenação.");
 if(!ic&&b.status==="submitted"&&!pol.role)fail(409,"Use a confirmação do planejamento, sem homologação.");
 if(ic&&b.status==="submitted"&&shared?.unclassified)fail(409,"A coordenação precisa identificar os vínculos da bolsa.");
 // Retain prior explicit clients that used 'submitted' for a classified non-IC member.
 const confirmed=modern&&!ic&&b.status!=="draft";
 const slots=validateSlots(b.slots,ic&&b.status==="submitted",pol.min_slots);
 await db.prepare("INSERT OR IGNORE INTO plans(scope_id,email) VALUES(?,?)").bind(id,u.email).run();
 const x=modern?await db.prepare("UPDATE plans SET slots=?,status=?,pending_version_source=?,active_slots=CASE WHEN ?=1 THEN ? ELSE active_slots END,version=version+1,updated=CURRENT_TIMESTAMP,note='' WHERE scope_id=? AND email=? AND version=? AND EXISTS(SELECT 1 FROM scopes WHERE id=? AND open=1) AND EXISTS(SELECT 1 FROM memberships WHERE scope_id=? AND email=?) AND COALESCE((SELECT role FROM calendar_profiles WHERE scope_id=? AND email=?),'')=? RETURNING version,updated")
 .bind(slots,confirmed?"approved":b.status,confirmed?"self_confirmed":null,+confirmed,slots,id,u.email,b.version,id,id,u.email,id,u.email,pol.role||"").first():await db.prepare("UPDATE plans SET slots=?,status=?,version=version+1,updated=CURRENT_TIMESTAMP,note='' WHERE scope_id=? AND email=? AND version=? AND EXISTS(SELECT 1 FROM scopes WHERE id=? AND open=1) AND EXISTS(SELECT 1 FROM memberships WHERE scope_id=? AND email=?) RETURNING version,updated").bind(slots,b.status,id,u.email,b.version,id,id,u.email).first();
 if(!x)fail(409,"Registro alterado ou semestre encerrado. Recarregue antes de salvar.");
 return json({ok:true,version:x.version,updated:x.updated,status:confirmed?"confirmed":b.status});
}
if(p==="/api/admin/team"&&method==="GET"){if(!(u.admin||v2(env)&&await can(db,u,'project',id)))fail(403,"Projeto não autorizado.");await scopeCheck(db,u,id);let q=await db.prepare(v2(env)?"SELECT a.email,a.name,p.slots,p.active_slots,p.status,p.version,p.updated,p.note,h.version_source,a0.version_source active_source,a0.updated active_at,c.role,CASE WHEN c.role='ic' THEN 40 ELSE 0 END min_slots FROM memberships m JOIN accounts a ON a.email=m.email LEFT JOIN plans p ON p.scope_id=m.scope_id AND p.email=m.email LEFT JOIN history h ON h.scope_id=p.scope_id AND h.email=p.email AND h.version=p.version LEFT JOIN history a0 ON a0.id=(SELECT id FROM history WHERE scope_id=p.scope_id AND email=p.email AND status='approved' ORDER BY version DESC LIMIT 1) LEFT JOIN calendar_profiles c ON c.scope_id=m.scope_id AND c.email=m.email WHERE m.scope_id=? ORDER BY a.name,a.email":"SELECT a.email,a.name,p.slots,p.active_slots,p.status,p.version,p.updated,p.note FROM memberships m JOIN accounts a ON a.email=m.email LEFT JOIN plans p ON p.scope_id=m.scope_id AND p.email=m.email WHERE m.scope_id=? ORDER BY a.name,a.email").bind(id).all();return json({team:q.results.map(x=>({...x,slots:JSON.parse(x.slots||"{}"),active_slots:x.active_slots?JSON.parse(x.active_slots):null}))})}
if(p==="/api/admin/history"&&method==="GET"){if(!(u.admin||v2(env)&&await can(db,u,'project',id)))fail(403,"Projeto não autorizado.");await scopeCheck(db,u,id);let q=await db.prepare("SELECT * FROM history WHERE scope_id=? ORDER BY id DESC LIMIT 500").bind(id).all();return json({history:q.results.map(row)})}
if(p==="/api/admin/review"&&method==="PUT"){
 if(!(u.admin||v2(env)&&await can(db,u,'project',id)))fail(403,"Projeto não autorizado.");
 await scopeCheck(db,u,id,true);
 const b=await body(r),e=String(b.email||"").toLowerCase(),note=typeof b.note==="string"?b.note.trim().slice(0,500):"";
 if(!emailValid(e)||!Number.isInteger(b.version)||!["approve","return"].includes(b.action))fail(400,"Revisão inválida.");
 const x=await db.prepare("SELECT * FROM plans WHERE scope_id=? AND email=?").bind(id,e).first(),modern=v2(env),pol=modern?await policy(db,id,e):{role:"ic",min_slots:MIN};
 if(modern&&b.action==='approve'){
  const shared=await sharedPlan(db,id,e);
  if(shared.scope!==id||shared.unclassified)fail(409,"Revise os vínculos da bolsa antes da homologação.");
 }
 if(pol.role!=="ic"||!x||x.version!==b.version||!canReview(x.status,b.action,x.slots,pol.min_slots))fail(409,"Planejamento alterado, não submetido ou perfil de IC não confirmado.");
 const approved=b.action==="approve",status=approved?"approved":"revision";
 const y=modern?await db.prepare("UPDATE plans SET status=?,active_slots=CASE WHEN ?=1 THEN slots ELSE active_slots END,pending_version_source=?,note=?,version=version+1,updated=CURRENT_TIMESTAMP WHERE scope_id=? AND email=? AND version=? AND status='submitted' AND EXISTS(SELECT 1 FROM scopes WHERE id=? AND open=1) AND EXISTS(SELECT 1 FROM memberships WHERE scope_id=? AND email=?) AND EXISTS(SELECT 1 FROM calendar_profiles WHERE scope_id=? AND email=? AND role='ic') RETURNING version")
 .bind(status,+approved,approved?"coordination_approved":null,note,id,e,b.version,id,id,e,id,e).first():await db.prepare("UPDATE plans SET status=?,active_slots=CASE WHEN ?='approved' THEN slots ELSE active_slots END,note=?,version=version+1,updated=CURRENT_TIMESTAMP WHERE scope_id=? AND email=? AND version=? AND status='submitted' AND EXISTS(SELECT 1 FROM scopes WHERE id=? AND open=1) AND EXISTS(SELECT 1 FROM memberships WHERE scope_id=? AND email=?) RETURNING version").bind(status,status,note,id,e,b.version,id,id,e).first();
 if(!y)fail(409,"Registro alterado. Recarregue.");return json({ok:true});
}
fail(404,"Recurso não encontrado.")}
async function runScheduledTasks(env){
 const jobs=[["institutional_notifications",()=>runScheduledNotifications(env)],["calendar_sync",()=>syncAgenda(env)],["access_retention",()=>purgeDeniedAccessRequests(env)],["access_notices",()=>retryAccessRequestNotices(env,{isAdmin:e=>admin(e,env)})]];
 const results=await Promise.allSettled(jobs.map(([,run])=>Promise.resolve().then(run)));
 const failed=jobs.filter((_,i)=>results[i].status==="rejected").map(([name])=>name);
 if(failed.length)throw Error("Scheduled task failed: "+failed.join(", "));
 return results.map(r=>r.value);
}
export default {scheduled(_event,env,ctx){ctx.waitUntil(runScheduledTasks(env));},async fetch(r,env){try{return await handle(r,env)}catch(e){
 const path=new URL(r.url).pathname;
 if(r.method==="GET"&&(path==="/auth/login"||path==="/auth/callback"||path==="/auth/request"))return authError(e.status||500);
 return json({error:e.status?e.message:"Falha interna. Tente novamente."},e.status||500)
}}};
