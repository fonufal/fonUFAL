// Audit all public album and book cover references, and cinema gallery consistency.
// Read-only; no tokens, private history, or database writes.
import {readFile,access} from "node:fs/promises";
import {createHash} from "node:crypto";
import {resolve} from "node:path";
import "../public/miguel/listening/album-identity.js";
const root=resolve("public/miguel"),site="https://fonufal.github.io/fonUFAL/miguel/";
const get=async p=>JSON.parse(await readFile(resolve(root,p),"utf8"));
const fetchOk=async u=>{const r=await fetch(u,{signal:AbortSignal.timeout(20000),headers:{Accept:"application/json,image/*;q=0.9,*/*;q=0.1"}});if(!r.ok)throw Error("HTTP "+r.status);return r};
const image=async (u,hash)=>{let last;for(let i=0;i<2;i++){try{const r=await fetchOk(u);if(!r.headers.get("content-type")?.startsWith("image/"))throw Error("not image");const bytes=Buffer.from(await r.arrayBuffer());if(bytes.length<100)throw Error("short image");if(hash&&createHash("sha256").update(bytes).digest("hex")!==hash)throw Error("hash mismatch");return null}catch(e){last=e.message}}return last};
async function pool(items,fn){let i=0;await Promise.all(Array.from({length:8},async()=>{while(i<items.length){const v=items[i++];await fn(v)}}))}
const full=process.env.FULL_ARTWORK_AUDIT==="1";
const report={checkedAt:new Date().toISOString(),mode:full?"full":"references-only"};
let failures=0;
try{
 const config=await get("listening/config.json"),base=config.endpoint,feed=await (await fetchOk(new URL("api/albums",base))).json(),fav=await (await fetchOk(new URL("api/favorite-covers",base))).json();
 if(!Array.isArray(feed.albums)||!Array.isArray(fav.albums))throw Error("Invalid album feeds");
 const merged=globalThis.ListeningAlbums.merge(feed.albums),valid=x=>/^\/cover\/[a-f0-9]{64}$/.test(x.cover||"");
 const paths=[...new Set([...feed.albums,...fav.albums].filter(valid).map(x=>x.cover))],broken=[];
 if(full)await pool(paths,async p=>{const error=await image(new URL(p,base),p.split("/").at(-1));if(error)broken.push({path:p,error})});
 const brokenSet=new Set(broken.map(x=>x.path));
 report.albums={rawRecords:feed.albums.length,canonicalAlbums:merged.length,withReference:merged.filter(valid).length,missing:merged.filter(x=>!valid(x)).length,withVerifiedImage:full?merged.filter(x=>valid(x)&&!brokenSet.has(x.cover)).length:null,uniqueImages:paths.length,broken,favoriteRecords:fav.albums.length,favoritesMissing:fav.albums.filter(x=>!valid(x)).length};
 failures+=broken.length;
}catch(e){report.albums={error:e.message};failures++}
try{
 const books=await get("reading/books.json"),details=[];
 for(const b of books){const c=b.cover||{},u=c.local?new URL("reading/"+c.local,site):null;const remote=c.src?await image(c.src):"missing source";const local=u?await image(u):"missing local reference";details.push({id:b.id,isbn:c.isbn||null,local,remote});}
 report.books={total:books.length,verified:details.filter(d=>!d.local||!d.remote).length,details};failures+=details.filter(d=>d.local&&d.remote).length;
}catch(e){report.books={error:e.message};failures++}
try{
 const html=await readFile(resolve(root,"cinema/index.html"),"utf8");
 const line=html.match(/^const galleryData=(.*);$/m);if(!line)throw Error("Gallery data missing");
 const rows=JSON.parse(line[1]),art=await get("cinema/favorites/artwork.json"),paths=new Set(),invalid=[],conflicts=[];
 const valid=p=>/^posters\/poster-(?:movie|show|episode)-\d+(?:-\d+)?\.webp$/.test(p)||/^https:\/\/image\.tmdb\.org\/t\/p\/w342\/[A-Za-z0-9_-]+\.(?:jpg|jpeg|png|webp)$/.test(p);
 const byId=new Map();
 for(const x of rows){for(const p of [x.poster,...(x.posterAlternatives||[])].filter(Boolean)){if(!valid(p))invalid.push(p);else paths.add(p)}
 for(const e of x.episodeCredits||[])if(e.poster&&x.poster&&e.poster!==x.poster)conflicts.push(e.title);
 for(const id of [x.links?.imdb,x.links?.tmdb].filter(Boolean)){const k=x.kind+":"+id,old=byId.get(k);if(old&&old!==x.poster&&x.poster)conflicts.push(x.title);if(x.poster)byId.set(k,x.poster)}}
 const localMissing=[];for(const p of paths)if(p.startsWith("posters/"))try{await access(resolve(root,"cinema",p))}catch{localMissing.push(p)}
 const targets=rows.filter(x=>/jungfrukällan|djävulens öga|virgin spring|devil.s eye|fonte da donzela|olho do diabo/i.test([x.title,x.original].join(" ")));
 const remoteBroken=[];let remoteChecked=0;
 if(full){const deadline=Date.now()+8*60*1000;await pool([...paths].filter(p=>p.startsWith("https://image.tmdb.org/")),async p=>{if(Date.now()>deadline)return;let error=null;try{const r=await fetch(p,{method:"HEAD",signal:AbortSignal.timeout(8000)});if(!r.ok||!r.headers.get("content-type")?.startsWith("image/"))error="HTTP "+r.status}catch(e){error=e.message}remoteChecked++;if(error)remoteBroken.push({url:p,error})})}
 const bergman=[];for(const x of targets){let error="no image";for(const p of [x.poster,...(x.posterAlternatives||[])].filter(valid)){error=await image(new URL(p,site+"cinema/"));if(!error)break}bergman.push({title:x.title,year:x.year,poster:x.poster,error})}
 report.cinema={total:rows.length,withReference:rows.filter(x=>x.poster).length,missing:rows.filter(x=>!x.poster).length,uniqueImageReferences:paths.size,remoteChecked,remoteTotal:[...paths].filter(p=>p.startsWith("https://")).length,remoteBroken,invalid,localMissing,conflicts,favoritesWithReference:art.items?.length??null,bergman};
 failures+=invalid.length+localMissing.length+conflicts.length+bergman.filter(x=>x.error).length+(targets.length<2?1:0)+remoteBroken.length+(full&&remoteChecked!==report.cinema.remoteTotal?1:0);
}catch(e){report.cinema={error:e.message};failures++}
try{
 const pages=["cinema/","cinema/?view=gallery","cinema/?view=directors","cinema/?lang=en&view=gallery","cinema/?lang=en&view=directors","cinema/favorites/","cinema/favorites/?lang=en","listening/","listening/albums/","listening/artists/","listening/reviews/","listening/favorites/","reading/","reading/en/"];
 const extra=["cinema/stats.html","cinema/credits.html","listening/stats/","visiting/","visiting/en/"];
 const results=[];await pool([...pages,...pages.filter(p=>p.startsWith("listening/")).map(p=>p+"?lang=en"),...extra],async p=>{try{const h=await (await fetchOk(new URL(p,site))).text();const expected=!extra.includes(p);results.push({page:p,ok:!expected||h.includes("media-artwork.js"),sharedRenderer:expected?h.includes("media-artwork.js"):null})}catch(e){results.push({page:p,ok:false,error:e.message})}});
 report.publishedPages=results.sort((a,b)=>a.page.localeCompare(b.page));failures+=results.filter(x=>!x.ok).length;
}catch(e){report.publishedPages={error:e.message};failures++}
console.log("ARTWORK_AUDIT "+JSON.stringify(report));if(failures)process.exitCode=1;
