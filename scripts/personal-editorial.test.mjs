import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const script=(page)=>readFileSync(new URL('../public/miguel/'+page+'/'+page+'.js',import.meta.url),'utf8');
const json=(path)=>JSON.parse(readFileSync(new URL('../public/miguel/'+path,import.meta.url),'utf8'));

test('reading editorial fields never fall back to a foreign or unlabelled language',()=>{
 const source=script('reading');
 const selector=source.match(/editorial=(.*?)\,local=/)[1];
 for(const lang of ['pt','en']){
  const f=runInNewContext(selector,{loc:lang});
  assert.equal(f({pt:'Só português'}),lang==='pt'?'Só português':'');
  assert.equal(f({en:'English only'}),lang==='en'?'English only':'');
  assert.equal(f('Unlabelled private notes'),'');
 }
 assert.match(source,/b.status==="finished"&&editorial\(b.review\)/);
 assert.match(source,/filter\(n=>editorial\(n.text\)\)/);
});

test('visiting displays only approved ratings, strict review language and existing Maps links',()=>{
 const source=script('visiting');
 const selectors=source.slice(source.indexOf('const visitReview='),source.indexOf('const date='));
 for(const en of [false,true]){
  const {visitReview,confirmedRating,mapUrl}=runInNewContext(selectors+';({visitReview,confirmedRating,mapUrl})',{en,URL});
  assert.equal(visitReview({review:{pt:'Só português'}}),en?'':'Só português');
  assert.equal(visitReview({review:null}),'');
  assert.equal(confirmedRating({suggestedRating:5}),null);
  assert.equal(confirmedRating({rating:4,suggestedRating:5}),4);
  for(const row of json('visiting/reviews.json').filter(r=>r.mapsUrl))assert.ok(mapUrl(row.mapsUrl));
 }
});

test('favorite snapshots are explicitly dated, not current Plex state, and refresh no faster than 15 minutes',()=>{
 for(const route of ['listening','cinema']){
  const source=readFileSync(new URL('../public/miguel/'+route+'/favorites/favorites.js',import.meta.url),'utf8');
  assert.match(source,/lastRefresh<900000/);
  assert.match(source,/lastArt<900000/);
  assert.match(source,/selection published on/i);
  assert.match(source,/Plex state|current update not verified/i);
 }
});
