'use strict';
const pontoClient=window.supabase.createClient('https://gcksbfstheavpfgcdndb.supabase.co','sb_publishable_UrTJ8_SyM3n800C4LZQWpw_5Ah8Ko98');
const P=RHPonto,$=id=>document.getElementById(id),today=RH.today();
let people=[],marks=[],consultations=[],overrides=[],absences=[],vacations=[],config={disponivel_desde:'2026-10-26',historico_desde:'2026-09-01'},summaries=[],shown=[],profile,selected=null,busy=false,period,sector='',occurrences=[],occurrenceDay=null,occurrenceEmployee=null,absenceKind=null,absenceDate=null;
let chartWeek=P.monday(today),chartPeriodKey='',chartSummaries=[];
const fmt=d=>d.split('-').reverse().join('/');
function node(tag,text,className){const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(className)e.className=className;return e;}
function notice(text,error=false){$('notice').hidden=false;$('notice').textContent=text;$('notice').classList.toggle('error',error);}
async function action(fn){if(busy)return;busy=true;document.querySelectorAll('button,input,select,textarea').forEach(e=>e.disabled=true);try{await fn();}catch(e){notice(e.message||'Não foi possível concluir.',true);}finally{busy=false;document.querySelectorAll('button,input,select,textarea').forEach(e=>e.disabled=false);if(profile?.status!=='admin')$('sync').disabled=true;updateWeekControls();}}
async function fetchRows(table,columns,filter=q=>q){const rows=[];for(let offset=0;offset<100000;offset+=1000){const page=await RH.result(filter(pontoClient.from(table).select(columns)).order('id',{ascending:true}).range(offset,offset+999));rows.push(...page);if(page.length<1000)return rows;}throw Error('Consulta muito grande. Reduza o período.');}
function readPeriod(){const start=$('start').value,end=$('end').value;if(!P.valid(start)||!P.valid(end)||start<config.historico_desde||end<start||(Date.parse(end)-Date.parse(start))/86400000>62)throw Error('Escolha um período a partir de setembro/2026, com até 63 dias.');return {start,end};}
async function load(){
 period=readPeriod();const key=period.start+'|'+period.end;if(chartPeriodKey!==key){chartWeek=P.monday([period.start,[today,period.end].sort()[0]].sort().at(-1));if(chartWeek>P.monday(today))chartWeek=P.monday(today);chartPeriodKey=key;}const first=[P.monday(period.start),chartWeek].sort()[0],last=[P.sunday(period.end),P.add(chartWeek,6)].sort().at(-1);
 [people,marks,consultations,overrides,absences,vacations,occurrences]=await Promise.all([
  RH.fetchAll(pontoClient,'funcionarios_epi','id,nome,cpf,funcao,admissao,data_desligamento,carga_horaria_semanal,jornada_diaria_minutos,dias_trabalho_semana,setor,unidade'),
  fetchRows('rh_ponto_marcacoes','id,funcionario_id,data_hora,entrada_saida,tipo_registro,situacao,obs',q=>q.gte('data_hora',first+' 00:00:00').lt('data_hora',P.add(last,1)+' 00:00:00')),
  fetchRows('rh_ponto_consultas','id,funcionario_id,inicio,fim,iniciado_em,consultado_em,sucesso,quantidade,erro',q=>q.lte('inicio',last).gte('fim',first)),
  RH.fetchAll(pontoClient,'rh_ponto_jornadas','*','funcionario_id'),
  fetchRows('rh_absenteismo','id,funcionario_id,data_inicio,data_fim,motivo',q=>q.lte('data_inicio',last).gte('data_fim',first)),
  fetchRows('rh_ferias_lancamentos','id,inicio,fim,status,dias_gozo,rh_ferias_periodos!inner(funcionario_id)',q=>q.lte('inicio',last).gte('fim',first)),
  fetchRows('rh_ponto_ocorrencias','*',q=>q.gte('dia',first).lte('dia',last))
 ]);
 const settings=await RH.result(pontoClient.from('rh_ponto_config').select('*'));if(settings[0])config=settings[0];
 const summarizeRange=(range)=>people.map(e=>P.summarize(e,marks.filter(m=>m.funcionario_id===e.id),consultations.filter(c=>c.funcionario_id===e.id),{...range,today,availableFrom:config.disponivel_desde,historyFrom:config.historico_desde,occurrences:occurrences.filter(o=>o.funcionario_id===e.id),override:overrides.find(o=>o.funcionario_id===e.id),holiday:RHHolidays.getHoliday,absences:absences.filter(a=>a.funcionario_id===e.id),vacations:vacations.filter(v=>v.rh_ferias_periodos?.funcionario_id===e.id)}));
 verifications=await fetchRows('rh_ponto_verificacoes','*',q=>q.gte('dia',first).lte('dia',last));
 summaries=summarizeRange(period).map(summary=>P.applyVerifications(summary,verifications));chartSummaries=summarizeRange({start:chartWeek,end:P.add(chartWeek,6)});
 $('periodLabel').textContent='Período: '+fmt(period.start)+' a '+fmt(period.end)+' · Hoje: '+fmt(today)+' · Fuso: America/Sao_Paulo';
 const lastSuccess=consultations.filter(c=>c.sucesso&&c.inicio<=period.end&&c.fim>=period.start).map(c=>c.consultado_em).sort().at(-1);
 const failures=consultations.filter(c=>!c.sucesso&&c.inicio<=period.end&&c.fim>=period.start).length;
 $('lastSync').textContent=lastSuccess?'Última consulta concluída neste período: '+new Date(lastSuccess).toLocaleString('pt-BR')+'.':'Este período ainda não foi sincronizado.';
 $('coverage').textContent='Histórico disponível a partir de setembro/2026. Corte de faltas: '+fmt(config.disponivel_desde)+'. Dias úteis sem registro anteriores ao corte são justificados por implantação; após o corte, só há falta inferida quando o período foi consultado com sucesso. '+(lastSuccess?'Última consulta concluída no banco: '+new Date(lastSuccess).toLocaleString('pt-BR')+'.':'Nenhuma consulta deste período foi registrada. Use Sincronizar para buscar os dados.')+(failures?' Há '+failures+' tentativa(s) com falha no histórico; os dados anteriores foram preservados.':'');
 setupFilters();render();if(selected){const s=summaries.find(s=>s.employee.id===selected);if(s)drawDetail(s);}
}
function makeCards(target,rows){target.replaceChildren(...rows.map(([label,value,note])=>{const card=node('article',undefined,'card');card.append(node('span',label),node('strong',value),node('span',note));return card;}));}
function setupFilters(){
 const branch=$('branch').value;const units=[...new Set(people.map(e=>e.unidade).filter(Boolean))].sort();
 $('branch').replaceChildren(...[['','Todas as filiais'],...units.map(u=>[u,u])].map(([value,label])=>{const option=node('option',label);option.value=value;return option;}));$('branch').value=units.includes(branch)?branch:'';
 const sectors=[...new Set(people.map(e=>e.setor).filter(Boolean))].sort();if(sector&&!sectors.includes(sector))sector='';
 const labels={ARMAZEM:'Armazém',TRANSPORTE:'Transporte',COMERCIAL:'Comercial',MERCHANDISING:'Merchandising','SERVIÇOS GERAIS':'Serviços gerais',ADMINISTRATIVO:'Administrativo'};
 $('teamTabs').replaceChildren(...[['','Todas as equipes'],...sectors.map(s=>[s,labels[s]||s])].map(([value,label])=>{const button=node('button',label);button.type='button';button.setAttribute('role','tab');button.dataset.sector=value;button.setAttribute('aria-selected',String(value===sector));button.onclick=()=>{sector=value;$('teamTabs').querySelectorAll('button').forEach(b=>b.setAttribute('aria-selected',String(b.dataset.sector===sector)));render();};return button;}));
 $('start').min=config.historico_desde;$('end').min=config.historico_desde;
}
function openOccurrence(day,employeeId=selected){
 occurrenceEmployee=employeeId;occurrenceDay=day.date;const current=occurrences.find(o=>o.funcionario_id===employeeId&&o.dia===day.date);
 $('occurrenceTitle').textContent='Classificar dia · '+summaries.find(s=>s.employee.id===employeeId).employee.nome;
 $('occurrenceDate').textContent=fmt(day.date);$('occurrenceClass').value=current?.classificacao||'justificada';$('occurrenceReason').value=current?.motivo||'';$('occurrenceCredit').checked=current?current.abonar:true;
 $('occurrenceNotice').textContent=day.historical?'Dia justificado automaticamente pelo corte de implantação. Uma decisão manual ficará registrada no histórico.':'';
 $('occurrenceFiles').value='';$('occurrenceAttachments').replaceChildren();$('occurrenceHistory').textContent='Carregando histórico…';$('occurrence').showModal();
 action(async()=>{if(current)await drawAttachments(current.id);if(!current){$('occurrenceHistory').textContent='Nenhuma classificação manual registrada.';return;}
  const data=await RH.result(pontoClient.from('rh_ponto_ocorrencias_historico').select('id,antes,depois,criado_em').eq('ocorrencia_id',current.id).order('id',{ascending:false}).limit(10));
  $('occurrenceHistory').replaceChildren(...data.map(h=>{const item=node('p');item.textContent=new Date(h.criado_em).toLocaleString('pt-BR')+' · '+h.depois.classificacao+' · '+h.depois.motivo;return item;}));
 });
}
$('closeOccurrence').onclick=()=>$('occurrence').close();
$('occurrenceClass').onchange=()=>{if($('occurrenceClass').value!=='justificada')$('occurrenceCredit').checked=false;};
$('occurrenceForm').onsubmit=event=>{event.preventDefault();action(async()=>{
 try{
  if(profile.status!=='admin'||!occurrenceEmployee||!occurrenceDay)throw Error('Administrador obrigatório.');
  const classification=$('occurrenceClass').value,reason=$('occurrenceReason').value.trim()||({justificada:'Falta justificada pelo RH.',injustificada:'Falta mantida sem justificativa pelo RH.',pendente:'Aguardando conferência pelo RH.'}[classification]);
  const files=[...$('occurrenceFiles').files];validateFiles(files);
  const saved=await RH.result(pontoClient.from('rh_ponto_ocorrencias').upsert({funcionario_id:occurrenceEmployee,dia:occurrenceDay,classificacao:classification,motivo:reason,abonar:classification==='justificada'&&$('occurrenceCredit').checked},{onConflict:'funcionario_id,dia'}).select(),true);
  try{await saveAttachments(saved[0],files);}catch(error){$('occurrenceFiles').value='';await load();await drawAttachments(saved[0].id);throw Error('A classificação foi salva, mas houve falha no anexo. '+error.message+' Confira os comprovantes abaixo e selecione novamente apenas os que faltam.');}
  $('occurrence').close();await load();notice('Classificação salva com histórico. Os horários originais foram preservados.');
 }catch(error){$('occurrenceNotice').textContent=error.message;throw error;}
 });};
