const dayMs=86400000;
const date=value=>new Date(value+'T00:00:00Z');
const iso=value=>value.toISOString().slice(0,10);
const add=(value,days)=>iso(new Date(+date(value)+days*dayMs));
function shiftMonth(value,months){
 const start=date(value),target=new Date(Date.UTC(start.getUTCFullYear(),start.getUTCMonth()+months,1));
 const last=new Date(Date.UTC(target.getUTCFullYear(),target.getUTCMonth()+1,0)).getUTCDate();
 target.setUTCDate(Math.min(start.getUTCDate(),last));
 return iso(target);
}
function parseAdmission(value){
 const raw=String(value??'').split('T')[0];
 const normalized=/^\d{2}\/\d{2}\/\d{4}$/.test(raw)?raw.split('/').reverse().join('-'):raw;
 if(!/^\d{4}-\d{2}-\d{2}$/.test(normalized))return null;
 const parsed=date(normalized);
 return !isNaN(parsed)&&iso(parsed)===normalized?normalized:null;
}
export function reportWindow(today){
 const start=today.slice(0,7)+'-01';
 return {start,end:add(shiftMonth(start,2),-1)};
}

export function reportRows(employees,periods,launches,provisions,today){
 const {start,end}=reportWindow(today);
 const within=d=>d>=start&&d<=end;
 const overlaps=(a,b)=>a&&b&&a<=end&&b>=start&&b>=today;
 const planned=[],pending=[];
 for(const employee of employees){
  const own=periods.filter(p=>p.funcionario_id===employee.id);
  const admission=parseAdmission(employee.admissao);
  if(admission){
   for(let year=0;year<100;year++){
    const from=shiftMonth(admission,year*12);
    if(from>end)break;
    if(!own.some(p=>p.inicio===from)){
     own.push({inicio:from,prazo_concessivo:add(shiftMonth(admission,(year+2)*12),-1),direito:30});
    }
   }
  }
  const employeeProvisions=provisions.filter(v=>v.funcionario_id===employee.id&&v.status==='ativa');
  for(const v of employeeProvisions){
   if(!own.some(p=>p.inicio===v.periodo_inicio))own.push({inicio:v.periodo_inicio,direito:30});
  }
  for(const p of own){
   const deadline=p.prazo_concessivo||add(shiftMonth(p.inicio,24),-1);
   const base={name:employee.nome,unit:employee.unidade||'',deadline,period:p.inicio};
   const entries=launches.filter(l=>p.id&&l.periodo_id===p.id&&l.status!=='cancelado');
   const provision=employeeProvisions.find(v=>v.periodo_inicio===p.inicio);
   const remaining=Number(p.direito??30)-Number(p.gozo_base||0)-Number(p.abono_base||0)-
    entries.filter(l=>l.status==='concluido').reduce((sum,l)=>sum+Number(l.dias_gozo||0)+Number(l.dias_abono||0),0);
   const scheduled=entries.filter(l=>l.status==='programado'&&l.inicio&&l.fim);
   for(const l of scheduled){
    if(overlaps(l.inicio,l.fim))planned.push({...base,start:l.inicio,end:l.fim,gozo:l.dias_gozo,abono:l.dias_abono||0,label:'Programadas'});
   }
   const abono=Number(provision?.dias_abono||0);
   const gozo=Number(provision?.dias_provisionados||0)-abono;
   const provisionEnd=provision&&gozo>0?add(provision.data_inicio,gozo-1):null;
   const linked=provision&&entries.some(l=>l.inicio===provision.data_inicio);
   if(remaining>0&&provision&&!linked&&overlaps(provision.data_inicio,provisionEnd)){
    planned.push({...base,start:provision.data_inicio,end:provisionEnd,gozo,abono,label:'Provisionadas'});
   }
   const booked=scheduled.reduce((sum,l)=>sum+Number(l.dias_gozo||0)+Number(l.dias_abono||0),0);
   const covered=provision&&!linked&&provisionEnd?gozo+abono:0;
   const missing=Math.max(0,remaining-Math.max(covered,booked));
   const planningDate=shiftMonth(deadline,-2),cutoff=shiftMonth(deadline,-1);
   if(missing&&(within(deadline)||within(cutoff)||within(planningDate))){
    pending.push({...base,due:missing,cutoff,label:within(deadline)?'Vencimento':within(cutoff)?'Limite de início':'Planejamento'});
   }
  }
 }
 const sortBy=(rows,key)=>rows.sort((a,b)=>a[key].localeCompare(b[key])||a.name.localeCompare(b.name,'pt-BR'));
 return {start,end,planned:sortBy(planned,'start'),pending:sortBy(pending,'deadline')};
}
