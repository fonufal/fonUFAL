import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const source=readFileSync(new URL('../public/miguel/listening/listening.js',import.meta.url),'utf8');
const history=source.slice(source.indexOf('function historyDate('),source.indexOf('function albumKey('));
const feature=source.slice(source.indexOf('function playbackState('),source.indexOf('function renderFeature('));
const {playbackState,featureDate}=runInNewContext(history+feature+';({playbackState,featureDate})');

test('the feature uses the same Maceió date and time as history',()=>{
 assert.equal(featureDate('2026-12-02T01:04:00Z'),'01/12/26, 22:04 (UTC−3)');
 assert.equal(featureDate('invalid'),'');
});

test('a stale, unavailable or implausibly future feed is not live',()=>{
 const now=Date.parse('2026-12-02T12:00:00Z');
 const last={track:'Example',playedAt:'2026-12-01T22:00:00Z'};
 const data={now:[{track:'Live example'}],history:[last]};
 for(const checkedAt of ['2026-12-02T11:58:00Z','2026-12-02T12:10:00Z']){
   const r=playbackState({...data,checkedAt},now);
   assert.equal(r.state,'unknown');
   assert.equal(r.item,last);
 }
 assert.equal(playbackState({...data,checkedAt:'2026-12-02T12:00:03Z'},now).state,'playing');
 assert.equal(playbackState({...data,checkedAt:'2026-12-02T12:00:03Z'},now,true).state,'unknown');
});