const sectorLabels={ARMAZEM:'Armazém',TRANSPORTE:'Transporte',COMERCIAL:'Comercial',MERCHANDISING:'Merchandising','SERVIÇOS GERAIS':'Serviços gerais',ADMINISTRATIVO:'Administrativo'};
function updateWeekControls(){
 $('chartPrev').disabled=busy||P.add(chartWeek,-1)<config.historico_desde;
 $('chartNext').disabled=busy||chartWeek>=P.monday(today);
 $('chartCurrent').disabled=busy||chartWeek===P.monday(today);
}
function changeChartWeek(next){
 if(busy||next>P.monday(today)||P.add(next,6)<config.historico_desde)return;
 return action(async()=>{const before=chartWeek;chartWeek=next;try{await load();}catch(error){chartWeek=before;updateWeekControls();throw error;}});
}
$('chartPrev').onclick=()=>changeChartWeek(P.add(chartWeek,-7));
$('chartNext').onclick=()=>changeChartWeek(P.add(chartWeek,7));
$('chartCurrent').onclick=()=>changeChartWeek(P.monday(today));
function dismissChartTooltips(){for(const column of $('distributionPlot').querySelectorAll('.chart-column')){column.classList.remove('tooltip-open');column.classList.add('tooltip-dismissed');}}
document.addEventListener?.('pointerdown',event=>{if(!event.target.closest('.chart-column'))dismissChartTooltips();});
function renderDistribution(){
 const ids=new Set(shown.map(s=>s.employee.id)),rows=chartSummaries.length?chartSummaries.filter(s=>ids.has(s.employee.id)):shown;
 const data=P.distribution(rows),sectors=[...new Set(rows.map(s=>(s.employee.setor||'Sem setor').trim()||'Sem setor'))].sort();
 const palette={ARMAZEM:0,TRANSPORTE:1,ADMINISTRATIVO:2,COMERCIAL:3,MERCHANDISING:4,'SERVIÇOS GERAIS':5};
 const color=key=>'chart-color-'+(palette[key]??6),label=key=>sectorLabels[key]||key;
 $('distributionPeriod').textContent='Semana de '+fmt(chartWeek)+' a '+fmt(P.add(chartWeek,6));updateWeekControls();
 const peak=data.buckets.find(b=>b.total===data.maximum);
 makeCards($('distributionStats'),[['Excedente diário na semana',P.hours(data.total,true),'Antes da compensação'],['Dias com acréscimo',String(data.dates),'Datas com variação positiva'],['Maior acumulado',data.maximum?P.hours(data.maximum,true):'—',data.maximum?peak.label+' · nesta semana':'Sem variações positivas']]);
 $('distributionEmpty').hidden=data.total>0;$('distributionEmpty').textContent='Nenhuma variação diária positiva confirmada para esta semana e estes filtros.';
 $('distributionPlot').hidden=!data.total;$('distributionLegend').hidden=!data.total;$('distributionData').hidden=!data.total;
 $('distributionPlot').setAttribute('aria-label','Variações positivas de '+fmt(chartWeek)+' a '+fmt(P.add(chartWeek,6))+', total '+P.hours(data.total)+'. Valores detalhados disponíveis abaixo.');
 $('distributionPlot').replaceChildren(...data.buckets.map((bucket,index)=>{
  const column=node('div',undefined,'chart-column'),value=node('span',bucket.total?P.hours(bucket.total):'—','chart-value'),track=node('div',undefined,'chart-track'),stack=node('div',undefined,'chart-stack');
  stack.style.height=(data.maximum?bucket.total/data.maximum*100:0)+'%';
  for(const key of sectors){if(!bucket.sectors[key])continue;const segment=node('div',undefined,'chart-segment '+color(key));segment.style.height=bucket.sectors[key]/bucket.total*100+'%';stack.append(segment);}
  track.append(stack);
  const tip=node('div',undefined,'chart-tooltip');tip.id='chart-tip-'+index;tip.setAttribute('role','tooltip');
  tip.append(node('strong',['Segunda-feira','Terça-feira','Quarta-feira','Quinta-feira','Sexta-feira','Sábado','Domingo'][index]+' · '+fmt(P.add(chartWeek,index)),'tooltip-heading'));
  for(const key of sectors){const line=node('div',undefined,'tooltip-line'),name=node('span',undefined,'tooltip-name'),swatch=node('i',undefined,'legend-swatch '+color(key));swatch.setAttribute('aria-hidden','true');name.append(swatch,document.createTextNode(label(key)));line.append(name,node('strong',P.hours(bucket.sectors[key]||0,true)));tip.append(line);}
  const total=node('div',undefined,'tooltip-total');total.append(node('span','Total'),node('strong',P.hours(bucket.total,true)));tip.append(total);
  column.tabIndex=0;column.setAttribute('role','button');column.setAttribute('aria-label','Ver horas de '+bucket.label+', '+fmt(P.add(chartWeek,index)));column.setAttribute('aria-describedby',tip.id);
  column.onpointerenter=()=>column.classList.remove('tooltip-dismissed');column.onfocus=()=>column.classList.remove('tooltip-dismissed');
  column.onclick=()=>{dismissChartTooltips();column.classList.remove('tooltip-dismissed');column.classList.add('tooltip-open');};
  column.onkeydown=event=>{if(event.key==='Escape'){event.preventDefault();dismissChartTooltips();}else if(['Enter',' '].includes(event.key)){event.preventDefault();column.onclick();}};
  column.append(value,track,node('span',bucket.label,'chart-day'),tip);return column;
 }));
 $('distributionLegend').replaceChildren(...sectors.map(key=>{const item=node('span',undefined,'legend-item'),swatch=node('i',undefined,'legend-swatch '+color(key));swatch.setAttribute('aria-hidden','true');item.append(swatch,document.createTextNode(label(key)));return item;}));
 $('distributionRows').replaceChildren(...data.buckets.map(bucket=>{const row=node('tr');row.append(node('td',bucket.label),node('td',P.hours(bucket.total)),node('td',Object.entries(bucket.sectors).map(([key,value])=>label(key)+': '+P.hours(value)).join(' · ')||'—'));return row;}));
}
let reviewEmployee=null,verifications=[];
const reviewLabels={missing:'Incompletos',no_record:'Sem ponto',below:'Abaixo',above:'Acima',data:'Dados'};
const reviewTotal=summary=>summary.reviewCount??summary.pending;
async function verifyDay(employee,day){return action(async()=>{
 if(profile.status!=='admin')throw Error('Somente administradores podem verificar.');
 const signature=P.reviewSignature(day);
 await RH.result(pontoClient.from('rh_ponto_verificacoes').insert({funcionario_id:employee.id,dia:day.date,assinatura:signature}).select(),true);
 await load();notice('Dia '+fmt(day.date)+' marcado como verificado.');
});}
const pendingReviewDays=summary=>summary.days.filter(day=>day.alerts?.length&&!day.verification);
$('verifyShown').onclick=()=>{
 if(busy||profile?.status!=='admin')return;
 const people=shown.map(summary=>({employee:summary.employee,days:pendingReviewDays(summary)})).filter(item=>item.days.length);
 const count=people.reduce((total,item)=>total+item.days.length,0);
 if(!count||!window.confirm('Marcar '+count+' dia(s) de '+people.length+' colaborador(es) da tabela como verificados? As marcações e os saldos serão preservados.'))return;
 return action(async()=>{
  const records=people.flatMap(({employee,days})=>days.map(day=>({
   funcionario_id:employee.id,dia:day.date,assinatura:P.reviewSignature(day)
  })));
  await RH.result(pontoClient.from('rh_ponto_verificacoes').insert(records));
  try{await load();}catch{
   throw Error('A baixa foi registrada. Recarregue a página para atualizar a lista antes de tentar novamente.');
  }
  notice(count+' dia(s) marcado(s) como verificados.');
 });
};
function openReviews(employeeId=null){reviewEmployee=employeeId;const kind=$('situation').value;$('reviewKind').value=['missing','below','above'].includes(kind)?kind:'all';renderReviews();$('reviewList').showModal();}
function renderReviews(){
 const kind=$('reviewKind').value,rows=shown.filter(s=>!reviewEmployee||s.employee.id===reviewEmployee).flatMap(s=>s.days.filter(d=>kind==='verified'?!!d.verification:d.alerts?.some(a=>kind==='all'||a.type===kind)).map(day=>({employee:s.employee,day})) ).sort((a,b)=>b.day.date.localeCompare(a.day.date)||a.employee.nome.localeCompare(b.employee.nome));
 $('reviewSubtitle').textContent=fmt(period.start)+' a '+fmt(period.end)+' · '+rows.length+' dia(s) para verificar'+(reviewEmployee?' · '+(summaries.find(s=>s.employee.id===reviewEmployee)?.employee.nome||''):'');
 $('reviewRows').replaceChildren(...rows.map(({employee,day})=>{const row=node('tr'),person=node('td');person.append(node('strong',employee.nome),node('small',[employee.setor,employee.unidade].filter(Boolean).join(' · ')));const reasons=node('td');if(day.verification)reasons.append(node('span','Verificado por '+day.verification.responsavel+' · '+new Date(day.verification.verificado_em).toLocaleString('pt-BR'),'review-reason'));for(const alert of day.alerts){if(kind!=='all'&&alert.type!==kind)continue;reasons.append(node('span',alert.message,'review-reason review-type-'+alert.type));}const action=node('td'),button=node('button','Ver folha →','sheet-open');button.type='button';button.setAttribute('aria-label','Ver folha de '+employee.nome+' no dia '+fmt(day.date));button.onclick=()=>{const summary=summaries.find(s=>s.employee.id===employee.id);selected=employee.id;$('reviewList').close();drawDetail(summary);$('detail').showModal();const target=$('days').querySelector('[data-date="'+day.date+'"]');target?.scrollIntoView({block:'center',behavior:'smooth'});};action.append(button);if(profile.status==='admin'&&!day.verification){const verify=node('button','Marcar como verificado','verify-day');verify.type='button';verify.setAttribute('aria-label','Marcar como verificado '+employee.nome+' em '+fmt(day.date));verify.onclick=()=>verifyDay(employee,day);action.append(verify);}row.append(person,node('td',fmt(day.date)),reasons,node('td',P.hours(day.expected)),node('td',P.hours(day.worked)),node('td',P.hours(day.delta,true),day.delta<0?'negative':day.delta>0?'positive':''),action);return row;}));
 if(!rows.length){const row=node('tr'),cell=node('td','Nenhum dia neste filtro.');cell.colSpan=7;row.append(cell);$('reviewRows').append(row);}
}
$('closeReviews').onclick=()=>$('reviewList').close();$('reviewKind').onchange=renderReviews;
let employeeFilterId='';
const normalizeEmployee=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase();
function pickerPeople(){return people.filter(e=>(!sector||e.setor===sector)&&(!$('branch').value||e.unidade===$('branch').value)&&($('includeLeft').checked||!e.data_desligamento)).sort((a,b)=>a.nome.localeCompare(b.nome,'pt-BR'));}
function closeEmployeePicker(){ $('employeePickerPopup').hidden=true;$('employeePickerToggle').setAttribute('aria-expanded','false');}
function renderEmployeePicker(){
 const available=pickerPeople();if(employeeFilterId&&!available.some(e=>e.id===employeeFilterId))employeeFilterId='';
 $('employeePickerText').textContent=available.find(e=>e.id===employeeFilterId)?.nome||'Todos os colaboradores';
 const query=normalizeEmployee($('employeePickerQuery').value),digits=query.replace(/\D/g,'');
 const matches=available.filter(e=>!query||normalizeEmployee(e.nome).includes(query)||normalizeEmployee(e.cpf).includes(query)||(digits&&/^[\d.\-\s]+$/.test(query)&&String(e.cpf||'').replace(/\D/g,'').includes(digits)));
 const option=(id,name,note)=>{const b=node('button',undefined,'employee-option');b.type='button';b.setAttribute('aria-pressed',String(employeeFilterId===id));b.append(node('strong',name));if(note)b.append(node('small',note));b.onclick=()=>{employeeFilterId=id;$('search').value='';closeEmployeePicker();render();$('employeePickerToggle').focus();};return b;};
 $('employeePickerOptions').replaceChildren(option('','Todos os colaboradores'),...matches.map(e=>option(e.id,e.nome,[e.funcao,e.unidade].filter(Boolean).join(' · '))));
 if(!matches.length)$('employeePickerOptions').append(node('p','Nenhum colaborador encontrado.','muted'));
}
$('employeePickerToggle').onclick=()=>{const open=$('employeePickerPopup').hidden;$('employeePickerPopup').hidden=!open;$('employeePickerToggle').setAttribute('aria-expanded',String(open));if(open){$('employeePickerQuery').value='';renderEmployeePicker();$('employeePickerQuery').focus();}};
$('employeePickerQuery').oninput=renderEmployeePicker;
$('employeePickerPopup').onkeydown=event=>{if(event.key==='Escape'){closeEmployeePicker();$('employeePickerToggle').focus();}else if(event.key==='ArrowDown'&&event.target===$('employeePickerQuery')){event.preventDefault();$('employeePickerOptions').querySelector('button')?.focus();}};
document.addEventListener('click',event=>{if(!event.target.closest('.employee-picker'))closeEmployeePicker();});
function render(){
 renderEmployeePicker();
 const search=$('search').value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase(),kind=$('situation').value;
 shown=summaries.filter(s=>(!employeeFilterId||s.employee.id===employeeFilterId)&&(!sector||s.employee.setor===sector)&&(!$('branch').value||s.employee.unidade===$('branch').value)&&($('includeLeft').checked||!s.employee.data_desligamento)&&(!search||(s.employee.nome+' '+(s.employee.cpf||'')).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().includes(search))&&(kind==='all'||kind==='pending'&&reviewTotal(s)>0||['missing','below','above'].includes(kind)&&(s.reviewCounts?.[kind]||0)>0||kind==='justified'&&s.justified>0||kind==='unjustified'&&s.unjustified>0||kind==='extra'&&s.extra>0||kind==='negative'&&s.negative>0));
 const sum=key=>shown.reduce((t,s)=>t+(key==='reviewCount'?reviewTotal(s):s[key]),0);
 const hasClosed=shown.some(s=>s.closedWeeks>0),extra=sum('extra'),negative=sum('negative');
 const net=hasClosed?extra-negative:sum('provisional');
 $('balanceLabel').textContent=hasClosed?'Saldo líquido das semanas fechadas':'Saldo parcial · Em apuração';
 $('balanceValue').textContent=shown.length?P.hours(net,true):'—';$('balance').classList.toggle('debt',net<0);
 const employeeBalance=s=>hasClosed?s.extra-s.negative:s.provisional;
 const positiveCount=shown.filter(s=>employeeBalance(s)>0).length;
 const negativeCount=shown.filter(s=>employeeBalance(s)<0).length;
 $('balanceDescription').textContent=shown.length
  ? positiveCount+' com saldo positivo · '+negativeCount+' com saldo negativo'
  : 'Nenhum colaborador nos filtros selecionados.';
 $('balanceStats').replaceChildren(...[
  ['Horas extras',hasClosed?P.hours(extra):'—'],
  ['Horas negativas',hasClosed?P.hours(-negative):'—']
 ].map(([label,value])=>{const box=node('div');box.append(node('span',label),node('strong',value));return box;}));
 $('verifyShown').hidden=profile?.status!=='admin'||!shown.some(summary=>pendingReviewDays(summary).length);
 $('overviewStats').textContent=shown.length+' colaboradores · '+sum('reviewCount')+' dias para verificar · '+P.hours(sum('worked'))+' realizadas';
 $('cards').replaceChildren(...[['justificada','Faltas justificadas',sum('justified'),'Dias justificados pelo RH ou pelo corte de implantação'],['injustificada','Faltas injustificadas',sum('unjustified'),'Dias úteis sem ponto e sem justificativa cadastrada']].map(([kind,label,total,description])=>{const card=node('button',undefined,'card absence-kpi');card.type='button';card.setAttribute('aria-label',label+': '+total+' dias. Ver detalhes');card.append(node('span',label),node('strong',String(total)),node('span',description),node('span','Ver dias e colaboradores →','kpi-link'));card.onclick=()=>{absenceKind=kind;absenceDate=null;renderAbsences();$('absenceList').showModal();};return card;}));
 const reviewCard=node('button',undefined,'card review-kpi');reviewCard.type='button';reviewCard.setAttribute('aria-label','Dias para verificar: '+sum('reviewCount')+'. Ver alertas');reviewCard.append(node('span','Dias para verificar'),node('strong',String(sum('reviewCount'))),node('span','Faltas, marcações incompletas e diferença ≥ 30 min'),node('span','Ver alertas →','kpi-link'));reviewCard.onclick=()=>openReviews();$('cards').append(reviewCard);
 if($('reviewList').open)renderReviews();renderDistribution();if($('absenceList').open)renderAbsences();
 $('employees').replaceChildren(...shown.sort((a,b)=>a.employee.nome.localeCompare(b.employee.nome)).map(s=>{
  const row=node('tr'),name=node('td');row.tabIndex=0;row.setAttribute('aria-label','Abrir espelho de '+s.employee.nome);const open=()=>{selected=s.employee.id;drawDetail(s);$('detail').showModal();};row.onclick=event=>{if(!event.target.closest('button,a,input'))open();};row.onkeydown=event=>{if(event.target===row&&['Enter',' '].includes(event.key)){event.preventDefault();open();}};name.append(node('strong',s.employee.nome),node('small',[s.employee.funcao,s.employee.setor,s.employee.unidade].filter(Boolean).join(' · ')));const realized=node('td',P.hours(s.worked));
  const normal=s.weeks.filter(w=>w.assigned&&w.delta!==null).reduce((total,w)=>total+w.worked-w.extra,0);
  realized.append(node('small',s.closedWeeks?'Normais em semanas fechadas: '+P.hours(normal):'Horas normais em apuração'));
  row.append(name,realized);
  const week=s.weeks.find(w=>w.start<=today&&w.end>=today),current=node('td');current.append(node('span',week?P.hours(week.worked)+' / '+P.hours(week.expected):'—'),node('small',week?.status||'Fora do período'));row.append(current);const net=s.extra-s.negative,balance=node('td');balance.append(node('strong',s.closedWeeks?P.hours(net,true):'Em apuração',net<0?'negative':net>0?'positive':''),node('small','Extras '+P.hours(s.extra)+' · Débitos '+P.hours(s.negative)));row.append(balance);const absences=node('td');absences.append(node('span',String(s.justified)+' justificadas'),node('small',String(s.unjustified)+' injustificadas'));absences.dataset.sortValue=String(s.justified+s.unjustified);row.append(absences);
  const review=node('td');const count=reviewTotal(s),badge=node(count?'button':'span',count?count+' para verificar':'Sem alertas',count?'review-badge review-pending review-trigger':'review-badge review-ok');if(count){badge.type='button';badge.setAttribute('aria-label','Ver alertas de '+s.employee.nome);badge.onclick=()=>openReviews(s.employee.id);}review.append(badge,node('small',Object.entries(s.reviewCounts||{}).filter(([,n])=>n>0).map(([type,n])=>reviewLabels[type]+': '+n).join(' · ')||s.openWeeks+' semana(s) em apuração'));review.dataset.sortValue=String(count);row.append(review);
  const button=node('button','Ver folha →','sheet-open');button.setAttribute('aria-label','Ver folha de ponto de '+s.employee.nome);button.onclick=()=>{selected=s.employee.id;drawDetail(s);$('detail').showModal();};const box=node('td');box.append(button);row.append(box);return row;
 }));if(!shown.length){const row=node('tr'),cell=node('td','Nenhum colaborador neste filtro.');cell.colSpan=7;row.append(cell);$('employees').append(row);}
}
function drawDetail(s){
 $('detailTitle').textContent=s.employee.nome;$('detailIdentity').replaceChildren(...[['CPF',s.employee.cpf||'Não informado'],['Função',s.employee.funcao||'Não informada'],['Setor / unidade',[s.employee.setor,s.employee.unidade].filter(Boolean).join(' · ')||'Não informado']].map(([label,value])=>{const item=node('div');item.append(node('span',label),node('strong',value));return item;}));$('detailSubtitle').textContent=P.hours(s.plan.weekly*60)+' por semana · '+P.hours(s.plan.daily*60)+' por dia · ciclo '+fmt(period.start)+' a '+fmt(period.end);
 makeCards($('detailCards'),[
  ['Realizado',P.hours(s.worked),'Dentro do período selecionado'],
  ['Horas extras',s.closedWeeks?P.hours(s.extra):'—','Após compensação semanal'],
  ['Saldo de horas',s.closedWeeks?P.hours(s.extra-s.negative,true):'Em apuração',s.closedWeeks?'Débitos: '+P.hours(s.negative)+' · Semanas fechadas':'Sem semanas fechadas'],
  ['Verificar',String(reviewTotal(s)),'Dias com alertas de conferência']
 ]);
 $('scheduleBox').hidden=profile.status!=='admin';$('dailyMinutes').value=s.plan.daily;$('weeklyHours').value=s.plan.weekly/60;
 $('workDays').replaceChildren(node('legend','Dias da jornada'));['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'].forEach((name,i)=>{const label=node('label'),check=node('input');check.type='checkbox';check.value=i;check.checked=s.plan.days.includes(i);label.append(check,document.createTextNode(name));$('workDays').append(label);});
 $('weeks').replaceChildren(...s.weeks.map(w=>{const row=node('tr'),label=node('td');label.append(node('span',fmt(w.start)+' a '+fmt(w.end)),node('small',w.assigned?'Saldo somado a este ciclo':'Contexto semanal; saldo não somado a este ciclo'));row.append(label,node('td',P.hours(w.worked)),node('td',P.hours(w.expected)),node('td',P.hours(w.delta,true),w.delta<0?'negative':'positive'),node('td',w.status));return row;}));
 $('days').replaceChildren(...s.days.map(d=>{
  const row=node('tr');row.dataset.date=d.date;row.className=d.future?'day-future':d.alerts?.length?'day-pending':d.absenceClass==='injustificada'?'day-absent':d.absenceClass==='justificada'?'day-justified':'';
  const date=node('td');date.dataset.sortValue=d.date;date.append(node('strong',fmt(d.date).slice(0,5)),node('small',['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'][new Date(d.date+'T12:00:00Z').getUTCDay()]));row.append(date);
  const approved=d.punches.filter(p=>['Aprovado (Auto)','Aprovado Manualmente'].includes(p.situacao));
  const slots=[null,null,null,null];let slot=0;
  for(const punch of approved){while(slot<4&&(slot%2===0?'E':'S')!==punch.entrada_saida)slot++;if(slot<4)slots[slot++]=punch;}
  for(const punch of slots){const cell=node('td',punch?punch.data_hora.slice(11,19):'—','punch-time');if(punch)cell.title=punch.situacao+(punch.tipo_registro==='M'?' · manual':'');row.append(cell);}
  const status=node('td',undefined,'day-status');if(d.verification)status.append(node('small','✓ Verificado por '+d.verification.responsavel+' · '+new Date(d.verification.verificado_em).toLocaleString('pt-BR'),'verified-note'));status.append(node('span',d.status,'day-badge'));d.warnings.forEach(w=>status.append(node('small',w)));if(d.decision)status.append(node('small',d.decision.motivo+(d.decision.abonar?' · com abono':' · sem abono')));if(d.historical)status.append(node('small','Regularização anterior a 26/10/2026.'));for(const alert of d.alerts||[]){if(alert.type==='data'||alert.type==='no_record')continue;status.append(node('small',alert.message,'day-alert review-type-'+alert.type));}
  if(d.punches.some(p=>p.obs||p.situacao!=='Aprovado (Auto)')||approved.length>4){
   const details=node('details',undefined,'punch-details'),summary=node('summary','Ver detalhes · '+d.punches.length+' registros');details.append(summary);
   for(const punch of d.punches){const item=node('div',undefined,'punch-detail-item');item.append(node('strong',(punch.entrada_saida==='E'?'Entrada ':'Saída ')+punch.data_hora.slice(11,19)),node('small',punch.situacao));if(punch.obs)item.append(node('small',punch.obs));details.append(item);}status.append(details);
  }
  const actionCell=node('td',undefined,'day-action');if(profile.status==='admin'&&d.working&&!d.future&&!d.partial){const classify=node('button','Classificar','day-review');classify.type='button';classify.setAttribute('aria-label','Classificar dia '+fmt(d.date)+' de '+s.employee.nome);classify.onclick=()=>openOccurrence(d);actionCell.append(classify);if(d.alerts?.length){const verify=node('button','Verificar','verify-day');verify.type='button';verify.setAttribute('aria-label','Marcar como verificado '+s.employee.nome+' em '+fmt(d.date));verify.onclick=()=>verifyDay(s.employee,d);actionCell.append(verify);}}else actionCell.textContent='—';
  row.append(node('td',d.future?'—':P.hours(d.expected)),node('td',d.future?'—':P.hours(d.worked),'worked-time'),node('td',P.hours(d.delta,true),d.delta===null?'':d.delta<0?'negative':d.delta>0?'positive':''),status,actionCell);return row;
 }));
 const history=consultations.filter(c=>c.funcionario_id===s.employee.id).sort((a,b)=>b.consultado_em.localeCompare(a.consultado_em));
 $('detailHistory').textContent=history[0]?'Última tentativa: '+new Date(history[0].consultado_em).toLocaleString('pt-BR')+' · '+(history[0].sucesso?history[0].quantidade+' marcações recebidas':history[0].erro):'Ainda não sincronizado neste período.';
}
$('filter').onclick=()=>action(load);$('search').oninput=render;$('situation').onchange=render;$('includeLeft').onchange=render;$('branch').onchange=render;
$('cycleMonth').onchange=()=>{if(!$('cycleMonth').value)return;const c=P.cycleMonth($('cycleMonth').value);$('start').value=[c.start,config.historico_desde].sort().at(-1);$('end').value=c.end;action(load);};
$('closeDetail').onclick=()=>$('detail').close();$('detail').addEventListener('close',()=>selected=null);
$('scheduleForm').onsubmit=e=>{e.preventDefault();action(async()=>{
 if(profile.status!=='admin'||!selected)throw Error('Administrador obrigatório.');
 const daily=Number($('dailyMinutes').value),weekly=Number($('weeklyHours').value)*60,days=[...$('workDays').querySelectorAll('input:checked')].map(e=>Number(e.value));
 if(!Number.isInteger(daily)||daily<1||daily>1440||!Number.isInteger(weekly)||weekly<1||weekly>10080||!days.length)throw Error('Informe uma jornada válida e ao menos um dia.');
 await RH.result(pontoClient.from('rh_ponto_jornadas').upsert({funcionario_id:selected,minutos_dia:daily,minutos_semana:weekly,dias:days,updated_at:new Date().toISOString()},{onConflict:'funcionario_id'}).select(),true);await load();notice('Jornada de apuração salva. Os horários originais foram preservados.');
});};

