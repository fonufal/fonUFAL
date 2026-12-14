import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {minimum,occupancy,roomSlots,policy} from './calendar-v2.mjs';
import {validateSlots,canReview} from './worker.mjs';
const thirty=Object.fromEntries(Array.from({length:39},(_,i)=>['0-'+i,'p']));
test('Carga obrigatória somente para iniciação científica',()=>{
 assert.equal(minimum('ic'),40);
 for(const role of ['postgraduate','researcher','collaborator',null])assert.equal(minimum(role),0);
 assert.throws(()=>validateSlots(thirty,true,minimum('ic')),{status:400});
 assert.equal(validateSlots({},true,minimum('postgraduate')),'{}');
 assert.equal(validateSlots({'1-14':'r'},true,minimum('researcher')),'{"1-14":"r"}');
 assert.equal(canReview('submitted','approve','{}',minimum('postgraduate')),true);
});
test('Ocupação nominal deduplicada; horários remotos e flexíveis não são publicados',()=>{
 const a={email:'a@example.org',name:'Pessoa A'},b={email:'b@example.org',name:'Pessoa B'};
 const result=occupancy([{...a,active_slots:'{"0-16":"p","0-17":"p","0-18":"r"}'},{...a,active_slots:'{"0-17":"p","0-18":"f"}'}],[{...b,slots:'{"0-17":"p","1-18":"p"}'}],[],'2030-02-04');
 assert.deepEqual(result[0].people,[{name:'Pessoa A',ranges:[{start:16,end:18}]},{name:'Pessoa B',ranges:[{start:17,end:18}]}]);
 assert.equal(result[0].counts[17],2);assert.equal(result[0].counts[18],0);
 assert.ok(!JSON.stringify(result).includes('@'));
});
test('Exceções substituem a recorrência apenas na data indicada',()=>{
 const p={email:'a@example.org',name:'Pessoa A',active_slots:'{"0-16":"p","1-17":"p"}'};
 const r=occupancy([p],[],[{...p,day:'2030-02-04',slots:'{}'}],'2030-02-04');
 assert.equal(r[0].people.length,0);assert.equal(r[1].people.length,1);
 assert.throws(()=>roomSlots({'0-1':'r'},true),{status:400});
 assert.throws(()=>roomSlots({'48':'p'}),{status:400});
});
test('Migração preserva vínculo sem inferir que é IC; perfis persistidos',async()=>{
 const db=new DatabaseSync(':memory:');
 for(const n of ['0001_initial.sql','0004_agenda.sql','0005_group.sql','0006_profiles_room.sql'])db.exec(readFileSync(new URL('./migrations/'+n,import.meta.url),'utf8'));
 db.exec("INSERT INTO accounts(email,name) VALUES ('a@example.org','Pessoa A');INSERT INTO scopes(id,project,semester) VALUES ('s','Projeto','2030.1');INSERT INTO memberships(scope_id,email) VALUES ('s','a@example.org');");
 const wrap={prepare:q=>({bind:(...a)=>({first:async()=>db.prepare(q).get(...a)||null})})};
 assert.deepEqual(await policy(wrap,'s','a@example.org'),{role:null,min_slots:0});
 db.exec("INSERT INTO calendar_profiles(scope_id,email,role) VALUES ('s','a@example.org','ic')");
 assert.deepEqual(await policy(wrap,'s','a@example.org'),{role:'ic',min_slots:40});
 db.exec("INSERT INTO room_attendance(id,email,day,start_min,end_min) VALUES ('r','a@example.org','2030-02-04',480,540)");
 assert.throws(()=>db.exec("INSERT INTO room_attendance(id,email,day,start_min,end_min) VALUES ('r2','a@example.org','2030-02-04',500,560)"),/room_attendance_overlap/);
});
