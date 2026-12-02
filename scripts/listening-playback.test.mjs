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

test('pause and expiration do not turn into a current play',()=>{
 const now=Date.parse('2026-12-02T12:00:00Z');
 const last={track:'History',playedAt:'2026-12-01T22:00:00Z'};
 const data={checkedAt:'2026-12-02T11:59:58Z',now:[{track:'Paused example',state:'paused',expiresAt:'2026-12-02T12:00:04Z'}],history:[last]};
 assert.equal(playbackState(data,now).state,'paused');
 assert.equal(playbackState(data,now+5000).state,'idle');
 assert.equal(playbackState(data,now+5000).item,last);
});

const utility=readFileSync(new URL('../public/miguel/media-progress.js',import.meta.url),'utf8');
test('shared progress reports separately, estimates playing only and freezes on pause',()=>{
 const ctx={window:{}};runInNewContext(utility,ctx);
 const p=ctx.window.MediaProgress,stamp='2026-12-02T12:00:00Z',then=Date.parse(stamp)+4000;
 const current={durationMs:7000000,positionMs:3000000,estimated:true,expiresAt:'2026-12-02T13:00:00Z'};
 assert.equal(p.reading(current,stamp,then).position,3004000);
 assert.equal(p.reading({...current,state:'paused'},stamp,then).position,3000000);
 assert.equal(p.reading({...current,positionMs:null},stamp,then).position,null);
 assert.equal(p.reading({positionMs:3000},stamp,then).duration,null);
 assert.equal(p.clock(3700000),'1:01:40');
});