$('syncClose').onclick=()=>{if($('syncPanel').getAttribute('aria-busy')!=='true')$('syncPanel').hidden=true;};
$('sync').onclick=()=>action(async()=>{
 if(profile.status!=='admin')throw Error('Administrador obrigatório para sincronizar.');
 const current=readPeriod();if(current.start!==period.start||current.end!==period.end)throw Error('Aplique o novo período antes de sincronizar.');
 if(!shown.length)throw Error('Nenhum colaborador exibido.');
 const first=P.monday(period.start),last=[P.sunday(period.end),today].sort()[0];if(first>last)throw Error('O período ainda não começou.');
 const ids=shown.map(s=>s.employee.id),names=new Map(shown.map(s=>[s.employee.id,s.employee.nome])),windows=[];
 for(let start=first;start<=last;){const end=[P.add(start,62),last].sort()[0];windows.push({start,end});start=P.add(end,1);}
 let state={total:ids.length*windows.length,done:0,success:0,failed:0,issues:[]};
 const draw=()=>{
  const percent=state.total?Math.floor(state.done/state.total*100):0;
  $('syncBar').max=state.total||1;$('syncBar').value=state.done;
  $('syncPercent').textContent=percent+'%';
  $('syncCounts').textContent=state.done+' de '+state.total+' consultas'+(state.failed?' · '+state.failed+' com falha':'');
 };
 $('syncPanel').hidden=false;$('syncPanel').classList.remove('error');$('syncPanel').setAttribute('aria-busy','true');$('syncIssues').replaceChildren();
 $('syncClose').hidden=true;$('syncDetails').hidden=true;$('syncDetails').open=false;$('syncStatus').textContent='';
 $('syncTitle').textContent='Sincronizando…';$('sync').textContent='Sincronizando…';$('sync').classList.add('is-syncing');
 $('notice').hidden=true;
 draw();
 let reloadError=null;
 try{
  state=await RHPontoSync.run({ids,windows,invoke:body=>pontoClient.functions.invoke('ponto-sync',{body}),onProgress:next=>{
   state=next;draw();
  }});
  draw();$('syncTitle').textContent='Finalizando…';
  try{await load();}catch(error){reloadError=error.message||'Falha ao carregar os indicadores.';}
 }catch(error){
  state.error=error.message||'Não foi possível concluir a sincronização.';
 }finally{
  draw();$('syncPanel').setAttribute('aria-busy','false');$('sync').textContent='Sincronizar colaboradores exibidos';$('sync').classList.remove('is-syncing');
 }
 const interrupted=!!state.error,problem=interrupted||state.failed>0||reloadError;
 $('syncPanel').classList.toggle('error',!!problem);
 $('syncTitle').textContent=interrupted?'Sincronização interrompida':problem?'Sincronização concluída com pendências':'Sincronização concluída';
 $('syncStatus').textContent=[state.error,reloadError?'Não foi possível atualizar os indicadores: '+reloadError:'',state.failed?'Os dados anteriores das consultas com falha foram preservados.':''].filter(Boolean).join(' ');
 $('syncDetails').hidden=!problem;$('syncClose').hidden=false;
 $('syncIssues').replaceChildren(...state.issues.map(issue=>node('li',(names.get(issue.id)||'Colaborador')+': '+issue.message)));
 $('progress').textContent='';$('notice').hidden=true;
});

