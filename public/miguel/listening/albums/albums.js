const en=new URLSearchParams(location.search).get("lang")==="en";
const t=(pt,eng)=>en?eng:pt, $=id=>document.getElementById(id);
const labels={"personal":["Pessoal","Personal"],"listening":["Ouvindo","Listening"],"eyebrow":["ARQUIVO PESSOAL / MÚSICA","PERSONAL ARCHIVE / MUSIC"],"page-title":["Álbuns ouvidos","Albums listened to"],"intro":["Um percurso musical em capas.","A musical journey in covers."],"back":["← Voltar a Ouvindo","← Back to Listening"],"catalogue-title":["Todos os álbuns","All albums"],"search-label":["Buscar artista ou álbum","Search artist or album"],"source":["Fonte: Plex / Last.fm","Source: Plex / Last.fm"]};
for(const [id,v] of Object.entries(labels))$(id).textContent=t(...v);
document.documentElement.lang=en?"en":"pt-BR";document.title=t("Álbuns ouvidos","Albums listened to")+" — Miguel Oliveira Jr.";
$("home").href=en?"../../en/index.html":"../../index.html";$("personal").href=en?"../../en/personal.html":"../../personal.html";$("listening").href=$("back").href=en?"../?lang=en":"../";$("language").href=en?"./":"?lang=en";$("language").textContent=en?"PT":"EN";$("language").lang=$("language").hreflang=en?"pt-BR":"en";$("search").placeholder=t("Artista, álbum ou ano","Artist, album or year");$("catalogue-section").setAttribute("aria-label",t("Catálogo de álbuns","Album catalogue"));
let base,albums=[],reviews=[],busy=false,renderKey=null,loaded=false,limit=60;
const el=(tag,cls,content)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(content!==undefined)e.textContent=content;return e};
const norm=s=>String(s??"").normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().trim().replace(/\s+/g," ");
function filtered(rows,query){const words=norm(query).split(" ").filter(Boolean),year=$("year-filter").value,rating=$("rating-filter").value;return rows.filter(a=>{const score=reviewFor(a)?.rating;return words.every(w=>norm([a.artist,...(a.artistAliases||[]),a.album,a.year].join(" ")).includes(w))&&(!year||(year==="unknown"?a.year==null:String(a.year)===year))&&(!rating||(rating==="unrated"?score==null:rating==="rated"?score!=null:score!=null&&score>=Number(rating)));});}
function options(select,items){const previous=select.value;select.replaceChildren(...items.map(([v,l])=>{const o=el("option",null,l);o.value=v;return o}));if(items.some(([v])=>v===previous))select.value=previous;}
$("year-label").textContent=t("Ano de lançamento","Release year");$("rating-label").textContent=t("Avaliação","Rating");
options($("rating-filter"),[["",t("Todas","All")],["rated",t("Avaliados","Rated")],["9",t("4,5–5","4.5–5")],["8",t("4–5","4–5")],["unrated",t("Sem avaliação","Unrated")]]);
function updateYears(){options($("year-filter"),[["",t("Todos os anos","All years")],...[...new Set(albums.map(a=>a.year).filter(Number.isInteger))].sort((a,b)=>b-a).map(y=>[String(y),String(y)]),...(albums.some(a=>a.year==null)?[["unknown",t("Ano desconhecido","Unknown year")]]:[])]);}
function reviewFor(a){const exact=reviews.filter(r=>(r.kind||"album")==="album"&&ListeningAlbums.matches(a,r));const years=exact.filter(r=>a.year!==null&&r.year===a.year);if(years.length===1)return years[0];return years.length===0&&exact.length===1&&(a.year==null||exact[0].year==null)?exact[0]:null;}
function shortDate(s){return new Intl.DateTimeFormat("en-GB",{day:"2-digit",month:"2-digit",year:"2-digit",timeZone:"America/Maceio"}).format(new Date(s));}
function albumLinks(a){
 const q=encodeURIComponent([a.artist,a.album,a.year].filter(Boolean).join(" "));
 const row=el("div","album-links");row.setAttribute("role","group");row.setAttribute("aria-label",t("Buscar álbum para ouvir: ","Find album to listen: ")+a.artist+" — "+a.album);
 for(const [name,url] of [["YouTube","https://www.youtube.com/results?search_query="+q],["YouTube Music","https://music.youtube.com/search?q="+q],["Spotify","https://open.spotify.com/search/"+q]]){
  const link=el("a",null,name+" ↗");link.href=url;link.target="_blank";link.rel="noopener noreferrer";link.title=t("Buscar álbum no ","Search for album on ")+name;row.append(link);
 }
 return row;
}
// Verified cover fallback for releases without a usable catalogue image.
// Sources: Discografia Brasileira (2012 tribute), Amazon Music (2013 Catarina release).
function verifiedAlbumCover(a){
 const n=s=>String(s??"").normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().trim().replace(/\s+/g," ");
 const artist=n(a.artist),album=n(a.album),year=Number(a.year);
 if(album==="mundano"&&artist==="arthur nogueira"&&year===2009)return new URL("../covers/arthur-nogueira-mundano-2009.jpg",location.href).href;
 if(album==="mulheres de pericles"&&year===2012&&["mulheres de pericles","various artists","diversos interpretes","pericles cavalcanti"].includes(artist))return "https://www.discografia.discosdobrasil.com.br/storage/capas/DI06450.jpg";
 if(album==="mulher cromaqui"&&year===2013&&["catarina","catarina dee jah"].includes(artist))return "https://m.media-amazon.com/images/I/51z0gUdWfXL._UXNaN_FMjpg_QL85_.jpg";
 return null;
}
function tile(a){
 const article=el("article","album-tile"),c=el("div","cover");c.setAttribute("aria-hidden","true");c.append(el("span","cover-placeholder","♫"));
 const urls=[...(/^\/cover\/[a-f0-9]{64}$/.test(a.cover||"")?[new URL(a.cover,base).href]:[]),verifiedAlbumCover(a)].filter(Boolean);if(urls.length)MediaArtwork.mount(c,{type:"album",urls,width:250,height:250});
 const title=el("h3",null,a.album),artist=el("p","tile-artist",[a.artist,a.year].filter(Boolean).join(" · ")),time=el("time","tile-date",shortDate(a.lastPlayedAt));time.dateTime=a.lastPlayedAt;time.title=t("Última audição","Last listened");
 const link=el("a","text-link",a.artist);link.href="../artists/?"+new URLSearchParams({...en&&{lang:"en"},artist:a.artist});artist.replaceChildren(link);if(a.year)artist.append(document.createTextNode(" · "+a.year));article.append(c,title,artist,time);
 const r=reviewFor(a);if(r&&Number.isInteger(r.rating)&&r.rating>=1&&r.rating<=10){const score=el("p","tile-rating",String(r.rating/2).replace(".",en?".":",")+"/5");score.setAttribute("aria-label",t("Minha avaliação: ","My rating: ")+score.textContent);article.append(score);}
 article.append(albumLinks(a));
 return article;
}
function render(){
 if(!loaded)return;
 const matches=filtered(albums,$("search").value),visible=matches.slice(0,limit),key=JSON.stringify([visible,reviews]);
 $("count").textContent=t("Exibindo ","Showing ")+visible.length+" / "+matches.length+t(" álbuns encontrados · acervo: "," albums found · archive: ")+albums.length;$("load-more").hidden=visible.length>=matches.length;$("load-more").textContent=t("Carregar mais","Load more")+" ("+Math.min(60,matches.length-visible.length)+")";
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
 albums=ListeningAlbums.merge(d.albums);loaded=true;updateYears();render();$("error").hidden=true;
 }catch{$("error").textContent=loaded?t("Atualização temporariamente indisponível; exibindo a última consulta.","Refresh temporarily unavailable; displaying the last successful fetch."):t("Catálogo temporariamente indisponível. Tente recarregar a página.","Catalogue temporarily unavailable. Try refreshing the page.");$("error").hidden=false;if(!loaded)$("count").textContent=t("Aguardando catálogo","Waiting for catalogue");}
 finally{busy=false;$("album-grid").setAttribute("aria-busy","false");}
}
function reset(){limit=60;render();}
$("search").addEventListener("input",reset);for(const id of ["year-filter","rating-filter"])$(id).addEventListener("change",reset);$("load-more").addEventListener("click",()=>{limit+=60;render();});
async function start(){
 try{const c=await fetch("../config.json",{cache:"no-store"});if(!c.ok)throw Error();const d=await c.json();base=new URL(d.endpoint);if(base.protocol!=="https:"||base.username||base.password||base.pathname!=="/"||base.search||base.hash)throw Error();
 try{const rr=await fetch("../reviews.json",{cache:"no-store"});if(rr.ok){const d=await rr.json();if(Array.isArray(d.reviews))reviews=d.reviews;}}catch{}
 await refresh();setInterval(()=>{if(!document.hidden)refresh()},60000);document.addEventListener("visibilitychange",()=>{if(!document.hidden)refresh()});
 }catch{$("album-grid").setAttribute("aria-busy","false");$("count").textContent=t("Catálogo indisponível","Catalogue unavailable");}
}
start();
