import {test} from 'node:test';
import assert from 'node:assert/strict';
import {selectRecent,mountRecentlyWatched} from '../public/miguel/cinema/recent-edge.mjs';
const now=Date.parse('2026-06-18T12:00:00.000Z');
const ISO=n=>new Date(n).toISOString();
const movie={kind:'movie',receivedDate:'2026-06-18',occurrence:'491a2d54-d4e0-4c2f-8380-367adf0dc18f',titles:{pt:'Título PT',en:'English title'},episodeTitles:null,year:2024,season:null,number:null,directors:['Realizador'],showCreators:[],poster:'https://image.tmdb.org/t/p/w342/fixture.jpg',links:{tmdb:'https://www.themoviedb.org/movie/123',imdb:'https://www.imdb.com/title/tt100'},episodeLinks:null};
const ep={...movie,kind:'episode',occurrence:'886dc86b-9c44-479d-8a4c-44ef4d98fa43',season:1,number:3,links:{tmdb:'https://www.themoviedb.org/tv/234'},episodeLinks:{tmdb:'https://www.themoviedb.org/tv/234/season/1/episode/3'},episodeTitles:{pt:'Episódio',en:'Episode'},showCreators:['Criação']};
const packet=(...recent)=>({version:1,checkedAt:ISO(now),recent});
test('localization and distinct movie/episode are preserved without inventing scores',()=>{const m=selectRecent(packet(movie,ep),{},now);assert.equal(m.get('movie').titles.pt,'Título PT');assert.equal(m.get('episode').episodeTitles.en,'Episode');assert.equal(m.get('movie').rating,undefined);});
test('a same-day canonical occurrence retains its own metadata/editorial',()=>{const m=selectRecent(packet(movie),{movie:{date:'2026-06-18',links:movie.links,rating:9}},now);assert.equal(m.size,0);});
test('same work rewatch after a prior day receives a stable distinct occurrence key',()=>{const row=selectRecent(packet(movie),{movie:{date:'2026-06-17',links:movie.links}},now).get('movie');const later=selectRecent(packet({...movie,occurrence:'9372d84a-7dca-4467-a750-4f600b925ee2'}),{},now).get('movie');assert.equal(row.identity,later.identity);assert.notEqual(row.key,later.key);});
test('a canonical item after the candidate remains authoritative',()=>{assert.equal(selectRecent(packet(movie),{movie:{date:'2026-06-19',links:{tmdb:'https://www.themoviedb.org/movie/515'}}},now).size,0);});
test('a different legitimate title the same day can replace just its recent slot',()=>{assert.equal(selectRecent(packet(movie),{movie:{date:'2026-06-18',links:{tmdb:'https://www.themoviedb.org/movie/515'}}},now).get('movie').identity,'movie:123');});
test('expired, invalid and partial payload never displaces public fallback',()=>{assert.equal(selectRecent({...packet(movie),checkedAt:ISO(now-121000)},{},now),null);for(const invalid of [{...movie,poster:'https://invalid.example/cover.jpg'},{...movie,titles:{pt:'sem versão EN'}},{...movie,receivedDate:'2026-06-16'},{...movie,receivedDate:'2026-02-30'},{...movie,occurrence:'timestamp-in-disguise'},{...ep,episodeLinks:{tmdb:'https://www.themoviedb.org/tv/999/season/1/episode/3'}}])assert.equal(selectRecent(packet(invalid),{},now).size,0);});
test('matching series and episode identity preserve a published episode',()=>{assert.equal(selectRecent(packet(ep),{episode:{date:'2026-06-18',links:ep.links,season:1,number:3}},now).size,0);});
test('verified episodes permit missing optional credits, but films still require a director',()=>{
 const eligible={...ep,directors:[],showCreators:[]};
 const selected=selectRecent(packet(eligible),{},now).get('episode');
 assert.deepEqual(selected.directors,[]);
 assert.deepEqual(selected.showCreators,[]);
 assert.equal(selectRecent(packet({...movie,directors:[]}),{},now).size,0);
 assert.equal(selectRecent(packet({...eligible,episodeLinks:{tmdb:'https://www.themoviedb.org/tv/234/season/99/episode/3'}}),{},now).size,0);
});
test('backend contract permits just one slot per kind and rejects duplicate film rows',()=>{const n={...movie,links:{tmdb:'https://www.themoviedb.org/movie/777'}};assert.equal(selectRecent(packet(movie,n),{},now),null);assert.equal(selectRecent(packet(movie,n,ep),{},now),null);});

