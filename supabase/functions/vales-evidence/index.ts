const apiUrl = Deno.env.get('SUPABASE_URL');
const apiKey = JSON.parse(Deno.env.get('SUPABASE_PUBLISHABLE_KEYS') || '{}').default || Deno.env.get('SUPABASE_ANON_KEY');
const scriptUrl = Deno.env.get('RH_VALES_APPS_SCRIPT_URL');
const browserOrigin='https://dasksz.github.io';
const maxBytes=10485760;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const mimeTypes=new Set(['application/pdf','image/jpeg','image/png','image/webp']);

Deno.serve(async(req)=>{
 const origin=req.headers.get('origin');
 const headers=new Headers({'Content-Type':'application/json','Cache-Control':'no-store',
  Vary:'Origin','Access-Control-Allow-Headers':'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods':'POST, OPTIONS'});
 if(origin===browserOrigin)headers.set('Access-Control-Allow-Origin',origin);
 const reply=(body,status=200)=>new Response(JSON.stringify(body),{status,headers});
 if(origin&&origin!==browserOrigin)return reply({error:'Origem não autorizada.'},403);
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
 if(req.method!=='POST')return reply({error:'Método inválido.'},405);
 const jwt=(req.headers.get('authorization')||'').replace(/^Bearer /i,'');
 if(jwt.length>10000||!/^eyJ[A-Za-z0-9_.-]+$/.test(jwt))return reply({error:'Entre novamente no sistema.'},401);
 if(!apiUrl||!apiKey||!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(scriptUrl||''))
   return reply({error:'O envio de Vales e Multas ao Drive do RH não está configurado.'},503);
 try {
  const authHeaders={apikey:apiKey,Authorization:'Bearer '+jwt};
  const auth=await fetch(apiUrl+'/auth/v1/user',{headers:authHeaders,signal:AbortSignal.timeout(15000)});
  if(!auth.ok)return reply({error:'Sessão inválida.'},401);
  const user=await auth.json();
  if(!uuid.test(user.id||''))return reply({error:'Sessão inválida.'},401);
  const profile=await fetch(apiUrl+'/rest/v1/profiles?id=eq.'+user.id+'&select=status',{headers:authHeaders,signal:AbortSignal.timeout(15000)});
  if(!profile.ok||(await profile.json())[0]?.status!=='admin')
    return reply({error:'Somente administradores podem enviar comprovantes.'},403);
  if(Number(req.headers.get('content-length'))>13983000)return reply({error:'Arquivo maior que 10 MB.'},413);
  const raw=await req.text();
  if(raw.length>13983000)return reply({error:'Arquivo maior que 10 MB.'},413);
  let b;try{b=JSON.parse(raw);}catch(_){return reply({error:'Solicitação inválida.'},400);}
  if(!b||!uuid.test(b.vale_id||'')||!uuid.test(b.funcionario_id||'')||!['anexo','boleto'].includes(b.kind)||
     typeof b.name!=='string'||!b.name.trim()||b.name.length>255||!mimeTypes.has(b.mime)||
     !Number.isInteger(b.size)||b.size<1||b.size>maxBytes||!/^([0-9a-f]{64})$/.test(b.sha256||'')||
     typeof b.base64!=='string'||b.base64.length!==4*Math.ceil(b.size/3)||!/^[A-Za-z0-9+/]+={0,2}$/.test(b.base64))
    return reply({error:'Comprovante inválido ou maior que 10 MB.'},400);
  const upstream=await fetch(scriptUrl,{method:'POST',headers:{'Content-Type':'application/json'},
   body:JSON.stringify({action:'vales_upload',access_token:jwt,vale_id:b.vale_id,funcionario_id:b.funcionario_id,
     kind:b.kind,name:b.name.trim(),mime:b.mime,size:b.size,sha256:b.sha256,base64:b.base64}),
   signal:AbortSignal.timeout(120000)});
  if(!upstream.ok)return reply({error:'O Drive do RH ainda não confirmou o envio.'},502);
  const response=await upstream.json(),file=response?.arquivo;
  if(response?.status!=='success')return reply({error:String(response?.message||'O Drive do RH ainda não confirmou o envio.').slice(0,240)},502);
  if(!file||!/^drive\/[0-9a-f]{64}$/.test(file.path||'')||file.name!==b.name.trim()||file.mime!==b.mime||file.size!==b.size)
   return reply({error:'A referência do comprovante no Drive não foi confirmada.'},502);
  return reply({arquivo:{path:file.path,name:file.name,mime:file.mime,size:file.size}});
 } catch (_) {
  return reply({error:'Não foi possível confirmar o envio. Tente novamente com o mesmo arquivo.'},502);
 }
});
