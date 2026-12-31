/**
 * POST /api/financeiro/cadastro  { leadId, dados, criativo? }
 * Cadastra no financeiro o cliente de um lead e, só com a confirmação do financeiro, marca o
 * lead como "Negócio ganho" (único caminho para o ganho: ver migração 077).
 *
 * Quem pode: login válido (cookie do CRM ou Bearer da extensão) com função Closer ativa e
 * permissão sobre o lead (dono ou admin, mesma regra do RLS da 050).
 *
 * Em sucesso devolve { ok, numero, link }. O link da primeira cobrança NUNCA é gravado no CRM.
 * Se o financeiro cadastrar e o CRM não conseguir gravar o ganho, devolve "vinculo_pendente":
 * chamar de novo com o mesmo lead retoma (o financeiro devolve o mesmo cliente, sem criar outro).
 */
import { type NextRequest, NextResponse } from "next/server";
import { chamarPonte } from "@/lib/financeiro/ponte";
import { CORS, falha, repassarErroDaPonte, responder, sessaoCloser, type Admin } from "@/lib/financeiro/sessao";
import { enviarLeadAoOperacional } from "@/lib/operacional/enviar";

export const maxDuration = 90; // financeiro (até 50s) + aviso ao operacional (até 12s), com folga
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Campos que qualquer Closer envia; os de ADMIN só passam para quem é admin do CRM.
const CAMPOS = [
  "marca", "responsavel", "cpfCnpj", "email", "telefone", "valor", "meses", "forma", "primeiroVenc",
  "razaoSocial", "cep", "rua", "numero", "complemento", "bairro", "obs",
] as const;
const CAMPOS_ADMIN = ["juros", "multa", "descricao", "sinalId"] as const;

type Corpo = { leadId?: unknown; dados?: unknown; criativo?: unknown };

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}

function escolher(origem: Record<string, unknown>, chaves: readonly string[]) {
  const saida: Record<string, unknown> = {};
  for (const k of chaves) {
    const v = origem[k];
    if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") saida[k] = v;
  }
  return saida;
}

// Mesmo par do CRM (codeToLeadFields): txt sempre; inteiro só se o código for numérico.
function criativoDoLead(criativo: unknown): Record<string, unknown> {
  if (typeof criativo !== "string" && typeof criativo !== "number") return {};
  const c = String(criativo).trim().slice(0, 40);
  if (!c) return {};
  return { criativo_codigo: /^\d{1,9}$/.test(c) ? parseInt(c, 10) : null, criativo_codigo_txt: c };
}

async function gravarGanho(admin: Admin, leadId: string, patch: Record<string, unknown>): Promise<boolean> {
  for (let t = 0; t < 3; t++) {
    try {
      const { data, error } = await admin.from("leads").update(patch).eq("id", leadId).select("id");
      if (!error && data?.length) return true;
    } catch {
      // tenta de novo
    }
    if (t < 2) await new Promise((r) => setTimeout(r, 300 * (t + 1)));
  }
  return false;
}

export async function POST(req: NextRequest) {
  const s = await sessaoCloser(req);
  if (!s.ok) return s.resposta;
  const { quem, admin } = s;

  let corpo: Corpo;
  try { corpo = (await req.json()) as Corpo; }
  catch { return falha("Pedido inválido.", "invalido", 400); }
  const leadId = typeof corpo?.leadId === "string" ? corpo.leadId : "";
  if (!UUID.test(leadId)) return falha("Lead inválido.", "invalido", 400);
  const recebido = corpo.dados && typeof corpo.dados === "object" ? (corpo.dados as Record<string, unknown>) : {};

  const { data: lead, error: leadErr } = await admin
    .from("leads")
    .select("id, status, sdr_responsavel, closer_responsavel, financeiro_cliente_id, financeiro_cliente_numero")
    .eq("id", leadId)
    .maybeSingle();
  if (leadErr) return falha("Não consegui ler o lead. Tente de novo.", "indisponivel", 502);
  if (!lead) return falha("Lead não encontrado.", "nao_encontrado", 404);

  const dono = quem.nomes.includes(lead.sdr_responsavel ?? "") || quem.nomes.includes(lead.closer_responsavel ?? "");
  if (!quem.isAdmin && !dono) return falha("Este lead não é seu. Só o responsável ou o admin pode cadastrar.", "sem_permissao", 403);

  if (lead.financeiro_cliente_id) {
    const n = lead.financeiro_cliente_numero;
    return falha(`Este lead já tem cliente cadastrado no financeiro${n ? ` (#${n})` : ""}.`, "ja_vinculado", 409, { numero: n ?? null });
  }
  if (lead.status === "negocio_ganho") return falha("Este lead já está em Negócio ganho.", "ja_ganho", 409);

  const dados = { ...escolher(recebido, CAMPOS), ...(quem.isAdmin ? escolher(recebido, CAMPOS_ADMIN) : {}) };
  // No CRM o e-mail do cliente é obrigatório (no painel financeiro continua opcional).
  if (!String((recebido as Record<string, unknown>).email ?? "").trim()) {
    return falha("Informe o e-mail.", "validacao", 400, { campos: { email: "Informe o e-mail." } });
  }
  const r = await chamarPonte("/api/crm/novo-cliente", { leadId, email: quem.email, dados });
  const p = r.corpo;
  const clienteId = typeof p.clienteId === "string" ? p.clienteId : "";
  const numero = Number.isFinite(Number(p.numero)) && p.numero != null ? Number(p.numero) : null;
  if (r.status !== 200 || p.ok !== true) return repassarErroDaPonte(r.status === 200 ? 502 : r.status, p);
  if (!clienteId || numero == null) return falha("O financeiro respondeu de um jeito inesperado. Tente de novo.", "indisponivel", 502);

  const link = typeof p.link === "string" && p.link ? p.link : null;
  // Mensalidade: a que o financeiro confirmou (vale também na retomada); senão, a enviada agora.
  const valorFin = Number(p.valor), valorEnv = Number(dados.valor);
  const valor = p.valor != null && valorFin > 0 ? valorFin : valorEnv > 0 ? valorEnv : null;

  const ok = await gravarGanho(admin, leadId, {
    status: "negocio_ganho",
    ...(valor != null ? { valor } : {}),
    ...criativoDoLead(corpo.criativo),
    financeiro_cliente_id: clienteId,
    financeiro_cliente_numero: numero,
    financeiro_cadastrado_em: new Date().toISOString(),
    financeiro_cadastrado_por: quem.email,
  });
  if (!ok) {
    return falha(
      `Cliente cadastrado no financeiro (#${numero}), mas o CRM não conseguiu marcar o ganho. Tente de novo: nada será criado em dobro.`,
      "vinculo_pendente", 502, { numero, link },
    );
  }
  // Ganho gravado: avisa o operacional (FLOOW Gestão). É só um aviso a mais: se falhar, a venda e o
  // cadastro no financeiro continuam valendo, a falha fica anotada no lead e o reenvio diário tenta de novo.
  await enviarLeadAoOperacional(admin, leadId, { dados: { ...dados, email: String(recebido.email ?? "") }, ator: quem.nomes[0] || quem.email });
  return responder({ ok: true, numero, link, ...(p.jaCadastrado === true ? { retomado: true } : {}) });
}
