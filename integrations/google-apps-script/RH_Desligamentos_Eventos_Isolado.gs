// Projeto independente: não instalar no projeto compartilhado do RH.
const RH_NOTICE_WORKER_URL='https://gcksbfstheavpfgcdndb.supabase.co/functions/v1/rh-notice-drive-worker';
function doPost(e){return rhNoticeEventPost_(e);}
function doGet(){return rhNoticeEventResponse_('method_not_allowed');}
function erroDriveRH(r){return 'Drive HTTP '+r.getResponseCode();}
function apiDriveRH(path,method,body,params) {
  const q=Object.entries(Object.assign({supportsAllDrives:true},params||{})).map(([k,v])=>encodeURIComponent(k)+'='+encodeURIComponent(v)).join('&');
  const options={method:method||'get',muteHttpExceptions:true,headers:{Authorization:'Bearer '+ScriptApp.getOAuthToken(),'Content-Type':'application/json'}};
  if(body!==undefined) options.payload=JSON.stringify(body);
  const r=UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/'+path+'?'+q,options);
  if(r.getResponseCode()<200 || r.getResponseCode()>=300) throw Error(erroDriveRH(r));
  return r.getContentText()?JSON.parse(r.getContentText()):{};
}
function idDriveRH(id) { if(!/^[A-Za-z0-9_-]{10,200}$/.test(id||'')) throw Error('ID de pasta inválido'); return id; }
function listarDriveRH(query) {
  let token, rows=[];
  do { const r=apiDriveRH('files','get',undefined,{q:query+' and trashed=false',pageSize:1000,fields:'nextPageToken,files(id,name,mimeType,parents,appProperties)',includeItemsFromAllDrives:true,pageToken:token||''}); rows=rows.concat(r.files||[]);token=r.nextPageToken;}while(token);
  return rows;
}
function filhosDriveRH(id) { return listarDriveRH("'"+idDriveRH(id)+"' in parents"); }
function pastaDriveRH(id) {
 const f=apiDriveRH('files/'+idDriveRH(id),'get',undefined,{fields:'id,name,mimeType,parents,trashed,appProperties'});
 if(f.trashed || f.mimeType!=='application/vnd.google-apps.folder') throw Error('O ID informado não é uma pasta ativa.'); return f;
}
function nomeDriveRH(name) {return String(name||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]+/g,' ').trim();}
function candidatasPastaRH(folders,employee){
 const cpf=String(employee.cpf||'').replace(/\D/g,'');
 return folders.filter(f=>{
  const owner=(f.appProperties||{}).rh_employee_id;
  if(owner)return owner===employee.id;
  const ids=f.name.match(/(?<!\d)\d{3}\.?\d{3}\.?\d{3}-?\d{2}(?!\d)/g)||[];
  if(ids.length>1)throw Error('Pasta com múltiplos CPFs; vincule manualmente.');
  const folderCpf=ids.length?ids[0].replace(/\D/g,''):'';
  if(folderCpf && cpf && folderCpf!==cpf)return false;
  const name=ids.reduce((name,id)=>name.replace(id,''),f.name);
  return (cpf && cpf===folderCpf) || nomeDriveRH(name)===nomeDriveRH(employee.nome);
 });
}
function permissoesAtestadoRH(fileId){
 let token,permissions=[];
 do{
  const page=apiDriveRH('files/'+idDriveRH(fileId)+'/permissions','get',undefined,{pageSize:100,fields:'nextPageToken,permissions(type,role)',pageToken:token||''});
  permissions=permissions.concat(page.permissions||[]);token=page.nextPageToken;
 }while(token);
 if(permissions.some(p=>p.type==='anyone'||p.type==='domain'))throw Error('A pasta/arquivo de atestados tem compartilhamento público ou por domínio. Restrinja esse acesso no Drive e tente novamente');
}
function hashAtestadoRH(bytes){return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,bytes).map(b=>('0'+((b+256)%256).toString(16)).slice(-2)).join('');}
function validarBytesAtestadoRH(bytes,mime){
 const h=bytes.slice(0,8).map(b=>(b+256)%256);
 const valid=mime==='application/pdf'?h.length>=5&&[37,80,68,70,45].every((v,i)=>h[i]===v)
 :mime==='image/jpeg'?h.length>=3&&[255,216,255].every((v,i)=>h[i]===v)
 :mime==='image/png'?h.length===8&&[137,80,78,71,13,10,26,10].every((v,i)=>h[i]===v):false;
 if(!valid)throw Error('O conteúdo do atestado não corresponde a PDF, JPG ou PNG');
}
function rhNoticeEventResponse_(status) {
  return ContentService.createTextOutput(JSON.stringify({status:status}))
    .setMimeType(ContentService.MimeType.JSON);
}
function rhNoticeEventPost_(e) {
  const raw=e?.postData?.contents;
  if(typeof raw!=='string'||raw.length>512) return rhNoticeEventResponse_('unauthorized');
  let b;
  try{b=JSON.parse(raw);}catch(_){return rhNoticeEventResponse_('unauthorized');}
  if(!b || (b.mode!=='run' && b.mode!=='probe') || !Number.isSafeInteger(b.ts) ||
     Math.abs(Math.floor(Date.now()/1000)-b.ts)>180 || typeof b.nonce!=='string' ||
     !/^[0-9a-f]{32}$/.test(b.nonce) || typeof b.sig!=='string' ||
     !/^[0-9a-f]{64}$/.test(b.sig) || Object.keys(b).length!==4) return rhNoticeEventResponse_('unauthorized');
  const p=PropertiesService.getScriptProperties();
  const k=p.getProperty('RH_NOTICE_EVENT_HMAC_V1');
  if(!/^[0-9a-f]{64}$/.test(k||'')) return rhNoticeEventResponse_('unauthorized');
  const h=Utilities.computeHmacSha256Signature('rh-notice-drive-v1:'+b.mode+':'+b.ts+':'+b.nonce,k)
    .map(x=>('0'+(x&255).toString(16)).slice(-2)).join('');
  let diff=0; for(let i=0;i<64;i++) diff|=h.charCodeAt(i)^b.sig.charCodeAt(i);
  if(diff) return rhNoticeEventResponse_('unauthorized');
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(500)) return rhNoticeEventResponse_('busy');
  try {
    const cache=CacheService.getScriptCache();
    const nonceKey='notice_wake_'+b.nonce;
    if(cache.get(nonceKey)) return rhNoticeEventResponse_('duplicate');
    cache.put(nonceKey,'1',420);
    if(b.mode==='probe'){
      // Read-only validation of the institutional Drive and database connection.
      const settings=noticeWorker_({op:'probe'});
      if(!settings?.folder || !DriveApp.getRootFolder().getId())return rhNoticeEventResponse_('retry');
      const folder=pastaDriveRH(settings.folder);
      if(folder.id!==settings.folder)return rhNoticeEventResponse_('retry');
      p.setProperty('RH_NOTICE_EVENT_PROBE_V1',new Date().toISOString());
      return rhNoticeEventResponse_('ready');
    }
    const summary=processarLoteDesligamentoRH_(true);
    return rhNoticeEventResponse_(summary);
  }catch(_){return rhNoticeEventResponse_('retry');}
  finally{lock.releaseLock();}
}

