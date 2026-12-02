/* One display contract for Vendo and Ouvindo. No network or playback writes. */
(()=>{
 "use strict";
 const valid=v=>Number.isFinite(v)&&v>=0&&v<=21600000;
 const clock=ms=>{
  const total=Math.floor(ms/1000),hours=Math.floor(total/3600),minutes=Math.floor(total/60)%60,seconds=String(total%60).padStart(2,"0");
  return hours?hours+":"+String(minutes).padStart(2,"0")+":"+seconds:minutes+":"+seconds;
 };
 function reading(item,checkedAt,now=Date.now()){
  const duration=valid(item?.durationMs)&&item.durationMs>0?item.durationMs:null;
  let position=valid(item?.positionMs)?item.positionMs:null;
  const paused=item?.state==="paused",estimated=position!==null&&!paused&&item?.estimated===true;
  const check=Date.parse(checkedAt),expires=Date.parse(item?.expiresAt);
  if(estimated&&Number.isFinite(check)&&Number.isFinite(expires)){
   position+=Math.max(0,Math.min(now,expires)-check);
  }
  if(position!==null&&duration!==null)position=Math.min(duration,position);
  return {duration,position,estimated};
 }
 function mount(parent,item,checkedAt,english){
  const tr=(pt,en)=>english?en:pt,label=document.createElement("small");
  const row=document.createElement("div");row.className="media-progress";
  const bar=document.createElement("progress");
  const format=(sample)=>{
   const a=sample.position===null?null:(sample.estimated?tr("Posição estimada","Estimated position"):tr("Posição","Position"))+" "+clock(sample.position);
   const b=sample.duration===null?null:tr("Duração","Duration")+" "+clock(sample.duration);
   label.textContent=[a,b].filter(Boolean).join(" · ");
   if(sample.duration!==null&&sample.position!==null){bar.max=sample.duration;bar.value=sample.position}
  };
  const initial=reading(item,checkedAt);
  if(initial.duration===null&&initial.position===null)return;
  row.append(label);
  if(initial.duration!==null&&initial.position!==null){
   bar.setAttribute("aria-label",initial.estimated?tr("Progresso estimado","Estimated progress"):tr("Progresso reportado","Reported progress"));
   row.append(bar);
  }
  parent.append(row);format(initial);
  if(initial.estimated&&Number.isFinite(Date.parse(item.expiresAt))){
   const timer=setInterval(()=>{
    if(!row.isConnected||Date.now()>=Date.parse(item.expiresAt)){clearInterval(timer);return}
    if(!document.hidden)format(reading(item,checkedAt));
   },1000);
  }
 }
 window.MediaProgress=Object.freeze({mount,reading,clock});
})();
