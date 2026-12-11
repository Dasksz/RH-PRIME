'use strict';
const client=window.supabase.createClient('https://gcksbfstheavpfgcdndb.supabase.co','sb_publishable_UrTJ8_SyM3n800C4LZQWpw_5Ah8Ko98');
const $=id=>document.getElementById(id),V=RHVacations,params=new URLSearchParams(location.search),month=/^\d{4}-\d{2}$/.test(params.get('mes')||'')?params.get('mes'):null,year=/^\d{4}$/.test(params.get('ano')||'')?params.get('ano'):(month?month.slice(0,4):RH.today().slice(0,4));
let employees=[],companies=[],periods=[],launches=[],provisions=[],profile,busy=false,editingProvision=null,pendingEmployee=null,pendingPeriod=null,currentRows=[];
const filters=['filterFunction','filterSector','filterUnit','filterCompany','filterEmployee'];
function make(tag,text,cls){const node=document.createElement(tag);if(text!==undefined)node.textContent=text;if(cls)node.className=cls;return node;}
function message(text,error=false){$('notice').textContent=text;$('notice').classList.toggle('error',error);}
function norm(value){return String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toUpperCase();}
function registrationCnpj(e){
 const raw=String(e.local_registro||'');
 const explicit=raw.match(/\b(?:\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}|\d{14})\b/)?.[0];
 const linked=e.empresa_id==null?null:companies.find(c=>String(c.id)===String(e.empresa_id));
 const digits=String(explicit||linked?.cnpj||'').replace(/\D/g,'');
 return digits.length===14?digits.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/,'$1.$2.$3/$4-$5'):'';
}
function companyLabel(e){const raw=String(e.local_registro||''),cnpj=(raw.match(/\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}/)||[])[0]?.replace(/\D/g,'')||'',company=companies.find(c=>String(c.id)===String(e.empresa_id))||companies.find(c=>(c.cnpj||'').replace(/\D/g,'')===cnpj);let city='';if(cnpj==='52522019000100'||norm(raw).includes('ILHEUS'))city='ILHÉUS';if(cnpj==='52522019000282'||norm(raw).includes('JEQUIE'))city='JEQUIÉ';return company?(company.nome+(city?' - '+city:'')):raw||'Não informado';}
function optionsFor(id,values){const el=$(id),keep=el.values;el.replaceChildren(...[...new Map(values.filter(v=>v&&String(v).trim()).map(v=>[String(v).trim(),String(v).trim()])).values()].sort((a,b)=>a.localeCompare(b,'pt-BR')).map(value=>new Option(value,value)));requestAnimationFrame(()=>{el.values=keep;render();});}
function refreshFilterOptions(){optionsFor('filterFunction',employees.map(e=>e.funcao));optionsFor('filterSector',employees.map(e=>e.setor));optionsFor('filterUnit',employees.map(e=>e.unidade));optionsFor('filterCompany',employees.map(companyLabel));optionsFor('filterEmployee',employees.map(e=>e.nome));}
function matchFilters(e){const vals=filters.map(id=>$(id).values);return (!vals[0].length||vals[0].some(v=>norm(v)===norm(e.funcao)))&&(!vals[1].length||vals[1].some(v=>norm(v)===norm(e.setor)))&&(!vals[2].length||vals[2].some(v=>norm(v)===norm(e.unidade)))&&(!vals[3].length||vals[3].some(v=>norm(v)===norm(companyLabel(e))))&&(!vals[4].length||vals[4].includes(e.nome));}
function matchSituation(row){const selected=$('filterSituation').values;return !selected.length||selected.some(value=>row.situations.includes(value));}
function periodsFor(e){const saved=periods.filter(p=>p.funcionario_id===e.id),admission=V.parse(e.admissao),base=[];if(admission){for(let n=0;n<100;n++){const start=V.anniversary(admission,n);if(start>V.addDays(RH.today(),365*15))break;const end=V.addDays(V.anniversary(admission,n+1),-1);base.push({inicio:start,fim:end,direito:30,phase:end<RH.today()?'adquirido':start>RH.today()?'futuro':'em_formacao'});}}saved.forEach(p=>{const match=base.find(x=>x.inicio===p.inicio);if(match)Object.assign(match,p,{phase:p.fim<RH.today()?'adquirido':p.inicio>RH.today()?'futuro':'em_formacao'});else base.push({...p,phase:p.fim<RH.today()?'adquirido':'em_formacao'});});return base.sort((a,b)=>a.inicio.localeCompare(b.inicio));}
function periodInfo(e,start){const p=periodsFor(e).find(x=>x.inicio===start);if(!p)return null;const right=Number(p.direito??30),accrued=V.accrual(p.inicio,p.fim,RH.today(),right).days,actual=p.id?V.totals(p,launches):null;return {...p,right,accrued,actualBalance:actual?.balance??accrued,available:actual?.available??accrued};}
function periodLabel(p){return V.format(p.inicio)+' a '+V.format(p.fim);}
function periodDeadline(p){const known=p.prazo_concessivo;if(V.parse(known))return known;const start=p.inicio||p.periodo_inicio;return start?V.addDays(V.anniversary(start,2),-1):'9999-12-31';}
function monthsBefore(date,months){
 const [year,month,day]=date.split('-').map(Number);
 const target=new Date(Date.UTC(year,month-1-months,1));
 const lastDay=new Date(Date.UTC(target.getUTCFullYear(),target.getUTCMonth()+1,0)).getUTCDate();
 target.setUTCDate(Math.min(day,lastDay));
 return target.toISOString().slice(0,10);
}
const CONCESSION_LEAD_DAYS=34;
function planningCutoff(p){return V.addDays(periodDeadline(p),-CONCESSION_LEAD_DAYS);}
function planningDate(p){return monthsBefore(planningCutoff(p),1);}
function projectedPeriod(p){return !p.id||p.phase==='em_formacao'||p.phase==='futuro'||p.fim>=RH.today();}
function launchInProgress(launch,today=RH.today()){return launch.status==='programado'&&V.vacationStage(launch.inicio,launch.fim,today)==='em_andamento';}
function activeProvision(e,start){return provisions.find(p=>p.funcionario_id===e.id&&p.periodo_inicio===start&&p.status==='ativa');}
function periodForEmployee(e,start){return periods.find(p=>p.funcionario_id===e.id&&p.inicio===start)||periodsFor(e).find(p=>p.inicio===start)||{inicio:start,fim:V.addDays(V.anniversary(start,1),-1),direito:30};}
function duePeriodsFor(e){const dismissal=V.parse(e.data_desligamento);return periodsFor(e).map(p=>{const totals=p.id?V.totals(p,launches):null,deadline=V.parse(p.prazo_concessivo)?p.prazo_concessivo:V.addDays(V.anniversary(p.inicio,2),-1),balance=totals?totals.balance:Number(p.direito??30);return {...p,...(totals||{}),prazo_concessivo:deadline,balance,kind:balance<=0?'quitado':'pendente'};}).filter(p=>p.balance>0&&(!dismissal||p.prazo_concessivo<=dismissal));}
function sourceRows(){const scopeStart=month?month+'-01':year+'-01-01',scopeEnd=month?new Date(Date.UTC(Number(year),Number(month.slice(5)),0)).toISOString().slice(0,10):year+'-12-31',inScope=date=>Boolean(date&&date>=scopeStart&&date<=scopeEnd),overlapsScope=(start,end)=>Boolean(start&&end&&start<=scopeEnd&&end>=scopeStart),groups=new Map(),inPlanningScope=p=>overlapsScope(planningDate(p),periodDeadline(p));
 const groupFor=(e,p)=>{const start=p.inicio||p.periodo_inicio,key=e.id+'|'+start;let group=groups.get(key);if(!group){group={employee:e,period:p,launches:[],provision:null,due:false};groups.set(key,group);}return group;};
 // Include future scheduled leave as well as completed and ongoing leave in the selected scope.
 launches.filter(l=>(l.status==='concluido'||l.status==='programado')&&overlapsScope(l.inicio,l.fim||l.inicio)&&(Number(l.dias_gozo)>0||Number(l.dias_abono)>0)).forEach(l=>{const period=periods.find(p=>p.id===l.periodo_id),e=period&&employees.find(x=>x.id===period.funcionario_id);if(e&&period)groupFor(e,period).launches.push(l);});
 // Keep provisions visible both in their planned period and in the period's planning/deadline window.
 provisions.filter(p=>p.status==='ativa').forEach(p=>{const e=employees.find(x=>x.id===p.funcionario_id);if(!e)return;const period=periodForEmployee(e,p.periodo_inicio);const plan=V.provisionSchedule(p,RH.today());if(overlapsScope(plan.start,plan.end)||inPlanningScope(period))groupFor(e,period).provision=p;});
 // Include periods whose planning window overlaps the selected dates.
 employees.forEach(e=>duePeriodsFor(e).filter(inPlanningScope).forEach(p=>{groupFor(e,p).due=true;}));
 const rows=[];groups.forEach(group=>{if(group.due||group.provision)launches.filter(l=>l.periodo_id===group.period.id&&l.status==='programado').forEach(l=>{if(!group.launches.includes(l))group.launches.push(l);});const {employee:e,period:p,launches:entries,provision}=group,periodStart=p.inicio||p.periodo_inicio,actual=p.id?V.totals(p,launches).balance:Number(p.direito??30),coverage=V.coverage({...p,funcionario_id:e.id,prazo_concessivo:periodDeadline(p)},launches,provision,planningCutoff(p)),scheduled=entries.filter(l=>l.status==='programado'),ongoing=entries.filter(l=>launchInProgress(l)),ongoingDays=ongoing.reduce((n,l)=>n+Number(l.dias_gozo||0),0),ongoingAbono=ongoing.reduce((n,l)=>n+Number(l.dias_abono||0),0),uncovered=coverage.uncovered,fullySettled=!!p.id&&actual<=0;let type;if(fullySettled&&entries.some(l=>l.status==='concluido'))type='taken';else if((provision||scheduled.length)&&uncovered===0)type='provision';else if(fullySettled&&entries.length)type='taken';else if(uncovered>0&&(group.due||entries.length||provision))type='deadline';else return;const plan=provision&&!fullySettled&&!launches.some(l=>p.id&&l.periodo_id===p.id&&l.status!=='cancelado'&&l.inicio===provision.data_inicio)?V.provisionSchedule(provision,RH.today()):null;
 const stages=scheduled.map(l=>V.vacationStage(l.inicio,l.fim,RH.today()));
 if(plan)stages.push(plan.stage);
 if(entries.some(l=>l.status==='concluido'))stages.push('concluidas','gozadas');
 const situations=[...stages,...(uncovered>0?['pendentes','sem_provisao']:[])];rows.push({type,employee:e,period:p,projected:projectedPeriod(p),launches:entries,provision,plan,balance:actual,projectedBalance:Math.max(0,actual-ongoingDays-ongoingAbono),ongoingDays,ongoingAbono,scheduledDays:coverage.scheduled,uncovered,situations});});return rows;}
