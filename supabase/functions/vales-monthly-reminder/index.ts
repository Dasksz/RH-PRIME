import * as XLSX from "xlsx";

const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
const newSecretKeys = Deno.env.get("SUPABASE_SECRET_KEYS");
const parsedSecretKeys = newSecretKeys ? JSON.parse(newSecretKeys) as Record<string,string> : {};
const serviceKey = parsedSecretKeys.default || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const envBrevoApiKey = Deno.env.get("BREVO_API_KEY") || "";
const envBrevoSenderEmail = Deno.env.get("BREVO_SENDER_EMAIL") || "";
const apiKey = Deno.env.get("RESEND_API_KEY") || "";
const api = supabaseUrl.replace(/\/$/, "") + "/rest/v1";
const brasiliaTimezone = "America/Sao_Paulo";
const cors = { "content-type": "application/json; charset=utf-8" };

type Row = Record<string, unknown>;
type Installment = { id: string; vale_id: string; numero: number; competencia: string; valor: number };
type Vale = { id: string; funcionario_id: string; titulo: string; tipo: string; observacao: string; qtd_parcelas: number; placa_veiculo:string|null; data_infracao:string|null; numero_auto:string|null; codigo_infracao:string|null; boleto_nome:string|null };
type Employee = { id: string; nome: string; cpf: string | null; unidade: string | null };

function response(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: cors });
}

function headers(extra: Record<string,string> = {}): HeadersInit {
  const result: Record<string,string> = { apikey: serviceKey, "content-type": "application/json", ...extra };
  if (!serviceKey.startsWith("sb_secret_")) result.authorization = "Bearer " + serviceKey;
  return result;
}

async function readRows<T>(path: string): Promise<T[]> {
  const result = await fetch(api + "/" + path, { headers: headers() });
  if (!result.ok) throw new Error("Não foi possível consultar os dados do relatório.");
  return await result.json() as T[];
}

async function writeRow(table: string, payload: Row): Promise<void> {
  const result = await fetch(api + "/" + table, {
    method: "POST", headers: headers({ prefer: "return=minimal" }), body: JSON.stringify(payload),
  });
  if (!result.ok) throw new Error("Não foi possível registrar o resultado do envio.");
}

function constantTimeEqual(left: string, right: string): boolean {
  if (!left || !right || left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i++) diff |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return diff === 0;
}

function todayInSaoPaulo(): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: brasiliaTimezone, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date()).map(item => [item.type, item.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

function easterSunday(year: number): Date {
  const a=year%19,b=Math.floor(year/100),c=year%100,d=Math.floor(b/4),e=b%4,f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3),h=(19*a+b-d-g+15)%30;
  const i=Math.floor(c/4),k=c%4,l=(32+2*e+2*i-h-k)%7,m=Math.floor((a+11*h+22*l)/451),month=Math.floor((h+l-7*m+114)/31),day=((h+l-7*m+114)%31)+1;
  return new Date(Date.UTC(year,month-1,day));
}

function isBusinessDay(date: Date): boolean {
  const weekday = date.getUTCDay();
  if (weekday === 0 || weekday === 6) return false;
  const year = date.getUTCFullYear();
  const monthDay = `${String(date.getUTCMonth()+1).padStart(2,"0")}-${String(date.getUTCDate()).padStart(2,"0")}`;
  const fixed = new Set(["01-01","04-21","05-01","07-02","09-07","10-12","11-02","11-15","11-20","12-25"]);
  if (fixed.has(monthDay)) return false;
  const goodFriday = easterSunday(year);
  goodFriday.setUTCDate(goodFriday.getUTCDate()-2);
  return date.toISOString().slice(0,10) !== goodFriday.toISOString().slice(0,10);
}

function lastBusinessDay(year: number, month: number): string {
  const date = new Date(Date.UTC(year,month,0));
  while (!isBusinessDay(date)) date.setUTCDate(date.getUTCDate()-1);
  return date.toISOString().slice(0,10);
}

function formatMonth(competence: string): string {
  return new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(competence+"T00:00:00Z"));
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, char => ({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[char] || char));
}