test('mount replaces only recent card nodes and returns to existing content when feed is lost',async()=>{
 class Target {
  constructor(tag){this.tagName=tag;this.children=[];this.listeners={};}
  append(...items){this.children.push(...items);}
  replaceChildren(...items){this.children=[...items];}
  querySelectorAll(){return this.children;}
  addEventListener(n,f){this.listeners[n]=f;}
  removeEventListener(n){delete this.listeners[n];}
 }
 const oldDocument=globalThis.document,oldWindow=globalThis.window,oldFetch=globalThis.fetch,oldNow=Date.now;
 try{
  const root=new Target('div'), existing=new Target('article'), untouched=new Target('section');
  existing.textContent='Original com avaliação'; untouched.textContent='Galeria permanece';root.append(existing);
  const doc=new Target('document');doc.hidden=false;doc.createElement=tag=>new Target(tag);
  const win=new Target('window');globalThis.document=doc;globalThis.window=win;Date.now=()=>now;
  let calls=0;globalThis.fetch=async()=>{calls++;return calls===1?{ok:true,text:async()=>JSON.stringify(packet(movie))}:{ok:false};};
  mountRecentlyWatched(root,[{kind:'Último filme',date:'2026-06-17',links:{tmdb:'https://www.themoviedb.org/movie/456'}}],'pt');
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(root.children.length,1);assert.notEqual(root.children[0],existing);
  assert.equal(root.children[0].children[1].children[1].textContent,'Título PT');
  assert.match(root.children[0].children[1].children[0].textContent,/Conclusão recebida/);
  assert.equal(untouched.textContent,'Galeria permanece');
  doc.hidden=true;doc.listeners.visibilitychange();await new Promise(resolve=>setImmediate(resolve));assert.equal(calls,1);
  doc.hidden=false;doc.listeners.visibilitychange();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(calls,2);assert.equal(root.children[0],existing);
  win.listeners.pagehide({persisted:false});
 }finally{
  globalThis.document=oldDocument;globalThis.window=oldWindow;globalThis.fetch=oldFetch;Date.now=oldNow;
 }
});

test('long-open visible tab refreshes canonical when no edge card ever mounted',async()=>{
 class Target {
  constructor(tag){this.tagName=tag;this.children=[];this.listeners={};}
  append(...items){this.children.push(...items);}
  replaceChildren(...items){this.children=[...items];}
  querySelectorAll(){return this.children;}
  addEventListener(n,f){this.listeners[n]=f;}
  removeEventListener(n){delete this.listeners[n];}
 }
 const oldDocument=globalThis.document,oldWindow=globalThis.window,oldFetch=globalThis.fetch,oldNow=Date.now;
 const drain=()=>new Promise(resolve=>setImmediate(resolve));
 try{
  const root=new Target('DIV'),initial=new Target('ARTICLE'),doc=new Target('DOCUMENT'),win=new Target('WINDOW');
  initial.textContent='Original';root.append(initial);
  doc.hidden=false;doc.baseURI='https://fonufal.github.io/fonUFAL/miguel/cinema/';
  win.location={origin:new URL(doc.baseURI).origin};
  win.WatchingCanonicalRecent={render:rows=>rows.map(row=>Object.assign(new Target('ARTICLE'),{textContent:row.title}))};
  globalThis.document=doc;globalThis.window=win;
  let wall=now;Date.now=()=>wall;
  const next={kind:'Último filme',date:'2026-06-18',title:'Publicação nova',links:movie.links};
  let edgeCalls=0,canonicalCalls=0;
  globalThis.fetch=async (url,init)=>{
   if(url.startsWith(win.location.origin)){
    canonicalCalls++;
    assert.equal(url,doc.baseURI+'recent-canonical-v1.json');
    assert.equal(init.cache,'no-cache');
    return {ok:true,headers:new Headers({'content-type':'application/json'}),text:async()=>JSON.stringify({version:1,recent:[next]})};
   }
   edgeCalls++;return {ok:true,text:async()=>JSON.stringify({version:1,checkedAt:ISO(wall),recent:[]})};
  };
  mountRecentlyWatched(root,[{...next,date:'2026-06-17',title:'Original'}],'en');
  await drain();
  assert.deepEqual([edgeCalls,canonicalCalls],[1,0]);
  assert.equal(root.children[0],initial);
  doc.hidden=true;doc.listeners.visibilitychange();
  wall+=125000;await drain();
  assert.deepEqual([edgeCalls,canonicalCalls],[1,0]);
  doc.hidden=false;doc.listeners.visibilitychange();await drain();
  assert.deepEqual([edgeCalls,canonicalCalls],[2,1]);
  assert.equal(root.children.length,1);
  assert.equal(root.children[0].textContent,'Publicação nova');
  doc.hidden=true;doc.listeners.visibilitychange();
  wall+=25000;
  doc.hidden=false;doc.listeners.visibilitychange();await drain();
  assert.deepEqual([edgeCalls,canonicalCalls],[3,1]);
  win.listeners.pagehide({persisted:false});
 }finally{
  if(globalThis.window!==oldWindow)globalThis.window.listeners.pagehide?.({persisted:false});
  globalThis.document=oldDocument;globalThis.window=oldWindow;globalThis.fetch=oldFetch;Date.now=oldNow;
 }
});
