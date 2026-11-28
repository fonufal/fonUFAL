const en=new URLSearchParams(location.search).get("lang")==="en";
const t=(pt,enText)=>en?enText:pt;
const $=id=>document.getElementById(id);
document.documentElement.lang=en?"en":"pt-BR"; document.title=t("Ouvindo","Listening")+" — Miguel Oliveira Jr.";
const labels={"eyebrow":["ARQUIVO PESSOAL / MÚSICA","PERSONAL ARCHIVE / MUSIC"],"page-title":["Ouvindo","Listening"],"intro":["Um registro da minha atividade musical, atualizado a partir do Plex.","A record of my listening activity, updated from Plex."],"now-title":["Ouvindo agora","Now playing"],"last-title":["Último álbum ouvido","Last album listened to"],"recent-title":["Álbuns recentes","Recent albums"],"history-title":["Histórico de audição","Listening history"],"history-note":["Faixas confirmadas pelo Plex ou estimadas a partir dos eventos de reprodução; não são álbuns completos.","Tracks confirmed by Plex or estimated from playback events; not complete albums."],"prev":["Anterior","Previous"],"next":["Próxima","Next"],"about":["Sobre","About"],"watching":["Vendo","Watching"],"source":["Fonte: Plex / Plexamp","Source: Plex / Plexamp"]};
for(const [id,v] of Object.entries(labels)) $(id).textContent=t(...v);
$("home").href=en?"../en/index.html":"../index.html"; $("about").href=en?"../en/about.html":"../about.html"; $("watching").href=en?"../cinema/?lang=en":"../cinema/"; $("language").href=en?"./":"?lang=en"; $("language").textContent=en?"PT":"EN"; $("language").lang=en?"pt-BR":"en"; $("language").hreflang=$("language").lang;
let base,offset=0,nextOffset=null,busy=false,lastFresh=0;
const empty=(id,pt,eng)=>{$(id).textContent=t(pt,eng)};
function element(tag,cls,str){const e=document.createElement(tag);if(cls)e.className=cls;if(str)e.textContent=str;return e}
function cover(item){const c=element("div","cover"); c.setAttribute("aria-hidden","true");c.append(element("span","cover-placeholder","♫"));if(base && /^\/cover\/[a-f0-9]{64}$/.test(item.cover||"")){const img=document.createElement("img");img.src=new URL(item.cover,base).href;img.alt="";img.loading="lazy";img.addEventListener("error",()=>img.remove());c.append(img)}return c}
function date(s){if(!s)return "";const d=new Date(s);return Number.isFinite(d.valueOf())?new Intl.DateTimeFormat(en?"en-GB":"pt-BR",{dateStyle:"medium",timeStyle:"short"}).format(d):""}
function record(item,showTrack){const r=element("div","record");r.append(cover(item));const c=element("div","record-copy");c.append(element("strong",null,item.album||t("Álbum não identificado","Unknown album")));c.append(element("small",null,[item.artist,item.year].filter(Boolean).join(" · ")));if(showTrack)c.append(element("small",null,item.track));if(showTrack&&item.durationMs>0){const p=document.createElement("progress");p.max=item.durationMs;p.value=Math.min(p.max,item.positionMs||0);p.setAttribute("aria-label",t("Progresso da faixa","Track progress"));c.append(p)}if(!showTrack)c.append(element("small",null,[date(item.playedAt),item.source==="inferred"?t("Audição estimada","Estimated listen"):""].filter(Boolean).join(" · ")));r.append(c);return r}
function albumKey(r){const norm=s=>String(s||"").normalize("NFKC").trim().replace(/\s+/g," ").toLowerCase();return JSON.stringify([norm(r.artist),norm(r.album)])}
function activeAlbumKeys(data){return new Set(Array.isArray(data.now)&&Date.now()-Date.parse(data.checkedAt)<=60000?data.now.filter(r=>r.album).map(albumKey):[])}
function previousAlbum(rows,active){return rows.find(r=>r.album&&!active.has(albumKey(r)))}
let previousCache=null;
async function renderLast(data){
 const active=activeAlbumKeys(data); const key=JSON.stringify([...active].sort());
 const direct=previousAlbum(data.history,active);
 let last=direct;
 if(!last&&data.nextOffset!==null){
  if(previousCache?.key===key)last=previousCache.item;
  else{
   const visited=new Set();let n=data.nextOffset;
   while(n!==null&&!visited.has(n)&&visited.size<100){
    visited.add(n);const page=await get(n);last=previousAlbum(page.history,active);
    if(last)break;n=page.nextOffset;
   }
   previousCache={key,item:last};
  }
 }else if(direct)previousCache={key,item:direct};
 $("last").replaceChildren();if(last)$("last").append(record(last,false));
 else empty("last","Nenhum álbum anterior identificado.","No previous album identified.");
}
function renderRecent(data){
 const now=$("now");now.replaceChildren();
 if(!Array.isArray(data.now)||Date.now()-Date.parse(data.checkedAt)>60000)empty("now","Estado de reprodução indisponível.","Playback status unavailable.");
 else if(!data.now.length)empty("now","Nenhuma reprodução ativa registrada.","No active playback reported.");
 else data.now.forEach(r=>now.append(record(r,true)));

 const albums=$("albums");albums.replaceChildren();const seen=new Set();for(const item of data.history){if(!item.album)continue;const key=albumKey(item);if(seen.has(key))continue;seen.add(key);const a=element("article","album");a.append(cover(item));const c=element("div","album-copy");c.append(element("strong",null,item.album),element("small",null,[item.artist,item.year].filter(Boolean).join(" · ")));a.append(c);albums.append(a)}
 if(!seen.size)empty("albums","Nenhum álbum registrado.","No albums recorded.");
}
function renderHistory(data){const h=$("history");h.replaceChildren();for(const item of data.history){const r=element("div","track");r.append(cover(item));const c=element("div","track-copy");c.append(element("strong",null,item.track||t("Faixa não identificada","Unknown track")),element("small",null,[item.artist,item.album].filter(Boolean).join(" · ")));if(item.source==="inferred")c.append(element("small",null,t("Audição estimada","Estimated listen")));r.append(c);const time=element("time",null,date(item.playedAt));if(item.playedAt)time.dateTime=item.playedAt;r.append(time);h.append(r)}if(!data.history.length)empty("history","Nenhuma faixa registrada.","No tracks recorded.");nextOffset=data.nextOffset;$("prev").disabled=offset===0;$("next").disabled=nextOffset===null;$("page-number").textContent=t("Página ","Page ")+(Math.floor(offset/30)+1)}
async function get(n){const u=new URL("/api",base);u.searchParams.set("offset",n);const r=await fetch(u,{cache:"no-store",signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error();const d=await r.json();if(d.version!==1||!Array.isArray(d.history)||!Number.isFinite(Date.parse(d.checkedAt)))throw Error();return d}
async function refresh(){if(busy||!base)return;busy=true;try{const d=await get(0);lastFresh=Date.parse(d.checkedAt);renderRecent(d);if(offset===0)renderHistory(d);await renderLast(d);$("status").textContent=t("Registro consultado: ","Feed checked: ")+date(d.checkedAt)}catch{empty("status","Plex temporariamente indisponível.","Plex temporarily unavailable.");empty("now","Estado de reprodução indisponível.","Playback status unavailable.")}finally{busy=false}}
async function go(n){if(busy||n<0)return;busy=true;try{const d=await get(n);offset=n;renderHistory(d)}catch{empty("status","Não foi possível carregar esta página.","Could not load this page.")}finally{busy=false}}
$("prev").onclick=()=>go(offset-30);$("next").onclick=()=>{if(nextOffset!==null)go(nextOffset)};
async function start(){try{const r=await fetch("./config.json",{cache:"no-store"});if(!r.ok)throw Error();const c=await r.json();if(!c.endpoint)throw Error();const u=new URL(c.endpoint);if(u.protocol!=="https:"||u.username||u.password||u.search||u.hash||u.pathname!=="/")throw Error();base=u;await refresh();setInterval(refresh,20000);document.addEventListener("visibilitychange",()=>{if(!document.hidden)refresh()});setInterval(()=>{if(Date.now()-lastFresh>60000)empty("now","Estado de reprodução indisponível.","Playback status unavailable.")},5000)}catch{empty("status","Sincronização ainda não ativada.","Synchronization not yet enabled.");for(const id of ["now","last","albums","history"])empty(id,"Aguardando integração.","Awaiting integration.")}}start();
