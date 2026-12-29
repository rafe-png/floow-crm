import { NextResponse } from "next/server";
import { getAdminSupabase } from "@/lib/supabase/server";
import { chamarPonte, ponteConfigurada } from "@/lib/financeiro/ponte";
import { sendTextZapi } from "@/lib/zapi";

export const runtime = "nodejs";
export const maxDuration = 120;
export const dynamic = "force-dynamic";

// Conferência diária da ponte CRM → Financeiro (Vercel Cron, 1x por dia).
// Procura cadastro CONCLUÍDO no financeiro (feito pelo CRM) cujo lead não ficou em
// "Negócio ganho" (ex.: o financeiro cadastrou e o CRM caiu antes de gravar o ganho).
//   1. Tenta concluir o vínculo com a chave de serviço: o MESMO update da rota
//      /api/financeiro/cadastro (status ganho + campos financeiro_*). Nada é criado nem
//      alterado no financeiro. Gravar o ganho dispara o Purchase do Meta pelo trigger do
//      banco, como em qualquer ganho: é o esperado, a venda existiu.
//   2. O que não der para concluir vira um aviso SÓ INTERNO: mensagem direta para o admin
//      (mesmo caminho do "?to=me" do relatório comercial). Nunca para cliente, lead ou grupo.
// Segurança: Bearer $CRON_SECRET (como a Vercel Cron envia) ou ?token=.
// Teste manual: ?dry=1 só lista (não grava e não avisa) · ?dias=N muda a janela (padrão 30).
const RAFE_PHONE = "5581987044224"; // admin (mesmo destino do "?to=me" do relatório comercial)
const QUEM_GRAVOU = "conferencia-diaria";

type Cadastro = { leadId: string; clienteId: string; numero: number; nome: string | null; valor: number | null; porEmail: string | null; concluidoEm: string | null };
type Pendencia = { leadId: string; numero: number; nome: string | null; motivo: string };

function authorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const auth = request.headers.get("authorization");
  if (auth === `Bearer ${secret}`) return true;
  return new URL(request.url).searchParams.get("token") === secret;
}

function lerCadastros(bruto: unknown): { concluidos: Cadastro[]; incompletos: number } {
  const concluidos: Cadastro[] = [];
  let incompletos = 0;
  for (const item of Array.isArray(bruto) ? bruto : []) {
    const c = (item ?? {}) as Record<string, unknown>;
    if (c.estado === "incompleto") { incompletos++; continue; }
    if (c.estado !== "concluido") continue;
    const numero = Number(c.numero);
    if (typeof c.leadId !== "string" || typeof c.clienteId !== "string" || !c.clienteId || c.numero == null || !Number.isFinite(numero)) continue;
    const valor = Number(c.valor);
    concluidos.push({
      leadId: c.leadId, clienteId: c.clienteId, numero,
      nome: typeof c.nome === "string" ? c.nome : null,
      valor: c.valor != null && valor > 0 ? valor : null,
      porEmail: typeof c.porEmail === "string" && c.porEmail ? c.porEmail : null,
      concluidoEm: typeof c.concluidoEm === "string" && c.concluidoEm ? c.concluidoEm : null,
    });
  }
  return { concluidos, incompletos };
}

async function avisarAdmin(admin: ReturnType<typeof getAdminSupabase>, texto: string): Promise<{ enviado: boolean; erro?: string }> {
  const { data: members } = await admin.from("team_members").select("id,name").eq("name", "Rafe");
  const ids = (members || []).map((m) => m.id as string);
  if (!ids.length) return { enviado: false, erro: "Sem instância Z-API do admin configurada." };
  const { data: zrows } = await admin.from("team_zapi").select("instance_id,token,client_token,team_member_id").in("team_member_id", ids);
  const z = (zrows || []).find((r) => r.instance_id && r.token);
  if (!z) return { enviado: false, erro: "Sem instância Z-API do admin configurada." };
  const sent = await sendTextZapi(
    { instanceId: z.instance_id as string, token: z.token as string, clientToken: (z.client_token as string) || null },
    RAFE_PHONE, texto,
  );
  return sent.ok ? { enviado: true } : { enviado: false, erro: sent.error || "Falha no envio." };
}