function render(){const rows=sourceRows().filter(r=>matchFilters(r.employee)&&matchSituation(r)).sort((a,b)=>periodDeadline(a.period).localeCompare(periodDeadline(b.period))||a.employee.nome.localeCompare(b.employee.nome,'pt-BR')||a.period.inicio.localeCompare(b.period.inicio)||a.type.localeCompare(b.type));currentRows=rows;$('rows').replaceChildren(...rows.map(rowElement));const count=new Set(rows.map(r=>r.employee.id)).size;$('rowCount').textContent=count+' colaborador'+(count===1?'':'es')+' · '+rows.length+' registro'+(rows.length===1?'':'s');$('empty').hidden=!!rows.length;}
function rowElement(row){const e=row.employee,p=row.period,tr=make('tr'),td=(label,cls)=>{const c=make('td',undefined,cls);c.dataset.label=label;tr.append(c);return c;};tr.className='row-'+row.type;td('Colaborador').append(make('strong',e.nome),make('small','CPF: '+(RH.cleanCpf(e.cpf)||'não informado')));td('Função / setor').append(make('strong',e.funcao||'Não informado'),make('small',e.setor||'Setor não informado'));td('Filial').append(make('strong',e.unidade||'Não informada'));td('Empresa registrada').append(make('strong',companyLabel(e)));td('Período aquisitivo').append(make('span',periodLabel({inicio:p.inicio||p.periodo_inicio,fim:p.fim||p.periodo_fim}),'pill'));const dateCell=td('Datas de planejamento'),daysCell=td('Dias'),periodStart=p.inicio||p.periodo_inicio,inf=periodInfo(e,periodStart),entries=row.launches.slice().sort((a,b)=>(a.inicio||'').localeCompare(b.inicio||'')),completed=entries.filter(l=>l.status==='concluido'),used=completed.reduce((n,l)=>n+Number(l.dias_gozo||0),0),sold=completed.reduce((n,l)=>n+Number(l.dias_abono||0),0),actions=make('td',undefined,'row-actions');actions.dataset.label='Ação';
 dateCell.dataset.sortValue=periodDeadline(p);
 dateCell.append(make('strong','Vencimento oficial · '+V.format(periodDeadline(p))),
  make('small','Limite de início · '+V.format(planningCutoff(p))),
  make('small','Planejar a partir de · '+V.format(planningDate(p))));
 entries.forEach(l=>{
  const stage=l.status==='concluido'?'concluidas':V.vacationStage(l.inicio,l.fim,RH.today());
  const range=l.inicio&&l.fim?V.format(l.inicio)+' a '+V.format(l.fim):'Sem datas detalhadas';
  dateCell.append(make('span',V.stageLabels[stage]+' · '+range,'pill '+(stage==='concluidas'?'green':'yellow')));
  });
 if(used)daysCell.append(make('strong',used+' dias gozados'));
 if(sold)daysCell.append(make('small',sold+' dias abonados'));
 if(row.plan){
  const {stage,start,end,gozo,abono}=row.plan;
  dateCell.append(make('span',V.stageLabels[stage]+' · '+V.format(start)+' a '+V.format(end),'pill '+(stage==='concluidas'?'green':'yellow')));
   daysCell.append(make('strong',gozo+' dias de gozo previstos'));
   if(row.provision.motivo_baixa_pendente)dateCell.append(make('small',row.provision.motivo_baixa_pendente));
  if(abono)daysCell.append(make('small',abono+' dias de abono previstos'));
 }
 if(row.ongoingDays)daysCell.append(make('strong',row.ongoingDays+' dias em andamento'));
 if(row.ongoingAbono)daysCell.append(make('small',row.ongoingAbono+' dias de abono vinculados'));
 if(row.scheduledDays&&!row.ongoingDays)daysCell.append(make('small',row.scheduledDays+' dias reservados (gozo + abono)'));
 if(row.uncovered>0)daysCell.append(make('small',row.uncovered+' dias ainda sem cobertura'));
 if(row.provision&&row.type!=='taken')actions.append(button('Editar provisão',()=>openEditor(e,p,row.provision),false));
 else if(entries.length)actions.append(button('Ver detalhes',()=>openVacationDetail(row),false));
 else actions.append(button('Provisionar férias',()=>openEditor(e,p),false));
 daysCell.dataset.sortValue=String(row.type==='taken'?used+sold+Number(row.ongoingDays||0)+Number(row.ongoingAbono||0):row.type==='provision'?Math.max(Number(row.scheduledDays||0),Number(row.provision?.dias_provisionados||0)):row.uncovered||0);const balanceCell=td('Saldo do período');balanceCell.dataset.sortValue=String(row.projectedBalance??row.balance??'');if(row.projected&&row.balance>0)balanceCell.append(make('strong',row.balance+' dias'),make('small',p.id?'Saldo projetado':'Projetado pela admissão'));else if(row.ongoingDays||row.ongoingAbono)balanceCell.append(make('strong',row.projectedBalance+' dias'),make('small','após o gozo em andamento'));else if(row.balance>0)balanceCell.append(make('strong',row.balance+' dias'));else if(row.balance===0||inf?.actualBalance===0)balanceCell.append(make('span','Quitado','pill green'));else balanceCell.append(make('span','—'));tr.append(actions);return tr;}
