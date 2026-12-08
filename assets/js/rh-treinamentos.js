(function(){
 'use strict';
 const client=window.supabase.createClient('https://gcksbfstheavpfgcdndb.supabase.co','sb_publishable_UrTJ8_SyM3n800C4LZQWpw_5Ah8Ko98');
 window.RHNavigationClient=client;
 const $=id=>document.getElementById(id),el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;};
 const day=d=>new Intl.DateTimeFormat('pt-BR',{weekday:'long'}).format(RH.date(d)),fmt=d=>RH.date(d)?.toLocaleDateString('pt-BR')||'—';
 const working=d=>/^\d{4}-\d{2}-\d{2}$/.test(d)&&![0,6].includes(RH.date(d)?.getDay());
 const sessions=t=>t.etapas?.length?t.etapas:[{data:t.data_programada,horas:Number(t.carga_horaria)}],lastDate=t=>sessions(t).at(-1).data;
 const nextDay=d=>{const v=RH.date(d);do{v.setDate(v.getDate()+1);}while([0,6].includes(v.getDay()));return v.getFullYear()+'-'+String(v.getMonth()+1).padStart(2,'0')+'-'+String(v.getDate()).padStart(2,'0');};
 const mimeTypes={pdf:'application/pdf',jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',txt:'text/plain'};
 let trainings=[],companies=[],files=[],admin=false,busy=false,editing=null,detailId=null;
 function message(text,error=false){$('notice').textContent=text;$('notice').className=error?'error':'';}
 async function action(fn,errorId){if(busy)return;busy=true;document.body.classList.add('busy');const controls=[...document.querySelectorAll('button,dialog fieldset')].map(e=>[e,e.disabled]);controls.forEach(([e])=>e.disabled=true);try{if(errorId)$(errorId).textContent='';await fn();}catch(e){if(errorId)$(errorId).textContent=e.message;else message(e.message,true);}finally{busy=false;document.body.classList.remove('busy');controls.forEach(([e,state])=>e.disabled=state);$('pdf').disabled=!trainings.length;}}
 function visible(){const text=$('search').value.trim().toLocaleLowerCase('pt-BR');return trainings.filter(t=>(!$('year').value||sessions(t).some(p=>p.data.startsWith($('year').value)))&&(!$('status').value||($('status').value==='atrasado'?t.status==='agendado'&&lastDate(t)<RH.today():t.status===$('status').value))&&(!text||(t.nome+' '+t.publico_alvo).toLocaleLowerCase('pt-BR').includes(text))).sort((a,b)=>a.data_programada.localeCompare(b.data_programada)||a.nome.localeCompare(b.nome,'pt-BR'));}
 function state(t){return t.status==='concluido'?['Concluído','done']:lastDate(t)<RH.today()?['Revisar data','late']:['Agendado',''];}
 async function load(){trainings=await RH.fetchAll(client,'rh_trainings');const selected=$('year').value;$('year').replaceChildren(new Option('Todos os anos',''),...[...new Set(trainings.flatMap(t=>sessions(t).map(p=>p.data.slice(0,4))))].sort().map(y=>new Option(y,y)));$('year').value=[...$('year').querySelectorAll('option')].some(o=>o.value===selected)?selected:'';render();}
 function render(){const list=visible();$('scheduled').textContent=list.filter(t=>t.status==='agendado').length;$('completed').textContent=list.filter(t=>t.status==='concluido').length;$('overdue').textContent=list.filter(t=>t.status==='agendado'&&lastDate(t)<RH.today()).length;$('count').textContent=list.length+' treinamento'+(list.length===1?'':'s');$('rows').replaceChildren();
  for(const t of list){const row=el('tr'),date=el('td'),name=el('td'),actions=el('td'),buttons=el('div',undefined,'row-actions');
   sessions(t).forEach((part,index,all)=>{const block=el('div',undefined,'session-date');if(admin){const input=el('input');input.type='date';input.value=part.data;input.setAttribute('aria-label','Data '+(index+1)+' de '+t.nome);input.onchange=()=>action(async()=>{try{if(!working(input.value))throw Error('Escolha uma data de segunda a sexta-feira.');const etapas=sessions(t).map((p,i)=>({...p,data:i===index?input.value:p.data}));await save({...t,data_programada:etapas[0].data,etapas});await load();message('Data da etapa atualizada.');}catch(e){input.value=part.data;throw e;}});block.append(input);}else block.append(el('strong',fmt(part.data)));block.append(el('small',day(part.data)+' · '+part.horas+'h'+(all.length>1?' · etapa '+(index+1):'')));date.append(block);});
   name.append(el('span',t.nome,'training-name'),el('span',t.publico_alvo||'Público não informado','audience muted'));const [label,cls]=state(t),status=el('td');status.append(el('span',label,'badge '+cls));if(t.data_realizacao)status.append(el('small','Em '+fmt(t.data_realizacao)));
   const view=el('button','Registros','secondary');view.onclick=()=>action(()=>openDetail(t.id,false),'detailError');buttons.append(view);
   if(admin){const edit=el('button','Editar','secondary');edit.onclick=()=>openEditor(t);buttons.append(edit);if(t.status==='agendado'){const complete=el('button','Concluir');complete.onclick=()=>action(()=>openDetail(t.id,true),'detailError');buttons.append(complete);}}
   actions.append(buttons);row.append(date,name,el('td',t.modalidade),el('td',Number(t.carga_horaria)+'h'),status,actions);$('rows').append(row);
  }if(!list.length){const cell=el('td','Nenhum treinamento nestes filtros.');cell.colSpan=6;const row=el('tr');row.append(cell);$('rows').append(row);}
 }
 function attendanceDate(training,stage){
  return sessions(training).length===1&&training.data_realizacao?training.data_realizacao:stage.data;
 }
 function nearbyTrainings(today){
  const dayNumber=date=>Date.parse(date+'T00:00:00Z')/86400000;
  const center=dayNumber(today);
  return trainings.map(training=>({training,dates:sessions(training)
   .map(stage=>attendanceDate(training,stage))
   .filter(date=>Math.abs(dayNumber(date)-center)<=10).sort()}))
   .filter(item=>item.dates.length)
   .sort((a,b)=>a.dates[0].localeCompare(b.dates[0])||a.training.nome.localeCompare(b.training.nome,'pt-BR'));
 }
 $('attendance').onclick=()=>{
  const list=nearbyTrainings(RH.today());
  const select=$('attendanceTraining');
  select.replaceChildren(new Option('Selecione um treinamento',''),...list.map(({training,dates})=>
   new Option(training.nome+' · '+dates.map(fmt).join(', ')+' · '+training.modalidade,training.id)));
  $('attendanceError').textContent='';
  $('attendanceEmpty').hidden=!!list.length;
  select.disabled=!list.length;
  $('attendanceGenerate').disabled=!list.length;
  $('attendanceDialog').showModal();
 };
 $('attendanceForm').onsubmit=event=>{
  event.preventDefault();
  if(busy)return;
  const training=nearbyTrainings(RH.today()).find(item=>item.training.id===$('attendanceTraining').value)?.training;
  if(!training){$('attendanceError').textContent='Selecione um treinamento disponível.';return;}
  const printTab=window.open('about:blank','_blank');
  if(printTab)printTab.opener=null;
  action(async()=>{
   try{
    await downloadAttendance(training,printTab);
    $('attendanceDialog').close();
    message(printTab&&!printTab.closed?'Lista de presença baixada e aberta para impressão.':'Lista de presença baixada. Abra o PDF baixado para imprimir.');
   }catch(error){printTab?.close();throw error;}
  },'attendanceError');
 };
 async function downloadAttendance(training,printTab){
  if(typeof html2pdf!=='function'||!window.RHFichaPadrao)throw Error('O gerador de PDF não carregou. Atualize a página.');
  const stages=sessions(training),host=el('div'),documentPages=el('div',undefined,'attendance-document');
  const companyNames=companies.filter(company=>(training.empresas||[]).includes(company.id)).map(company=>company.nome);
  host.style.cssText='position:fixed;left:-12000px;top:0;width:190mm;';
  for(const [index,stage] of stages.entries()){
   const date=attendanceDate(training,stage);
   const page=el('section');page.setAttribute('data-ficha-pagina','');
   const heading=el('div',undefined,'attendance-heading');
   heading.append(el('p','RH PRIME · Segurança do Trabalho'),el('h2','Lista de presença'),el('h3',training.nome));
   page.append(heading,el('p',[
    fmt(date),stage.horas+'h',training.modalidade,
    stages.length>1?'Etapa '+(index+1)+' de '+stages.length:''
   ].filter(Boolean).join(' · ')));
   if(companyNames.length)page.append(el('p','Empresas: '+companyNames.join(' · ')));
   if(training.publico_alvo)page.append(el('p','Público-alvo: '+training.publico_alvo));
   page.append(el('p','Instrutor(a): ______________________________________________'));
   const table=el('table'),head=el('tr'),body=el('tbody');
   for(const label of ['Nome','CPF','Assinatura']){
    const cell=el('th',label);cell.scope='col';head.append(cell);
   }
   const thead=el('thead');thead.append(head);
   for(let index=0;index<20;index++){
    const row=el('tr');row.append(el('td'),el('td'),el('td'));body.append(row);
   }
   table.append(thead,body);page.append(table);documentPages.append(page);
  }
  const slug=training.nome.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/gi,'_').replace(/^_|_$/g,'').slice(0,80);
  const date=attendanceDate(training,stages[0]);
  host.append(documentPages);document.body.append(host);
  try{
   await RHFichaPadrao.savePdf(documentPages,{
    margin:10,filename:'Lista_Presenca_'+(slug||'Treinamento')+'_'+date+'.pdf',
    image:{type:'jpeg',quality:.98},html2canvas:{scale:2,backgroundColor:'#fff'},
    jsPDF:{unit:'mm',format:'a4',orientation:'portrait'}
   },pdf=>{
    if(!printTab||printTab.closed)return;
    const url=URL.createObjectURL(pdf.output('blob'));
    printTab.location.replace(url);
    window.setTimeout(()=>URL.revokeObjectURL(url),60000);
   });
  }finally{host.remove();}
 }
 function save(t){const parts=sessions(t);if(parts.some(p=>!working(p.data)))throw Error('Escolha uma data de segunda a sexta-feira para cada etapa.');if(parts.some((p,i)=>i>0&&p.data<=parts[i-1].data))throw Error('Cada etapa deve ocorrer em um dia posterior à anterior.');return RH.result(client.rpc('rh_save_training',{payload:{operacao_id:crypto.randomUUID(),id:t.id||null,versao:t.versao||null,nome:t.nome,data_programada:t.data_programada,status:t.status||'agendado',data_realizacao:t.data_realizacao||null,modalidade:t.modalidade,carga_horaria:Number(t.carga_horaria),publico_alvo:t.publico_alvo||'',observacoes:t.observacoes||'',empresas:t.empresas,etapas:sessions(t)}}),true);}
 function openEditor(t){editing=t;$('editForm').reset();$('editError').textContent='';$('editorTitle').textContent=t?'Editar treinamento':'Incluir treinamento';$('name').value=t?.nome||'';$('date').value=t?.data_programada||'';$('mode').value=t?.modalidade||'Online';$('hours').value=t?.carga_horaria||1;$('audience').value=t?.publico_alvo||'';$('notes').value=t?.observacoes||'';$('companies').replaceChildren(...companies.map(c=>{const label=el('label'),check=el('input');check.type='checkbox';check.value=c.id;check.checked=(t?.empresas||[4,5,6]).includes(c.id);label.append(check,el('span',c.nome+(c.cnpj?' · '+c.cnpj:'')));return label;}));buildSessions(t?sessions(t):null);$('editor').showModal();void checkTrainingDeletion(t);}
 async function checkTrainingDeletion(t){
  const button=$('deleteTraining'), note=$('deleteTrainingNote');
  const visible=Boolean(admin&&t?.id);
  button.hidden=note.hidden=!visible;button.disabled=true;note.textContent='';
  if(!visible)return;
  if(t.drive_folder_id){note.textContent='Não é possível excluir um treinamento com comprovantes.';return;}
  note.textContent='Verificando se há comprovantes…';
  try{
   const {count,error}=await client.from('rh_training_files').select('id',{head:true,count:'exact'}).eq('treinamento_id',t.id);
   if(editing!==t||!$('editor').open)return;
   if(error||count===null||count===undefined)throw Error('Verificação indisponível.');
   button.disabled=count!==0;
   note.textContent=count===0?'A exclusão remove este treinamento do cronograma.':'Não é possível excluir: há comprovante ou tentativa de envio registrada.';
  }catch(_){if(editing===t&&$('editor').open){button.disabled=true;note.textContent='Não foi possível verificar os comprovantes. Reabra o editor para tentar novamente.';}}
 }
 $('deleteTraining').onclick=()=>{
  const t=editing;
  if(!admin||!t?.id||$('deleteTraining').disabled||busy)return;
  if(!window.confirm('Excluir “'+t.nome+'” do cronograma?'))return;
  action(async()=>{
   await RH.result(client.rpc('rh_excluir_treinamento',{p_id:t.id,p_versao:t.versao}),true);
   $('editor').close();await load();message('Treinamento excluído do cronograma.');
  },'editError');
 };
 function buildSessions(existing){const total=Number($('hours').value),date=$('date').value;$('sessionDates').replaceChildren();if(!total||!date)return;let remaining=total,current=date;const parts=existing||[];for(let i=0;remaining>0&&i<250;i++){const hours=editing?.dia_integral?remaining:Math.min(4,remaining),label=el('label','Etapa '+(i+1)+' · '+hours+'h'),input=el('input');input.type='date';input.required=true;input.value=parts[i]?.data||current;input.dataset.hours=hours;input.setAttribute('aria-label','Data da etapa '+(i+1));input.onchange=()=>{if(i===0)$('date').value=input.value;};label.append(input);$('sessionDates').append(label);remaining=Math.round((remaining-hours)*100)/100;current=nextDay(input.value);}if(editing?.dia_integral)$('sessionDates').append(el('p','Operador de empilhadeira: realizado em um único dia.','small muted'));}
 function readSessions(){return [...document.querySelectorAll('#sessionDates input')].map(e=>({data:e.value,horas:Number(e.dataset.hours)}));}
 $('hours').onchange=() =>buildSessions();$('date').onchange=()=>buildSessions();
 $('editForm').onsubmit=e=>{e.preventDefault();action(async()=>{const selected=[...document.querySelectorAll('#companies input:checked')].map(e=>Number(e.value));if(!selected.length)throw Error('Selecione pelo menos uma empresa.');await save({...editing,nome:$('name').value,data_programada:$('date').value,modalidade:$('mode').value,carga_horaria:$('hours').value,publico_alvo:$('audience').value,observacoes:$('notes').value,empresas:selected,etapas:readSessions()});$('editor').close();await load();message('Treinamento salvo.');},'editError');};
 async function openDetail(id,complete){detailId=id;const t=trainings.find(t=>t.id===id);$('detailsTitle').textContent=t.nome;$('detailBody').replaceChildren();$('detailError').textContent='';$('progress').textContent='';$('completeForm').reset();$('completeForm').hidden=!(admin&&complete&&t.status==='agendado');$('actual').max=RH.today();$('actual').value=RH.today();$('completionNotes').value=t.observacoes||'';$('extraFiles').value='';
  const meta=el('div',undefined,'meta');for(const [label,value] of [['Programação',sessions(t).map((p,i)=>fmt(p.data)+' ('+p.horas+'h)'+(sessions(t).length>1?' · etapa '+(i+1):'')).join(' / ')],['Situação',state(t)[0]],['Modalidade',t.modalidade],['Carga horária',Number(t.carga_horaria)+' horas']]){const item=el('div');item.append(el('span',label),el('strong',value));meta.append(item);}$('detailBody').append(meta,el('p',t.publico_alvo,'description'));if(t.data_realizacao)$('detailBody').append(el('p','Realizado em '+fmt(t.data_realizacao)));if(t.observacoes)$('detailBody').append(el('p',t.observacoes,'description muted'));
  $('detailBody').append(el('p',companies.filter(c=>t.empresas.includes(c.id)).map(c=>c.nome).join(' · '),'small muted'));
  if(t.drive_folder_id&&/^[\w-]{10,150}$/.test(t.drive_folder_id)){const a=el('a','Abrir pasta no Drive','drive');a.href='https://drive.google.com/drive/folders/'+t.drive_folder_id;a.target='_blank';a.rel='noopener';$('detailBody').append(a);}
  $('attachments').hidden=t.status!=='concluido';$('uploadForm').hidden=!admin||t.status!=='concluido';if(t.status==='concluido')await loadFiles(id);if(!$('details').open)$('details').showModal();
 }
 async function loadFiles(id){files=await RH.result(client.from('rh_training_files').select('*').eq('treinamento_id',id).order('created_at'));$('fileList').replaceChildren();for(const f of files){const box=el('div',undefined,'file'),desc=el('div');desc.append(el('span',f.nome),el('small',f.status==='arquivado'?'Salvo no Drive':f.status==='falhou'?'Envio não concluído — selecione o mesmo arquivo para tentar novamente.':'Envio pendente — selecione o mesmo arquivo para concluir.'));box.append(desc);if(f.status==='arquivado'&&/^https:\/\/drive\.google\.com\//.test(f.drive_url||'')){const a=el('a','Abrir');a.href=f.drive_url;a.target='_blank';a.rel='noopener';box.append(a);}$('fileList').append(box);}if(!files.length)$('fileList').append(el('p','Nenhum comprovante anexado.','small muted'));}
 function validateFiles(list){if(list.length>10)throw Error('Selecione até 10 arquivos por envio.');for(const f of list){const ext=f.name.split('.').pop().toLowerCase();if(!mimeTypes[ext])throw Error('Formato não aceito: '+f.name);if(!f.size||f.size>10485760)throw Error('Cada arquivo deve ter entre 1 byte e 10 MB: '+f.name);}}
 async function upload(list,id){validateFiles(list);let done=0;for(const file of list){$('progress').textContent='Salvando '+(done+1)+' de '+list.length+': '+file.name;const bytes=new Uint8Array(await file.arrayBuffer()),hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(x=>x.toString(16).padStart(2,'0')).join(''),mime=mimeTypes[file.name.split('.').pop().toLowerCase()];const f=await RH.result(client.rpc('rh_prepare_training_file',{payload:{id:crypto.randomUUID(),treinamento_id:id,nome:file.name,mime,tamanho:file.size,sha256:hash}}),true);
   if(f.status!=='arquivado'){let raw='';for(let offset=0;offset<bytes.length;offset+=32768)raw+=String.fromCharCode(...bytes.subarray(offset,offset+32768));const {data,error}=await client.functions.invoke('training-evidence',{body:{file_id:f.id,base64:btoa(raw)}});if(error){let reason='';try{reason=(await error.context.json()).error||'';}catch(_){}throw Error(reason||'O envio não foi confirmado. Selecione o mesmo arquivo para tentar novamente.');}if(data?.arquivo?.status!=='arquivado')throw Error('O Drive não confirmou este arquivo. Tente novamente.');}done++;}
  $('progress').textContent=done+' arquivo'+(done===1?' salvo':'s salvos')+' no Drive.';await load();await loadFiles(id);
 }
 $('completeForm').onsubmit=e=>{e.preventDefault();action(async()=>{const list=[...$('completionFiles').files];validateFiles(list);const t=trainings.find(t=>t.id===detailId),saved=await save({...t,status:'concluido',data_realizacao:$('actual').value,observacoes:$('completionNotes').value});trainings=trainings.map(x=>x.id===saved.id?saved:x);$('completeForm').hidden=true;$('attachments').hidden=false;$('uploadForm').hidden=false;render();message('Treinamento concluído.');try{if(list.length)await upload(list,detailId);await openDetail(detailId,false);$('progress').textContent=list.length?'Treinamento concluído e comprovantes salvos no Drive.':'Conclusão registrada. Você pode adicionar comprovantes depois.';}catch(e){await loadFiles(detailId);throw Error('A conclusão foi registrada. '+e.message);}},'detailError');};
 $('uploadForm').onsubmit=e=>{e.preventDefault();action(async()=>{await upload([...$('extraFiles').files],detailId);$('extraFiles').value='';},'detailError');};
 document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>{if(!busy)b.closest('dialog').close();});document.querySelectorAll('dialog').forEach(d=>d.addEventListener('cancel',e=>{if(busy)e.preventDefault();}));
 $('new').onclick=()=>openEditor(null);$('refresh').onclick=()=>action(async()=>{await load();message('Cronograma atualizado.');});['year','status','search'].forEach(id=>$(id).addEventListener(id==='search'?'input':'change',render));
 function escape(text){const e=el('span',String(text||''));return e.innerHTML;}
 $('pdf').onclick=()=>action(async()=>{const list=visible().flatMap(t=>sessions(t).map((p,i,all)=>({...t,data_programada:p.data,carga_horaria:p.horas,nome:t.nome+(all.length>1?' - Etapa '+(i+1)+'/'+all.length:''),dia_integral:t.dia_integral}))).sort((a,b)=>a.data_programada.localeCompare(b.data_programada));if(!list.length)throw Error('Não há treinamentos nestes filtros.');if(typeof html2pdf!=='function')throw Error('O gerador de PDF não carregou. Atualize a página.');const host=el('div');host.style.cssText='position:fixed;left:-12000px;top:0;width:1060px;';const page=el('div');page.className='training-pdf';page.style.cssText='width:1060px;padding:24px;background:white;color:#17343f;font:11px/1.35 Arial,sans-serif;';
  const names=companies.filter(c=>list.some(t=>t.empresas.includes(c.id))).map(c=>escape(c.nome)+(c.cnpj?' · CNPJ '+escape(c.cnpj):'')).join('<br>');page.innerHTML='<h1 style="font-size:24px;margin:0 0 4px;color:#17343f">PRIME RH · Cronograma de treinamentos</h1><p style="color:#36525e;margin:0 0 12px">Segurança do Trabalho · '+fmt(list[0].data_programada)+' a '+fmt(list[list.length-1].data_programada)+'</p><p style="font-size:10px;margin:0 0 18px;color:#36525e">'+names+'</p><table style="width:100%;min-width:0;border-collapse:collapse"><thead><tr>'+['Data / dia','Treinamento','Modalidade','Carga','Público-alvo','Situação'].map(s=>'<th style="background:#e5eff0!important;color:#17343f!important;font-size:10px;text-align:left;padding:9px 7px">'+s+'</th>').join('')+'</tr></thead><tbody>'+list.map(t=>'<tr style="break-inside:avoid">'+[escape(fmt(t.data_programada))+'<br><span style="font-size:9px">'+escape(day(t.data_programada))+'</span>',escape(t.nome),escape(t.modalidade),Number(t.carga_horaria)+'h',escape(t.publico_alvo),t.status==='concluido'?'Concluído<br>'+fmt(t.data_realizacao):'Agendado'].map((s,i)=>'<td style="padding:6px 7px;border-bottom:1px solid #dce5e9!important;color:#17343f!important;background:white!important;font-size:'+(i===4?'10':'11')+'px;vertical-align:top;'+(i===0?'width:110px;':'')+'">'+s+'</td>').join('')+'</tr>').join('')+'</tbody></table><p style="font-size:9px;color:#526e7b;margin-top:16px">Emitido em '+fmt(RH.today())+' · Etapas de até 4 horas em dias úteis. Operador de empilhadeira: 8 horas em um dia, conforme programação. As datas podem ser ajustadas conforme a operação.</p>';
  // Preserve o viewport real: mudar sua largura no clone desloca o relatório centralizado e corta a coluna de datas.
  host.append(page);document.body.append(host);try{await html2pdf().set({margin:8,filename:'Cronograma_Treinamentos_'+list[0].data_programada+'_'+list[list.length-1].data_programada+'.pdf',image:{type:'jpeg',quality:.98},html2canvas:{scale:2,backgroundColor:'#ffffff',windowWidth:window.innerWidth,windowHeight:window.innerHeight},jsPDF:{unit:'mm',format:'a4',orientation:'landscape'},pagebreak:{mode:['css','legacy'],avoid:'tr'}}).from(page).toCanvas().get('canvas').then(canvas=>{const context=canvas.getContext('2d'),pixels=context.getImageData(0,0,canvas.width,canvas.height).data;let bottom=canvas.height-1;outer:for(;bottom>=0;bottom--){for(let x=8;x<canvas.width-8;x++){const i=(bottom*canvas.width+x)*4;if(pixels[i+3]>10&&(pixels[i]<240||pixels[i+1]<240||pixels[i+2]<240))break outer;}}const height=Math.min(canvas.height,bottom+24);if(height>0&&height<canvas.height){const copy=document.createElement('canvas');copy.width=canvas.width;copy.height=height;copy.getContext('2d').drawImage(canvas,0,0);canvas.height=height;canvas.getContext('2d').drawImage(copy,0,0);}}).save();message('PDF gerado com os filtros selecionados.');}finally{host.remove();}});
 (async()=>{try{const p=await RH.profile(client);admin=p.status==='admin';companies=await RH.fetchAll(client,'empresas','id,nome,cnpj');$('new').hidden=!admin;await load();$('app').hidden=false;$('pdf').disabled=false;$('attendance').disabled=false;message('');RH.watch(client,['rh_trainings'],()=>{if(!busy)load().catch(e=>message(e.message,true));});}catch(e){message(e.message,true);}})();
})();
