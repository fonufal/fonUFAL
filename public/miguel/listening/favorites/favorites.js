const en=new URLSearchParams(location.search).get("lang")==="en",t=(pt,eng)=>en?eng:pt,$=id=>document.getElementById(id);
const labels={personal:["Pessoal","Personal"],listening:["Ouvindo","Listening"],eyebrow:["ARQUIVO PESSOAL / MÚSICA","PERSONAL ARCHIVE / MUSIC"],"page-title":["Favoritos","Favorites"],intro:["Álbuns e faixas favoritos no Plex, além dos álbuns avaliados com 4,5 ou 5.","Albums and tracks favourited in Plex, plus albums rated 4.5 or 5."],back:["← Voltar a Ouvindo","← Back to Listening"],"all-albums":["Todos os álbuns →","All albums →"],"search-label":["Buscar artista, álbum ou faixa","Search artist, album or track"],"sort-label":["Ordenar por","Sort by"],"albums-title":["Álbuns","Albums"],"tracks-title":["Faixas","Tracks"],source:["Fontes: Plex / Plexamp e avaliações pessoais","Sources: Plex / Plexamp and personal reviews"]};
for(const [id,v] of Object.entries(labels))$(id).textContent=t(...v);
document.documentElement.lang=en?"en":"pt-BR";document.title=t("Favoritos","Favorites")+" — Miguel Oliveira Jr.";
$("home").href=en?"../../en/index.html":"../../index.html";$("personal").href=en?"../../en/personal.html":"../../personal.html";$("listening").href=$("back").href=en?"../?lang=en":"../";$("all-albums").href=en?"../albums/?lang=en":"../albums/";$("language").href=en?"./":"?lang=en";$("language").textContent=en?"PT":"EN";$("language").lang=$("language").hreflang=en?"pt-BR":"en";
for(const [i,words] of [["artist",["Artista","Artist"]],["title",["Título","Title"]],["date",["Avaliação mais recente","Most recently rated"]]]) $("sort").querySelector('option[value="'+i+'"]').textContent=t(...words);
const el=(tag,cls,s)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(s!==undefined)n.textContent=s;return n};
const norm=s=>String(s??"").normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().trim().replace(/\s+/g," ");
const coll=new Intl.Collator(en?"en":"pt-BR",{sensitivity:"base",numeric:true});
const validDate=s=>typeof s==="string"&&Number.isFinite(Date.parse(s));
const valid=(a,track)=>a&&typeof a.artist==="string"&&a.artist.trim()&&typeof a.album==="string"&&a.album.trim()&&(!track||(typeof a.track==="string"&&a.track.trim()))&&(a.year===null||Number.isInteger(a.year))&&(a.ratedAt===null||validDate(a.ratedAt));
let feed=null,personalReviews=null,base=null,art=[],limits={albums:60,tracks:60},busy=false,artBusy=false,favoriteArtLoaded=false,lastRefresh=0,lastArt=0;
const albumKey=a=>JSON.stringify([ListeningAlbums.norm(a.artist),ListeningAlbums.norm(a.album),a.year??null]);
function cover(a){const c=el("div","cover");c.setAttribute("aria-hidden","true");c.append(el("span","cover-placeholder","♫"));const path=/^\/cover\/[a-f0-9]{64}$/.test(a.cover||"")?a.cover:ListeningAlbums.resolve(art,a)?.cover;if(base&&/^\/cover\/[a-f0-9]{64}$/.test(path||"")){MediaArtwork.mount(c,{type:"album",urls:[new URL(path,base).href]})}return c}
function links(a){const q=encodeURIComponent([a.artist,a.track||a.album,a.track?a.album:null].filter(Boolean).join(" "));const row=el("div","album-links");for(const [name,url] of [["YouTube","https://www.youtube.com/results?search_query="+q],["YouTube Music","https://music.youtube.com/search?q="+q],["Spotify","https://open.spotify.com/search/"+q]]){const l=el("a",null,name+" ↗");l.href=url;l.target="_blank";l.rel="noopener noreferrer";l.setAttribute("aria-label",t("Buscar no ","Search on ")+name+": "+(a.track||a.album));row.append(l)}return row}
function tile(a,track){const n=el("article",track?"track":"album-tile"),c=cover(a),copy=track?el("div","track-copy"):n;n.append(c);if(track)n.append(copy);copy.append(el(track?"strong":"h3",null,track?a.track:a.album),el(track?"small":"p",track?null:"tile-artist",[a.artist,track?a.album:null,a.year].filter(Boolean).join(" · ")));if(!track&&[9,10].includes(a.reviewRating)){const score=el("small","album-rating",new Intl.NumberFormat(en?"en-GB":"pt-BR").format(a.reviewRating/2)+"/5");score.setAttribute("aria-label",t("Avaliação pessoal: ","Personal rating: ")+score.textContent);copy.append(score);}if(a.ratedAt){const d=el("time","favorite-date",new Intl.DateTimeFormat(en?"en-GB":"pt-BR",{dateStyle:"medium",timeZone:/^\d{4}-\d{2}-\d{2}$/.test(a.ratedAt)?"UTC":"America/Maceio"}).format(new Date(a.ratedAt)));d.dateTime=a.ratedAt;d.title=t("Data da avaliação","Rating date");copy.append(d)}copy.append(links(a));return n}
function matching(rows){const terms=norm($("search").value).split(" ").filter(Boolean),sort=$("sort").value;return rows.filter(a=>terms.every(w=>norm([a.artist,a.album,a.track,a.year].filter(Boolean).join(" ")).includes(w))).sort((a,b)=>{const title=coll.compare(a.track||a.album,b.track||b.album),artist=coll.compare(a.artist,b.artist);return (sort==="date"?(Date.parse(b.ratedAt)||0)-(Date.parse(a.ratedAt)||0):sort==="title"?title:artist)||artist||title||coll.compare(a.album,b.album)||(a.year||0)-(b.year||0)})}
// Combine independent sources without modifying the Plex snapshot or promoting track ratings.
function favoriteAlbums(plex,rows){
 const out=ListeningAlbums.merge(plex.map(a=>({...a,lastPlayedAt:a.ratedAt||""}))).map(a=>({...a,ratedAt:a.lastPlayedAt||null}));
 for(const r of rows){
  if((r.kind||"album")!=="album"||![9,10].includes(r.rating)||!valid({...r,ratedAt:r.reviewedOn},false)||!/^\d{4}-\d{2}-\d{2}$/.test(r.reviewedOn))continue;
  const match=ListeningAlbums.resolve(out,r);
  const reviewed={artist:r.artist,album:r.album,year:r.year,ratedAt:r.reviewedOn,reviewRating:r.rating,cover:r.cover};
  if(match){const i=out.indexOf(match);out[i]={...match,year:match.year??r.year,reviewRating:r.rating,cover:r.cover||match.cover,ratedAt:r.reviewedOn};}
  else out.push(reviewed);
 }
 return out;
}
function render(){if(!feed?.syncedAt&&personalReviews===null)return;for(const [kind,id,more] of [["albums","album-grid","more-albums"],["tracks","track-list","more-tracks"]]){const rows=matching(kind==="albums"?favoriteAlbums(feed?.albums||[],personalReviews||[]):feed?.tracks||[]),f=document.createDocumentFragment();for(const a of rows.slice(0,limits[kind]))f.append(tile(a,kind==="tracks"));if(!rows.length)f.append(el("p","catalogue-note",kind==="tracks"&&!feed?.syncedAt?t("Seleção Plex indisponível.","Plex selection unavailable."):t("Nenhum favorito encontrado.","No favorites found.")));$(id).replaceChildren(f);$(more).hidden=rows.length<=limits[kind];$(more).textContent=t("Carregar mais","Load more")+" ("+Math.min(60,Math.max(0,rows.length-limits[kind]))+")";$(kind+"-title").textContent=(kind==="albums"?t("Álbuns","Albums"):t("Faixas","Tracks"))+" · "+rows.length}}
async function artwork(){
 if(artBusy||Date.now()-lastArt<900000)return;artBusy=true;lastArt=Date.now();
 try{
  if(!base){const r=await fetch("../config.json",{cache:"no-store"});if(!r.ok)throw Error();const d=await r.json();const u=new URL(d.endpoint);if(u.protocol!=="https:"||u.username||u.password||u.pathname!=="/"||u.search||u.hash)throw Error();base=u}
  const get=async path=>{const r=await fetch(new URL(path,base),{signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error();const d=await r.json();if(d.version!==1||!Array.isArray(d.albums))throw Error();return d.albums};
  const results=await Promise.allSettled([get("/api/albums"),get("/api/favorite-covers")]);if(results.every(x=>x.status==="rejected"))throw Error();
  const rows=results.flatMap(x=>x.status==="fulfilled"?x.value:[]);const next=ListeningAlbums.merge(rows.map(x=>({...x,lastPlayedAt:x.lastPlayedAt||feed?.syncedAt,cover:/^\/cover\/[a-f0-9]{64}$/.test(x.cover||"")?x.cover:null})));
  const changed=JSON.stringify(art)!==JSON.stringify(next);
  art=next;if(changed)render();
 }catch{}finally{artBusy=false}
}
async function refresh(){
 if(busy||Date.now()-lastRefresh<900000)return;busy=true;lastRefresh=Date.now();
 try{
  const read=async path=>{const r=await fetch(path,{cache:"no-store",signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error();return r.json()};
  const [plex,editorial]=await Promise.allSettled([
   read("./data.json").then(d=>{if(d.version!==1||!(d.syncedAt===null||validDate(d.syncedAt))||!Array.isArray(d.albums)||!Array.isArray(d.tracks)||!d.albums.every(a=>valid(a,false))||!d.tracks.every(a=>valid(a,true)))throw Error();return d;}),
   read("../reviews.json").then(d=>{if(![1,2].includes(d.version)||!Array.isArray(d.reviews)||!d.reviews.every(r=>r&&["album","track"].includes(r.kind||"album")&&valid({...r,ratedAt:r.reviewedOn},(r.kind||"album")==="track")&&/^\d{4}-\d{2}-\d{2}$/.test(r.reviewedOn)&&(r.rating===null||Number.isInteger(r.rating)&&r.rating>=1&&r.rating<=10)))throw Error();return d.reviews;})
  ]);
  if(plex.status==="fulfilled")feed=plex.value;
  if(editorial.status==="fulfilled")personalReviews=editorial.value;
  const messages=[];
  if(feed?.syncedAt)messages.push(t("Seleção Plex publicada em ","Plex selection published on ")+new Intl.DateTimeFormat(en?"en-GB":"pt-BR",{dateStyle:"medium",timeStyle:"short",timeZone:"America/Maceio"}).format(new Date(feed.syncedAt))+t(". Esta data não confirma o estado atual no Plex.",". This date does not confirm the current Plex state."));
  else messages.push(t("Seleção Plex indisponível.","Plex selection unavailable."));
  if(plex.status==="rejected"&&feed?.syncedAt)messages.push(t("Atualização Plex indisponível; exibindo a última seleção.","Plex refresh unavailable; showing the last selection."));
  if(editorial.status==="fulfilled")messages.push(t("Inclui álbuns com nota pessoal 4,5 ou 5.","Includes albums with a personal rating of 4.5 or 5."));
  else messages.push(personalReviews===null?t("Avaliações pessoais indisponíveis.","Personal reviews unavailable."):t("Atualização das avaliações indisponível; exibindo as últimas avaliações carregadas.","Review refresh unavailable; showing the last loaded reviews."));
  $("count").textContent=messages.join(" ");
  if(feed?.syncedAt||personalReviews!==null){render();void artwork();}
 }finally{busy=false;for(const id of ["album-grid","track-list"])$(id).setAttribute("aria-busy","false")}
}
function reset(){limits={albums:60,tracks:60};render()}$("search").addEventListener("input",reset);$("sort").addEventListener("change",reset);for(const [id,kind] of [["more-albums","albums"],["more-tracks","tracks"]])$(id).addEventListener("click",()=>{limits[kind]+=60;render()});refresh();setInterval(()=>{if(!document.hidden)refresh()},900000);document.addEventListener("visibilitychange",()=>{if(!document.hidden)refresh()});