function buildWorkbook(rows: Array<{ installment: Installment; vale: Vale; employee: Employee }>, competence: string): string {
  const detail = rows.map(({installment,vale,employee}) => ({
    "Colaborador": employee.nome,
    "CPF": employee.cpf || "",
    "Unidade": employee.unidade || "",
    "Tipo": vale.tipo === "multa" ? "Multa" : vale.tipo === "outro" ? "Outro desconto" : "Vale",
    "Vale / motivo": vale.titulo,
    "Placa": vale.placa_veiculo || "",
    "Data da infração": vale.data_infracao ? new Intl.DateTimeFormat("pt-BR",{timeZone:"UTC"}).format(new Date(vale.data_infracao+"T00:00:00Z")) : "",
    "Auto de infração": vale.numero_auto || "",
    "Código da infração": vale.codigo_infracao || "",
    "Boleto anexado": vale.boleto_nome || "",
    "Parcela": `${installment.numero} / ${vale.qtd_parcelas}`,
    "Competência": formatMonth(installment.competencia),
    "Valor da parcela": Number(installment.valor),
    "Observação": vale.observacao || "",
  }));
  const workbook = XLSX.utils.book_new();
  const sheet = XLSX.utils.json_to_sheet(detail);
  sheet["!cols"] = [{wch:32},{wch:18},{wch:20},{wch:18},{wch:34},{wch:12},{wch:17},{wch:24},{wch:18},{wch:28},{wch:12},{wch:22},{wch:19},{wch:42}];
  XLSX.utils.book_append_sheet(workbook, sheet, "Descontos");
  const summary = XLSX.utils.aoa_to_sheet([
    ["Relatório de vales · RH PRIME"],
    ["Competência", formatMonth(competence)],
    ["Parcelas", rows.length],
    ["Total", rows.reduce((sum,row)=>sum+Number(row.installment.valor),0)],
    ["Gerado em", new Intl.DateTimeFormat("pt-BR",{timeZone:brasiliaTimezone,dateStyle:"short",timeStyle:"short"}).format(new Date())],
  ]);
  summary["!cols"] = [{wch:26},{wch:35}];
  XLSX.utils.book_append_sheet(workbook, summary, "Resumo");
  return XLSX.write(workbook,{bookType:"xlsx",type:"base64",compression:true});
}

async function attemptLog(competence: string, email: string, status: string, total = 0, quantity = 0, error = "", sent = false): Promise<void> {
  await writeRow("rh_vales_lembretes_enviados", {
    competencia: competence,
    recipient_email: email || "",
    status,
    total,
    quantidade: quantity,
    erro: error.slice(0,1000) || null,
    sent_at: sent ? new Date().toISOString() : null,
  });
}

