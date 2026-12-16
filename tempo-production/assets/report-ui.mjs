const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const opts=(a,v)=>a.map(([k,l])=>'<option value="'+esc(k)+'" '+(k===v?'selected':'')+'>'+esc(l)+'</option>').join('');
const states={scheduled:'Agendada',completed:'Realizada',cancelled:'Cancelada',postponed:'Adiada',approved:'Homologado',submitted:'Em análise',draft:'Rascunho',revision:'Em revisão',active:'Ativa',pending:'Pendente',denied:'Recusada'};
const planningStatus=x=>x.status==='approved'?(x.version_source==='self_confirmed'?'Confirmado pelo integrante':x.version_source==='coordination_approved'?'Homologado pela coordenação':'Vigente · registro anterior'):states[x.status]||x.status;
const types={seminar:'Seminário',scientific:'Evento científico',deadline:'Prazo',booking:'Reserva',orientation:'Orientação'};
const hours=n=>Number(n||0).toLocaleString('pt-BR',{maximumFractionDigits:2})+' h';
const date=s=>new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Maceio',day:'2-digit',month:'2-digit',year:'numeric'}).format(new Date(s.length===10?s+'T12:00:00Z':s));
export function showReport({api,toast,me,scopes}){
 const main=document.getElementById('main'),now=new Date(Date.now()-10800000),semester=now.getUTCFullYear()+'.'+(now.getUTCMonth()<6?1:2);
 const semesters=[...new Set([semester,...scopes.map(s=>s.semester),...Array.from({length:8},(_,i)=>(now.getUTCFullYear()-Math.floor(i/2))+'.'+(i%2?1:2))])].sort().reverse();
 main.innerHTML='<h1>Relatório semestral</h1><form id="report-filter" class="agenda-form"><label>Semestre<select name="semester">'+opts(semesters.map(s=>[s,s]),semester)+'</select></label><label>Projeto<select name="scope"></select></label><button class="primary">Consultar</button></form><div id="report-results" aria-live="polite"></div>';
 const form=document.getElementById('report-filter'),out=document.getElementById('report-results');
 const choices=()=>{form.elements.scope.innerHTML=opts([['',me.admin?'Grupo':'Minhas atividades'],...scopes.filter(s=>s.semester===form.elements.semester.value).map(s=>[s.id,s.project])],'')};
 form.elements.semester.onchange=choices;choices();
 let request=0;
 form.onsubmit=async e=>{
  e.preventDefault();const stamp=++request;out.textContent='Consultando…';try{
   const d=await api('calendar/report?'+new URLSearchParams(new FormData(form)));if(!out.isConnected||stamp!==request)return;
   const sections=[
    ...(!d.project?[['Apresentações',['Data','Integrante','Título','Tipo','Situação','Minutos'],d.talks.map(x=>[date(x.day),x.presenter,x.title,x.kind,states[x.outcome]||x.outcome,x.duration])]]:[]),
    ['Atividades',['Data','Título','Tipo','Projeto','Situação'],d.activities.map(x=>[date(x.starts_at),x.title,types[x.kind]||x.kind,x.project||'—',states[x.status==='cancelled'?'cancelled':x.approval]||x.approval])],
    ['Planejamento',['Integrante','Projeto','Bolsa','Horas vigentes','Situação'],d.planning.map(x=>[x.name,x.project,x.stipend||'—',x.shared?'Compartilhado':hours(x.hours),planningStatus(x)])],
    ...(!d.project?[['Frequência',['Integrante','Horas','Registros'],d.attendance.map(x=>[x.name,hours(x.minutes/60),x.records])]]:[])
   ];
   out.innerHTML='<h2>'+esc(d.semester)+(d.project?' · '+esc(d.project):'')+'</h2><p class="muted">'+(d.group?'Registros da área autorizada.':'Meus registros.')+' Horários planejados e frequência declarada não equivalem a carga de trabalho comprovada.</p><div class="report-metrics">'+(!d.project?'<div><strong>'+d.counts.presentations+'</strong><span>Apresentações realizadas</span></div>':'')+'<div><strong>'+d.counts.activities+'</strong><span>Atividades confirmadas</span></div>'+(!d.project?'<div><strong>'+hours(d.counts.attendanceMinutes/60)+'</strong><span>Presença declarada</span></div>':'')+'</div>'+(sections.every(x=>!x[2].length)?'<p>Nenhum registro neste período.</p>':sections.map(([title,head,rows])=>'<section class="report-section"><h2>'+title+'</h2>'+(rows.length?'<div class="tablewrap"><table class="list report-table"><thead><tr>'+head.map(x=>'<th scope="col">'+esc(x)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map((x,i)=>'<td data-label="'+esc(head[i])+'">'+esc(x)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>':'<p class="muted">Nenhum registro.</p>')+'</section>').join(''))+'<button id="report-csv">Exportar CSV</button>';
   document.getElementById('report-csv').onclick=()=>{const rows=[['Relatório',d.semester,d.project||''],...sections.flatMap(([title,head,rows])=>[[title,...head],...rows.map(r=>[title,...r])])];const csv=rows.map(r=>r.map(x=>'"'+String(x??'').replace(/^[\s]*[=+@-]/,"'$&").replace(/"/g,'""')+'"').join(';')).join('\r\n');const url=URL.createObjectURL(new Blob(['\uFEFF'+csv],{type:'text/csv;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download='fonufal-relatorio-'+d.semester+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)};
   delete main.dataset.formDirty;
  }catch(e){if(out.isConnected&&stamp===request)out.textContent=e.message;toast(e.message)}
 };
 form.requestSubmit();
}
