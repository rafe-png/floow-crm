// Monta o corpo enviado ao operacional (FLOOW Gestão) quando um lead vira cliente.
// Arquivo puro (sem servidor, sem rede): só transforma o lead + o que foi digitado no
// cadastro do financeiro no formato combinado com o operacional.
//
// Fica FORA de propósito: endereço completo, razão social, CPF e o texto das conversas.
// Campo vazio não é enviado (todos os campos além dos 7 obrigatórios são opcionais lá).
import {
  BANT_AUTHORITY_LABELS,
  BANT_BUDGET_LABELS,
  BANT_NEED_LABELS,
  BANT_TIMING_LABELS,
  CANAL_VENDAS_LABELS,
  ESTOQUE_LABELS,
  ESTRUTURA_LABELS,
  EXPERIENCIA_LABELS,
  HISTORICO_LABELS,
  LOCAL_LABELS,
  SEGMENTO_LABELS,
  SITUACAO_LABELS,
  type Lead,
} from "../types";

export const CRM_URL = "https://crm.floowdigital.com";

/** O que o Closer digitou no cadastro do financeiro (só existe na hora do ganho; o CRM não guarda). */
export type DadosDoCadastro = Partial<Record<
  "email" | "telefone" | "valor" | "meses" | "forma" | "primeiroVenc" | "cpfCnpj" | "obs",
  string | number | null
>>;

export type LeadParaOperacional = Pick<
  Lead,
  | "id" | "nome" | "empresa" | "instagram" | "segmento" | "telefone" | "cidade" | "estado" | "valor"
  | "observacoes" | "sdr_responsavel" | "closer_responsavel" | "experiencia" | "situacao"
  | "canal_vendas" | "estoque" | "historico" | "estrutura" | "bant_budget" | "bant_authority"
  | "bant_need" | "bant_timing" | "created_at" | "data_agendamento" | "local" | "ganho_em"
  | "fonte" | "utm_campaign" | "criativo_codigo" | "criativo_codigo_txt"
>;

export type MontagemOperacional =
  | { ok: true; corpo: Record<string, unknown> }
  | { ok: false; faltando: string[] };

const OBRIGATORIOS = ["leadId", "codigo", "decisor", "marca", "instagram", "segmento", "segmentoRotulo"] as const;
const FORMAS: Record<string, string> = { PIX: "pix", BOLETO: "boleto", CREDIT_CARD: "cartao" };
// Só as fontes que o operacional conhece; as outras (Instagram orgânico, Outro) ficam de fora.
const FONTES: Record<string, string> = { meta_ads: "anuncio", indicacao: "indicacao", outbound: "prospeccao" };

const txt = (v: unknown, max = 500): string | null => {
  const s = typeof v === "string" || typeof v === "number" ? String(v).replace(/\s+/g, " ").trim() : "";
  return s ? s.slice(0, max) : null;
};
const digitos = (v: unknown) => String(v ?? "").replace(/\D/g, "");
const rotulo = (mapa: Record<string, string>, v: string | null | undefined) => (v && mapa[v]) || null;

/** "@marca", "instagram.com/marca/" ou "marca" → "marca". */
export function arroba(v: string | null | undefined): string | null {
  const s = String(v ?? "").trim().replace(/^(https?:\/\/)?(www\.)?instagram\.com\//i, "").replace(/^@+/, "").split(/[/?#\s]/)[0];
  return s && s !== "-" ? s : null;
}

/** WhatsApp só com números e com o 55 do país. Sem DDD + número, não envia. */
export function whatsappComPais(v: unknown): string | null {
  const d = digitos(v);
  if (d.length === 10 || d.length === 11) return "55" + d;
  if ((d.length === 12 || d.length === 13) && d.startsWith("55")) return d;
  return null;
}

/** Só CNPJ (14 números), no formato 00.000.000/0001-00. CPF nunca é enviado. */
export function cnpjFormatado(v: unknown): string | null {
  const d = digitos(v);
  return d.length === 14 ? `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}` : null;
}

/** Dia (AAAA-MM-DD) no fuso de São Paulo. */
export function diaSP(d: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(d);
}

const isoOuNada = (v: string | null | undefined) => (v && Number.isFinite(Date.parse(v)) ? new Date(v).toISOString() : null);

/** Tira null, "", e blocos que ficaram vazios. */
function enxugar(o: Record<string, unknown>): Record<string, unknown> {
  const saida: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o)) {
    if (v == null || v === "") continue;
    if (typeof v === "object" && !Array.isArray(v)) {
      const filho = enxugar(v as Record<string, unknown>);
      if (Object.keys(filho).length) saida[k] = filho;
    } else saida[k] = v;
  }
  return saida;
}