Deno.serve(async (request: Request) => {
  if (request.method !== "POST") return response({error:"Método não permitido."},405);
  if (!supabaseUrl || !serviceKey) return response({error:"Configuração do Supabase incompleta."},500);
  try {
    const token = request.headers.get("x-rh-cron-secret") || "";
    const secrets = await readRows<{secret:string}>("rh_vales_cron_secrets?select=secret&id=eq.true&limit=1");
    if (!secrets[0]?.secret || !constantTimeEqual(token,secrets[0].secret)) return response({error:"Não autorizado."},401);

    const today = todayInSaoPaulo();
    const [year,month] = today.split("-").map(Number);
    if (lastBusinessDay(year,month) !== today) return response({status:"skipped",reason:"not_last_business_day"});
    const competence = `${year}-${String(month).padStart(2,"0")}-01`;

    const configs = await readRows<{enabled:boolean;recipient_profile_id:string|null;recipient_email:string|null}>("rh_vales_lembrete_config?select=enabled,recipient_profile_id,recipient_email&id=eq.true&limit=1");
    const config = configs[0];
    if (!config?.enabled) return response({status:"skipped",reason:"disabled"});
    const mailSettings = await readRows<{brevo_api_key:string|null;brevo_sender_email:string|null}>("rh_vales_email_secrets?select=brevo_api_key,brevo_sender_email&id=eq.true&limit=1");
    const brevoApiKey = envBrevoApiKey || mailSettings[0]?.brevo_api_key || "";
    const brevoSenderEmail = envBrevoSenderEmail || mailSettings[0]?.brevo_sender_email || "";
    if (!brevoApiKey && !apiKey) return response({error:"Configure a chave transacional do Brevo no cofre privado do projeto RH PRIME."},503);
    if (brevoApiKey && !brevoSenderEmail) return response({error:"Configure o remetente verificado do Brevo no projeto RH PRIME."},503);

    const recipients = config.recipient_profile_id
      ? await readRows<{email:string|null;status:string}>(`profiles?select=email,status&id=eq.${encodeURIComponent(config.recipient_profile_id)}&limit=1`)
      : [];
    const recipient = recipients[0];
    const recipientEmail = config.recipient_email || recipient?.email || "";
    if (!recipientEmail || recipient?.status !== "admin") {
      await attemptLog(competence,"","falhou",0,0,"Selecione um perfil de administrador com e-mail válido.");
      return response({error:"O perfil de recebimento precisa ser um administrador com e-mail cadastrado."},400);
    }

    const sentBefore = await readRows<{id:string}>(`rh_vales_lembretes_enviados?select=id&competencia=eq.${competence}&status=eq.enviado&limit=1`);
    if (sentBefore.length) return response({status:"skipped",reason:"already_sent"});

    const installments = await readRows<Installment>(`rh_vale_parcelas?select=id,vale_id,numero,competencia,valor&competencia=eq.${competence}&status=eq.pendente&order=vale_id,numero`);
    if (!installments.length) {
      await attemptLog(competence,recipientEmail,"sem_vales",0,0);
      return response({status:"skipped",reason:"no_pending_installments"});
    }
    const valeIds = [...new Set(installments.map(row=>row.vale_id))];
    const valeFilter = encodeURIComponent(`(${valeIds.join(",")})`);
    const vales = await readRows<Vale>(`rh_vales?select=id,funcionario_id,titulo,tipo,observacao,qtd_parcelas,placa_veiculo,data_infracao,numero_auto,codigo_infracao,boleto_nome&id=in.${valeFilter}`);
    const employeeIds = [...new Set(vales.map(row=>row.funcionario_id))];
    const employeeFilter = encodeURIComponent(`(${employeeIds.join(",")})`);
    const employees = await readRows<Employee>(`funcionarios_epi?select=id,nome,cpf,unidade&id=in.${employeeFilter}`);
    const valeMap = new Map(vales.map(row=>[row.id,row]));
    const employeeMap = new Map(employees.map(row=>[row.id,row]));
    const rows = installments.flatMap(installment=>{
      const vale=valeMap.get(installment.vale_id);const employee=vale&&employeeMap.get(vale.funcionario_id);
      return vale&&employee?[{installment,vale,employee}]:[];
    });
    if (!rows.length) throw new Error("Não foi possível relacionar as parcelas aos colaboradores.");
    const reportTotal = rows.reduce((sum,row)=>sum+Number(row.installment.valor),0);
    const workbook = buildWorkbook(rows,competence);
    const title = `Vales para desconto em folha · ${formatMonth(competence)}`;
    const html = `<p>Olá, ${escapeHtml(recipientEmail)}.</p><p>Este é o lembrete mensal do RH PRIME para encaminhar ao DP as parcelas pendentes da competência <strong>${formatMonth(competence)}</strong>.</p><p><strong>${rows.length} parcela(s)</strong> · total de <strong>R$ ${reportTotal.toLocaleString("pt-BR",{minimumFractionDigits:2,maximumFractionDigits:2})}</strong>.</p><p>O arquivo Excel está anexado. Se precisar corrigir algum dado, edite no sistema e gere novamente o relatório antes de repassar ao DP.</p>`;
    const send = brevoApiKey
      ? await fetch("https://api.brevo.com/v3/smtp/email",{
          method:"POST",
          headers:{"api-key":brevoApiKey,accept:"application/json","content-type":"application/json"},
          body:JSON.stringify({sender:{email:brevoSenderEmail||recipientEmail,name:"PRIME RH"},to:[{email:recipientEmail}],replyTo:{email:recipientEmail,name:recipientEmail},subject:title,htmlContent:html,textContent:`Lembrete de vales ${formatMonth(competence)}. ${rows.length} parcela(s), total R$ ${reportTotal.toFixed(2)}. Consulte o Excel anexado.`,attachment:[{name:`vales_DP_${year}-${String(month).padStart(2,"0")}.xlsx`,content:workbook}]})
        })
      : await fetch("https://api.resend.com/emails",{
          method:"POST",
          headers:{authorization:`Bearer ${apiKey}`,"content-type":"application/json"},
          body:JSON.stringify({from:`PRIME RH <${recipientEmail}>`,to:[recipientEmail],reply_to:recipientEmail,subject:title,html,text:`Lembrete de vales ${formatMonth(competence)}. ${rows.length} parcela(s), total R$ ${reportTotal.toFixed(2)}. Consulte o Excel anexado.`,attachments:[{filename:`vales_DP_${year}-${String(month).padStart(2,"0")}.xlsx`,content:workbook,content_type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}]})
        });
    if (!send.ok) {
      const detail = (await send.text()).slice(0,900);
      await attemptLog(competence,recipientEmail,"falhou",reportTotal,rows.length,detail);
      return response({error:"O provedor de e-mail recusou o envio.",detail},502);
    }
    await attemptLog(competence,recipientEmail,"enviado",reportTotal,rows.length,"",true);
    return response({status:"sent",competence,quantity:rows.length,total:reportTotal});
  } catch (error) {
    const message=error instanceof Error?error.message:"Erro inesperado ao gerar o lembrete.";
    console.error("vales-monthly-reminder:",message);
    return response({error:message},500);
  }
});
