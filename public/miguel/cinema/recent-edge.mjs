/* A recent-only overlay. The generated Pages archive remains the canonical record. */
const endpoint = 'https://plex-listening-webhook.majoj.workers.dev/api/video/recent';
const maxAge = 6 * 60 * 60 * 1000;
const skew = 2 * 60 * 1000;
const requestDeadlineMs = 8000; // Measured cold HTTPS can exceed 4.5 seconds.
const canonicalRecheckMs = 2 * 60 * 1000; // Conditional Pages read; no additional Worker poll.
const dayStamp = /^\d{4}-\d{2}-\d{2}$/;
const occurrenceId = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const secureArt = /^https:\/\/image\.tmdb\.org\/t\/p\/w342\/[A-Za-z0-9_-]+\.(?:jpg|jpeg|png|webp)$/i;
const safeIMDb = /^https:\/\/www\.imdb\.com\/title\/tt[0-9]+\/?$/;
const stamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/;
const mDate = new Intl.DateTimeFormat('en-CA',{timeZone:'America/Maceio',year:'numeric',month:'2-digit',day:'2-digit'});
const fmt = (x,lang) => new Intl.DateTimeFormat(lang==='en'?'en-GB':'pt-BR',{timeZone:'America/Maceio',dateStyle:'short'}).format(x);
const day = x => {const p=Object.fromEntries(mDate.formatToParts(x).map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day;};
const text = (s,n=240) => typeof s==='string' && s.trim().length>0 && s.length<=n && !/[\u0000-\u001f\u007f]/.test(s);
function pair(p){return p&&text(p.pt)&&text(p.en);}
function names(a,required=false){return Array.isArray(a)&&a.length<=20&&(!required||a.length>0)&&a.every(x=>text(x,160));}
function exactTMDB(url,kind){
 const m = typeof url==='string' && url.match(/^https:\/\/www\.themoviedb\.org\/(movie|tv)\/([1-9]\d{0,11})(?:\/season\/(0|[1-9]\d{0,3})\/episode\/([1-9]\d{0,3}))?\/?$/);
 if(!m||m[1]!==((kind==='movie')?'movie':'tv'))return '';
 return m[2] + (m[3]!==undefined?':'+m[3]+':'+m[4]:'');
}
function normalize(row,now){
 if(!row||!['movie','episode'].includes(row.kind)||!dayStamp.test(row.receivedDate??''))return null;
 const at=Date.parse(row.receivedDate+'T12:00:00Z'), episode=row.kind==='episode', id=exactTMDB(row.links?.tmdb,row.kind);
 if(!Number.isFinite(at)||day(at)!==row.receivedDate||row.receivedDate>day(now+skew)||row.receivedDate<day(now-maxAge)||!id||id.includes(':')||!pair(row.titles)||!names(row.directors,!episode)||!secureArt.test(row.poster??''))return null;
 if(row.year!=null&&(!Number.isInteger(row.year)||row.year<1878||row.year>2200))return null;
 if(!names(row.showCreators))return null;
 if(episode&&(!pair(row.episodeTitles)||!Number.isInteger(row.season)||row.season<0||!Number.isInteger(row.number)||row.number<1||exactTMDB(row.episodeLinks?.tmdb,'episode')!==id+':'+row.season+':'+row.number))return null;
 const identity=row.kind+':'+id+(episode?':'+row.season+':'+row.number:'');
 if(!occurrenceId.test(row.occurrence??''))return null;
 return {kind:row.kind,at,identity,key:identity+'@'+row.occurrence,titles:{pt:row.titles.pt,en:row.titles.en},episodeTitles:episode?{pt:row.episodeTitles.pt,en:row.episodeTitles.en}:null,season:episode?row.season:null,number:episode?row.number:null,year:row.year??null,poster:row.poster,directors:[...new Set(row.directors)],showCreators:[...new Set(row.showCreators)],imdb:[episode?row.episodeLinks?.imdb:row.links?.imdb].find(s=>safeIMDb.test(s??''))??null};
}
function canonicalIdentity(raw,kind){
 const id=exactTMDB(raw?.links?.tmdb,kind);
 return id&&kind==='episode'&&Number.isInteger(raw.season)&&Number.isInteger(raw.number)?kind+':'+id+':'+raw.season+':'+raw.number:id&&kind==='movie'?kind+':'+id:'';
}
export function selectRecent(payload,canonical,now=Date.now()){
 if(payload?.version!==1||!stamp.test(payload.checkedAt??'')||!Array.isArray(payload.recent)||payload.recent.length>2)return null;
 const checked=Date.parse(payload.checkedAt);
 if(!Number.isFinite(checked)||checked>now+skew||checked<now-skew)return null;
 const output=new Map();
 for(const raw of payload.recent){
  const row=normalize(raw,now);
  if(!row)continue;
  const current=canonical[row.kind];
  if(current?.date>day(row.at))continue;
  if(current?.date===day(row.at)&&canonicalIdentity(current,row.kind)===row.identity)continue;
  if(output.has(row.kind))return null; // Backend publishes at most one vetted card per type.
  output.set(row.kind,row);
 }
 return output;
}
function element(tag,content='',cls=''){
 const el=document.createElement(tag);if(cls)el.className=cls;if(content)el.textContent=content;return el;
}
function receipt(row,lang){
 const en=lang==='en', kind=row.kind==='movie'?(en?'LAST FILM':'ÚLTIMO FILME'):(en?'LAST EPISODE':'ÚLTIMO EPISÓDIO');
 return kind+' · '+(en?'Completion received on ':'Conclusão recebida em ')+fmt(row.at,lang);
}
function newCard(row,lang){
 const en=lang==='en',episode=row.kind==='episode',title=row.titles[lang];
 const art=element('div'),img=element('img','','poster'), body=element('div');
 img.src=row.poster;img.alt=(en?'Poster: ':'Cartaz: ')+title;img.decoding='async';img.referrerPolicy='no-referrer';
 art.append(img);
 body.append(element('div',receipt(row,lang),'micro muted'),element('h3',title));
 if(episode&&row.showCreators.length)body.append(element('div',(en?'Created by: ':'Criação: ')+row.showCreators.join(' · '),'metadata'));
 if(row.directors.length)body.append(element('div', (episode?(en?'Episode directed by: ':'Direção do episódio: '):'')+row.directors.join(' · '),'metadata'));
 const meta=episode?'T'+String(row.season).padStart(2,'0')+' E'+String(row.number).padStart(2,'0')+' · '+row.episodeTitles[lang]:row.year?.toString();
 if(meta)body.append(element('div',en&&episode?meta.replace(/^T/,'S'):meta,'metadata'));
 if(row.imdb){const a=element('a','IMDb ↗');a.href=row.imdb;a.target='_blank';a.rel='noopener noreferrer';body.append(a);}
 const article=element('article');article.append(art,body);
 return {article,img};
}
export function mountRecentlyWatched(container,recent,lang='pt'){
 if(!container||!Array.isArray(recent))return;
 const initial=[...container.querySelectorAll(':scope > article')];
 if(initial.length!==recent.length||initial.length>2)return; // Avoid relying on unknown generator markup.
 const indexFor=r=>r.kind==='Último filme'?'movie':r.kind==='Último episódio'?'episode':'';
 const byKind=Object.fromEntries(recent.map((r,i)=>[indexFor(r),{raw:r,node:initial[i]}]).filter(([key])=>key));
 const original={movie:byKind.movie?.raw,episode:byKind.episode?.raw};
 const canonicalUrl=typeof document.baseURI==='string'?new URL('./recent-canonical-v1.json',document.baseURI):null;
 const order=['movie','episode'],mounted=new Map();
 let timer, pending, canonicalPending, stopped=false;
 let lastCanonicalAttempt=Date.now(); // The HTML already carries a canonical snapshot.
 const repaint=()=>{const cards=order.flatMap(k=>mounted.get(k)?.article??byKind[k]?.node??[]);
   if(cards.some((n,i)=>container.children[i]!==n)||cards.length!==container.children.length)container.replaceChildren(...cards);};
 async function handoff(){
  const provider=window.WatchingCanonicalRecent;
  if(stopped||document.hidden||canonicalPending||!canonicalUrl||canonicalUrl.origin!==window.location.origin||typeof provider?.render!=='function')return;
  lastCanonicalAttempt=Date.now();
  const c=canonicalPending=new AbortController(), timeout=setTimeout(()=>c.abort(),requestDeadlineMs);
  try{
   const res=await fetch(canonicalUrl.href,{credentials:'same-origin',cache:'no-cache',redirect:'error',signal:c.signal});
   if(!res.ok||!/^application\/json\b/i.test(res.headers.get('content-type')??''))return;
   const raw=await res.text();
   if(raw.length>262144||stopped||c.signal.aborted)return;
   const snapshot=JSON.parse(raw), rows=snapshot?.recent;
   if(snapshot?.version!==1||!Array.isArray(rows)||rows.length>2)return;
   const keys=new Set();
   for(const row of rows){
    const k=row&&indexFor(row);
    if(!k||keys.has(k)||!dayStamp.test(row.date??'')||typeof row.title!=='string'||row.date<(original[k]?.date??''))return;
    keys.add(k);
   }
   if(order.some(k=>byKind[k]&&!keys.has(k)))return;
   const nodes=provider.render(rows);
   if(!Array.isArray(nodes)||nodes.length!==rows.length||nodes.some(n=>n?.tagName!=='ARTICLE'||n.isConnected))return;
   rows.forEach((row,i)=>{const k=indexFor(row);if(JSON.stringify(original[k])!==JSON.stringify(row))byKind[k]={raw:row,node:nodes[i]};original[k]=row;
    // An edge receipt might have reappeared while this fetch was in flight.
    const active=mounted.get(k)?.row;
    if(active&&(row.date>day(active.at)||(row.date===day(active.at)&&canonicalIdentity(row,k)===active.identity)))mounted.delete(k);
   });
   repaint();
  }catch{}finally{clearTimeout(timeout);canonicalPending=null;}
 }
 function refresh(results){
  const keep=new Set();
  for(const [kind,row] of results??[]){
   if(mounted.get(kind)?.key===row.key){keep.add(kind);continue;}
   let built;
   if(canonicalIdentity(original[kind],kind)===row.identity&&byKind[kind]){
    const article=byKind[kind].node.cloneNode(true), badge=article.querySelector(':scope > div:nth-child(2) > .micro');
    if(!badge)continue;
    badge.textContent=receipt(row,lang);
    built={article};
   } else built=newCard(row,lang);
   built.img?.addEventListener('error',()=>{if(mounted.get(kind)?.key===row.key){mounted.delete(kind);repaint();}},{once:true});
   mounted.set(kind,{...built,key:row.key,row});
   keep.add(kind);
  }
  let fellBack=false;
  for(const k of mounted.keys())if(!keep.has(k)){mounted.delete(k);fellBack=true;}
  repaint();
  if(fellBack)void handoff();
 }
 async function tick(){
  if(stopped||document.hidden||pending)return;
  pending=new AbortController();
  const c=pending, timeout=setTimeout(()=>c.abort(),requestDeadlineMs);
  try{
   const res=await fetch(endpoint,{credentials:'omit',cache:'no-store',signal:c.signal});
   if(!res.ok)throw Error('Unavailable');
   const raw=await res.text();if(raw.length>24000)throw Error('Oversize');
   if(!document.hidden)refresh(selectRecent(JSON.parse(raw),original));
  }catch{if(!document.hidden)refresh(null);}
  finally{
   clearTimeout(timeout);pending=null;
   if(!stopped&&!document.hidden){
    if(Date.now()-lastCanonicalAttempt>=canonicalRecheckMs)void handoff();
    timer=setTimeout(tick,25000);
   }
  }
 }
 function visibility(){
  clearTimeout(timer);
  if(document.hidden)pending?.abort();else void tick();
 }
 document.addEventListener('visibilitychange',visibility);
 window.addEventListener('pagehide',e=>{clearTimeout(timer);pending?.abort();if(!e.persisted){stopped=true;canonicalPending?.abort();document.removeEventListener('visibilitychange',visibility);}});
 window.addEventListener('pageshow',e=>{if(e.persisted)visibility();});
 void tick();
}
