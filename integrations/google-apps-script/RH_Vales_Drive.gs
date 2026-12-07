/*
 * Publicar somente em implantação dedicada à conta institucional do RH.
 * Dependências existentes: RH_Treinamentos.gs (autorização/assinatura de arquivo),
 * RH_Anexos_Drive.gs e RH_Drive_Automacoes.gs (pasta e envio verificado).
 * O doPost da implantação exclusiva despacha apenas a ação vales_upload.
 */
function valeDriveHexRH(bytes){
 return bytes.map(b=>('0'+((b+256)%256).toString(16)).slice(-2)).join('');
}
function bancoReciboValeDriveRH(method,path,body){
 const props=PropertiesService.getScriptProperties(),base=props.getProperty('SUPABASE_URL'),key=props.getProperty('SUPABASE_KEY');
 if(!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(base||'')||!key)throw Error('Configuração RH indisponível.');
 const opts={method:method,muteHttpExceptions:true,headers:Object.assign({
   apikey:key,'Content-Type':'application/json',Prefer:'return=representation'
 },key.startsWith('sb_secret_')?{}:{Authorization:'Bearer '+key})};
 if(body!==undefined)opts.payload=JSON.stringify(body);
 const q='?path=eq.'+encodeURIComponent(path);
 const response=UrlFetchApp.fetch(base.replace(/\/$/,'')+'/rest/v1/rh_vales_drive_receipts'+(method==='get'?q:''),opts);
 if(response.getResponseCode()<200||response.getResponseCode()>=300)throw Error('Não foi possível confirmar a referência do comprovante no sistema.');
 return JSON.parse(response.getContentText());
}
function salvarComprovanteValeDriveRH(data){
 const userId=autorizarTreinamentoRH(data.access_token);
 const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
 const valeId=String(data.vale_id||'').toLowerCase(),empId=String(data.funcionario_id||'').toLowerCase(),kind=data.kind;
 const name=String(data.name||'').trim(),mime=data.mime,size=data.size,sha256=data.sha256;
 const ext={'application/pdf':'pdf','image/jpeg':'jpg','image/png':'png','image/webp':'webp'}[mime];
 if(!uuid.test(valeId)||!uuid.test(empId)||!['anexo','boleto'].includes(kind)||!name||name.length>255||!ext||
  !Number.isInteger(size)||size<1||size>10485760||!/^([0-9a-f]{64})$/.test(sha256||'')||
  typeof data.base64!=='string'||data.base64.length>13981016||!/^[A-Za-z0-9+/]+={0,2}$/.test(data.base64))
  throw Error('Comprovante inválido ou maior que 10 MB.');
 const bytes=Utilities.base64Decode(data.base64);
 if(bytes.length!==size||!bytesTreinamentoValidosRH(bytes,mime)||
   valeDriveHexRH(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,bytes))!==sha256)
  throw Error('O conteúdo do arquivo não corresponde ao comprovante.');
 const id=valeDriveHexRH(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,JSON.stringify([valeId,empId,kind,name,mime,size,sha256]),Utilities.Charset.UTF_8));
 const path='drive/'+id;
 const job={id:'vale-'+id,funcionario_id:empId,category:'VALES E MULTAS',mime:mime,
  filename:(kind==='boleto'?'BOLETO - ':'COMPROVANTE - ')+nomeSeguroAnexoDriveRH(name.replace(/\.[^.]+$/,'')).slice(0,190)+' - '+id.slice(0,8)+'.'+ext};
 const lock=LockService.getScriptLock();if(!lock.tryLock(30000))throw Error('Outro envio está em andamento. Tente novamente.');
 try{
  const old=bancoReciboValeDriveRH('get',path)[0];
  const settings=bancoDriveRH('rh_automation_settings','get','id=eq.true')[0];
  if(!settings||!settings.drive_enabled)throw Error('A integração do Drive do RH está desativada.');
  const target=pastaDestinoAnexoRH(job,settings);
  if(old&&(old.vale_id!==valeId||old.funcionario_id!==empId||old.kind!==kind||old.file_name!==name||
     old.mime!==mime||old.size!==size||old.sha256!==sha256||old.drive_folder_id!==target.id))
   throw Error('Já existe uma referência diferente. Revise a pasta vinculada antes de reenviar.');
  const sent=enviarAnexoAoDriveRH(job,target.id,bytes);
  const v=apiDriveRH('files/'+idDriveRH(sent.id),'get',undefined,{fields:'id,md5Checksum,size,mimeType,parents,trashed'});
  if(v.trashed||Number(v.size)!==size||v.mimeType!==mime||!(v.parents||[]).includes(target.id)||
    v.md5Checksum!==valeDriveHexRH(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5,bytes))||(old&&old.drive_file_id!==v.id))
   throw Error('O Drive não confirmou a integridade ou a pasta do comprovante.');
  if(!old)bancoReciboValeDriveRH('post',path,{path:path,vale_id:valeId,funcionario_id:empId,kind:kind,file_name:name,
    mime:mime,size:size,sha256:sha256,drive_file_id:v.id,drive_folder_id:target.id,created_by:userId});
  return {status:'success',arquivo:{path:path,name:name,mime:mime,size:size}};
 }finally{lock.releaseLock();}
}