export function montarClienteOperacional(
  lead: LeadParaOperacional,
  codigo: number | null | undefined,
  dados: DadosDoCadastro = {},
  agora: Date = new Date(),
): MontagemOperacional {
  const mensalidade = Number(dados.valor) > 0 ? Number(dados.valor) : lead.valor != null && lead.valor > 0 ? Number(lead.valor) : null;
  const meses = Number.isInteger(Number(dados.meses)) && Number(dados.meses) >= 1 ? Number(dados.meses) : null;
  const venc = typeof dados.primeiroVenc === "string" && /^\d{4}-\d{2}-\d{2}$/.test(dados.primeiroVenc) ? dados.primeiroVenc : null;
  const ganho = lead.ganho_em && Number.isFinite(Date.parse(lead.ganho_em)) ? new Date(lead.ganho_em) : agora;

  const corpo = enxugar({
    leadId: lead.id,
    codigo: Number.isInteger(Number(codigo)) && Number(codigo) > 0 ? Number(codigo) : null,
    decisor: txt(lead.nome, 150),
    marca: txt(lead.empresa, 150),
    instagram: arroba(lead.instagram),
    segmento: lead.segmento,
    segmentoRotulo: rotulo(SEGMENTO_LABELS, lead.segmento),

    cnpj: cnpjFormatado(dados.cpfCnpj),
    contato: { whatsapp: whatsappComPais(dados.telefone) ?? whatsappComPais(lead.telefone), email: txt(dados.email, 200) },
    cidade: txt(lead.cidade, 120),
    uf: txt(lead.estado, 2),
    obsCadastro: txt(dados.obs, 400),

    contrato: {
      mensalidade: mensalidade != null ? Math.round(mensalidade * 100) / 100 : null,
      meses,
      formaPagamento: FORMAS[String(dados.forma ?? "")] ?? null,
      primeiroVencimento: venc,
      dataGanho: diaSP(ganho),
    },

    venda: { closer: txt(lead.closer_responsavel, 120), sdr: txt(lead.sdr_responsavel, 120) },

    diagnostico: {
      canalVendas: rotulo(CANAL_VENDAS_LABELS, lead.canal_vendas),
      nivelEstoque: rotulo(ESTOQUE_LABELS, lead.estoque),
      historicoTrafego: rotulo(HISTORICO_LABELS, lead.historico),
      estruturaComercial: rotulo(ESTRUTURA_LABELS, lead.estrutura),
      experienciaSituacao: [rotulo(EXPERIENCIA_LABELS, lead.experiencia), rotulo(SITUACAO_LABELS, lead.situacao)].filter(Boolean).join(" · ") || null,
      orcamento: rotulo(BANT_BUDGET_LABELS, lead.bant_budget),
      autoridade: rotulo(BANT_AUTHORITY_LABELS, lead.bant_authority),
      necessidade: rotulo(BANT_NEED_LABELS, lead.bant_need),
      urgencia: rotulo(BANT_TIMING_LABELS, lead.bant_timing),
      obsComercial: txt(lead.observacoes, 2000),
    },

    historico: {
      entradaLead: isoOuNada(lead.created_at),
      reuniaoData: isoOuNada(lead.data_agendamento),
      reuniaoLocal: rotulo(LOCAL_LABELS, lead.local),
      linkConversas: `${CRM_URL}/kanban?lead=${lead.id}`,
    },

    origem: {
      fonte: FONTES[String(lead.fonte ?? "")] ?? null,
      campanha: txt(lead.utm_campaign, 200),
      criativo: txt(lead.criativo_codigo_txt ?? lead.criativo_codigo, 40),
    },
  });

  const faltando = OBRIGATORIOS.filter((c) => corpo[c] == null);
  return faltando.length ? { ok: false, faltando: [...faltando] } : { ok: true, corpo };
}