export async function GET(request: Request) {
  if (!authorized(request)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const url = new URL(request.url);
  const dry = url.searchParams.get("dry") === "1";
  const dias = Math.min(Math.max(parseInt(url.searchParams.get("dias") || "30", 10) || 30, 1), 120);

  if (!ponteConfigurada()) {
    return NextResponse.json({ ok: false, stage: "ponte", error: "A ligação com o financeiro ainda não foi configurada." }, { status: 503 });
  }
  const r = await chamarPonte("/api/crm/conferencia", { dias });
  if (r.status !== 200 || !Array.isArray(r.corpo.cadastros)) {
    console.error("[financeiro-reconcile] financeiro não respondeu a conferência:", r.status, r.corpo.codigo ?? "");
    return NextResponse.json({ ok: false, stage: "ponte", status: r.status, error: "O financeiro não respondeu a conferência." }, { status: 502 });
  }
  const { concluidos, incompletos } = lerCadastros(r.corpo.cadastros);

  const admin = getAdminSupabase();
  const leads = new Map<string, { status: string | null; financeiro_cliente_id: string | null }>();
  const idsLead = [...new Set(concluidos.map((c) => c.leadId))];
  for (let i = 0; i < idsLead.length; i += 200) {
    const { data, error } = await admin.from("leads").select("id,status,financeiro_cliente_id").in("id", idsLead.slice(i, i + 200));
    if (error) return NextResponse.json({ ok: false, stage: "leads", error: error.message }, { status: 500 });
    for (const l of data || []) leads.set(l.id as string, { status: (l.status as string) ?? null, financeiro_cliente_id: (l.financeiro_cliente_id as string) ?? null });
  }

  let emOrdem = 0;
  const concluidosAgora: { leadId: string; numero: number }[] = [];
  const pendentes: Pendencia[] = [];
  for (const c of concluidos) {
    const lead = leads.get(c.leadId);
    const falta = (motivo: string) => pendentes.push({ leadId: c.leadId, numero: c.numero, nome: c.nome, motivo });
    if (!lead) { falta("lead não existe mais no CRM"); continue; }
    if (lead.financeiro_cliente_id && lead.financeiro_cliente_id !== c.clienteId) { falta("lead já está ligado a outro cliente do financeiro"); continue; }
    if (lead.status === "negocio_ganho") {
      if (lead.financeiro_cliente_id === c.clienteId) emOrdem++;
      else falta("lead em ganho sem o vínculo do financeiro");
      continue;
    }
    if (dry) { falta("pendente (modo dry: nada foi gravado)"); continue; }
    // Mesmo update da rota de cadastro. O filtro por status evita regravar um lead que
    // virou ganho neste meio-tempo (não dispara o Purchase duas vezes).
    const { data, error } = await admin.from("leads").update({
      status: "negocio_ganho",
      ...(c.valor != null ? { valor: c.valor } : {}),
      financeiro_cliente_id: c.clienteId,
      financeiro_cliente_numero: c.numero,
      financeiro_cadastrado_em: c.concluidoEm ?? new Date().toISOString(),
      financeiro_cadastrado_por: c.porEmail ?? QUEM_GRAVOU,
    }).eq("id", c.leadId).neq("status", "negocio_ganho").select("id");
    if (!error && data?.length) concluidosAgora.push({ leadId: c.leadId, numero: c.numero });
    else falta(error ? `o CRM recusou a gravação (${error.message})` : "o lead mudou durante a conferência");
  }

  let aviso: { enviado: boolean; erro?: string } = { enviado: false };
  if (pendentes.length) {
    console.error("[financeiro-reconcile] pendências sem solução:", JSON.stringify(pendentes.map((p) => ({ leadId: p.leadId, numero: p.numero, motivo: p.motivo }))));
    if (!dry) {
      const linhas = pendentes.slice(0, 30).map((p) => `• Cliente #${p.numero}${p.nome ? ` (${p.nome})` : ""}: ${p.motivo}\n  lead ${p.leadId}`);
      const texto = [
        "*Conferência CRM x Financeiro*",
        `${pendentes.length} cadastro(s) concluído(s) no financeiro sem o ganho no CRM:`,
        ...linhas,
        ...(pendentes.length > 30 ? [`(e mais ${pendentes.length - 30})`] : []),
        ...(concluidosAgora.length ? [`Corrigidos sozinhos agora: ${concluidosAgora.length}.`] : []),
      ].join("\n");
      try { aviso = await avisarAdmin(admin, texto); }
      catch (e) { aviso = { enviado: false, erro: e instanceof Error ? e.message : String(e) }; }
      if (!aviso.enviado) console.error("[financeiro-reconcile] aviso ao admin não saiu:", aviso.erro ?? "");
    }
  }
  if (concluidosAgora.length) console.log("[financeiro-reconcile] vínculos concluídos:", JSON.stringify(concluidosAgora));

  return NextResponse.json({
    ok: pendentes.length === 0,
    dry, dias,
    conferidos: concluidos.length,
    emOrdem,
    incompletosNoFinanceiro: incompletos,
    concluidosAgora,
    pendentes,
    aviso,
  });
}
