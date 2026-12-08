(function(){
  'use strict';
  const SUPABASE_URL='https://gcksbfstheavpfgcdndb.supabase.co';
  const SUPABASE_KEY='sb_publishable_UrTJ8_SyM3n800C4LZQWpw_5Ah8Ko98';
  const client=window.supabase.createClient(SUPABASE_URL,SUPABASE_KEY);
  const $=id=>document.getElementById(id), bucket='rh-vales';
  const money=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'});
  let employees=[],vales=[],installments=[],vehicles=[],activeUser=null,editing=null,editingVehicleId=null,selectedVehiclePlate=null,working=false,draftValeId=null;
  const esc=value=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const cents=value=>Math.round((Number(value)||0)*100);
  const formatMonth=value=>{const [y,m]=String(value||'').slice(0,7).split('-');if(!y||!m)return '';return new Intl.DateTimeFormat('pt-BR',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(Number(y),Number(m)-1,1));};
  const compDate=month=>month+'-01';
  function notify(message,error=false){const n=$('notice');n.textContent=message;n.classList.toggle('error',error);n.hidden=false;}
  function currentMonth(){return RH.today().slice(0,7);}
  function selectedMonth(){return $('competence').value||currentMonth();}
  function person(id){return employees.find(e=>e.id===id)||{nome:'Colaborador não encontrado',cpf:'',unidade:''};}
  function vale(id){return vales.find(v=>v.id===id);}
  function installmentsFor(id){return installments.filter(i=>i.vale_id===id);}
  function total(rows){return rows.reduce((sum,row)=>sum+cents(row.valor),0)/100;}
  const normalizePlate=value=>String(value||'').toUpperCase().replace(/\s+/g,'').trim();
  function vehicleFor(plate){const normalized=normalizePlate(plate);return vehicles.find(item=>normalizePlate(item.placa)===normalized)||null;}
  function renderVehicleOptions(query=''){
    const term=normalizePlate(query),matches=vehicles.filter(item=>!term||normalizePlate(item.placa).includes(term)||String(item.modelo||'').toLocaleLowerCase('pt-BR').includes(query.trim().toLocaleLowerCase('pt-BR'))).slice(0,30),box=$('vehicleOptions');
    box.innerHTML=matches.length?matches.map(item=>'<button type="button" class="vehicle-option" role="option" data-vehicle-select="'+esc(item.id)+'"><strong>'+esc(item.placa)+'</strong><small>'+esc(item.modelo||'Modelo ainda não informado')+'</small></button>').join(''):'<p class="employee-empty">Nenhum veículo encontrado. Você pode cadastrar uma placa nova.</p>';
    box.hidden=false;$('vehiclePlate').setAttribute('aria-expanded','true');
  }
  function selectVehicle(id){const selected=vehicles.find(item=>item.id===id);if(!selected)return;selectedVehiclePlate=selected.placa;$('vehiclePlate').value=selected.placa;$('vehicleModel').value=selected.modelo||'';$('vehicleOptions').hidden=true;$('vehiclePlate').setAttribute('aria-expanded','false');}
  function renderEmployeeOptions(query=''){
    const term=query.trim().toLocaleLowerCase('pt-BR'),matches=employees.filter(e=>!term||[e.nome,e.setor,e.funcao,e.cpf].some(value=>String(value||'').toLocaleLowerCase('pt-BR').includes(term))).slice(0,50),box=$('employeeOptions');
    box.innerHTML=matches.length?matches.map(e=>'<button type="button" class="employee-option" role="option" data-employee="'+esc(e.id)+'"><strong>'+esc(e.nome)+'</strong><small>'+esc(e.setor||'Setor não informado')+' · '+esc(e.funcao||'Função não informada')+'</small><small class="employee-cpf">CPF '+esc(e.cpf||'não informado')+(e.data_desligamento?' · desligado':'')+'</small></button>').join(''):'<p class="employee-empty">Nenhum colaborador encontrado.</p>';
    box.hidden=false;$('employeeSearch').setAttribute('aria-expanded','true');
  }
  function selectEmployee(id){const selected=employees.find(e=>e.id===id);if(!selected)return;$('employee').value=selected.id;$('employeeSearch').value=selected.nome;$('employeeOptions').hidden=true;$('employeeSearch').setAttribute('aria-expanded','false');}
  function currentFilter(){const search=$('search').value.trim().toLowerCase(),type=$('typeFilter').value;return row=>{const v=vale(row.vale_id),e=v&&person(v.funcionario_id);return (!type||type==='todos'||v?.tipo===type)&&(!search||[e?.nome,e?.cpf,v?.titulo,v?.observacao].join(' ').toLowerCase().includes(search));};}
  async function refresh(){
    const notice=$('notice');notice.hidden=true;
    try{
      const auth=await RH.profile(client);if(auth.status!=='admin')throw Error('A área de vales é restrita a administradores.');
      const session=await RH.result(client.auth.getSession());activeUser=session.session?.user?.id||null;
      const [e,v,i,catalog]=await Promise.all([
        RH.fetchAll(client,'funcionarios_epi','id,nome,cpf,unidade,setor,funcao,data_desligamento','nome'),
        RH.fetchAll(client,'rh_vales','*','created_at'),
        RH.fetchAll(client,'rh_vale_parcelas','*','competencia'),
        RH.fetchAll(client,'rh_veiculos','id,placa,modelo,created_at,updated_at','placa')
      ]);
      employees=e;vales=v;installments=i;vehicles=catalog;
      if(!$('competence').value)$('competence').value=currentMonth();
      render();
      $('app').hidden=false;
    }catch(error){notify(error.message||'Não foi possível carregar os vales.',true);}
  }
  function render(){
    const month=selectedMonth(),date=compDate(month),pending=installments.filter(i=>i.status==='pendente');
    const monthRows=pending.filter(i=>i.competencia===date),futureRows=pending.filter(i=>i.competencia>date);
    $('monthTotal').textContent=money.format(total(monthRows));$('monthCount').textContent=monthRows.length+' parcelas pendentes';
    $('futureTotal').textContent=money.format(total(futureRows));$('futureCount').textContent=futureRows.length+' parcelas futuras';
    $('openTotal').textContent=money.format(total(pending));$('openCount').textContent=pending.length+' parcelas pendentes';
    $('competenceLabel').textContent='Competência de '+formatMonth(month);
    const filter=currentFilter(),rows=installments.filter(i=>i.competencia===date).filter(i=>{const v=vale(i.vale_id),e=v&&person(v.funcionario_id);const search=$('search').value.trim().toLowerCase(),type=$('typeFilter').value;return (!type||type==='todos'||v?.tipo===type)&&(!search||[e?.nome,e?.cpf,v?.titulo,v?.observacao].join(' ').toLowerCase().includes(search));}).sort((a,b)=>person(vale(a.vale_id)?.funcionario_id).nome.localeCompare(person(vale(b.vale_id)?.funcionario_id).nome,'pt-BR'));
    $('installmentCount').textContent=rows.length+' itens';$('noInstallments').hidden=rows.length>0;
    $('installments').innerHTML=rows.map(row=>{
      const v=vale(row.vale_id),e=person(v?.funcionario_id),state=row.status==='descontado'?'Descontado':row.status==='cancelado'?'Cancelado':'Pendente';
      return '<tr><td><strong>'+esc(e.nome)+'</strong><small>'+esc(e.cpf||'')+(e.unidade?' · '+esc(e.unidade):'')+'</small></td><td><strong>'+esc(v?.titulo||'Vale')+'</strong></td><td><span class="type-badge type-'+esc(v?.tipo||'vale')+'">'+esc(v?.tipo==='multa'?'Multa':v?.tipo==='outro'?'Outro':'Vale')+'</span></td><td>'+row.numero+' / '+(v?.qtd_parcelas||'—')+'</td><td><strong>'+money.format(Number(row.valor)||0)+'</strong></td><td><span class="state-badge state-'+esc(row.status)+'">'+state+'</span></td><td><div class="table-actions"><button class="vale-action" data-edit="'+row.vale_id+'" type="button">Editar</button>'+(row.status!=='cancelado'?'<button class="vale-action mark" data-toggle="'+row.id+'" type="button">'+(row.status==='descontado'?'Reabrir':'Marcar descontado')+'</button>':'')+'</div></td></tr>';
    }).join('');
    const filtered=vales.filter(v=>{const e=person(v.funcionario_id),search=$('search').value.trim().toLowerCase(),type=$('typeFilter').value;return (!type||type==='todos'||v.tipo===type)&&(!search||[e.nome,e.cpf,v.titulo,v.observacao].join(' ').toLowerCase().includes(search));}).sort((a,b)=>b.created_at.localeCompare(a.created_at));
    $('valeCount').textContent=filtered.length+' registros';$('noRecords').hidden=filtered.length>0;
    $('records').innerHTML=filtered.map(v=>{
      const e=person(v.funcionario_id),parts=installmentsFor(v.id),open=parts.filter(p=>p.status==='pendente'),next=open.sort((a,b)=>a.competencia.localeCompare(b.competencia))[0],label=v.tipo==='multa'?'Multa':v.tipo==='outro'?'Outro':'Vale';
      const waiting=v.tipo==='multa'&&v.status_multa==='aguardando_boleto';
      const statusText=waiting?'Aguardando boleto':v.tipo==='multa'?'Boleto recebido · desconto programado':next?'Desconto programado':'Quitado';
      const vehicle=vehicleFor(v.placa_veiculo),infra=v.tipo==='multa'?'<p>Veículo <strong>'+esc(v.placa_veiculo||'—')+'</strong>'+(vehicle?.modelo?' · '+esc(vehicle.modelo):'')+' · infração em '+new Date(v.data_infracao+'T00:00:00').toLocaleDateString('pt-BR')+' · auto '+esc(v.numero_auto||'não informado')+' · código '+esc(v.codigo_infracao||'—')+'</p>':'';
      const summary=waiting?'':`<p><strong>${money.format(Number(v.valor_total)||0)}</strong> · ${v.qtd_parcelas} parcela(s) · ${open.length} pendente(s)</p>`;
      return `<article class="vale-record">
        <div class="record-heading"><h3>${esc(v.titulo)}</h3><span class="type-badge type-${esc(v.tipo)}">${label}</span></div>
        <div class="record-details">
          <p><strong>${esc(e.nome)}</strong> · ${esc(e.cpf||'CPF não cadastrado')}${e.unidade?' · '+esc(e.unidade):''}${e.funcao?' · '+esc(e.funcao):''}</p>
          ${infra}${summary}
        </div>
        <div class="record-meta">
          <span class="count-badge">${statusText}</span>
          ${next?`<span class="record-competence">Próxima competência: ${formatMonth(next.competencia)}</span>`:''}
        </div>
        <div class="record-actions">
          ${v.anexo_path?`<button class="vale-action" data-file="${esc(v.id)}" type="button">Ver comprovante</button>`:''}
          ${v.boleto_path?`<button class="vale-action" data-boleto="${esc(v.id)}" type="button">Abrir boleto</button>`:''}
          <button class="vale-action" data-edit="${esc(v.id)}" type="button">${waiting?'Completar boleto':'Editar'}</button>
          <button class="vale-action danger" data-delete="${esc(v.id)}" type="button">Excluir</button>
        </div>
      </article>`;
    }).join('');
    const waitingTickets=vales.filter(v=>v.tipo==='multa'&&v.status_multa==='aguardando_boleto');
    $('pendingTickets').hidden=!waitingTickets.length;$('pendingTicketCount').textContent=waitingTickets.length+' multa(s)';
    $('pendingTicketList').innerHTML=waitingTickets.map(v=>{const e=person(v.funcionario_id);return '<article class="ticket-row"><div><strong>'+esc(e.nome)+' · '+esc(v.placa_veiculo)+'</strong><span>'+esc(v.titulo)+' · infração em '+new Date(v.data_infracao+'T00:00:00').toLocaleDateString('pt-BR')+' · auto '+esc(v.numero_auto||'não informado')+'</span></div><button type="button" class="vale-action" data-edit="'+esc(v.id)+'">Completar quando chegar boleto</button></article>';}).join('');
  }
  function updateTypeFields(){const multa=$('type').value==='multa';$('multaFields').hidden=!multa;$('employeeLabel').textContent=multa?'Motorista responsável':'Colaborador';$('titleLabel').textContent=multa?'Descrição da multa':'Nome do vale / motivo';$('title').placeholder=multa?'Ex.: excesso de velocidade, estacionamento':'Ex.: vale emergencial';$('ticketNotice').hidden=!multa||$('ticketStatus').value!=='aguardando_boleto';const waiting=multa&&$('ticketStatus').value==='aguardando_boleto';$('amountField').hidden=waiting;$('installmentsField').hidden=waiting;$('competenceField').hidden=waiting;$('competenceHelp').hidden=waiting;$('boletoField').hidden=!multa||waiting;$('boletoCurrent').hidden=waiting||!editing?.boleto_path;$('removeBoletoWrap').hidden=waiting||!editing?.boleto_path;$('amount').required=!waiting;$('installmentsTotal').required=!waiting;$('firstCompetence').required=!waiting;$('boleto').required=multa&&!waiting&&!editing?.boleto_path;$('vehiclePlate').required=multa;$('vehicleModel').required=multa;}
  function openForm(id){
    editing=id?vale(id):null;draftValeId=editing?.id||crypto.randomUUID();const f=$('valeForm');f.reset();$('formError').hidden=true;$('formTitle').textContent=editing?(editing.tipo==='multa'?'Editar multa':'Editar vale'):'Novo lançamento';$('saveVale').textContent=editing?'Salvar alterações':'Salvar lançamento';
    $('employee').value=editing?.funcionario_id||'';$('employeeSearch').value=editing?person(editing.funcionario_id).nome:'';$('employeeOptions').hidden=true;$('employeeSearch').setAttribute('aria-expanded','false');
    $('type').value=editing?.tipo||'vale';$('title').value=editing?.titulo||'';$('amount').value=editing?.valor_total??'';$('installmentsTotal').value=editing?.qtd_parcelas||1;$('firstCompetence').value=(editing?.primeira_competencia||compDate(currentMonth())).slice(0,7);$('notes').value=editing?.observacao||'';$('attachment').value='';$('removeAttachment').checked=false;
    $('vehiclePlate').value=editing?.placa_veiculo||'';selectedVehiclePlate=editing?.placa_veiculo||null;$('vehicleModel').value=vehicleFor(editing?.placa_veiculo)?.modelo||'';$('vehicleOptions').hidden=true;$('vehiclePlate').setAttribute('aria-expanded','false');$('infractionDate').value=editing?.data_infracao||'';$('infractionNumber').value=editing?.numero_auto||'';$('infractionCode').value=editing?.codigo_infracao||'';$('ticketStatus').value=editing?.status_multa||'aguardando_boleto';$('boleto').value='';$('removeBoleto').checked=false;
    $('boletoCurrent').hidden=!editing?.boleto_path;$('boletoCurrent').innerHTML=editing?.boleto_path?'<span>Boleto atual: '+esc(editing.boleto_nome||'arquivo')+'</span> <button class="vale-action" data-open-edit-boleto type="button">Abrir boleto</button>':'';$('removeBoletoWrap').hidden=!editing?.boleto_path;
    $('attachmentCurrent').hidden=!editing?.anexo_path;$('attachmentCurrent').innerHTML=editing?.anexo_path?'<span>Comprovante atual: '+esc(editing.anexo_nome||'anexo')+'</span> <button class="vale-action" data-open-edit-file type="button">Abrir comprovante</button>':'';$('removeAttachmentWrap').hidden=!editing?.anexo_path;
    updateTypeFields();$('valeDialog').showModal();
  }
  async function validateAttachment(file){
    if(!file||file.size<1)throw Error('Selecione um arquivo com conteúdo.');
    if(file.size>10*1024*1024)throw Error('O arquivo deve ter até 10 MB.');
    const h=new Uint8Array(await file.slice(0,12).arrayBuffer());
    let mime,ext;
    if(h.length>=5&&String.fromCharCode(...h.slice(0,5))==='%PDF-'){mime='application/pdf';ext='pdf';}
    else if(h.length>=3&&h[0]===255&&h[1]===216&&h[2]===255){mime='image/jpeg';ext='jpg';}
    else if(h.length>=8&&[137,80,78,71,13,10,26,10].every((v,i)=>h[i]===v)){mime='image/png';ext='png';}
    else if(h.length>=12&&String.fromCharCode(...h.slice(0,4))==='RIFF'&&String.fromCharCode(...h.slice(8,12))==='WEBP'){mime='image/webp';ext='webp';}
    else throw Error('Formato inválido. Anexe um arquivo PDF, JPG, PNG ou WebP.');
    if(file.type&&file.type!=='application/octet-stream'&&file.type!==mime)throw Error('O conteúdo do arquivo não corresponde ao formato informado.');
    return {mime,ext};
  }
  const drivePath=path=>/^drive\/[0-9a-f]{64}$/.test(path||'');
  async function valeDriveUrl(item,kind){
    const {data,error}=await client.rpc('rh_vale_drive_open_id',{p_vale_id:item.id,p_kind:kind});
    if(error||!/^[A-Za-z0-9_-]{10,200}$/.test(data||''))throw Error('Não foi possível obter o link do '+(kind==='boleto'?'boleto':'comprovante')+' no Drive.');
    return 'https://drive.google.com/file/d/'+data+'/view';
  }
  async function openValeAttachment(item,kind){
    const label=kind==='boleto'?'boleto':'comprovante',path=kind==='boleto'?item?.boleto_path:item?.anexo_path;
    if(!path)throw Error('Este lançamento não tem '+label+' anexado.');
    const tab=window.open('about:blank','_blank');if(!tab)throw Error('Permita abrir uma nova aba para consultar o '+label+'.');
    tab.opener=null;
    try{
      let url;
      if(drivePath(path)){
        url=await valeDriveUrl(item,kind);
      }else{
        const {data,error}=await client.storage.from(bucket).createSignedUrl(path,120);
        if(error||!data?.signedUrl)throw Error('Não foi possível abrir o '+label+'.');
        url=data.signedUrl;
      }
      tab.location.href=url;
    }catch(e){tab.close();throw e;}
  }
  const openFile=item=>openValeAttachment(item,'anexo'),openBoleto=item=>openValeAttachment(item,'boleto');
  async function uploadValeAttachment(file,proof,valeId,employeeId,kind){
    const bytes=new Uint8Array(await file.arrayBuffer());
    const sha256=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(x=>x.toString(16).padStart(2,'0')).join('');
    let binary='';for(let p=0;p<bytes.length;p+=32768)binary+=String.fromCharCode(...bytes.subarray(p,p+32768));
    const name=file.name.trim().slice(0,255).trim();
    const {data,error}=await client.functions.invoke('vales-evidence',{body:{vale_id:valeId,funcionario_id:employeeId,
      kind,name,mime:proof.mime,size:file.size,sha256,base64:btoa(binary)}});
    if(error){
      let why='';try{why=(await error.context.json()).error||'';}catch(_){}
      throw Error(why||'Não foi possível salvar o '+(kind==='boleto'?'boleto':'comprovante')+' no Drive do RH.');
    }
    const d=data?.arquivo;
    if(!d||!drivePath(d.path)||d.name!==name||d.mime!==proof.mime||d.size!==file.size)throw Error('O Drive não confirmou o arquivo. Selecione o mesmo arquivo para tentar de novo.');
    return d;
  }
  async function saveVale(event){
    event.preventDefault();if(working)return;$('formError').hidden=true;if(!$('employee').value){$('formError').textContent='Pesquise e selecione um colaborador na lista.';$('formError').hidden=false;$('employeeSearch').focus();return;}working=true;$('saveVale').disabled=true;let vehicleSaveWarning='';
    try{
      const id=draftValeId||editing?.id||crypto.randomUUID(),employeeId=$('employee').value,file=$('attachment').files[0],remove=$('removeAttachment').checked,boletoFile=$('boleto').files[0],removeBoleto=$('removeBoleto').checked;
      let attachment=editing?{path:editing.anexo_path,name:editing.anexo_nome,mime:editing.anexo_mime,size:editing.anexo_size}:{path:null,name:null,mime:null,size:null};
      let boleto=editing?{path:editing.boleto_path,name:editing.boleto_nome,mime:editing.boleto_mime,size:editing.boleto_size}:{path:null,name:null,mime:null,size:null};
      if(remove)attachment={path:null,name:null,mime:null,size:null};
      if(removeBoleto)boleto={path:null,name:null,mime:null,size:null};
      const multa=$('type').value==='multa',waiting=multa&&$('ticketStatus').value==='aguardando_boleto',value=waiting?null:Number($('amount').value);
      if(!waiting&&(!Number.isFinite(value)||value<=0||Math.abs(value*100-Math.round(value*100))>.00001))throw Error('Informe um valor válido com até duas casas decimais.');
      if(multa&&!waiting&&!boleto.path&&!boletoFile)throw Error('Anexe o boleto da multa antes de programar o desconto em folha.');
      const payload={p_id:id,p_funcionario_id:employeeId,p_titulo:$('title').value.trim(),p_tipo:$('type').value,p_valor_total:value,p_qtd_parcelas:waiting?0:Number($('installmentsTotal').value),p_primeira_competencia:waiting?null:compDate($('firstCompetence').value),p_observacao:$('notes').value.trim(),p_anexo_path:attachment.path,p_anexo_nome:attachment.name,p_anexo_mime:attachment.mime,p_anexo_size:attachment.size,p_placa_veiculo:multa?normalizePlate($('vehiclePlate').value):null,p_data_infracao:multa?$('infractionDate').value:null,p_numero_auto:multa?$('infractionNumber').value.trim():null,p_codigo_infracao:multa?$('infractionCode').value.trim():null,p_status_multa:multa?$('ticketStatus').value:null,p_boleto_path:multa&&!waiting?boleto.path:null,p_boleto_nome:multa&&!waiting?boleto.name:null,p_boleto_mime:multa&&!waiting?boleto.mime:null,p_boleto_size:multa&&!waiting?boleto.size:null};
      if(editing&&editing.funcionario_id!==employeeId&&((drivePath(attachment.path)&&!file)||(multa&&!waiting&&drivePath(boleto.path)&&!boletoFile)))
        throw Error('Ao mudar o colaborador, reanexe os documentos já salvos no Drive para que fiquem na pasta correta, ou desvincule os que não se aplicam.');
      const docType=file?await validateAttachment(file):null;
      const boletoType=multa&&!waiting&&boletoFile?await validateAttachment(boletoFile):null;
      if(docType){attachment=await uploadValeAttachment(file,docType,id,employeeId,'anexo');Object.assign(payload,{p_anexo_path:attachment.path,p_anexo_nome:attachment.name,p_anexo_mime:attachment.mime,p_anexo_size:attachment.size});}
      if(boletoType){boleto=await uploadValeAttachment(boletoFile,boletoType,id,employeeId,'boleto');Object.assign(payload,{p_boleto_path:boleto.path,p_boleto_nome:boleto.name,p_boleto_mime:boleto.mime,p_boleto_size:boleto.size});}
      const saved=await client.rpc('rh_save_vale_multa',payload);if(saved.error)throw saved.error;
      if(multa){const modelUpdate=await client.from('rh_vales').update({modelo_veiculo:$('vehicleModel').value.trim()}).eq('id',id).select();if(modelUpdate.error)vehicleSaveWarning=' A multa foi salva, mas não foi possível atualizar o catálogo de veículos: '+modelUpdate.error.message;}
      $('valeDialog').close();await refresh();if(vehicleSaveWarning)notify(vehicleSaveWarning.trim(),true);else if(multa&&waiting)notify('Notificação registrada como aguardando boleto.');else notify(editing?'Lançamento atualizado.':multa?'Multa recebida e parcelas programadas.':'Vale cadastrado.');
    }catch(error){$('formError').textContent=error.message||'Não foi possível salvar o lançamento.';$('formError').hidden=false;}
    finally{working=false;$('saveVale').disabled=false;}
  }
  async function toggleInstallment(id){if(working)return;working=true;try{const row=installments.find(i=>i.id===id);if(!row)return;const next=row.status==='descontado'?'pendente':'descontado';const q=client.from('rh_vale_parcelas').update({status:next,descontado_em:next==='descontado'?new Date().toISOString():null}).eq('id',id).select();await RH.result(q,true);await refresh();notify(next==='descontado'?'Parcela marcada como descontada.':'Parcela voltou para pendente.');}catch(error){notify(error.message||'Não foi possível atualizar a parcela.',true);}finally{working=false;}}
  function renderVehicleManager(){const term=$('vehicleManagerSearch').value.trim().toLocaleLowerCase('pt-BR'),rows=vehicles.filter(item=>!term||[item.placa,item.modelo].some(value=>String(value||'').toLocaleLowerCase('pt-BR').includes(term)));$('vehicleManagerCount').textContent=vehicles.length+' veículo(s)';$('vehicleManagerList').innerHTML=rows.map(item=>'<article class="vehicle-manager-row"><div><strong>'+esc(item.placa)+'</strong><small>'+esc(item.modelo||'Modelo não informado')+'</small></div><div class="vehicle-manager-actions"><button type="button" class="vale-action" data-vehicle-edit="'+esc(item.id)+'">Editar</button><button type="button" class="vale-action danger" data-vehicle-delete="'+esc(item.id)+'">Excluir</button></div></article>').join('');$('noManagedVehicles').hidden=rows.length>0;}
  function resetVehicleForm(){editingVehicleId=null;$('vehicleForm').reset();$('vehicleFormError').hidden=true;$('saveVehicle').textContent='Adicionar veículo';$('cancelVehicleEdit').hidden=true;}
  function openVehicleManager(){resetVehicleForm();$('vehicleManagerSearch').value='';renderVehicleManager();$('vehicleDialog').showModal();}
  async function saveVehicle(event){event.preventDefault();if(working)return;working=true;$('saveVehicle').disabled=true;$('vehicleFormError').hidden=true;const wasEditing=!!editingVehicleId;try{const plate=normalizePlate($('manageVehiclePlate').value),model=$('manageVehicleModel').value.trim();if(!plate)throw Error('Informe a placa do veículo.');if(!model)throw Error('Informe o modelo do veículo.');const fields={placa:plate,modelo:model,updated_at:new Date().toISOString()},result=editingVehicleId?await client.from('rh_veiculos').update(fields).eq('id',editingVehicleId).select().single():await client.from('rh_veiculos').insert(fields).select().single();if(result.error)throw result.error;resetVehicleForm();await refresh();renderVehicleManager();notify(wasEditing?'Veículo atualizado.':'Veículo cadastrado.');}catch(error){$('vehicleFormError').textContent=error.message||'Não foi possível salvar o veículo.';$('vehicleFormError').hidden=false;}finally{working=false;$('saveVehicle').disabled=false;}}
  function editVehicle(id){const item=vehicles.find(vehicle=>vehicle.id===id);if(!item)return;editingVehicleId=item.id;$('manageVehiclePlate').value=item.placa;$('manageVehicleModel').value=item.modelo||'';$('vehicleFormError').hidden=true;$('saveVehicle').textContent='Salvar veículo';$('cancelVehicleEdit').hidden=false;$('manageVehiclePlate').focus();}
  async function deleteVehicle(id){const item=vehicles.find(vehicle=>vehicle.id===id);if(!item||!confirm('Excluir '+item.placa+' · '+(item.modelo||'modelo não informado')+' do cadastro de veículos? Multas já registradas manterão a placa.'))return;try{const result=await client.from('rh_veiculos').delete().eq('id',id).select();await RH.result(result,true);if(editingVehicleId===id)resetVehicleForm();await refresh();renderVehicleManager();notify('Veículo excluído do cadastro.');}catch(error){notify(error.message||'Não foi possível excluir o veículo.',true);}}
  async function deleteVale(id){const v=vale(id);if(!v||!confirm('Excluir “'+v.titulo+'” e todas as parcelas? Esta ação não pode ser desfeita.'))return;try{await RH.result(client.from('rh_vales').delete().eq('id',id).select(),true);await refresh();notify('Vale excluído.');}catch(error){notify(error.message||'Não foi possível excluir o vale.',true);}}
  async function exportExcel(){
    if(!window.XLSX){notify('Não foi possível carregar o gerador de Excel. Atualize a página e tente novamente.',true);return;}
    const month=selectedMonth(),date=compDate(month),rows=installments.filter(i=>i.competencia===date&&i.status==='pendente').sort((a,b)=>person(vale(a.vale_id)?.funcionario_id).nome.localeCompare(person(vale(b.vale_id)?.funcionario_id).nome,'pt-BR'));
    if(!rows.length){notify('Não há parcelas pendentes nesta competência para exportar.',true);return;}
    const button=$('export');
    if(button.disabled)return;
    button.disabled=true;
    try{
      const valesDoRelatorio=new Map(rows.map(row=>[row.vale_id,vale(row.vale_id)]));
      const boletosNoDrive=[...valesDoRelatorio.values()].filter(v=>drivePath(v?.boleto_path));
      const links=new Map(await Promise.all(boletosNoDrive.map(async v=>[v.id,await valeDriveUrl(v,'boleto')])));
      const details=rows.map(i=>{const v=vale(i.vale_id),e=person(v?.funcionario_id);return {'Colaborador':e.nome,'CPF':e.cpf||'','Unidade':e.unidade||'','Tipo':v?.tipo==='multa'?'Multa':v?.tipo==='outro'?'Outro desconto':'Vale','Vale / motivo':v?.titulo||'','Placa':v?.placa_veiculo||'','Modelo do veículo':v?.modelo_veiculo||vehicleFor(v?.placa_veiculo)?.modelo||'','Data da infração':v?.data_infracao?new Date(v.data_infracao+'T00:00:00').toLocaleDateString('pt-BR'):'','Auto de infração':v?.numero_auto||'','Código da infração':v?.codigo_infracao||'','Boleto anexado':links.get(i.vale_id)||'','Parcela':i.numero+' / '+(v?.qtd_parcelas||''),'Competência da folha':formatMonth(i.competencia),'Valor da parcela':Number(i.valor)||0,'Observação':v?.observacao||''};});
      const wb=XLSX.utils.book_new(),ws=XLSX.utils.json_to_sheet(details);ws['!cols']=[{wch:32},{wch:18},{wch:20},{wch:18},{wch:34},{wch:12},{wch:28},{wch:17},{wch:24},{wch:18},{wch:28},{wch:12},{wch:22},{wch:19},{wch:42}];
      const header=Object.keys(details[0]);header.forEach((_,c)=>{const cell=XLSX.utils.encode_cell({r:0,c});if(ws[cell])ws[cell].s={font:{bold:true,color:{rgb:'FFFFFF'}},fill:{fgColor:{rgb:'102C38'}},alignment:{vertical:'center'}};});
      const boletoColumn=header.indexOf('Boleto anexado');
      details.forEach((detail,index)=>{
        const url=detail['Boleto anexado'];
        if(!url)return;
        const cell=ws[XLSX.utils.encode_cell({r:index+1,c:boletoColumn})];
        cell.l={Target:url,Tooltip:'Abrir boleto no Google Drive'};
        cell.s={font:{color:{rgb:'0563C1'},underline:true}};
      });
      XLSX.utils.book_append_sheet(wb,ws,'Descontos');const summary=[['Relatório de vales · RH PRIME'],['Competência',formatMonth(month)],['Parcelas pendentes',rows.length],['Total da competência',total(rows)],['Gerado em',new Date().toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'})]];const sums=XLSX.utils.aoa_to_sheet(summary);sums['!cols']=[{wch:27},{wch:34}];XLSX.utils.book_append_sheet(wb,sums,'Resumo');
      XLSX.writeFile(wb,'vales_DP_'+month+'.xlsx',{bookType:'xlsx',compression:true});const antigos=[...valesDoRelatorio.values()].filter(v=>v?.boleto_path&&!drivePath(v.boleto_path)).length;
      notify('Relatório Excel gerado com '+rows.length+' parcela(s).'+(antigos?' '+antigos+' boleto(s) antigo(s) ainda sem link no Drive.':''));
    }catch(error){notify(error.message||'Não foi possível exportar o relatório.',true);}
    finally{button.disabled=false;}
  }
  $('newVale').addEventListener('click',()=>openForm(null));$('refresh').addEventListener('click',refresh);$('export').addEventListener('click',exportExcel);$('competence').addEventListener('change',render);$('search').addEventListener('input',render);$('typeFilter').addEventListener('change',render);$('valeForm').addEventListener('submit',saveVale);$('type').addEventListener('change',updateTypeFields);$('ticketStatus').addEventListener('change',updateTypeFields);
  $('employeeSearch').addEventListener('focus',()=>renderEmployeeOptions($('employeeSearch').value));$('employeeSearch').addEventListener('input',()=>{$('employee').value='';renderEmployeeOptions($('employeeSearch').value);});
  $('employeeSearch').addEventListener('keydown',event=>{if(event.key==='ArrowDown'){event.preventDefault();if($('employeeOptions').hidden)renderEmployeeOptions($('employeeSearch').value);$('employeeOptions').querySelector('.employee-option')?.focus();}else if(event.key==='Escape'){$('employeeOptions').hidden=true;$('employeeSearch').setAttribute('aria-expanded','false');}else if(event.key==='Enter'&&!$('employeeOptions').hidden){const first=$('employeeOptions').querySelector('[data-employee]');if(first){event.preventDefault();selectEmployee(first.dataset.employee);}}});
  $('manageVehicles').addEventListener('click',openVehicleManager);$('closeVehicleDialog').addEventListener('click',()=>$('vehicleDialog').close());$('vehicleForm').addEventListener('submit',saveVehicle);$('cancelVehicleEdit').addEventListener('click',resetVehicleForm);$('vehicleManagerSearch').addEventListener('input',renderVehicleManager);
  $('vehiclePlate').addEventListener('focus',()=>renderVehicleOptions($('vehiclePlate').value));$('vehiclePlate').addEventListener('input',()=>{if(selectedVehiclePlate&&normalizePlate($('vehiclePlate').value)!==normalizePlate(selectedVehiclePlate)){$('vehicleModel').value='';selectedVehiclePlate=null;}renderVehicleOptions($('vehiclePlate').value);});
  $('vehiclePlate').addEventListener('keydown',event=>{if(event.key==='ArrowDown'){event.preventDefault();if($('vehicleOptions').hidden)renderVehicleOptions($('vehiclePlate').value);$('vehicleOptions').querySelector('.vehicle-option')?.focus();}else if(event.key==='Escape'){$('vehicleOptions').hidden=true;$('vehiclePlate').setAttribute('aria-expanded','false');}else if(event.key==='Enter'&&!$('vehicleOptions').hidden){const first=$('vehicleOptions').querySelector('[data-vehicle-select]');if(first){event.preventDefault();selectVehicle(first.dataset.vehicleSelect);}}});
  $('closeDialog').addEventListener('click',()=>$('valeDialog').close());$('cancelDialog').addEventListener('click',()=>$('valeDialog').close());
  document.addEventListener('click',event=>{
    const employeeOption=event.target.closest('[data-employee]');if(employeeOption){selectEmployee(employeeOption.dataset.employee);return;}
    if(!event.target.closest('#employeePicker')){$('employeeOptions').hidden=true;$('employeeSearch').setAttribute('aria-expanded','false');}
    const vehicleOption=event.target.closest('[data-vehicle-select]');if(vehicleOption){selectVehicle(vehicleOption.dataset.vehicleSelect);return;}
    if(!event.target.closest('#vehiclePicker')){$('vehicleOptions').hidden=true;$('vehiclePlate').setAttribute('aria-expanded','false');}
    const vehicleEdit=event.target.closest('[data-vehicle-edit]');if(vehicleEdit){editVehicle(vehicleEdit.dataset.vehicleEdit);return;}
    const vehicleDelete=event.target.closest('[data-vehicle-delete]');if(vehicleDelete){deleteVehicle(vehicleDelete.dataset.vehicleDelete);return;}
    const edit=event.target.closest('[data-edit]');if(edit){openForm(edit.dataset.edit);return;}
    const remove=event.target.closest('[data-delete]');if(remove){deleteVale(remove.dataset.delete);return;}
    const toggle=event.target.closest('[data-toggle]');if(toggle){toggleInstallment(toggle.dataset.toggle);return;}
    const file=event.target.closest('[data-file]');if(file){openFile(vale(file.dataset.file)).catch(e=>notify(e.message,true));return;}
    const boleto=event.target.closest('[data-boleto]');if(boleto){openBoleto(vale(boleto.dataset.boleto)).catch(e=>notify(e.message,true));return;}
    if(event.target.closest('[data-open-edit-file]')){if(editing)openFile(editing).catch(e=>notify(e.message,true));return;}
    if(event.target.closest('[data-open-edit-boleto]')){if(editing)openBoleto(editing).catch(e=>notify(e.message,true));return;}
  });
  window.addEventListener('keydown',event=>{if(event.key==='Escape'&&$('valeDialog').open)$('valeDialog').close();if(event.key==='Escape'&&$('vehicleDialog').open)$('vehicleDialog').close();});
  let stopWatch=null;window.addEventListener('beforeunload',()=>stopWatch?.(),{once:true});
  refresh().then(()=>{if(!$('app').hidden)stopWatch=RH.watch(client,['rh_vales','rh_vale_parcelas','rh_veiculos'],refresh);});
})();
