
const url=Deno.env.get("SUPABASE_URL")!;
const key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const svcHeaders={apikey:key,Authorization:`Bearer ${key}`,"Content-Type":"application/json"};
const json=(body:unknown,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"no-store"}});
const enc=new TextEncoder();
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
async function rpc(name:string,args:object={}){
 const res=await fetch(`${url}/rest/v1/rpc/${name}`,{method:"POST",headers:svcHeaders,body:JSON.stringify(args)});
 if(!res.ok)throw Error("rpc");
 return await res.json();
}
async function signed(raw:string,ts:string,sig:string){
 if(!/^\d{10}$/.test(ts)||Math.abs(Date.now()/1000-Number(ts))>180||!/^[0-9a-f]{64}$/.test(sig))return false;
 const secret=await rpc("rh_get_notice_drive_event_key");
 if(typeof secret!=="string"||!/^[0-9a-f]{64}$/.test(secret))return false;
 const k=await crypto.subtle.importKey("raw",enc.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["verify"]);
 const bytes=Uint8Array.from(sig.match(/../g)!,x=>parseInt(x,16));
 return await crypto.subtle.verify("HMAC",k,bytes,enc.encode(`rh-notice-worker-v1:${ts}:${raw}`));
}
async function smallBody(req:Request){
 const reader=req.body?.getReader();
 if(!reader)return null;
 const chunks:Uint8Array[]=[]; let size=0;
 for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>1536){await reader.cancel();return null;}chunks.push(value);}
 const out=new Uint8Array(size);let off=0;for(const c of chunks){out.set(c,off);off+=c.length;}
 return new TextDecoder("utf-8",{fatal:true}).decode(out);
}
Deno.serve(async(req)=>{
 if(req.method!=="POST")return json({error:"method"},405);
 try{
  const raw=await smallBody(req);if(!raw)return json({error:"request"},400);
  let b;try{b=JSON.parse(raw);}catch{return json({error:"request"},400);}
  if(!b||typeof b!=="object"||Array.isArray(b))return json({error:"request"},400);
  if(b.op==="bootstrap"){
   if(typeof b.token!=="string"||!/^[0-9a-f]{64}$/.test(b.token))return json({error:"auth"},401);
   const k=await rpc("rh_take_notice_drive_bootstrap",{p_token:b.token});
   if(typeof k!=="string"||!/^[0-9a-f]{64}$/.test(k))return json({error:"auth"},401);
   return json({key:k});
  }
  if(!await signed(raw,req.headers.get("X-RH-Time")||"",req.headers.get("X-RH-Signature")||""))return json({error:"auth"},401);
  if(b.op==="probe"){
   const response=await fetch(`${url}/rest/v1/rh_automation_settings?id=eq.true&select=former_folder_id`,{headers:svcHeaders});
   if(!response.ok)throw Error("settings");
   const rows=await response.json();return json({folder:rows[0]?.former_folder_id||null});
  }
  if(b.op==="claim"){
   const rows=await rpc("rh_claim_scheduled_notice_drive");
   if(!Array.isArray(rows)||!rows.length)return json(null);
   const j=rows[0];
   return json({id:j.id,kind:j.document_kind,revision:j.revision,mime:j.mime,size:j.size,file:j.drive_file_id||null});
  }
  if(typeof b.id!=="string"||!uuid.test(b.id)||!["aviso_previo","rescisao"].includes(b.kind)||!Number.isSafeInteger(b.rev)||b.rev<1)return json({error:"lease"},400);
  const params={p_id:b.id,p_kind:b.kind,p_revision:b.rev};
  const l=await rpc("rh_read_notice_drive_lease",params);
  if(!l)return json({error:"lease"},409);
  if(b.op==="context")return json(l);
  if(b.op==="bytes"){
   const parts=String(l.storage_path).split("/");
   if(parts.length!==2||parts[0]!==b.id||!/^([0-9a-f-]{36})\.(pdf|jpg|png)$/.test(parts[1]))throw Error("path");
   const res=await fetch(`${url}/storage/v1/object/authenticated/rh-documentos-desligamento/${parts.map(encodeURIComponent).join("/")}`,{headers:svcHeaders});
   if(!res.ok)return json({error:"storage"},res.status>=500||res.status===429?503:404);
   return new Response(res.body,{headers:{"Content-Type":"application/octet-stream","Cache-Control":"no-store"}});
  }
  if(b.op==="defer")return json(await rpc("rh_defer_scheduled_notice_drive",params));
  if(b.op==="finish"){
   if(b.error!==null&&!(typeof b.error==="string"&&b.error.length>0&&b.error.length<=300))return json({error:"receipt"},400);
   if(!b.error&&!(typeof b.file==="string"&&/^[A-Za-z0-9_-]{10,200}$/.test(b.file)&&typeof b.sha==="string"&&/^[a-f0-9]{64}$/.test(b.sha)))return json({error:"receipt"},400);
   return json(await rpc("rh_finish_scheduled_notice_drive",{...params,p_file_id:b.error?null:b.file,p_sha256:b.error?null:b.sha,p_error:b.error}));
  }
  return json({error:"request"},400);
 }catch{return json({error:"unavailable"},503);}
});
