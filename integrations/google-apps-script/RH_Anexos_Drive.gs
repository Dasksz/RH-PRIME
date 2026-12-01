/*
 * Arquiva fotos de vales/multas e comprovantes de ponto na pasta do colaborador.
 * Depende de RH_Drive_Automacoes.gs no mesmo projeto.
 * Instalação: revisar os escopos e executar instalarArquivamentoAnexosDriveRH uma vez.
 */
function subpastaArquivoDriveRH(parentId,name){
 const parent=pastaDriveRH(parentId),matches=filhosDriveRH(parent.id).filter(f=>f.mimeType==='application/vnd.google-apps.folder'&&f.name===name);
 if(matches.length>1)throw Error('Há mais de uma pasta '+name+' na pasta do colaborador. Revise antes de arquivar.');
 if(matches.length===1)return matches[0];
 return apiDriveRH('files','post',{name:name,mimeType:'application/vnd.google-apps.folder',parents:[parent.id]},{fields:'id,name,mimeType,parents'});
}
function nomeSeguroAnexoDriveRH(name){
 const safe=String(name||'documento').replace(/[\\/:*?"<>|\u0000-\u001f]/g,' ').replace(/\s+/g,' ').trim();
 return safe.slice(0,240)||'documento';
}
function carregarObjetoAnexoRH(job){
 const props=PropertiesService.getScriptProperties(),base=props.getProperty('SUPABASE_URL'),key=props.getProperty('SUPABASE_KEY');
 if(!base||!key)throw Error('Configure SUPABASE_URL e SUPABASE_KEY nas propriedades do Apps Script.');
 const path=String(job.source_path||'').split('/').map(encodeURIComponent).join('/');
 const response=UrlFetchApp.fetch(base.replace(/\/$/,'')+'/storage/v1/object/authenticated/'+encodeURIComponent(job.source_bucket)+'/'+path,{headers:Object.assign({apikey:key},key.startsWith('sb_secret_')?{}:{Authorization:'Bearer '+key}),muteHttpExceptions:true});
 if(response.getResponseCode()!==200)throw Error('Arquivo privado indisponível no armazenamento (HTTP '+response.getResponseCode()+').');
 const blob=response.getBlob(),bytes=blob.getBytes();
 if(!bytes.length||bytes.length>10485760)throw Error('Anexo vazio ou maior que 10 MB.');
 return bytes;
}
function pastaDestinoAnexoRH(job,settings){
 const employees=bancoDriveRH('funcionarios_epi','get','id=eq.'+encodeURIComponent(job.funcionario_id)+'&select=id,nome,data_desligamento');
 if(employees.length!==1)throw Error('Colaborador não encontrado.');
 const links=bancoDriveRH('rh_drive_links','get','funcionario_id=eq.'+encodeURIComponent(job.funcionario_id)+'&select=folder_id,template_pending');
 if(links.length!==1||links[0].template_pending)throw Error('A pasta do colaborador ainda não está vinculada no Drive.');
 const employeeFolder=pastaDriveRH(links[0].folder_id),allowedRoots=[settings.active_folder_id,settings.former_folder_id];
 if(!(employeeFolder.parents||[]).some(id=>allowedRoots.includes(id)))throw Error('A pasta vinculada está fora das raízes configuradas.');
 return subpastaArquivoDriveRH(employeeFolder.id,job.category);
}
function enviarAnexoAoDriveRH(job,targetId,bytes){
 const matches=listarDriveRH("appProperties has { key='rh_archive_queue_id' and value='"+job.id+"' }");
 if(matches.length>1)throw Error('Há cópias duplicadas deste anexo no Drive.');
 const digest=Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,bytes).map(b=>('0'+((b+256)%256).toString(16)).slice(-2)).join('');
 let file=matches[0];
 if(!file){
  const init=UrlFetchApp.fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true',{method:'post',headers:{Authorization:'Bearer '+ScriptApp.getOAuthToken(),'Content-Type':'application/json','X-Upload-Content-Type':job.mime},payload:JSON.stringify({name:nomeSeguroAnexoDriveRH(job.filename),parents:[targetId],appProperties:{rh_archive_queue_id:job.id,rh_employee_id:job.funcionario_id,rh_archive_sha256:digest}}),muteHttpExceptions:true});
  if(init.getResponseCode()<200||init.getResponseCode()>=300)throw Error('Não foi possível iniciar o envio ao Drive.');
  const uploadUrl=init.getAllHeaders().Location||init.getAllHeaders().location;
  if(typeof uploadUrl!=='string'||!uploadUrl.startsWith('https://www.googleapis.com/'))throw Error('Destino de envio do Drive inválido.');
  const sent=UrlFetchApp.fetch(uploadUrl,{method:'put',headers:{Authorization:'Bearer '+ScriptApp.getOAuthToken()},contentType:job.mime,payload:bytes,muteHttpExceptions:true});
  if(sent.getResponseCode()<200||sent.getResponseCode()>=300)throw Error('O Drive não confirmou o recebimento do anexo.');
  file=JSON.parse(sent.getContentText());
 }
 const verified=apiDriveRH('files/'+idDriveRH(file.id),'get',undefined,{fields:'id,name,mimeType,size,parents,trashed,appProperties'});
 if(verified.trashed||verified.mimeType!==job.mime||Number(verified.size)!==bytes.length||verified.appProperties?.rh_archive_queue_id!==job.id||verified.appProperties?.rh_archive_sha256!==digest||!(verified.parents||[]).includes(targetId))throw Error('Não foi possível confirmar o arquivo e a pasta no Drive.');
 return verified;
}
function processarAnexosDriveRH(){
 const lock=LockService.getScriptLock();if(!lock.tryLock(1000))return;
 try{
  const settings=bancoDriveRH('rh_automation_settings','get','id=eq.true')[0];
  if(!settings||!settings.drive_enabled)return;
  const jobs=bancoDriveRH('rh_drive_archive_queue','get','status=eq.queued&next_attempt_at=lte.'+encodeURIComponent(new Date().toISOString())+'&order=queued_at.asc&limit=10');
  for(const job of jobs){
   const current=bancoDriveRH('rh_drive_archive_queue','patch','id=eq.'+encodeURIComponent(job.id)+'&status=eq.queued',{status:'processing',attempts:Number(job.attempts||0)+1,updated_at:new Date().toISOString()});
   if(!current.length)continue;
   try{
    const target=pastaDestinoAnexoRH(job,settings),bytes=carregarObjetoAnexoRH(job),file=enviarAnexoAoDriveRH(job,target.id,bytes);
    bancoDriveRH('rh_drive_archive_queue','patch','id=eq.'+encodeURIComponent(job.id),{status:'complete',drive_file_id:file.id,drive_url:'https://drive.google.com/file/d/'+file.id+'/view',last_error:null,updated_at:new Date().toISOString()});
   }catch(error){
    const attempts=Number(job.attempts||0)+1,permanent=attempts>=8;
    bancoDriveRH('rh_drive_archive_queue','patch','id=eq.'+encodeURIComponent(job.id),{status:permanent?'failed':'queued',next_attempt_at:new Date(Date.now()+Math.min(attempts*5,60)*60000).toISOString(),last_error:String(error.message||error).slice(0,500),updated_at:new Date().toISOString()});
   }
  }
 }finally{lock.releaseLock();}
}
function instalarArquivamentoAnexosDriveRH(){
 if(typeof apiDriveRH!=='function'||typeof bancoDriveRH!=='function')throw Error('Instale RH_Drive_Automacoes.gs no projeto.');
 const settings=bancoDriveRH('rh_automation_settings','get','id=eq.true')[0];
 if(!settings||!settings.drive_enabled)throw Error('Ative a integração do Drive no painel de automações.');
 validarRaizesDriveRH(settings);
 ScriptApp.getProjectTriggers().filter(t=>t.getHandlerFunction()==='processarAnexosDriveRH').forEach(t=>ScriptApp.deleteTrigger(t));
 ScriptApp.newTrigger('processarAnexosDriveRH').timeBased().everyMinutes(1).create();
 return {installed:true,handler:'processarAnexosDriveRH'};
}
