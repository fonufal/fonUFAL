const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const opts=(items,selected)=>items.map(([v,l])=>'<option value="'+esc(v)+'" '+(v===selected?'selected':'')+'>'+esc(l)+'</option>').join('');
const local=s=>s?new Date(Date.parse(s)-10800000).toISOString().slice(0,16):'';
const types={seminar:'Seminário',scientific:'Evento científico',deadline:'Prazo',booking:'Reserva',orientation:'Orientação'};
const status={pending:'Aguardando aprovação',approved:'Confirmada',denied:'Recusada'};
const block=(title,html)=>'<details class="management-detail"><summary>'+title+'</summary>'+html+'</details>';
const input=(name,label,type='text',value='',extra='')=>'<label>'+label+'<input name="'+name+'" type="'+type+'" value="'+esc(value)+'" '+extra+'></label>';
const select=(name,label,items,value)=>'<label>'+label+'<select name="'+name+'">'+opts(items,value)+'</select></label>';
const form=(name,fields,label)=>'<form class="agenda-form management-form" data-operation="'+name+'">'+fields+'<button class="primary">'+label+'</button></form>';
export function mountManagement({tab,data,me,api,reload,toast}){
 if(!data.v2)return;
 const main=document.getElementById('main'),resources=data.resources||[],projects=data.projects||[],members=data.members||[];
 const managing=resources.filter(r=>r.manage),manage=data.manage||me.admin;
 const section=document.createElement('section');section.className='editorial-section management-section';
 const projectOptions=[['','Sem projeto'],...projects.map(p=>[p.id,p.project+' · '+p.semester])];
 const resourceOptions=managing.map(r=>[r.id,r.name]);
 const memberOptions=members.map(m=>[m.email,m.name||m.email]);
 let html='';
 if(tab==='meetings'&&manage){
  html='<h2>Gerir reuniões</h2>';
  for(const m of (data.meetings||[]).filter(m=>Date.parse(m.starts_at)>Date.now())){
   if(m.state==='cancelled'){
    html+='<div class="management-row"><span>'+esc(m.day)+' · Cancelada</span><button data-action="restore" data-id="'+esc(m.id)+'">Restaurar</button></div>';continue;
   }
   const start=local(m.starts_at),end=local(m.ends_at);
   html+=block(esc(m.day)+' · Editar',form('meeting-edit',input('id','','hidden',m.id)+input('day','Data','date',m.day,'required')+input('start','Início','time',start.slice(11),'required')+input('end','Fim','time',end.slice(11),'required')+input('capacity','Duração disponível (min)','number',m.capacity,'min="15" max="240" required')+'<label class="check-label"><input name="publish" type="checkbox" '+(m.publish?'checked':'')+'>Divulgar reunião</label>','Salvar reunião')+'<p class="muted">Participação: '+(data.rsvpTotals||[]).filter(x=>x.meeting_id===m.id).map(x=>esc(x.n+' '+(x.response==='attending'?'confirmada(s)':'ausência(s)'))).join(' · ')+'</p>');
  }
 }
 if(tab==='activities'){
  // Resource management is exposed only to the corresponding responsible person.
  if(me.admin||managing.length){
   html+='<h2>Recursos e orientações</h2>';
   if(me.admin)html+=block('Cadastrar recurso',form('resource-create',input('name','Nome','text','','required maxlength="120"')+select('kind','Tipo',[['equipment','Equipamento / espaço'],['orientation','Orientador']])+input('unit','Unidade','text','fonUFAL','required')+select('manager','Responsável',[['','Selecione'],...memberOptions])+input('buffer','Intervalo técnico (min)','number','0','min="0" max="180"')+'<label class="check-label"><input type="checkbox" name="restricted">Exigir qualificação e aprovação</label>','Cadastrar'));
   if(managing.length){
    html+=block('Autorizar integrante',form('qualification',select('resource','Recurso / orientação',resourceOptions)+input('email','E-mail','email','','required')+select('scope','Projeto (equipamentos)',projectOptions)+'<label class="check-label"><input name="remove" type="checkbox">Revogar autorização</label>','Salvar autorização'));
    html+=block('Bloquear horário',form('block',select('resource','Recurso',resourceOptions)+input('start','Início','datetime-local','','required')+input('end','Fim','datetime-local','','required')+input('reason','Motivo','text','','maxlength="300"'),'Bloquear'));
    if(managing.some(r=>r.kind==='orientation'))html+=block('Horários de orientação',form('availability',select('resource','Orientador',managing.filter(r=>r.kind==='orientation').map(r=>[r.id,r.name]))+input('start','Início','datetime-local','','required')+input('end','Fim','datetime-local','','required'),'Disponibilizar'));
    for(const x of (data.activities||[]).filter(x=>x.manage&&x.approval==='pending')){
     html+='<div class="management-row"><span><strong>'+esc(x.title)+'</strong><br>'+esc(local(x.starts_at).replace('T',' '))+' · '+esc(status[x.approval])+'</span><button data-action="approve" data-id="'+esc(x.id)+'">Aprovar</button><button data-action="deny" data-id="'+esc(x.id)+'">Recusar</button></div>';
    }
   }
  }
  const editable=(data.activities||[]).filter(x=>(x.mine||x.manage)&&Date.parse(x.starts_at)>Date.now()&&x.approval!=='denied');
  if(editable.length)html+='<h2>Editar atividades</h2>'+editable.map(x=>block(esc(x.title),form('activity-edit',input('id','','hidden',x.id)+input('kind','','hidden',x.kind)+input('resource','','hidden',x.resource_id||'')+input('title','Título','text',x.title,'required maxlength="180"')+select('scope','Projeto',projectOptions,x.scope_id||'')+input('start','Início','datetime-local',local(x.starts_at),'required')+input('end','Fim','datetime-local',local(x.ends_at),'required')+'<label>Pauta<textarea name="description" maxlength="3000">'+esc(x.description)+'</textarea></label>'+input('material','Material','url',x.material||'')+(['scientific','seminar'].includes(x.kind)?'<label class="check-label"><input type="checkbox" name="public" '+(x.visibility==='public'?'checked':'')+'>Divulgar na agenda pública</label>':'')+'<p class="muted">'+esc(status[x.approval]||'')+'</p>','Salvar alterações'))).join('');
 }
 if(tab==='group-admin'&&me.admin){
  html='<h2>Permissões</h2>'+form('delegate',select('email','Integrante',memberOptions)+select('capability','Responsabilidade',[['meetings','Reuniões'],['project','Projeto'],['resource','Equipamento'],['orientation','Orientação']])+select('object','Área',[['*','Reuniões']])+ '<label class="check-label"><input name="remove" type="checkbox">Revogar permissão</label>','Salvar permissão')+'<div id="delegate-list" aria-live="polite"></div><h2>Bolsas IC</h2><div id="stipend-editor" aria-live="polite"></div>';
 }
 if(!html)return;section.innerHTML=html;main.append(section);
 if(tab==='group-admin'&&me.admin){
  const f=section.querySelector('[data-operation=delegate]'),cap=f.elements.capability,obj=f.elements.object;
  const choices=()=>{obj.innerHTML=opts(cap.value==='meetings'?[['*','Reuniões']]:cap.value==='project'?projects.map(p=>[p.id,p.project+' · '+p.semester]):resources.filter(r=>r.kind===(cap.value==='orientation'?'orientation':'equipment')).map(r=>[r.id,r.name]));};
  cap.onchange=choices;choices();
  api('calendar/stipends').then(d=>{
   if(!section.isConnected)return;const node=section.querySelector('#stipend-editor');
   node.innerHTML=(d.stipends||[]).map(b=>'<p>'+esc(b.name||b.email)+' · '+esc(b.label)+' · '+esc(b.semester)+' · '+esc(b.project)+' <button data-unlink="'+esc(b.id)+'">Desvincular</button></p>').join('')+form('stipend',select('email','Bolsista',[['','Selecione'],...memberOptions])+input('label','Identificação da bolsa','text','','required maxlength="100"')+'<label>Semestre<select name="semester"></select></label><div id="stipend-scopes"></div><label>Planejamento principal<select name="primary"></select></label>','Vincular bolsa');
   const f=node.querySelector('form'),email=f.elements.email,semester=f.elements.semester,primary=f.elements.primary;
   const draw=()=>{const list=(d.profiles||[]).filter(p=>p.email===email.value&&p.semester===semester.value);f.querySelector('#stipend-scopes').innerHTML=list.map(p=>'<label class="check-label"><input type="checkbox" name="scopes" value="'+esc(p.scope_id)+'" '+(p.stipend_id?'':'checked')+'>'+esc(p.project)+'</label>').join('');primary.innerHTML=opts(list.map(p=>[p.scope_id,p.project]));};
   const sem=()=>{semester.innerHTML=opts([...new Set((d.profiles||[]).filter(p=>p.email===email.value).map(p=>p.semester))].map(x=>[x,x]));draw()};email.onchange=sem;semester.onchange=draw;sem();
   f.onsubmit=async e=>{e.preventDefault();const b=new FormData(f);try{await api('calendar/stipends','PUT',{email:b.get('email'),label:b.get('label'),primary:b.get('primary'),scopes:b.getAll('scopes')});delete main.dataset.formDirty;await reload();toast('Bolsa vinculada.')}catch(e){toast(e.message)}};
   node.querySelectorAll('[data-unlink]').forEach(b=>b.onclick=async()=>{if(!confirm('Desvincular os projetos desta bolsa?'))return;try{await api('calendar/stipends','PUT',{id:b.dataset.unlink,remove:true});await reload()}catch(e){toast(e.message)}});
  }).catch(()=>{if(section.isConnected)section.querySelector('#stipend-editor').textContent='Não foi possível consultar as bolsas.'});
  api('calendar/delegates').then(d=>{if(!section.isConnected)return;const list=section.querySelector('#delegate-list');list.innerHTML=(d.grants||[]).map(g=>'<p>'+esc(g.name||g.email)+' · '+esc(({meetings:'Reuniões',project:'Projeto',resource:'Equipamento',orientation:'Orientação'})[g.capability])+' · '+esc(projects.find(p=>p.id===g.object_id)?.project||resources.find(r=>r.id===g.object_id)?.name||'Grupo')+'</p>').join('')||'<p>Nenhuma permissão delegada.</p>';}).catch(()=>{if(section.isConnected)section.querySelector('#delegate-list').textContent='Não foi possível consultar as permissões.'});
 }
 section.querySelectorAll('form').forEach(f=>f.onsubmit=async e=>{
  e.preventDefault();const b=Object.fromEntries(new FormData(f)),op=f.dataset.operation;
  const button=e.submitter;button.disabled=true;
  for(const k of ['publish','restricted','remove','public'])if(f.elements[k])b[k]=f.elements[k].checked;
  if('capacity' in b)b.capacity=Number(b.capacity);if('buffer' in b)b.buffer=Number(b.buffer);
  const [path,method]=({ 'meeting-edit':['agenda/edit','PUT'],'resource-create':['group/resource','POST'],qualification:['group/qualification','PUT'],block:['group/block','POST'],availability:['group/availability','POST'],'activity-edit':['group/activity','PUT'],delegate:['calendar/delegates','PUT']})[op];
  try{await api(path,method,b);delete main.dataset.formDirty;await reload();toast('Salvo.')}catch(e){toast(e.message)}finally{button.disabled=false}
 });
 section.querySelectorAll('[data-action]').forEach(b=>b.onclick=async()=>{if(!confirm('Confirmar esta alteração?'))return;b.disabled=true;try{if(b.dataset.action==='restore')await api('agenda/state','PUT',{id:b.dataset.id,state:'open'});else await api('group/approve','PUT',{id:b.dataset.id,approval:b.dataset.action==='approve'?'approved':'denied'});await reload();toast('Salvo.')}catch(e){toast(e.message)}finally{b.disabled=false}});
}