function configurarChaveProjetoDesligamentosRH(){
 const p=PropertiesService.getScriptProperties(),token=p.getProperty('RH_NOTICE_BOOTSTRAP_V1');
 if(!/^[0-9a-f]{64}$/.test(token||''))throw Error('Informe o código temporário nas propriedades.');
 const r=UrlFetchApp.fetch(RH_NOTICE_WORKER_URL,{method:'post',contentType:'application/json',payload:JSON.stringify({op:'bootstrap',token:token}),muteHttpExceptions:true,followRedirects:false});
 if(r.getResponseCode()!==200)throw Error('Não foi possível configurar a rota: HTTP '+r.getResponseCode());
 const k=JSON.parse(r.getContentText()).key;
 if(!/^[0-9a-f]{64}$/.test(k||''))throw Error('Chave inválida.');
 p.setProperty('RH_NOTICE_EVENT_HMAC_V1',k);
 p.deleteProperty('RH_NOTICE_BOOTSTRAP_V1');
 DriveApp.getRootFolder().getId(); // Garante o escopo do Drive na implantação.
 console.log('Chave configurada e acesso ao Drive autorizado.');
}
function noticeWorker_(body){
 const key=PropertiesService.getScriptProperties().getProperty('RH_NOTICE_EVENT_HMAC_V1');
 if(!/^[0-9a-f]{64}$/.test(key||''))throw Error('Chave de integração indisponível');
 const raw=JSON.stringify(body),ts=Math.floor(Date.now()/1000);
 const sig=Utilities.computeHmacSha256Signature('rh-notice-worker-v1:'+ts+':'+raw,key).map(x=>('0'+(x&255).toString(16)).slice(-2)).join('');
 const r=UrlFetchApp.fetch(RH_NOTICE_WORKER_URL,{method:'post',contentType:'application/json',payload:raw,headers:{'X-RH-Time':String(ts),'X-RH-Signature':sig},muteHttpExceptions:true,followRedirects:false});
 if(r.getResponseCode()!==200)throw Error('Banco HTTP '+r.getResponseCode());
 return body.op==='bytes'?r.getBlob().getBytes():JSON.parse(r.getContentText());
}
function noticePickFolder_(job,ctx){
 if(ctx.template_pending)throw Error('Pasta ainda em preparação');
 const rootIds=[idDriveRH(ctx.active_folder_id),idDriveRH(ctx.former_folder_id)];
 let employee;
 if(ctx.linked_folder)employee=pastaDriveRH(ctx.linked_folder);
 else{
  const folders=rootIds.flatMap(id=>filhosDriveRH(id)).filter(f=>f.mimeType==='application/vnd.google-apps.folder');
  const matches=candidatasPastaRH(folders,{id:job.id,nome:ctx.nome,cpf:ctx.cpf});
  if(matches.length!==1)throw Error('Pasta do colaborador não localizada com segurança');
  employee=pastaDriveRH(matches[0].id);
 }
 if(employee.appProperties?.rh_employee_id&&employee.appProperties.rh_employee_id!==job.id)throw Error('Pasta vinculada a outro colaborador');
 if(employee.parents?.length!==1||!rootIds.includes(employee.parents[0]))throw Error('Pasta do colaborador fora das raízes autorizadas');
 const dirs=filhosDriveRH(employee.id).filter(f=>f.mimeType==='application/vnd.google-apps.folder'&&nomeDriveRH(f.name)==='RESCISAO');
 if(dirs.length!==1)throw Error('Pasta RESCISÃO não localizada com segurança');
 const dest=pastaDriveRH(dirs[0].id);
 if(dest.parents?.length!==1||dest.parents[0]!==employee.id||nomeDriveRH(dest.name)!=='RESCISAO')throw Error('Localização da pasta RESCISÃO mudou');
 permissoesAtestadoRH(dest.id);
 return dest.id;
}
function noticeImport_(job,lease){
 const ctx=noticeWorker_(Object.assign({op:'context'},lease));
 if(!ctx?.storage_path || !/^.{1,255}$/.test(ctx.filename||'') || !['application/pdf','image/jpeg','image/png'].includes(job.mime))throw Error('Documento inválido');
 const dest=noticePickFolder_(job,ctx);
 const bytes=noticeWorker_(Object.assign({op:'bytes'},lease));
 if(bytes.length!==Number(job.size)||!bytes.length||bytes.length>10485760)throw Error('Tamanho inválido');
 validarBytesAtestadoRH(bytes,job.mime);
 const sha=hashAtestadoRH(bytes),source='rh_termination_document_source';
 const siblings=filhosDriveRH(dest);
 const matches=siblings.filter(f=>f.appProperties?.[source]===ctx.storage_path||f.name===ctx.filename||f.id===job.file);
 if(matches.length>1)throw Error('Mais de um arquivo corresponde ao documento; requer revisão');
 let file=matches[0];
 if(job.file&&!file)throw Error('Arquivo antigo está fora do destino; requer revisão');
 if(!file){
  const init=UrlFetchApp.fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true',{method:'post',headers:{Authorization:'Bearer '+ScriptApp.getOAuthToken(),'Content-Type':'application/json','X-Upload-Content-Type':job.mime},payload:JSON.stringify({name:ctx.filename,parents:[dest],appProperties:{[source]:ctx.storage_path,rh_employee_id:job.id,rh_termination_document_kind:job.kind,rh_termination_sha256:sha}}),muteHttpExceptions:true});
  if(init.getResponseCode()<200||init.getResponseCode()>=300)throw Error('Drive HTTP '+init.getResponseCode());
  const u=init.getAllHeaders().Location||init.getAllHeaders().location;
  if(typeof u!=='string'||!u.startsWith('https://www.googleapis.com/'))throw Error('Destino de upload inválido');
  const sent=UrlFetchApp.fetch(u,{method:'put',headers:{Authorization:'Bearer '+ScriptApp.getOAuthToken()},contentType:job.mime,payload:bytes,muteHttpExceptions:true});
  if(sent.getResponseCode()<200||sent.getResponseCode()>=300)throw Error('Drive HTTP '+sent.getResponseCode());
  file=JSON.parse(sent.getContentText());
 }
 const id=idDriveRH(file.id);
 permissoesAtestadoRH(id);
 const info=apiDriveRH('files/'+id,'get',undefined,{fields:'id,name,mimeType,size,parents,trashed,appProperties'});
 if(info.trashed||info.mimeType!==job.mime||Number(info.size)!==bytes.length||info.parents?.length!==1||info.parents[0]!==dest||
    (info.appProperties?.[source]&&info.appProperties[source]!==ctx.storage_path)||
    (info.appProperties?.rh_employee_id&&info.appProperties.rh_employee_id!==job.id))throw Error('Arquivo no Drive diverge; requer revisão');
 const check=UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/files/'+id+'?alt=media&supportsAllDrives=true',{headers:{Authorization:'Bearer '+ScriptApp.getOAuthToken()},muteHttpExceptions:true});
 if(check.getResponseCode()!==200)throw Error('Drive HTTP '+check.getResponseCode());
 if(hashAtestadoRH(check.getBlob().getBytes())!==sha)throw Error('Arquivo de mesmo nome tem conteúdo diferente; requer revisão');
 if(info.name!==ctx.filename){
  apiDriveRH('files/'+id,'patch',{name:ctx.filename},{fields:'id,name,parents'});
  const after=apiDriveRH('files/'+id,'get',undefined,{fields:'id,name,parents'});
  if(after.name!==ctx.filename||after.parents?.length!==1||after.parents[0]!==dest)throw Error('Nome e pasta não confirmados');
 }
 permissoesAtestadoRH(id);
 return {file:id,sha:sha,error:null};
}
function processarLoteDesligamentoRH_(){
 const deadline=Date.now()+210000;
 let count=0;
 for(;count<8&&Date.now()<deadline;count++){
  const job=noticeWorker_({op:'claim'});
  if(!job)break;
  const lease={id:job.id,kind:job.kind,rev:job.revision};
  let receipt;
  try{receipt=noticeImport_(job,lease);}catch(e){
   const detail=String(e?.message||'Falha no arquivamento');
   if(/too many times|quota|timed? ?out|timeout|temporarily|server error|HTTP (429|5[0-9]{2})\b/i.test(detail)&&noticeWorker_(Object.assign({op:'defer'},lease)))return 'retry';
   receipt={error:detail.slice(0,300)};
  }
  if(!noticeWorker_(Object.assign({op:'finish'},lease,receipt))||receipt.error)return 'review';
 }
 return count?'processed':'empty';
}