function button(label,fn,secondary=true){const b=make('button',label,secondary?'secondary':'');b.type='button';b.onclick=fn;return b;}
function openVacationDetail(row){const p=row.period,entries=row.launches.slice().sort((a,b)=>(a.inicio||'').localeCompare(b.inicio||'')),completed=entries.filter(l=>l.status==='concluido'),used=completed.reduce((n,l)=>n+Number(l.dias_gozo||0),0),sold=completed.reduce((n,l)=>n+Number(l.dias_abono||0),0);$('vacationDetailTitle').textContent=row.scheduledDays||row.ongoingDays||row.ongoingAbono?'Férias programadas / provisionadas · '+row.employee.nome:'Férias gozadas · '+row.employee.nome;$('vacationDetailSubtitle').textContent='Período aquisitivo: '+periodLabel(p);const host=$('vacationDetail');host.replaceChildren();const summary=make('div',undefined,'vacation-detail-summary');if(used)summary.append(make('strong',used+' dias gozados'));if(sold)summary.append(make('strong',sold+' dias abonados'));if(row.ongoingDays)summary.append(make('strong',row.ongoingDays+' dias em andamento'));if(row.ongoingAbono)summary.append(make('strong',row.ongoingAbono+' dias de abono em andamento'));host.append(summary);entries.forEach(l=>{const item=make('article',undefined,'vacation-detail-entry'),ongoing=launchInProgress(l);item.append(make('strong',[ongoing?'Em andamento':l.status==='concluido'?'Concluídas':V.vacationStage(l.inicio,l.fim,RH.today())==='concluidas'?'Concluídas':'Programado',l.inicio&&l.fim?V.format(l.inicio)+' a '+V.format(l.fim):'Gozo registrado sem datas detalhadas',Number(l.dias_gozo)>0?Number(l.dias_gozo)+' dias gozados':'',Number(l.dias_abono)>0?Number(l.dias_abono)+' dias abonados':''].filter(Boolean).join(' · ')));if(l.inicio&&l.fim)item.append(make('p','Retorno: '+V.format(V.addDays(l.fim,1))));if(l.observacao)item.append(make('small',l.observacao));host.append(item);});const importLink=make('a','Importar PDF do computador','action-link');importLink.href='documentos-web.html?ferias_periodo='+p.id;host.append(importLink);$('vacationDetailDialog').showModal();}
function currentVacationForExcel(row,plan,today){
 const scheduled=row.launches.filter(launch=>launch.status==='programado'&&V.parse(launch.inicio)&&V.parse(launch.fim))
  .sort((a,b)=>a.inicio.localeCompare(b.inicio));
 const launch=scheduled.find(item=>launchInProgress(item,today))
  ||(!plan&&scheduled.find(item=>V.vacationStage(item.inicio,item.fim,today)==='provisionadas'));
 return launch?{start:launch.inicio,gozo:Number(launch.dias_gozo||0),abono:Number(launch.dias_abono||0)}:plan;
}
function teamVacationRows(today=RH.today()){
 const dateCell=value=>V.parse(value)?new Date(V.parse(value)+'T00:00:00Z'):null;
 const span=p=>p&&V.parse(p.inicio)&&V.parse(p.fim)?periodLabel(p):'';
 const concessionStart=p=>p&&V.parse(p.fim)?dateCell(V.addDays(p.fim,1)):null;
 const due=p=>p?dateCell(periodDeadline(p)):null;
 return employees.filter(e=>{
  const end=V.parse(e.data_desligamento),start=V.parse(e.admissao);
  return (!e.data_desligamento||(end&&end>today))&&(!start||start<=today)&&matchFilters(e);
 }).sort((a,b)=>String(a.nome||'').localeCompare(String(b.nome||''),'pt-BR')).map(e=>{
  const all=periodsFor(e).filter(p=>V.parse(p.inicio)&&V.parse(p.fim));
  const acquired=all.filter(p=>p.fim<today);
  const balance=p=>p.id?V.totals(p,launches).balance:null;
  const source=p=>p.id?'Registrado':'Projetado';
  const lastAcquired=acquired[acquired.length-1];
  // Sem registro, ciclos antigos não comprovam saldo ou vencimento pendente.
  const open=acquired.filter(p=>p.id?balance(p)>0:p===lastAcquired);
  const forming=all.find(p=>p.inicio<=today&&p.fim>=today);
  const primary=open[0]||forming||all.find(p=>p.inicio>today);
  const next=primary&&all.find(p=>p.inicio>primary.inicio&&(!p.id||balance(p)>0));
  const planned=primary?.id?launches.filter(l=>l.periodo_id===primary.id&&l.status==='programado'&&V.parse(l.inicio)&&V.parse(l.fim)):[];
  const provision=primary&&activeProvision(e,primary.inicio);
  const plan=provision?V.provisionSchedule(provision,today):null;
  let status='Sem período identificável';
  if(primary){
   if(planned.some(l=>launchInProgress(l,today)))status='Em gozo · saldo registrado';
   else if(primary.fim<today&&primary.id&&periodDeadline(primary)<today)status='Vencido com saldo';
   else if(primary.fim>=today){
    status=primary.inicio>today?'Futuro':'Em aquisição';
    if(planned.some(l=>l.inicio>today))status+=' · programado';
    else if(plan?.stage==='provisionadas')status+=' · provisionado';
   }else if(planned.some(l=>l.inicio>today))status='Férias programadas';
   else if(planned.some(l=>l.fim<today))status='Gozo aguardando baixa';
   else if(plan?.stage==='em_andamento')status='Em gozo previsto · conferir';
   else if(plan?.stage==='provisionadas')status='Férias provisionadas';
   else if(plan)status='Provisão passada · conferir';
   else status=primary.id?'Em concessão · saldo registrado':'Adquirido · conferir histórico';
  }
  return [e.nome||'',e.unidade||'',e.setor||'',e.funcao||'',companyLabel(e),dateCell(e.admissao),status,span(primary),concessionStart(primary),due(primary),primary?dateCell(planningCutoff(primary)):null,primary?dateCell(planningDate(primary)):null,primary&&primary.fim<today&&primary.id?balance(primary):null,primary?source(primary):'',span(next),concessionStart(next),due(next)];
 });
}
async function exportExcel(){
 if(!window.XLSX||!window.ExcelJS){message('A biblioteca para gerar o Excel não carregou. Atualize a página e tente novamente.',true);return;}
 const headers=['Colaborador','CPF','Função','Setor','Filial','Empresa registrada','Período aquisitivo','Situação','Datas / vencimento','Dias gozados','Dias abonados','Dias provisionados','Saldo pendente','Observação','Vencimento oficial','Limite interno de início','Planejar a partir de','Origem do saldo','Dias sem cobertura'];
 const exportRows=currentRows.map(row=>{
  const e=row.employee,p=row.period,entries=row.launches||[],info=periodInfo(e,p.inicio||p.periodo_inicio),completed=entries.filter(l=>l.status==='concluido'),used=completed.reduce((n,l)=>n+Number(l.dias_gozo||0),0),sold=completed.reduce((n,l)=>n+Number(l.dias_abono||0),0),dates=entries.map(l=>(launchInProgress(l)?'Em andamento: ':'')+(l.inicio&&l.fim?V.format(l.inicio)+' a '+V.format(l.fim):'Datas não detalhadas')).join(' | ');
  const common=[e.nome,RH.cleanCpf(e.cpf)||'',e.funcao||'',e.setor||'',e.unidade||'',companyLabel(e),periodLabel(p)];
  if(row.type==='taken')return [...common,'Férias gozadas',dates,used,sold,'',row.balance??info?.actualBalance??'',entries.map(l=>l.observacao).filter(Boolean).join(' | ')];
  if(row.plan)return [...common,V.stageLabels[row.plan.stage],V.format(row.plan.start)+' a '+V.format(row.plan.end),used,sold,row.provision.dias_provisionados,row.balance,row.provision.observacao||''];
  if(row.type==='provision')return [...common,row.ongoingDays||row.ongoingAbono?'Em andamento':entries.some(l=>l.status==='programado'&&V.vacationStage(l.inicio,l.fim,RH.today())==='concluidas')?'Concluídas':row.scheduledDays?'Férias programadas':'Provisionadas',[dates,row.provision?'Início previsto: '+V.format(row.provision.data_inicio):'',row.ongoingDays?'Coberto por gozo em andamento':''].filter(Boolean).join(' | '),used,sold,Math.max(Number(row.provision?.dias_provisionados||0),Number(row.scheduledDays||0))||'',row.projectedBalance??row.balance??info?.actualBalance??'',row.provision?.observacao||''];
  return [...common,'Saldo pendente sem cobertura',[dates,row.provision?(row.provision.data_inicio>planningCutoff(p)?'Provisão fora do prazo: ':'Provisão parcial: ')+Number(row.provision.dias_provisionados)+' dias · início '+V.format(row.provision.data_inicio):''].filter(Boolean).join(' | '),used,sold,Math.max(Number(row.provision?.dias_provisionados||0),Number(row.scheduledDays||0))||'',row.projectedBalance??row.uncovered??row.balance??'',entries.map(l=>l.observacao).filter(Boolean).join(' | ')||'Pendente de provisão'];
 });
 currentRows.forEach((row,index)=>{
  const p=row.period,excelDate=date=>Math.round((Date.parse(date+'T00:00:00Z')-Date.UTC(1899,11,30))/86400000);
  exportRows[index].push(excelDate(periodDeadline(p)),excelDate(planningCutoff(p)),excelDate(planningDate(p)),
   row.projected?(p.id?'Projetado':'Projetado pela admissão'):'Registrado',row.uncovered);
 });
 const statusValues=$('filterSituation').values,statusLabels=[...$('filterSituation').querySelectorAll('option')].filter(o=>statusValues.includes(o.value)).map(o=>o.textContent.trim()),filterText=[...filters.map(id=>{const values=$(id).values;return values.length?$(id).getAttribute('filter-label')+': '+values.join(', '):'';}),statusLabels.length?'Situação: '+statusLabels.join(', '):''].filter(Boolean).join(' | ')||'Sem filtros adicionais';
 const counts={taken:currentRows.filter(row=>row.type==='taken').length,provision:currentRows.filter(row=>row.type==='provision').length,pending:currentRows.filter(row=>row.type==='deadline').length},countLabel=count=>count+' '+(count===1?'registro':'registros'),summaryRow=Array(headers.length).fill('');summaryRow[0]='VERDE · Férias gozadas: '+countLabel(counts.taken);summaryRow[4]='AMARELO · Provisionadas / em andamento: '+countLabel(counts.provision);summaryRow[9]='VERMELHO · Sem provisão completa: '+countLabel(counts.pending);
 const periodText=month?new Date(month+'-01T12:00:00Z').toLocaleDateString('pt-BR',{month:'long',year:'numeric',timeZone:'UTC'}):'Ano '+year+' · vencimentos até '+V.format(annualDeadline()),data=[['PRIME RH · FÉRIAS — '+periodText],['Gerado em '+new Date().toLocaleString('pt-BR')+' · '+filterText],summaryRow,headers,...exportRows],ws=XLSX.utils.aoa_to_sheet(data),lastCol=headers.length-1;
 ws['!merges']=[{s:{r:0,c:0},e:{r:0,c:lastCol}},{s:{r:1,c:0},e:{r:1,c:lastCol}},{s:{r:2,c:0},e:{r:2,c:3}},{s:{r:2,c:4},e:{r:2,c:8}},{s:{r:2,c:9},e:{r:2,c:lastCol}}];ws['!cols']=[{wch:32},{wch:16},{wch:28},{wch:20},{wch:16},{wch:36},{wch:27},{wch:30},{wch:44},{wch:15},{wch:15},{wch:20},{wch:18},{wch:40},{wch:18},{wch:20},{wch:20},{wch:25},{wch:17}];ws['!rows']=[{hpt:28},{hpt:24},{hpt:34},{hpt:32},...exportRows.map(()=>({hpt:38}))];ws['!autofilter']={ref:XLSX.utils.encode_range({s:{r:3,c:0},e:{r:Math.max(3,data.length-1),c:lastCol}})};
 const border={top:{style:'thin',color:{rgb:'D6E0E5'}},bottom:{style:'thin',color:{rgb:'D6E0E5'}},left:{style:'thin',color:{rgb:'D6E0E5'}},right:{style:'thin',color:{rgb:'D6E0E5'}}};
 for(let c=0;c<=lastCol;c++){const title=ws[XLSX.utils.encode_cell({r:0,c})],note=ws[XLSX.utils.encode_cell({r:1,c})],head=ws[XLSX.utils.encode_cell({r:3,c})];if(title)title.s={font:{name:'Aptos Display',sz:16,bold:true,color:{rgb:'FFFFFF'}},fill:{fgColor:{rgb:'062A45'}},alignment:{vertical:'center',horizontal:'left'}};if(note)note.s={font:{name:'Aptos',sz:10,italic:true,color:{rgb:'445965'}},fill:{fgColor:{rgb:'EAF0F3'}},alignment:{vertical:'center',horizontal:'left'}};if(head)head.s={font:{name:'Aptos',sz:10,bold:true,color:{rgb:'FFFFFF'}},fill:{fgColor:{rgb:'123B59'}},alignment:{vertical:'center',horizontal:'center',wrapText:true},border};}
 [[0,'E2F2EE','176B52'],[4,'FFF3CF','8A6200'],[9,'FCE5E7','9C3340']].forEach(([column,fill,font])=>{const cell=ws[XLSX.utils.encode_cell({r:2,c:column})];if(cell)cell.s={font:{name:'Aptos',sz:11,bold:true,color:{rgb:font}},fill:{fgColor:{rgb:fill}},alignment:{vertical:'center',horizontal:'left',wrapText:true},border};});
 currentRows.forEach((row,i)=>{const fill=row.type==='taken'?'E2F2EE':row.type==='provision'?'FFF3CF':'FCE5E7',font=row.type==='taken'?'176B52':row.type==='provision'?'8A6200':'9C3340';for(let c=0;c<=lastCol;c++){const cell=ws[XLSX.utils.encode_cell({r:i+4,c})];if(cell)cell.s={font:{name:'Aptos',sz:10,color:{rgb:font}},fill:{fgColor:{rgb:fill}},alignment:{vertical:'center',wrapText:true},border};}});
 exportRows.forEach((_,index)=>{
  for(let column=14;column<=16;column++){
   ws[XLSX.utils.encode_cell({r:index+4,c:column})].z='dd/mm/yyyy';
  }
 });
 const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,'Férias '+year);const workbook=new ExcelJS.Workbook();
 await workbook.xlsx.load(XLSX.write(wb,{bookType:'xlsx',type:'array'}));
 const report=workbook.worksheets[0];
 // A conversão do relatorio pode omitir a altura padrão exigida no XML do Excel.
 report.properties.defaultRowHeight??=15;
 report.autoFilter=ws['!autofilter'].ref;
 await report.protect('',{selectLockedCells:true,autoFilter:true});
 await RHFeriasPlanilha.addSheet(workbook,currentRows.map(row=>{
  const e=row.employee,p=row.period,v=row.provision,plan=v?V.provisionSchedule(v,RH.today()):null;
  const current=currentVacationForExcel(row,plan,RH.today());
  const editable=!row.launches.some(l=>l.status==='programado')&&(plan?plan.stage==='provisionadas':row.uncovered>0);
  const right=Number(p.direito??30);
  return {editable,maxGozo:right,maxAbono:Math.max(0,Math.min(10,Math.floor(right/3)-provisionSold(p))),
   labels:[RH.cleanCpf(e.cpf)||'',registrationCnpj(e),e.nome,e.unidade||'',e.setor||'',periodLabel(p),V.format(periodDeadline(p)),new Date(planningCutoff(p)+'T00:00:00Z'),current?V.format(current.start):null,current?.gozo,current?.abono],
   reference:{employee:e.id,period:p.inicio,id:v?.id??null,version:v?.updated_at??null}};
 }));
 const teamRows=teamVacationRows();
 await RHFeriasPlanilha.addTeamSheet(workbook,teamRows,V.format(RH.today()));
 const url=URL.createObjectURL(new Blob([await workbook.xlsx.writeBuffer()],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
 const download=make('a');download.href=url;download.download='RH_Ferias_'+year+(month?'_'+month.slice(5):'')+'.xlsx';download.click();
 setTimeout(()=>URL.revokeObjectURL(url),60000);
 message('Excel exportado com '+teamRows.length+' colaboradores em Equipe de férias. Para importar, use Preencher provisões.');
}
function provisionSold(p){
 return Number(p.abono_base||0)+launches.filter(l=>p.id&&l.periodo_id===p.id&&l.status!=='cancelado')
  .reduce((sum,l)=>sum+Number(l.dias_abono||0),0);
}
function setupImport(){
 const input=$('importFile'),dialog=$('importDialog'),status=$('importStatus'),summary=$('importSummary'),apply=$('applyImport'),close=$('closeImport');
 $('importExcel').onclick=()=>input.click();
 close.onclick=()=>dialog.close();
 input.onchange=async()=>{
  const file=input.files?.[0];input.value='';
  if(!file)return;
  apply.hidden=true;summary.replaceChildren();status.textContent='Conferindo a planilha…';dialog.showModal();
  try{
   if(!window.ExcelJS)throw Error('O leitor de Excel não carregou. Atualize a página.');
   if(file.size>10*1024*1024)throw Error('Selecione um Excel de até 10 MB.');
   await refresh();
   const workbook=new ExcelJS.Workbook();
   await workbook.xlsx.load(await file.arrayBuffer());
   const review=RHFeriasPlanilha.rows(workbook,V.parse);
   const changes=[];
   for(const row of review.entries){
    const {ref}=row;
    try{
     const e=employees.find(x=>x.id===ref.employee),p=e&&periodInfo(e,ref.period);
     if(!p||e.data_desligamento&&e.data_desligamento<RH.today())throw Error('Colaborador ativo ou período não encontrado.');
     const current=activeProvision(e,p.inicio),plan=current&&V.provisionSchedule(current,RH.today());
     const start=row.start??plan?.start,gozo=row.gozo??plan?.gozo,abono=row.abono??plan?.abono??0;
     if(plan&&start===plan.start&&gozo===plan.gozo&&abono===plan.abono){review.ignored++;continue;}
     if((current?.id??null)!==ref.id||(current?.updated_at??null)!==ref.version)throw Error('Os dados mudaram desde a exportação. Exporte uma planilha atualizada.');
     if(plan&&plan.stage!=='provisionadas')throw Error('A provisão já começou. Revise-a no sistema.');
     if(!start||!gozo)throw Error('Preencha o início e os dias de gozo.');
     if(start<RH.today())throw Error('A data de início já passou.');
     const allowed=V.vacationStartAllowed(start);
     if(!allowed.allowed)throw Error(allowed.reason);
     const total=V.provisionDays(gozo,abono,p.right,provisionSold(p));
     changes.push({label:e.nome+' · '+V.format(start)+' · '+gozo+' dias de gozo · '+abono+' de abono',
      payload:{id:current?.id??null,expected_updated_at:current?.updated_at??null,funcionario_id:e.id,
       periodo_inicio:p.inicio,periodo_fim:p.fim,data_inicio:start,dias_provisionados:total,dias_abono:abono,observacao:current?.observacao??'',linha:row.index}});
    }catch(error){review.errors.push('Linha '+row.index+' · '+error.message);}
   }
   status.textContent=changes.length+' alterações · '+review.ignored+' linhas preservadas · '+review.errors.length+' erros';
   summary.replaceChildren(...[...review.errors,...changes.map(change=>change.label)].map(label=>make('li',label)));
   if(review.errors.length||!changes.length||!dialog.open)return;
   apply.hidden=false;
   apply.onclick=async()=>{
    apply.disabled=true;close.disabled=true;
    try{
     await RH.result(client.rpc('rh_vacation_provision_import',{p_rows:changes.map(change=>change.payload)}));
     dialog.close();
     message(changes.length+' provisões importadas. '+review.ignored+' linhas preservadas.');
     await refresh();
    }catch(error){status.textContent=error.message||String(error);}
    finally{apply.disabled=false;close.disabled=false;}
   };
  }catch(error){status.textContent=error.message||String(error);}
 };
}
function fillEmployeeOptions(){const el=$('employeeChoice'),previous=el.value;el.replaceChildren(new Option('Selecione um colaborador',''),...employees.slice().sort((a,b)=>a.nome.localeCompare(b.nome,'pt-BR')).map(e=>new Option(e.nome,e.id)));requestAnimationFrame(()=>{el.value=previous;});}
function allowedDateAtOrAfter(from){let d=from;for(let i=0;i<45;i++,d=V.addDays(d,1))if(V.vacationStartAllowed(d).allowed)return d;return '';}
function defaultStart(){const wanted=month?month+'-01':year+'-01-01',today=RH.today(),from=wanted<today?today:wanted;return allowedDateAtOrAfter(from);}
function openEditor(e,p,existing=null){editingProvision=existing;pendingEmployee=e;pendingPeriod=p;const form=$('provisionForm');form.reset();form.elements.id.value=existing?.id||'';$('dialogTitle').textContent=existing?'Editar provisão':'Nova provisão';$('employeeChoice').value=e.id;populatePeriods(e,existing?.periodo_inicio||p.inicio);$('provisionDate').value=existing?.data_inicio||defaultStart();$('provisionDays').value=existing?V.provisionSchedule(existing,RH.today()).gozo:(p.direito??30);$('provisionAbono').value=existing?.dias_abono??0;$('observation').value=existing?.observacao||'';$('formError').hidden=true;$('dialogEmployeeInfo').textContent=[e.funcao,e.setor,e.unidade,companyLabel(e)].filter(Boolean).join(' · ');syncAccrual();$('editDialog').showModal();}
function populatePeriods(e,selected){const select=$('periodChoice'),options=periodsFor(e);select.replaceChildren(...options.map(p=>new Option(periodLabel(p),p.inicio)));if(!options.some(p=>p.inicio===selected)){const special=periods.find(p=>p.funcionario_id===e.id&&p.inicio===selected);if(special)select.add(new Option(periodLabel(special),special.inicio));}const defaultPeriod=options.find(p=>p.fim>=RH.today())||options.at(-1);select.value=selected||defaultPeriod?.inicio||'';}
function syncProvisionPreview(){
 const start=V.parse($('provisionDate').value),gozo=Number($('provisionDays').value),abono=Number($('provisionAbono').value);
 $('provisionPreview').textContent=start&&Number.isInteger(gozo)&&gozo>0&&gozo<=30?'Fim previsto: '+V.format(V.addDays(start,gozo-1))+' · Retorno: '+V.format(V.addDays(start,gozo))+' · Total: '+(gozo+abono)+' dias':'Informe a data e os dias de gozo para calcular o retorno.';
}
function syncAccrual(){syncProvisionPreview();const e=employees.find(x=>x.id===$('employeeChoice').value),info=e&&periodInfo(e,$('periodChoice').value);if(!info){$('accrualInfo').textContent='Selecione o colaborador e o período.';return;}const future=info.inicio>RH.today();$('accrualInfo').textContent='Adquirido até hoje: '+info.accrued+' de '+info.right+' dias. Saldo do período: '+info.actualBalance+' dias.'+(future?' Este período ainda não começou; você pode planejar os dias que estarão disponíveis até a data programada.':'');}
async function save(event){event.preventDefault();const e=employees.find(x=>x.id===$('employeeChoice').value),info=e&&periodInfo(e,$('periodChoice').value),start=$('provisionDate').value,days=Number($('provisionDays').value);if(!e||!info)throw Error('Selecione um colaborador e período aquisitivo.');const allowed=V.vacationStartAllowed(start);if(!allowed.allowed)throw Error(allowed.reason+' Escolha uma data de segunda a quarta-feira que não seja feriado nacional.');const abono=Number($('provisionAbono').value),total=V.provisionDays(days,abono,info.right,provisionSold(info));const payload={id:$('provisionForm').elements.id.value||undefined,funcionario_id:e.id,periodo_inicio:info.inicio,periodo_fim:info.fim,data_inicio:start,dias_provisionados:total,dias_abono:abono,observacao:$('observation').value.trim()};$('saveForm').disabled=true;try{const result=await client.rpc('rh_vacation_provision_mutate',{p_action:'salvar',p_payload:payload});if(result.error)throw result.error;$('editDialog').close();message('Provisão salva. O saldo real de férias permanece inalterado.');await refresh();}catch(error){$('formError').textContent=error.message||String(error);$('formError').hidden=false;}finally{$('saveForm').disabled=false;}}
async function refresh(){const names=['funcionarios_epi','empresas','rh_ferias_periodos','rh_ferias_lancamentos','rh_ferias_provisoes'];[employees,companies,periods,launches,provisions]=await Promise.all(names.map(t=>RH.fetchAll(client,t,'*','id')));refreshFilterOptions();fillEmployeeOptions();render();}
function openBlankEditor(){editingProvision=null;pendingEmployee=null;pendingPeriod=null;$('provisionForm').reset();$('provisionForm').elements.id.value='';$('dialogTitle').textContent='Nova provisão';$('dialogEmployeeInfo').textContent='Escolha cuidadosamente o colaborador e o período aquisitivo.';$('employeeChoice').value='';$('periodChoice').replaceChildren(new Option('Selecione o colaborador primeiro',''));$('provisionDate').value='';$('provisionDays').value=30;$('provisionAbono').value=0;syncProvisionPreview();$('accrualInfo').textContent='Selecione o colaborador e o período.';$('formError').hidden=true;$('editDialog').showModal();}
function annualDeadline(){return V.addDays(String(Number(year)+1)+'-01-31',CONCESSION_LEAD_DAYS);}
function setup(){const d=month?new Date(month+'-01T12:00:00Z'):null;$('title').textContent=month?'Férias em '+d.toLocaleDateString('pt-BR',{month:'long',year:'numeric',timeZone:'UTC'}):'Férias em '+year;$('subtitle').textContent='Comece a planejar um mês antes de Conceder até. O limite interno é 34 dias corridos antes do vencimento oficial.';$('monthLabel').textContent=month?d.toLocaleDateString('pt-BR',{month:'long',year:'numeric',timeZone:'UTC'}):'Vencimentos até '+V.format(annualDeadline());const selectedYear=Number(year),currentYear=Number(RH.today().slice(0,4)),yearPicker=$('yearFilter');for(let y=Math.min(currentYear-10,selectedYear);y<=Math.max(currentYear+15,selectedYear);y++)yearPicker.append(new Option(String(y),String(y)));yearPicker.value=String(selectedYear);yearPicker.onchange=()=>{location.href='ferias-provisoes.html?ano='+encodeURIComponent(yearPicker.value);};filters.forEach(id=>$(id).addEventListener('change',render));$('filterSituation').addEventListener('change',render);$('clearFilters').onclick=()=>{filters.forEach(id=>$(id).values=[]);$('filterSituation').values=[];render();};$('exportExcel').onclick=()=>exportExcel().catch(error=>message(error.message,true));setupImport();$('newProvision').onclick=openBlankEditor;$('employeeChoice').addEventListener('change',()=>{const e=employees.find(x=>x.id===$('employeeChoice').value);if(e){populatePeriods(e);if(!$('provisionDate').value)$('provisionDate').value=defaultStart();syncAccrual();}else{$('periodChoice').replaceChildren(new Option('Selecione o colaborador primeiro',''));$('accrualInfo').textContent='Selecione o colaborador e o período.';}});$('periodChoice').onchange=syncAccrual;for(const id of ['provisionDate','provisionDays','provisionAbono'])$(id).addEventListener('input',syncProvisionPreview);$('closeDialog').onclick=()=>$('editDialog').close();$('cancelForm').onclick=()=>$('editDialog').close();$('closeVacationDetail').onclick=()=>$('vacationDetailDialog').close();$('provisionForm').onsubmit=event=>save(event).catch(error=>{$('formError').textContent=error.message||String(error);$('formError').hidden=false;});}
setup();(async()=>{try{profile=await RH.profile(client);await refresh();$('app').hidden=false;message('Dados carregados. Os filtros permitem selecionar mais de uma opção.');RH.watch(client,['funcionarios_epi','rh_ferias_periodos','rh_ferias_lancamentos','rh_ferias_provisoes'],()=>refresh().catch(error=>message(error.message,true)));}catch(error){message(error.message||String(error),true);}})();
