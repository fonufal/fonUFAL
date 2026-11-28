const en=new URLSearchParams(location.search).get("lang")==="en";
const t=(pt,eng)=>en?eng:pt, $=id=>document.getElementById(id);
const labels={"personal":["Pessoal","Personal"],"listening":["Ouvindo","Listening"],"eyebrow":["ARQUIVO PESSOAL / MÚSICA","PERSONAL ARCHIVE / MUSIC"],"page-title":["Álbuns ouvidos","Albums listened to"],"intro":["Um percurso musical em capas.","A musical journey in covers."],"back":["← Voltar a Ouvindo","← Back to Listening"],"catalogue-title":["Todos os álbuns","All albums"],"search-label":["Buscar artista ou álbum","Search artist or album"],"note":["Do mais recentemente ouvido ao mais antigo. A inclusão indica ao menos uma faixa registrada no histórico, não necessariamente a audição integral do álbum.","Most recently listened to first. Inclusion indicates at least one track recorded in the history, not necessarily a complete album listen."],"source":["Fonte: Plex / Plexamp","Source: Plex / Plexamp"]};
for(const [id,v] of Object.entries(labels))$(id).textContent=t(...v);
document.documentElement.lang=en?"en":"pt-BR";document.title=t("Álbuns ouvidos","Albums listened to")+" — Miguel Oliveira Jr.";
$("home").href=en?"../../en/index.html":"../../index.html";$("personal").href=en?"../../en/personal.html":"../../personal.html";$("listening").href=$("back").href=en?"../?lang=en":"../";$("language").href=en?"./":"?lang=en";$("language").textContent=en?"PT":"EN";$("language").lang=$("language").hreflang=en?"pt-BR":"en";$("search").placeholder=t("Artista, álbum ou ano","Artist, album or year");$("catalogue-section").setAttribute("aria-label",t("Catálogo de álbuns","Album catalogue"));
let base,albums=[],reviews=[],busy=false,renderKey=null,loaded=false;
const el=(tag,cls,content)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(content!==undefined)e.textContent=content;return e};
const norm=s=>String(s??"").normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().trim().replace(/\s+/g," ");
function filtered(rows,query){const words=norm(query).split(" ").filter(Boolean);return rows.filter(a=>words.every(w=>norm([a.artist,a.album,a.year].join(" ")).includes(w)));}
function reviewFor(a){const exact=reviews.filter(r=>(r.kind||"album")==="album"&&norm(r.artist)===norm(a.artist)&&norm(r.album)===norm(a.album));const years=exact.filter(r=>a.year!==null&&r.year===a.year);if(years.length===1)return years[0];return years.length===0&&exact.length===1&&(a.year==null||exact[0].year==null)?exact[0]:null;}
function shortDate(s){return new Intl.DateTimeFormat("en-GB",{day:"2-digit",month:"2-digit",year:"2-digit",timeZone:"America/Maceio"}).format(new Date(s));}
function tile(a){
 const article=el("article","album-tile"),c=el("div","cover");c.setAttribute("aria-hidden","true");c.append(el("span","cover-placeholder","♫"));
 if(/^\/cover\/[a-f0-9]{64}$/.test(a.cover||"")){const img=el("img");img.src=new URL(a.cover,base).href;img.alt="";img.loading="lazy";img.decoding="async";img.width=250;img.height=250;img.addEventListener("error",()=>img.remove());c.append(img);}
 const title=el("h3",null,a.album),artist=el("p","tile-artist",[a.artist,a.year].filter(Boolean).join(" · ")),time=el("time","tile-date",shortDate(a.lastPlayedAt));time.dateTime=a.lastPlayedAt;time.title=t("Última audição","Last listened");
 article.append(c,title,artist,time);
 const r=reviewFor(a);if(r&&Number.isInteger(r.rating)&&r.rating>=1&&r.rating<=10){const score=el("p","tile-rating",String(r.rating/2).replace(".",en?".":",")+"/5");score.setAttribute("aria-label",t("Minha avaliação: ","My rating: ")+score.textContent);article.append(score);}
 return article;
}
function render(){
 if(!loaded)return;
 const visible=filtered(albums,$("search").value),key=JSON.stringify([visible,reviews]);
 $("count").textContent=visible.length===albums.length?albums.length+" "+t(albums.length===1?"álbum":"álbuns",albums.length===1?"album":"albums"):visible.length+" / "+albums.length+" "+t("álbuns","albums");
 if(key===renderKey)return;renderKey=key;
 const frag=document.createDocumentFragment();for(const a of visible)frag.append(tile(a));
 if(!visible.length)frag.append(el("p","catalogue-note",t("Nenhum álbum encontrado.","No albums found.")));
 $("album-grid").replaceChildren(frag);
}
function validAlbum(a){return a&&typeof a.artist==="string"&&typeof a.album==="string"&&a.album.trim()&&a.artist.trim()&&Number.isFinite(Date.parse(a.lastPlayedAt));}
async function refresh(){
 if(busy||!base)return;busy=true;
 try{const r=await fetch(new URL("/api/albums",base),{cache:"no-store",signal:AbortSignal.timeout(20000)});if(!r.ok)throw Error("feed");
 const d=await r.json();if(d.version!==1||!Array.isArray(d.albums)||!d.albums.every(validAlbum))throw Error("invalid");
 albums=d.albums;loaded=true;render();$("error").hidden=true;
 }catch{$("error").textContent=loaded?t("Atualização temporariamente indisponível; exibindo a última consulta.","Refresh temporarily unavailable; displaying the last successful fetch."):t("Catálogo temporariamente indisponível. Tente recarregar a página.","Catalogue temporarily unavailable. Try refreshing the page.");$("error").hidden=false;if(!loaded)$("count").textContent=t("Aguardando catálogo","Waiting for catalogue");}
 finally{busy=false;$("album-grid").setAttribute("aria-busy","false");}
}
$("search").addEventListener("input",render);
async function start(){
 try{const c=await fetch("../config.json",{cache:"no-store"});if(!c.ok)throw Error();const d=await c.json();base=new URL(d.endpoint);if(base.protocol!=="https:"||base.username||base.password||base.pathname!=="/"||base.search||base.hash)throw Error();
 try{const rr=await fetch("../reviews.json",{cache:"no-store"});if(rr.ok){const d=await rr.json();if(Array.isArray(d.reviews))reviews=d.reviews;}}catch{}
 await refresh();setInterval(()=>{if(!document.hidden)refresh()},60000);document.addEventListener("visibilitychange",()=>{if(!document.hidden)refresh()});
 }catch{$("album-grid").setAttribute("aria-busy","false");$("count").textContent=t("Catálogo indisponível","Catalogue unavailable");}
}
start();
