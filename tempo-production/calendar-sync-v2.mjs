const rows=async q=>(await q.all()).results;
const safe=x=>String(x??'').replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
const iso=x=>{const t=Date.parse(x);return Number.isFinite(t)?new Date(t).toISOString():null};
const urlSafe=x=>{try{const u=new URL(x);return u.protocol==='https:'&&u.hostname==='calendar.google.com'?u.href:''}catch{return ''}};
export function importable(e){
 if(!e||e.status==='cancelled'||['private','confidential'].includes(e.visibility)||!String(e.summary||'').startsWith('fonUFAL:')||e.extendedProperties?.private?.tempoMeeting||e.extendedProperties?.private?.tempoActivity)return null;
 const start=iso(e.start?.dateTime),end=iso(e.end?.dateTime);
 if(!e.id||!start||!end||start>=end)return null;
 return {id:String(e.id).slice(0,1024),title:String(e.summary).slice(0,300),description:String(e.description||'').slice(0,4000),start,end,url:urlSafe(e.htmlLink)};
}
export function sameEvent(a,b){
 return String(a.summary||'')===String(b.summary||'')&&String(a.description||'')===String(b.description||'')&&String(a.location||'')===String(b.location||'')&&String(a.visibility||'default')===String(b.visibility||'default')&&iso(a.start?.dateTime)===iso(b.start?.dateTime)&&iso(a.end?.dateTime)===iso(b.end?.dateTime);
}
export async function reconcileCalendar(env,request,base){
 const db=env.DB,now=Date.now(),from=new Date(now-86400000).toISOString(),to=new Date(now+180*86400000).toISOString(),external=[],owned=new Map();
 await db.prepare("UPDATE calendar_sync_health SET last_attempt=CURRENT_TIMESTAMP,error='' WHERE id=1").run();
 try{
  let pageToken='',pages=0;
  do{
   const q=new URLSearchParams({timeMin:from,timeMax:to,singleEvents:'true',showDeleted:'false',maxResults:'250'});if(pageToken)q.set('pageToken',pageToken);
   const r=await request(base+'?'+q);if(!r.ok)throw Error('calendar_read');
   const data=await r.json();for(const e of data.items||[]){const x=importable(e);if(x)external.push(x);const p=e.extendedProperties?.private;if(p?.tempoMeeting||p?.tempoActivity)owned.set(e.id,e);}
   pageToken=data.nextPageToken||'';if(++pages>=20&&pageToken)throw Error('calendar_limit');
  }while(pageToken);
  // A failed/partial enumeration must not clear the imported cache.
  const known=await rows(db.prepare("SELECT google_id FROM calendar_external_events"));
  const ids=new Set(external.map(e=>e.id));
  const ops=external.map(e=>db.prepare("INSERT INTO calendar_external_events(google_id,title,description,starts_at,ends_at,url) VALUES(?,?,?,?,?,?) ON CONFLICT(google_id) DO UPDATE SET title=excluded.title,description=excluded.description,starts_at=excluded.starts_at,ends_at=excluded.ends_at,url=excluded.url,updated_at=CURRENT_TIMESTAMP").bind(e.id,e.title,e.description,e.start,e.end,e.url));
  // Refresh first, then remove obsolete entries only after complete enumeration.
  for(let i=0;i<ops.length;i+=50)await db.batch(ops.slice(i,i+50));
  const removals=known.filter(e=>!ids.has(e.google_id)).map(e=>db.prepare("DELETE FROM calendar_external_events WHERE google_id=?").bind(e.google_id));
  for(let i=0;i<removals.length;i+=50)await db.batch(removals.slice(i,i+50));
  for(const [table,rev] of [['agenda_meetings','revision'],['agenda_activities','sync_revision']]){
   const local=await rows(db.prepare("SELECT id,google_id,remote_etag FROM "+table+" WHERE google_id IS NOT NULL AND remote_etag IS NOT NULL AND starts_at>=? AND starts_at<? AND sync_state='synced' AND "+rev+"=synced_revision AND "+(table==='agenda_meetings'?"state<>'cancelled'":"status='active' AND visibility='public'")).bind(from,to));
   for(const x of local){const remote=owned.get(x.google_id);if(!remote||remote.etag!==x.remote_etag)await db.prepare("UPDATE "+table+" SET sync_state='conflict',last_sync_error='calendar_remote_change' WHERE id=? AND remote_etag=? AND sync_state='synced'").bind(x.id,x.remote_etag).run();}
  }
  await db.prepare("UPDATE calendar_sync_health SET last_success=CURRENT_TIMESTAMP,error='' WHERE id=1").run();
 }catch(e){await db.prepare("UPDATE calendar_sync_health SET error=? WHERE id=1").bind(e.message==='calendar_limit'?'calendar_limit':'calendar_read').run();}
}
export function activityEvent(a){
 return {summary:'fonUFAL: '+a.title,description:safe(a.description||'')+(a.material?'\n'+safe(a.material):''),start:{dateTime:a.starts_at,timeZone:'America/Maceio'},end:{dateTime:a.ends_at,timeZone:'America/Maceio'},visibility:'public',attendees:[{email:'fonufal@googlegroups.com'}],guestsCanModify:false,guestsCanInviteOthers:false,guestsCanSeeOtherGuests:false,extendedProperties:{private:{tempoActivity:a.id,tempoRevision:String(a.sync_revision)}}};
}
export async function syncActivities(env,request,base,transform=x=>x){
 const db=env.DB,due=await rows(db.prepare("SELECT id FROM agenda_activities WHERE sync_revision>synced_revision AND sync_state<>'conflict' AND sync_lease<? AND (visibility='public' OR google_id IS NOT NULL) ORDER BY starts_at LIMIT 5").bind(Date.now()));
 for(const {id} of due){
  const lease=crypto.randomUUID(),a=await db.prepare("UPDATE agenda_activities SET sync_token=?,sync_lease=? WHERE id=? AND sync_lease<? AND sync_revision>synced_revision AND sync_state<>'conflict' RETURNING *").bind(lease,Date.now()+180000,id,Date.now()).first();if(!a)continue;
  const gid=a.google_id||'tempoa'+id.replace(/-/g,'').toLowerCase(),url=base+'/'+encodeURIComponent(gid);
  let state='pending',error='',etag=a.remote_etag,synced=false,remoteId=a.google_id;
  try{
   const get=await request(url);if(![200,404,410].includes(get.status))throw Error('calendar_read');
   const old=get.status===200?await get.json():null;
   if(old&&old.extendedProperties?.private?.tempoActivity!==id){state='conflict';error='calendar_owner';continue;}
   const publish=a.status==='active'&&a.approval==='approved'&&a.visibility==='public'&&a.consent_at&&['seminar','scientific'].includes(a.kind);
   if(!publish){
    if(old&&old.status!=='cancelled'){const r=await request(url+'?sendUpdates=all','DELETE',undefined,old.etag);if(![204,404,410].includes(r.status))throw Error('calendar_delete');}
    synced=true;etag=null;remoteId=null;continue;
   }
   const payload=transform(activityEvent(a));
   if(old){
    if(old.status==='cancelled'||(a.remote_etag&&old.etag!==a.remote_etag&&!sameEvent(old,payload))){state='conflict';error='calendar_remote_change';continue;}
    if((old.attendees||[]).some(x=>x.email==='fonufal@googlegroups.com'))delete payload.attendees;
    const same=sameEvent(old,payload);
    if(same&&old.extendedProperties?.private?.tempoRevision===String(a.sync_revision)){synced=true;etag=old.etag;remoteId=gid;continue;}
    const r=await request(url+'?sendUpdates='+(same?'none':'all'),'PATCH',payload,old.etag);if(!r.ok)throw Error('calendar_patch');etag=(await r.json()).etag||null;
   }else{
    if(a.google_id){state='conflict';error='calendar_remote_change';continue;}
    const q=new URLSearchParams({timeMin:a.starts_at,timeMax:a.ends_at,singleEvents:'true',showDeleted:'false',maxResults:'250'}),r=await request(base+'?'+q);if(!r.ok)throw Error('calendar_overlap');const existing=await r.json();
    if(existing.nextPageToken||(existing.items||[]).some(x=>x.status!=='cancelled'&&x.transparency!=='transparent')){state='conflict';error='calendar_overlap';continue;}
    const create=await request(base+'?sendUpdates=all','POST',{...payload,id:gid});if(!create.ok)throw Error('calendar_create');etag=(await create.json()).etag||null;
   }
   synced=true;remoteId=gid;
  }catch(e){error=['calendar_read','calendar_delete','calendar_patch','calendar_overlap','calendar_create'].includes(e.message)?e.message:'calendar_error';}
  finally{await db.prepare("UPDATE agenda_activities SET synced_revision=CASE WHEN ?=1 THEN MAX(synced_revision,?) ELSE synced_revision END,sync_state=CASE WHEN sync_revision<>? THEN 'pending' ELSE ? END,google_id=?,remote_etag=?,last_sync_at=CURRENT_TIMESTAMP,last_sync_error=?,sync_lease=0,sync_token='' WHERE id=? AND sync_token=?").bind(+synced,a.sync_revision,a.sync_revision,synced?'synced':state,remoteId,etag,error,id,lease).run();}
 }
}
