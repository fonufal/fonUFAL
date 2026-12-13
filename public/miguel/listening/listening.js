const en=new URLSearchParams(location.search).get("lang")==="en";
const t=(pt,enText)=>en?enText:pt;
const $=id=>document.getElementById(id);
document.documentElement.lang=en?"en":"pt-BR"; document.title=t("Ouvindo","Listening")+" — Miguel Oliveira Jr.";
const labels={"eyebrow":["ARQUIVO PESSOAL / MÚSICA","PERSONAL ARCHIVE / MUSIC"],"page-title":["Ouvindo","Listening"],"intro":["Um registro da minha atividade musical.","A record of my listening activity."],"now-title":["Última reprodução","Last played"],"recent-title":["Álbuns recentes","Recent albums"],"reviews-title":["Minhas avaliações","My reviews"],"history-title":["Histórico de audição","Listening history"],"history-note":["Registros de faixas do Plex e do Last.fm; não são álbuns completos.","Track records from Plex and Last.fm; not complete albums."],"prev":["Anterior","Previous"],"next":["Próxima","Next"],"about":["Pessoal","Personal"],"watching":["Vendo","Watching"],"source":["Fonte: Plex / Last.fm","Source: Plex / Last.fm"]};
for(const [id,v] of Object.entries(labels)) $(id).textContent=t(...v);
$("favorites").href=en?"./favorites/?lang=en":"./favorites/";
$("favorites").firstChild.nodeValue=t("Favoritos ","Favorites ");
$("all-albums").href=en?"./albums/?lang=en":"./albums/";
$("all-albums").firstChild.nodeValue=t("Todos os álbuns ","All albums ");
for(const [id,path,pt,eng] of [["archive-reviews","reviews","Avaliações","Reviews"],["all-reviews","reviews","Ver todas as avaliações","View all reviews"],["archive-stats","stats","Estatísticas","Statistics"],["archive-artists","artists","Artistas","Artists"]]){$(id).href="./"+path+"/"+(en?"?lang=en":"");$(id).textContent=t(pt,eng);}
function artistNode(item,cls,album=false){const p=element("span",cls),a=element("a","text-link",item.artist);a.href="./artists/?"+new URLSearchParams({...en&&{lang:"en"},artist:item.artist||""});p.append(a);const extra=album?item.album:item.year;if(extra)p.append(document.createTextNode(" · "+extra));return p;}
$("home").href=en?"../en/index.html":"../index.html"; $("about").href=en?"../en/personal.html":"../personal.html"; $("watching").href=en?"../cinema/?lang=en":"../cinema/"; $("language").href=en?"./":"?lang=en"; $("language").textContent=en?"PT":"EN"; $("language").lang=en?"pt-BR":"en"; $("language").hreflang=$("language").lang;
let base,offset=0,nextOffset=null,busy=false,lastFresh=0,reviews=[],reviewArtwork=new Map(),reviewRenderKey=null,latestFeed=null,featureKey=null;
const empty=(id,pt,eng)=>{$(id).textContent=t(pt,eng)};
function element(tag,cls,str){const e=document.createElement(tag);if(cls)e.className=cls;if(str)e.textContent=str;return e}
// Verified cover fallback for releases without a usable catalogue image.
// Sources: Discografia Brasileira (2012 tribute), Amazon Music (2013 Catarina release).
function verifiedAlbumCover(a){
 const n=s=>String(s??"").normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().trim().replace(/\s+/g," ");
 const artist=n(a.artist),album=n(a.album),year=Number(a.year);
 if(album==="mundano"&&artist==="arthur nogueira"&&year===2009)return new URL("./covers/arthur-nogueira-mundano-2009.jpg",location.href).href;
 if(album==="mulheres de pericles"&&year===2012&&["mulheres de pericles","various artists","diversos interpretes","pericles cavalcanti"].includes(artist))return "https://www.discografia.discosdobrasil.com.br/storage/capas/DI06450.jpg";
 if(album==="mulher cromaqui"&&year===2013&&["catarina","catarina dee jah"].includes(artist))return "https://m.media-amazon.com/images/I/51z0gUdWfXL._UXNaN_FMjpg_QL85_.jpg";
 return null;
}
function cover(item){const c=element("div","cover"); c.setAttribute("aria-hidden","true");c.append(element("span","cover-placeholder","♫"));const urls=[...(base&&/^\/cover\/[a-f0-9]{64}$/.test(item.cover||"")?[new URL(item.cover,base).href]:[]),verifiedAlbumCover(item)].filter(Boolean);if(urls.length)MediaArtwork.mount(c,{type:"album",urls});return c}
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
// Preserve the user's reading state when artwork refreshes.
const expandedReviews=new Set();
let reviewObserver;
function appendReviewText(node,text){
 // Render inline emphasis without interpreting HTML from the review file.
 const pattern=/(\*\*([^*\n]+)\*\*|\*([^*\n]+)\*)/g;
 let last=0;
 for(const m of text.matchAll(pattern)){
  node.append(document.createTextNode(text.slice(last,m.index)));
  node.append(element(m[2]!==undefined?"strong":"em",null,m[2]??m[3]));
  last=m.index+m[0].length;
 }
 node.append(document.createTextNode(text.slice(last)));
}
function reviewTextNode(r){
 const text=(en?r.reviewEn:r.reviewPt).trim();
 if(!text)return null;
 const wrap=element("div","review-body"),p=element("p","review-text"),button=element("button","review-toggle");
 p.id="review-text-"+r.id;
 appendReviewText(p,text);button.type="button";button.setAttribute("aria-controls",p.id);
 function sync(){
  const expanded=expandedReviews.has(r.id);
  p.classList.toggle("review-collapsed",!expanded);
  button.setAttribute("aria-expanded",String(expanded));
  button.textContent=expanded?t("Ler menos","Read less"):t("Ler mais","Read more");
 }
 function measure(){
  button.hidden=!expandedReviews.has(r.id)&&p.scrollHeight<=p.clientHeight+1;
 }
 button.addEventListener("click",()=>{
  if(expandedReviews.has(r.id))expandedReviews.delete(r.id);else expandedReviews.add(r.id);
  sync();measure();
 });
 wrap.append(p,button);sync();
 if(typeof ResizeObserver!=="undefined"){
  reviewObserver??=new ResizeObserver(entries=>{for(const entry of entries)entry.target.reviewMeasure?.();});
  p.reviewMeasure=measure;reviewObserver.observe(p);
 }
 requestAnimationFrame(measure);
 return wrap;
}
function rememberArtwork(rows){for(const x of rows){if(!x.cover||!/^\/cover\/[a-f0-9]{64}$/.test(x.cover))continue;for(const kind of ["album","track"]){const r=reviewFor(x,reviews,kind);if(r&&!reviewArtwork.has(r.id))reviewArtwork.set(r.id,x.cover);}}}
const RECENT_ALBUM_LIMIT=6;
let catalogueAlbums=[],reviewCatalogueBusy=false,reviewCatalogueLastAttempt=0,recentRenderKey=null;
async function loadReviewArtwork(){
 if(!base||reviewCatalogueBusy||Date.now()-reviewCatalogueLastAttempt<60000)return;
 reviewCatalogueBusy=true;reviewCatalogueLastAttempt=Date.now();
 try{
  const response=await fetch(new URL("/api/albums",base),{cache:"no-store",signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw Error("Album catalogue unavailable");
  const catalogue=await response.json();
  if(catalogue.version!==1||!Array.isArray(catalogue.albums))throw Error("Invalid album catalogue");
  const albums=ListeningAlbums.merge(catalogue.albums);catalogueAlbums=albums;
  for(const r of reviews){
   const album=ListeningAlbums.resolve(albums,r);
   if(album&&/^\/cover\/[a-f0-9]{64}$/.test(album.cover||""))reviewArtwork.set(r.id,album.cover);
  }
  renderReviews();renderRecent(latestFeed);
 }catch{/* Retain the previous catalogue and verified references; retry after one minute. */}
 finally{reviewCatalogueBusy=false;}
}
function renderReviews(){
 const wrap=$("reviews"),key=JSON.stringify([reviews,[...reviewArtwork.entries()],Boolean(base)]);
 if(reviewRenderKey===key)return;reviewRenderKey=key;reviewObserver?.disconnect();wrap.replaceChildren();
 if(!reviews.length){empty("reviews","Nenhuma avaliação registrada.","No reviews recorded yet.");return;}
 // Stable sort: for the same date, the canonical JSON order is newest first.
 for(const r of [...reviews].sort((a,b)=>b.reviewedOn.localeCompare(a.reviewedOn)).slice(0,3)){
  const article=element("article","review-record"),image={...r,cover:reviewArtwork.get(r.id)||r.cover};
  article.append(cover(image));const c=element("div","review-copy");
  c.append(element("small","review-kind",r.kind==="track"?t("Faixa","Track"):t("Álbum","Album")),element("h3",null,r.kind==="track"?r.track:r.album),element("small","review-meta",[r.artist,r.kind==="track"?r.album:null,r.year].filter(Boolean).join(" · ")));
  const score=ratingNode(r);if(score)c.append(score);article.append(c);
  const body=reviewTextNode(r);if(body)article.append(body);
  const stamp=element("time","review-date",new Intl.DateTimeFormat(en?"en-GB":"pt-BR",{dateStyle:"medium",timeZone:"UTC"}).format(new Date(r.reviewedOn+"T00:00:00Z")));stamp.dateTime=r.reviewedOn;article.append(stamp);wrap.append(article);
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
 if(state==="playing"||state==="paused"){
  window.MediaProgress?.mount(c,item,data?.checkedAt,en);
  if(!c.querySelector(".media-progress > progress"))c.append(element("small","feature-progress-note",t("Progresso da faixa indisponível.","Track progress unavailable.")));
 }
 const links=trackLinks(item);if(links)c.append(links);

 if(state==="idle"||state==="unknown"){
  const stamp=element("time","feature-date",featureDate(item.playedAt));stamp.dateTime=item.playedAt;c.append(stamp);
  if(item.source==="inferred")c.append(element("small","feature-estimated",t("Audição estimada","Estimated listen")));
 }
 for(const kind of ["track","album"]){const score=ratingNode(reviewFor(item,reviews,kind));if(score){const evaluation=element("div","album-review");evaluation.append(element("small","review-kind",kind==="track"?t("Avaliação da faixa","Track rating"):t("Avaliação do álbum","Album rating")),score);c.append(evaluation);}}r.append(c);container.append(r);
}
function renderRecent(data){
 const albums=$("albums");const live=(data?.history||[]).filter(x=>x.album&&x.artist).map(x=>({...x,lastPlayedAt:x.playedAt,trackPlays:1}));const recent=ListeningAlbums.merge([...live,...catalogueAlbums]).slice(0,RECENT_ALBUM_LIMIT);const key=JSON.stringify(recent.map(a=>[a.artist,a.album,a.year,a.cover,reviewFor(a)?.rating]));if(key===recentRenderKey)return;recentRenderKey=key;albums.replaceChildren();for(const item of recent){const a=element("article","album");a.append(cover(item));const c=element("div","album-copy");c.append(element("strong",null,item.album),artistNode(item,null));const rating=ratingNode(reviewFor(item));if(rating)c.append(rating);a.append(c);albums.append(a)}
 if(!recent.length)empty("albums","Nenhum álbum registrado.","No albums recorded.");
}
function renderHistory(data){const h=$("history");h.replaceChildren();for(const item of data.history){const r=element("div","track");r.append(cover(item));const c=element("div","track-copy");c.append(element("strong",null,item.track||t("Faixa não identificada","Unknown track")),artistNode(item,null,true));const links=trackLinks(item);if(links)c.append(links);const score=ratingNode(reviewFor(item,reviews,"track"));if(score)c.append(score);if(item.source==="inferred")c.append(element("small",null,t("Audição estimada","Estimated listen")));r.append(c);const time=element("time","track-date",historyDate(item.playedAt));if(item.playedAt)time.dateTime=item.playedAt;r.append(time);h.append(r)}if(!data.history.length)empty("history","Nenhuma faixa registrada.","No tracks recorded.");nextOffset=data.nextOffset;$("prev").disabled=offset===0;$("next").disabled=nextOffset===null;$("page-number").textContent=t("Página ","Page ")+(Math.floor(offset/30)+1)}
async function get(n){const u=new URL("/api",base);u.searchParams.set("offset",n);const r=await fetch(u,{cache:"no-store",signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error();const d=await r.json();if(d.version!==1||!Array.isArray(d.history)||!Number.isFinite(Date.parse(d.checkedAt)))throw Error();return d}
async function refresh(){if(busy||!base)return;void loadReviewArtwork();busy=true;try{const d=await get(0);lastFresh=Date.parse(d.checkedAt);latestFeed=d;rememberArtwork([...(Array.isArray(d.now)?d.now:[]),...d.history]);renderReviews();renderFeature(d);renderRecent(d);if(offset===0)renderHistory(d);$("status").textContent=t("Registro consultado: ","Feed checked: ")+date(d.checkedAt)}catch{empty("status","Plex temporariamente indisponível.","Plex temporarily unavailable.");renderFeature(latestFeed,true)}finally{busy=false}}
async function go(n){if(busy||n<0)return;busy=true;try{const d=await get(n);offset=n;rememberArtwork(d.history);renderReviews();renderHistory(d)}catch{empty("status","Não foi possível carregar esta página.","Could not load this page.")}finally{busy=false}}
$("prev").onclick=()=>go(offset-30);$("next").onclick=()=>{if(nextOffset!==null)go(nextOffset)};
async function start(){await loadReviews();try{const r=await fetch("./config.json",{cache:"no-store"});if(!r.ok)throw Error();const c=await r.json();if(!c.endpoint)throw Error();const u=new URL(c.endpoint);if(u.protocol!=="https:"||u.username||u.password||u.search||u.hash||u.pathname!=="/")throw Error();base=u;renderReviews();await refresh();setInterval(()=>{if(!document.hidden)refresh()},20000);document.addEventListener("visibilitychange",()=>{if(!document.hidden)refresh()});setInterval(()=>{if(Date.now()-lastFresh>60000)renderFeature(latestFeed,true)},5000)}catch{empty("status","Sincronização ainda não ativada.","Synchronization not yet enabled.");for(const id of ["now","albums","history"])empty(id,"Aguardando integração.","Awaiting integration.")}}start();