const attachmentBucket='rh-ponto-comprovantes';
function validateFiles(files){if(files.length>5)throw Error('Selecione no máximo 5 comprovantes por envio.');for(const file of files){if(!['image/jpeg','image/png','image/webp','application/pdf'].includes(file.type))throw Error('Use fotos JPG, PNG, WebP ou PDF.');if(!file.size||file.size>10*1024*1024)throw Error('Cada comprovante deve ter entre 1 byte e 10 MB.');}}
async function saveAttachments(occurrence,files){
 for(const file of files){
  const extension={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','application/pdf':'pdf'}[file.type];
  const path=occurrence.funcionario_id+'/'+occurrence.dia+'/'+crypto.randomUUID()+'.'+extension;
  const {error}=await pontoClient.storage.from(attachmentBucket).upload(path,file,{contentType:file.type,upsert:false});if(error)throw Error('Não foi possível enviar '+file.name+'.');
  try{await RH.result(pontoClient.from('rh_ponto_anexos').insert({ocorrencia_id:occurrence.id,path,nome:file.name.slice(0,240),mime:file.type,tamanho:file.size}).select(),true);}
  catch(error){await pontoClient.storage.from(attachmentBucket).remove([path]);throw Error('Não foi possível vincular '+file.name+'.');}
 }
 $('occurrenceFiles').value='';
}
async function drawAttachments(occurrenceId){
 $('occurrenceAttachments').replaceChildren();if(profile.status!=='admin')return;
 const attachments=await RH.result(pontoClient.from('rh_ponto_anexos').select('id,path,nome,criado_em').eq('ocorrencia_id',occurrenceId).order('criado_em'));
 if(!attachments.length){$('occurrenceAttachments').append(node('p','Nenhum comprovante anexado.','muted'));return;}
 $('occurrenceAttachments').append(node('h3','Comprovantes anexados'));
 attachments.forEach(file=>{const button=node('button','Baixar '+file.nome,'attachment-button secondary');button.type='button';button.onclick=()=>action(async()=>{const {data,error}=await pontoClient.storage.from(attachmentBucket).download(file.path);if(error)throw Error('Não foi possível baixar o comprovante.');const url=URL.createObjectURL(data),link=node('a');link.href=url;link.download=file.nome;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);});$('occurrenceAttachments').append(button);});
}
function renderAbsences(){
 const groups=P.absenceGroups(shown,absenceKind),total=groups.reduce((n,g)=>n+g.items.length,0),title=absenceKind==='justificada'?'Faltas justificadas':'Faltas injustificadas';
 $('absenceTitle').textContent=title;$('absenceSubtitle').textContent=fmt(period.start)+' a '+fmt(period.end)+' · '+total+' dias de ausência em '+groups.length+' datas · filtros da página aplicados';
 $('absenceBack').hidden=!absenceDate;$('absenceContent').replaceChildren();
 $('absenceHelp').textContent=absenceKind==='injustificada'?'São dias úteis consultados sem marcação e sem justificativa cadastrada. Confira antes de confirmar uma falta. Cada ocorrência representa um colaborador em um dia.':'Inclui justificativas do RH e a regularização automática dos dias anteriores ao corte de implantação.';
 if(!absenceDate){
  if(!groups.length){$('absenceContent').append(node('p','Nenhuma falta nesta classificação e nos filtros selecionados.','empty-state'));return;}
  const list=node('div',undefined,'absence-date-list');groups.forEach(group=>{const button=node('button',undefined,'absence-date secondary');button.type='button';button.append(node('strong',fmt(group.date)),node('span',group.items.length+' colaborador(es)'),node('span','Ver colaboradores →'));button.onclick=()=>{absenceDate=group.date;renderAbsences();};list.append(button);});$('absenceContent').append(list);return;
 }
 $('absenceContent').append(node('h3','Colaboradores · '+fmt(absenceDate)));
 const group=groups.find(g=>g.date===absenceDate);if(!group){$('absenceContent').append(node('p','Todas as ocorrências desta data saíram desta classificação.','empty-state'));return;}
 group.items.forEach(({employee,day})=>{const row=node('div',undefined,'absence-person'),info=node('div');info.append(node('strong',employee.nome),node('small',[employee.setor,employee.unidade].filter(Boolean).join(' · ')),node('small',day.historical?'Justificada automaticamente pelo corte de implantação':day.decision?.motivo||'Sem ponto e sem justificativa cadastrada'));row.append(info);
  if(profile.status==='admin'){const button=node('button',absenceKind==='injustificada'?'Justificar / conferir':'Revisar justificativa');button.type='button';button.onclick=()=>openOccurrence(day,employee.id);row.append(button);}else row.append(node('small','Classificação disponível ao administrador do RH.'));$('absenceContent').append(row);});
}
$('closeAbsences').onclick=()=>$('absenceList').close();$('absenceBack').onclick=()=>{absenceDate=null;renderAbsences();};

action(async()=>{profile=await RH.profile(pontoClient);if(!['admin','aprovado'].includes(profile.status))throw Error('Acesso restrito a usuários aprovados.');const c=P.cycle(today);$('start').value=c.start;$('end').value=c.end;$('cycleMonth').value=c.end.slice(0,7);await load();$('app').hidden=false;await window.RHPontoFichas?.init({supabase:pontoClient,profile});if(profile.status!=='admin')$('sync').hidden=true;$('notice').hidden=true;});









