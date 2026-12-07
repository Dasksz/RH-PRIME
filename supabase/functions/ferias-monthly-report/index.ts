import { PDFDocument, StandardFonts, rgb } from "npm:pdf-lib@1.17.1";
import { reportRows, reportWindow } from "./report.mjs";

const api = (Deno.env.get("SUPABASE_URL") || "") + "/rest/v1/";
const secretKeys = Deno.env.get("SUPABASE_SECRET_KEYS");
const serviceKey = (secretKeys && JSON.parse(secretKeys).default) || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";

function response(payload: object, status = 200) {
  return Response.json(payload, { status });
}

function database(path: string, options: RequestInit = {}) {
  return fetch(api + path, {
    ...options,
    headers: {
      apikey: serviceKey,
      ...(serviceKey.startsWith("sb_secret_") ? {} : { authorization: "Bearer " + serviceKey }),
      "content-type": "application/json",
      ...options.headers,
    },
  });
}

async function list(path: string) {
  const rows = [];
  for (let offset = 0;; offset += 500) {
    const result = await database(path, { headers: { Range: `${offset}-${offset + 499}` } });
    if (!result.ok) throw Error("Consulta do relatório indisponível.");
    const batch = await result.json();
    rows.push(...batch);
    if (batch.length < 500) return rows;
  }
}

const fmt = (day: string) => day.split("-").reverse().join("/");
function todayInBrazil() {
  const values = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date()).map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

type Report = {
  start: string;
  end: string;
  planned: Array<{ name: string; unit: string; label: string; start: string; end: string; gozo: number; abono: number }>;
  pending: Array<{ name: string; unit: string; label: string; deadline: string; cutoff: string; due: number }>;
};

async function pdf(report: Report) {
  const doc = await PDFDocument.create();
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  let page = doc.addPage([595.28, 841.89]);
  let y = 0;
  function text(value: string, size: number, strong = false) {
    const font = strong ? bold : regular;
    const clean = value.replace(/[^\u0020-\u007E\u00A0-\u00FF]/g, " ");
    const words = clean.split(/\s+/);
    let line = "";
    for (const word of words) {
      const next = line ? line + " " + word : word;
      if (line && font.widthOfTextAtSize(next, size) > 515) {
        page.drawText(line, { x: 40, y, font, size, color: rgb(0.08, 0.19, 0.22) });
        y -= size + 6;
        line = word;
      } else line = next;
    }
    page.drawText(line, { x: 40, y, font, size, color: rgb(0.08, 0.19, 0.22) });
    y -= size + 6;
  }
  function heading() {
    y = 794;
    text("PRIME RH | Planejamento de férias", 19, true);
    text(fmt(report.start) + " a " + fmt(report.end), 11);
    y -= 12;
  }
  function section(title: string, lines: Array<[string, string]>) {
    const titleText = title + " (" + lines.length + ")";
    if (y < 115) { page = doc.addPage([595.28, 841.89]); heading(); }
    text(titleText, 13, true);
    if (!lines.length) text("Nenhum registro no período.", 10);
    for (const [name, detail] of lines) {
      if (y < 95) {
        page = doc.addPage([595.28, 841.89]);
        heading();
        text(title + " (continuação)", 13, true);
      }
      text(name, 10, true);
      text(detail, 10);
      y -= 7;
    }
    y -= 10;
  }
  heading();
  section("Férias programadas ou provisionadas", report.planned.map(row => [
    [row.name, row.unit].filter(Boolean).join(" | "),
    `${row.label} | ${fmt(row.start)} a ${fmt(row.end)} | ${row.gozo} d de gozo${row.abono ? " + " + row.abono + " d de abono" : ""}`,
  ]));
  section("Dias ainda sem cobertura", report.pending.map(row => [
    [row.name, row.unit].filter(Boolean).join(" | "),
    `${row.label} | Vence em ${fmt(row.deadline)} | Início até ${fmt(row.cutoff)} | ${row.due} d a programar`,
  ]));
  return await doc.saveAsBase64();
}

Deno.serve(async request => {
  if (request.method !== "POST") return response({ error: "Método inválido." }, 405);
  try {
    const { action, token, accepted } = await request.json();
    if (typeof token !== "string" || !/^[0-9a-f]{64}$/.test(token)) {
      return response({ error: "Acesso negado." }, 401);
    }
    const job = (await list("rh_ferias_pdf_dispatch?select=mes,destino,expires_at&token=eq." + token))[0];
    if (!job || new Date(job.expires_at).getTime() <= Date.now()) {
      return response({ error: "Acesso negado." }, 401);
    }
    if (action === "probe") return response({ status: "ok" });
    if (action === "finish") {
      if (typeof accepted !== "boolean") return response({ error: "Retorno inválido." }, 400);
      const result = await database("rh_ferias_pdf_envios?mes=eq." + job.mes + "&token=eq." + token + "&status=eq.enviando", {
        method: "PATCH", body: JSON.stringify({ status: accepted ? "enviado" : "verificar", updated_at: new Date().toISOString() }),
      });
      if (!result.ok) throw Error("Não foi possível registrar o resultado.");
      return response({ status: accepted ? "enviado" : "verificar" });
    }
    if (action !== "claim") return response({ error: "Ação inválida." }, 400);
    const today = todayInBrazil();
    if (Number(today.slice(-2)) > 3 || job.mes !== reportWindow(today).start) {
      return response({ status: "fora_da_janela" });
    }
    const previous = await list("rh_ferias_pdf_envios?select=status&mes=eq." + job.mes);
    if (previous.length) return response({ status: previous[0].status });
    const [employees, periods, launches, provisions] = await Promise.all([
      list("funcionarios_epi?select=id,nome,unidade,admissao&or=(data_desligamento.is.null,data_desligamento.gt." + today + ")&order=id"),
      list("rh_ferias_periodos?select=id,funcionario_id,inicio,prazo_concessivo,direito,gozo_base,abono_base&order=id"),
      list("rh_ferias_lancamentos?select=id,periodo_id,inicio,fim,status,dias_gozo,dias_abono&status=neq.cancelado&order=id"),
      list("rh_ferias_provisoes?select=id,funcionario_id,periodo_inicio,data_inicio,dias_provisionados,dias_abono,status&status=eq.ativa&order=id"),
    ]);
    const report = reportRows(employees, periods, launches, provisions, today);
    const data = await pdf(report);
    const claim = await database("rh_ferias_pdf_envios?on_conflict=mes", {
      method: "POST", headers: { prefer: "resolution=ignore-duplicates,return=representation" },
      body: JSON.stringify({ mes: job.mes, status: "enviando", token }),
    });
    if (!claim.ok) throw Error("Não foi possível reservar o envio.");
    if (!(await claim.json()).length) return response({ status: "ja_reservado" });
    return response({
      status: "pronto",
      chatId: job.destino + "@c.us",
      caption: `Planejamento de férias de ${fmt(report.start)} a ${fmt(report.end)}.`,
      file: { mimetype: "application/pdf", filename: "Planejamento_Ferias_" + job.mes.slice(0, 7) + ".pdf", data },
    });
  } catch {
    return response({ error: "O relatório não pôde ser processado." }, 502);
  }
});
