const en=new URLSearchParams(location.search).get("lang")==="en";
const t=(pt,enText)=>en?enText:pt;
const $=id=>document.getElementById(id);
document.documentElement.lang=en?"en":"pt-BR"; document.title=t("Ouvindo","Listening")+" — Miguel Oliveira Jr.";
const labels={"eyebrow":["ARQUIVO PESSOAL / MÚSICA","PERSONAL ARCHIVE / MUSIC"],"page-title":["Ouvindo","Listening"],"intro":["Um registro da minha atividade musical.","A record of my listening activity."],"now-title":["Última reprodução","Last played"],"recent-title":["Álbuns recentes","Recent albums"],"reviews-title":["Minhas avaliações","My reviews"],"reviews-note":["Avaliações de álbuns e faixas, em escala de 0,5 a 5.","Album and track reviews on a 0.5–5 scale."],"history-title":["Histórico de audição","Listening history"],"history-note":["Registros de faixas do Plex e do Last.fm; não são álbuns completos.","Track records from Plex and Last.fm; not complete albums."],"prev":["Anterior","Previous"],"next":["Próxima","Next"],"about":["Pessoal","Personal"],"watching":["Vendo","Watching"],"source":["Fonte: Plex / Last.fm","Source: Plex / Last.fm"]};
for(const [id,v] of Object.entries(labels)) $(id).textContent=t(...v);
$("favorites").href=en?"./favorites/?lang=en":"./favorites/";
$("favorites").firstChild.nodeValue=t("Favoritos ","Favorites ");
$("all-albums").href=en?"./albums/?lang=en":"./albums/";
$("all-albums").firstChild.nodeValue=t("Todos os álbuns ","All albums ");
for(const [id,path,pt,eng] of [["archive-reviews","reviews","Avaliações","Reviews"],["archive-stats","stats","Estatísticas","Statistics"],["archive-artists","artists","Artistas","Artists"]]){$(id).href="./"+path+"/"+(en?"?lang=en":"");$(id).textContent=t(pt,eng);}
function artistNode(item,cls,album=false){const p=element("span",cls),a=element("a","text-link",item.artist);a.href="./artists/?"+new URLSearchParams({...en&&{lang:"en"},artist:item.artist||""});p.append(a);const extra=album?item.album:item.year;if(extra)p.append(document.createTextNode(" · "+extra));return p;}
$("home").href=en?"../en/index.html":"../index.html"; $("about").href=en?"../en/personal.html":"../personal.html"; $("watching").href=en?"../cinema/?lang=en":"../cinema/"; $("language").href=en?"./":"?lang=en"; $("language").textContent=en?"PT":"EN"; $("language").lang=en?"pt-BR":"en"; $("language").hreflang=$("language").lang;
let base,offset=0,nextOffset=null,busy=false,lastFresh=0,reviews=[],reviewArtwork=new Map(),reviewRenderKey=null,latestFeed=null,featureKey=null;
const empty=(id,pt,eng)=>{$(id).textContent=t(pt,eng)};
function element(tag,cls,str){const e=document.createElement(tag);if(cls)e.className=cls;if(str)e.textContent=str;return e}
function cover(item){const c=element("div","cover"); c.setAttribute("aria-hidden","true");c.append(element("span","cover-placeholder","♫"));if(base && /^\/cover\/[a-f0-9]{64}$/.test(item.cover||"")){MediaArtwork.mount(c,{type:"album",urls:[new URL(item.cover,base).href]})}return c}
function date(s){if(!s)return "";const d=new Date(s);return Number.isFinite(d.valueOf())?new Intl.DateTimeFormat(en?"en-GB":"pt-BR",{dateStyle:"medium",timeStyle:"short"}).format(d):""}
function historyDate(s){
 if(!s)return "";
 const d=new Date(s);if(!Number.isFinite(d.valueOf()))return "";
 const parts=Object.fromEntries(new Intl.DateTimeFormat("en-GB",{timeZone:"America/Maceio",day:"2-digit",month:"2-digit",year:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(d).map(p=>[p.type,p.value]));
 return parts.day+"/"+parts.month+"/"+parts.year+", "+parts.hour+":"+parts.minute;
}
function albumKey(r){const norm=s=>String(s||"").normalize("NFKC").trim().replace(/\s+/g," ").toLowerCase();return JSON.stringify([norm(r.artist),norm(r.album)])}
function validReviews(data){
 if(![1,2].includes(data?.version)||!Array.isArray(data.reviews))throw Error("Invalid review file");
 const ids=new Set();
 return data.reviews.map(r=>{
  if(!r||typeof r.id!=="string"||!r.id.trim()||ids.has(r.id)||typeof r.artist!=="string"||!r.artist.trim()||typeof r.album!=="string"||!r.album.trim()||!(r.year===null||Number.isInteger(r.year)&&r.year>=1000&&r.year<=9999)||!(r.rating===null||Number.isInteger(r.rating)&&r.rating>=1&&r.rating<=10)||typeof r.reviewPt!=="string"||typeof r.reviewEn!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(r.reviewedOn)||!Number.isFinite(Date.parse(r.reviewedOn))||(!r.reviewPt.trim())!==(!r.reviewEn.trim())||(r.rating===null&&!r.reviewPt.trim())||(r.cover!==undefined&&!/^\/cover\/[a-f0-9]{64}$/.test(r.cover)))throw Error("Invalid album review");
  const kind=r.kind||"album";
  if(!["album","track"].includes(kind)||(kind==="track"&&(typeof r.track!=="string"||!r.track.trim()))||(kind==="album"&&r.track!==undefined))throw Error("Invalid review scope");
  ids.add(r.id);return {...r,kind};
 });
}
function reviewFor(item,items=reviews,kind="album"){
 const norm=s=>String(s||"").normalize("NFKC").trim().replace(/\s+/g," ").toLowerCase();
 const candidates=items.filter(r=>(r.kind||"album")===kind&&albumKey(r)===albumKey(item)&&(kind==="album"||norm(r.track)===norm(item.track)));
 const exact=item.year!=null?candidates.filter(r=>r.year===item.year):[];
 if(exact.length===1)return exact[0];
 if(exact.length>1)return null;
 return candidates.length===1&&(item.year==null||candidates[0].year==null)?candidates[0]:null;
}
function ratingNode(r){
 if(!r||r.rating===null)return null;
 const v=r.rating/2,n=element("span","album-rating");
 n.setAttribute("role","img");n.setAttribute("aria-label",t("Avaliação pessoal: ","Personal rating: ")+v.toLocaleString(en?"en":"pt-BR")+t(" de 5"," out of 5"));
 const dots=element("span","rating-dots");dots.setAttribute("aria-hidden","true");
 for(let i=0;i<5;i++)dots.append(element("i","rating-dot"+(v>=i+1?" full":v>i?" half":"")));
 const number=element("span",null,v.toLocaleString(en?"en":"pt-BR")+"/5");number.setAttribute("aria-hidden","true");n.append(dots,number);return n;
}
function reviewNode(r,compact=false){
 if(!r)return null;
 const text=en?r.reviewEn:r.reviewPt,wrap=element("div","album-review"),score=ratingNode(r);
 if(score)wrap.append(score);
 if(text){
  if(compact){const d=element("details","review-details");d.append(element("summary",null,r.kind==="track"?t("Minha avaliação da faixa","My track review"):t("Minha avaliação do álbum","My album review")),element("p","review-text",text));wrap.append(d);}
  else wrap.append(element("p","review-text",text));
 }
 return wrap.childNodes.length?wrap:null;
}
function rememberArtwork(rows){for(const x of rows){if(!x.cover||!/^\/cover\/[a-f0-9]{64}$/.test(x.cover))continue;for(const kind of ["album","track"]){const r=reviewFor(x,reviews,kind);if(r)reviewArtwork.set(r.id,x.cover);}}}
function renderReviews(){
 const wrap=$("reviews"),key=JSON.stringify([reviews,[...reviewArtwork.entries()],Boolean(base)]);
 if(reviewRenderKey===key)return;reviewRenderKey=key;wrap.replaceChildren();
 if(!reviews.length){empty("reviews","Nenhuma avaliação registrada.","No reviews recorded yet.");return;}
 for(const r of [...reviews].sort((a,b)=>b.reviewedOn.localeCompare(a.reviewedOn)||a.album.localeCompare(b.album))){
  const article=element("article","review-record"),image={...r,cover:r.cover||reviewArtwork.get(r.id)};
  article.append(cover(image));const c=element("div","review-copy");
  c.append(element("small","review-kind",r.kind==="track"?t("Faixa","Track"):t("Álbum","Album")),element("h3",null,r.kind==="track"?r.track:r.album),element("small","review-meta",[r.artist,r.kind==="track"?r.album:null,r.year].filter(Boolean).join(" · ")));
  const node=reviewNode(r);if(node)c.append(node);
  const stamp=element("time","review-date",new Intl.DateTimeFormat(en?"en-GB":"pt-BR",{dateStyle:"medium",timeZone:"UTC"}).format(new Date(r.reviewedOn+"T00:00:00Z")));stamp.dateTime=r.reviewedOn;c.append(stamp);article.append(c);wrap.append(article);
 }
}
async function loadReviews(){try{const r=await fetch("./reviews.json",{cache:"no-store"});if(!r.ok)throw Error();reviews=validReviews(await r.json());renderReviews();}catch{empty("reviews","Avaliações temporariamente indisponíveis.","Reviews temporarily unavailable.");}}
function trackSearchLinks(item){
 const query=[item.artist,item.track,item.album].filter(x=>typeof x==="string"&&x.trim()).map(x=>x.trim()).join(" ");
 if(typeof item.track!=="string"||!item.track.trim())return [];
 const q=encodeURIComponent(query);
 return [["YouTube","https://www.youtube.com/results?search_query="+q],["YouTube Music","https://music.youtube.com/search?q="+q],["Spotify","https://open.spotify.com/search/"+q]];
}
function trackLinks(item){
 const links=trackSearchLinks(item);if(!links.length)return null;
 const row=element("div","track-links");row.setAttribute("role","group");row.setAttribute("aria-label",t("Ouvir faixa","Listen to track"));
 row.append(element("span","track-links-label",t("Ouvir:","Listen:")));
 for(const [name,url] of links){
  const a=element("a",null,name);a.href=url;a.target="_blank";a.rel="noopener noreferrer";
  a.setAttribute("aria-label",t("Buscar ","Search for ")+item.track+t(" em "," on ")+name+t(" (nova aba)"," (new tab)"));
  row.append(a);
 }
 return row;
}
function playbackState(data,nowMs=Date.now(),unavailable=false){
 const age=nowMs-Date.parse(data?.checkedAt);
 const fresh=!unavailable&&Array.isArray(data?.now)&&Number.isFinite(age)&&age>=-10000&&age<=60000;
 const current=fresh?data.now.find(r=>r&&r.track&&(!r.expiresAt||Date.parse(r.expiresAt)>nowMs)):null;
 if(current)return {state:current.state==="paused"?"paused":"playing",item:current};
 const last=data?.history?.find(r=>r&&r.track&&Number.isFinite(Date.parse(r.playedAt)))||null;
 return {state:fresh?"idle":"unknown",item:last};
}
function featureDate(s){
 const display=historyDate(s);
 return display ? display+" (UTC−3)" : "";
}
function renderFeature(data,unavailable=false){
 const {state,item}=playbackState(data,Date.now(),unavailable);
 const key=JSON.stringify([state,item,Boolean(base)]);if(featureKey===key)return;featureKey=key;
 const container=$("now"),heading=$("now-title"),indicator=$("playback-indicator"),note=$("playback-note");
 heading.textContent=state==="playing"?t("Em reprodução","Now playing"):state==="paused"?t("Em pausa","Paused"):t("Última reprodução","Last played");
 indicator.hidden=state!=="playing";indicator.replaceChildren();
 if(state==="playing"){for(let i=0;i<9;i++){const bar=element("i","wave-bar");bar.style.setProperty("--i",String(i));indicator.append(bar);}}
 note.hidden=state!=="unknown";note.textContent=state==="unknown"?t("Estado atual indisponível.","Current playback status unavailable."):"";
 container.replaceChildren();
 if(!item){empty("now","Nenhuma reprodução registrada.","No playback recorded.");return;}
 const r=element("article","feature-record");r.append(cover(item));const c=element("div","feature-copy");
 c.append(element("h3","feature-album",item.album||t("Álbum não identificado","Unknown album")));
 c.append(artistNode(item,"feature-artist"));
 c.append(element("p","feature-track",item.track));
 const links=trackLinks(item);if(links)c.append(links);
 if((state==="playing"||state==="paused")&&Number.isFinite(item.positionMs)&&Number.isFinite(item.durationMs)&&item.durationMs>0&&item.positionMs>=0){
  const progress=element("progress","feature-progress");
  progress.max=item.durationMs;progress.value=Math.min(item.positionMs,item.durationMs);
  progress.setAttribute("aria-label",item.estimated?t("Progresso estimado","Estimated progress"):t("Progresso reportado","Reported progress"));
  if(item.estimated)c.append(element("small","feature-estimated",t("Progresso estimado","Estimated progress")));
  c.append(progress);
 }
 if(state==="idle"||state==="unknown"){
  const stamp=element("time","feature-date",featureDate(item.playedAt));stamp.dateTime=item.playedAt;c.append(stamp);
  if(item.source==="inferred")c.append(element("small","feature-estimated",t("Audição estimada","Estimated listen")));
 }
 for(const kind of ["track","album"]){const review=reviewFor(item,reviews,kind),evaluation=reviewNode(review,true);if(evaluation){evaluation.prepend(element("small","review-kind",kind==="track"?t("Avaliação da faixa","Track rating"):t("Avaliação do álbum","Album rating")));c.append(evaluation);}}r.append(c);container.append(r);
}
function renderRecent(data){
 const albums=$("albums");albums.replaceChildren();const recent=ListeningAlbums.merge(data.history.filter(x=>x.album&&x.artist).map(x=>({...x,lastPlayedAt:x.playedAt,trackPlays:1})));for(const item of recent){const a=element("article","album");a.append(cover(item));const c=element("div","album-copy");c.append(element("strong",null,item.album),artistNode(item,null));const rating=ratingNode(reviewFor(item));if(rating)c.append(rating);a.append(c);albums.append(a)}
 if(!recent.length)empty("albums","Nenhum álbum registrado.","No albums recorded.");
}
function renderHistory(data){const h=$("history");h.replaceChildren();for(const item of data.history){const r=element("div","track");r.append(cover(item));const c=element("div","track-copy");c.append(element("strong",null,item.track||t("Faixa não identificada","Unknown track")),artistNode(item,null,true));const links=trackLinks(item);if(links)c.append(links);const evaluation=reviewNode(reviewFor(item,reviews,"track"),true);if(evaluation)c.append(evaluation);if(item.source==="inferred")c.append(element("small",null,t("Audição estimada","Estimated listen")));r.append(c);const time=element("time","track-date",historyDate(item.playedAt));if(item.playedAt)time.dateTime=item.playedAt;r.append(time);h.append(r)}if(!data.history.length)empty("history","Nenhuma faixa registrada.","No tracks recorded.");nextOffset=data.nextOffset;$("prev").disabled=offset===0;$("next").disabled=nextOffset===null;$("page-number").textContent=t("Página ","Page ")+(Math.floor(offset/30)+1)}
async function get(n){const u=new URL("/api",base);u.searchParams.set("offset",n);const r=await fetch(u,{cache:"no-store",signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error();const d=await r.json();if(d.version!==1||!Array.isArray(d.history)||!Number.isFinite(Date.parse(d.checkedAt)))throw Error();return d}
async function refresh(){if(busy||!base)return;busy=true;try{const d=await get(0);lastFresh=Date.parse(d.checkedAt);latestFeed=d;rememberArtwork([...(Array.isArray(d.now)?d.now:[]),...d.history]);renderReviews();renderFeature(d);renderRecent(d);if(offset===0)renderHistory(d);$("status").textContent=t("Registro consultado: ","Feed checked: ")+date(d.checkedAt)}catch{empty("status","Plex temporariamente indisponível.","Plex temporarily unavailable.");renderFeature(latestFeed,true)}finally{busy=false}}
async function go(n){if(busy||n<0)return;busy=true;try{const d=await get(n);offset=n;rememberArtwork(d.history);renderReviews();renderHistory(d)}catch{empty("status","Não foi possível carregar esta página.","Could not load this page.")}finally{busy=false}}
$("prev").onclick=()=>go(offset-30);$("next").onclick=()=>{if(nextOffset!==null)go(nextOffset)};
async function start(){await loadReviews();try{const r=await fetch("./config.json",{cache:"no-store"});if(!r.ok)throw Error();const c=await r.json();if(!c.endpoint)throw Error();const u=new URL(c.endpoint);if(u.protocol!=="https:"||u.username||u.password||u.search||u.hash||u.pathname!=="/")throw Error();base=u;renderReviews();await refresh();setInterval(()=>{if(!document.hidden)refresh()},20000);document.addEventListener("visibilitychange",()=>{if(!document.hidden)refresh()});setInterval(()=>{if(Date.now()-lastFresh>60000)renderFeature(latestFeed,true)},5000)}catch{empty("status","Sincronização ainda não ativada.","Synchronization not yet enabled.");for(const id of ["now","albums","history"])empty(id,"Aguardando integração.","Awaiting integration.")}}start();
