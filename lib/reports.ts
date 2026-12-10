import { format, subMonths } from "date-fns";
import { ptBR } from "date-fns/locale";
import {
  PIPELINE_STATUSES,
  FONTE_LABELS,
  MOTIVO_DESQUALIFICACAO_LABELS,
  MOTIVO_PERDA_LABELS,
  STATUS_LABELS,
  UF_LABELS,
  SEGMENTO_LABELS,
  EXPERIENCIA_LABELS,
  SITUACAO_LABELS,
  CANAL_VENDAS_LABELS,
  ESTOQUE_LABELS,
  HISTORICO_LABELS,
  ESTRUTURA_LABELS,
  LOCAL_LABELS,
  BANT_TIMING_LABELS,
  BANT_BUDGET_LABELS,
  type Lead,
  type LeadFonte,
  type LeadStatus,
  type MetaCampaignSpendDay,
  type MotivoDesqualificacao,
  type MotivoPerda,
} from "@/lib/types";

export type Period = "hoje" | "semana" | "mes" | "trimestre" | "ano" | "tudo";

export const PERIOD_LABELS: Record<Period, string> = {
  hoje: "Hoje",
  semana: "Esta semana",
  mes: "Este mês",
  trimestre: "Este trimestre",
  ano: "Este ano",
  tudo: "Tudo",
};

function startOfDay(d: Date) { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; }
function startOfIsoWeek(d: Date) {
  const x = new Date(d);
  const day = x.getDay();
  const diff = (day === 0 ? -6 : 1) - day;
  x.setDate(x.getDate() + diff);
  x.setHours(0, 0, 0, 0);
  return x;
}
function startOfMonth(d: Date) { const x = new Date(d); x.setDate(1); x.setHours(0, 0, 0, 0); return x; }
function startOfQuarter(d: Date) {
  const x = new Date(d);
  const q = Math.floor(x.getMonth() / 3) * 3;
  x.setMonth(q, 1);
  x.setHours(0, 0, 0, 0);
  return x;
}
function startOfYear(d: Date) { const x = new Date(d); x.setMonth(0, 1); x.setHours(0, 0, 0, 0); return x; }

export function startOfPeriod(p: Period): Date | null {
  const now = new Date();
  switch (p) {
    case "hoje":       return startOfDay(now);
    case "semana":     return startOfIsoWeek(now);
    case "mes":        return startOfMonth(now);
    case "trimestre":  return startOfQuarter(now);
    case "ano":        return startOfYear(now);
    case "tudo":       return null;
  }
}

/** Filtra leads cuja criação caiu no período. */
export function filterLeadsByPeriod(leads: Lead[], period: Period): Lead[] {
  const start = startOfPeriod(period);
  if (!start) return leads;
  return leads.filter((l) => new Date(l.created_at) >= start);
}

// ============================================================
// Seleção de período (novo modelo) — presets rápidos + intervalo personalizado.
// Usado pelo <PeriodPicker> global (Dashboard, Financeiro, Relatórios).
// ============================================================

export type PeriodPreset = "hoje" | "ontem" | "7d" | "14d" | "30d" | "tudo";

export type PeriodSelection =
  | { kind: "preset"; preset: PeriodPreset }
  | { kind: "custom"; start: string; end: string }; // datas "YYYY-MM-DD" inclusivas

export const PERIOD_PRESETS: PeriodPreset[] = ["hoje", "ontem", "7d", "14d", "30d", "tudo"];

export const PERIOD_PRESET_LABELS: Record<PeriodPreset, string> = {
  hoje: "Hoje",
  ontem: "Ontem",
  "7d": "Últimos 7 dias",
  "14d": "Últimos 14 dias",
  "30d": "Últimos 30 dias",
  tudo: "Tempo todo",
};

export const DEFAULT_PERIOD: PeriodSelection = { kind: "preset", preset: "30d" };

export type ResolvedRange = { start: Date | null; end: Date };

function endOfDay(d: Date) { const x = new Date(d); x.setHours(23, 59, 59, 999); return x; }
function daysAgo(n: number) { const x = new Date(); x.setDate(x.getDate() - n); return x; }

/** Converte a seleção em um intervalo concreto [start, end]. start null = desde sempre. */
export function resolveRange(sel: PeriodSelection): ResolvedRange {
  const now = new Date();
  if (sel.kind === "custom") {
    return {
      start: startOfDay(new Date(`${sel.start}T00:00:00`)),
      end: endOfDay(new Date(`${sel.end}T00:00:00`)),
    };
  }
  switch (sel.preset) {
    case "hoje":  return { start: startOfDay(now), end: now };
    case "ontem": { const y = daysAgo(1); return { start: startOfDay(y), end: endOfDay(y) }; }
    case "7d":    return { start: startOfDay(daysAgo(6)), end: now };
    case "14d":   return { start: startOfDay(daysAgo(13)), end: now };
    case "30d":   return { start: startOfDay(daysAgo(29)), end: now };
    case "tudo":  return { start: null, end: now };
  }
}

/** Rótulo curto da seleção (pros títulos/subtítulos). */
export function periodLabel(sel: PeriodSelection): string {
  if (sel.kind === "custom") {
    const f = (s: string) => format(new Date(`${s}T00:00:00`), "d MMM", { locale: ptBR });
    return `${f(sel.start)} – ${f(sel.end)}`;
  }
  return PERIOD_PRESET_LABELS[sel.preset];
}

/** Filtra leads cuja ENTRADA (created_at) caiu no intervalo. */
export function filterLeadsByRange(leads: Lead[], range: ResolvedRange): Lead[] {
  return leads.filter((l) => {
    const t = new Date(l.created_at);
    if (range.start && t < range.start) return false;
    return t <= range.end;
  });
}

/** Soma o valor dos negócios GANHOS (ganho_em) dentro do intervalo = faturamento do período. */
export function faturamentoInRange(leads: Lead[], range: ResolvedRange): number {
  let total = 0;
  for (const l of leads) {
    if (!l.ganho_em || !l.valor) continue;
    const t = new Date(l.ganho_em);
    if (range.start && t < range.start) continue;
    if (t > range.end) continue;
    total += Number(l.valor);
  }
  return total;
}

/**
 * Chave canônica do criativo (TEXTO) — une o código numérico (`criativo_codigo`)
 * e o alfanumérico (`criativo_codigo_txt`, ex: "C1-08", "27V3") numa só chave, pra
 * o relatório não perder os criativos novos. Numérico puro é normalizado ("08"→"8")
 * pra casar com o lado da Meta (que guarda int). Alfanumérico vira MAIÚSCULO.
 */
export function creativeKey(
  txt: string | null | undefined,
  num: number | null | undefined,
): string | null {
  const raw = (txt && txt.trim()) || (num != null ? String(num) : "");
  if (!raw) return null;
  return /^\d+$/.test(raw) ? String(parseInt(raw, 10)) : raw.toUpperCase();
}

/**
 * Leads GANHOS por um criativo dentro do intervalo (mesma chave canônica do
 * relatório de criativos + ganho_em no período). Usado no drill-down.
 */
export function wonLeadsForCreative(leads: Lead[], codigo: string, range: ResolvedRange): Lead[] {
  return leads
    .filter((l) => creativeKey(l.criativo_codigo_txt, l.criativo_codigo) === codigo && inRange(l.ganho_em, range))
    .sort((a, b) => (b.ganho_em ?? "").localeCompare(a.ganho_em ?? ""));
}

/** Nº de negócios ganhos (ganho_em) dentro do intervalo. */
export function ganhosInRange(leads: Lead[], range: ResolvedRange): number {
  let n = 0;
  for (const l of leads) {
    if (!l.ganho_em) continue;
    const t = new Date(l.ganho_em);
    if (range.start && t < range.start) continue;
    if (t <= range.end) n++;
  }
  return n;
}

/**
 * Nº de leads REAIS do Meta Ads que ENTRARAM (created_at) no intervalo — ou seja,
 * quem de fato mandou mensagem/virou lead trabalhável (fonte='meta_ads'). Serve pra
 * comparar com as "conversas iniciadas" da Meta, que incluem quem só abriu e sumiu.
 */
export function realAdLeadsInRange(leads: Lead[], range: ResolvedRange): number {
  let n = 0;
  for (const l of leads) {
    if (l.fonte !== "meta_ads") continue;
    const t = new Date(l.created_at);
    if (range.start && t < range.start) continue;
    if (t <= range.end) n++;
  }
  return n;
}

// ============================================================
// Reports
// ============================================================

export type FunnelStat = { status: LeadStatus; label: string; count: number; pct: number };

export function buildFunnel(leads: Lead[]): FunnelStat[] {
  const order: LeadStatus[] = [
    "desqualificado",
    "sem_resposta",
    "qualificado",
    "pre_qualificado",
    "agendando",
    "carteira",
    "reuniao_agendada",
    "no_show",
    "follow_up",
    "negocio_ganho",
    "negocio_perdido",
  ];
  const counts: Record<LeadStatus, number> = {
    qualificado: 0, pre_qualificado: 0, em_agendamento: 0, agendando: 0, reuniao_agendada: 0, no_show: 0, follow_up: 0, carteira: 0, negocio_ganho: 0, negocio_perdido: 0, sem_resposta: 0, desqualificado: 0,
  };
  for (const l of leads) counts[l.status]++;
  const total = leads.length || 1;
  return order.map((s) => ({
    status: s,
    label: STATUS_LABELS[s],
    count: counts[s],
    pct: (counts[s] / total) * 100,
  }));
}

export type CoreKpis = {
  totalLeads: number;
  agendamentos: number;
  reunioesRealizadas: number;
  ganhos: number;
  perdidos: number;
  noShow: number;
  winRate: number;            // % entre fechados (ganho/(ganho+perdido))
  conversionRate: number;     // conversão do Closer = ganho ÷ reuniões realizadas
  noShowRate: number;         // % de no_show entre agendamentos
  pipelineValor: number;
  faturamentoGanho: number;
  ticketMedio: number;        // valor médio de leads ganhos
  ticketMedioPipeline: number;// valor médio de leads ativos
  tempoMedioFechamentoDias: number | null;
};

// Um carimbo de data (ISO) caiu dentro do intervalo?
function inRange(iso: string | null, range: ResolvedRange): boolean {
  if (!iso) return false;
  const t = new Date(iso);
  if (range.start && t < range.start) return false;
  return t <= range.end;
}

// Atribuição do AGENDAMENTO = quem marcou a reunião (`agendado_por`, IGUAL À
// AGENDA), caindo pro dono do lead quando não há (leads antigos). Obs.: no-show
// limpa `agendado_por`, então métricas de no-show usam `sdr_responsavel`.
function agendadoPor(l: Lead): string | null {
  return l.agendado_por ?? l.sdr_responsavel;
}

/**
 * KPIs do período. IMPORTANTE: cada atividade é contada pela DATA DO EVENTO,
 * não pela data de entrada do lead. Assim "reuniões realizadas hoje" conta uma
 * reunião feita hoje mesmo que o lead tenha entrado semana passada.
 *   - agendamentos: pela DATA DA REUNIÃO (`data_agendamento`, ou `last_no_show_em`
 *     p/ os que faltaram) — FUNIL QUE FECHA (inclui no-show).
 *   - realizadas/ganhos/perdidos/no-show: reuniao_realizada_em / ganho_em /
 *     perdido_em / last_no_show_em.
 * `leads` deve ser a lista COMPLETA (não pré-filtrada por período).
 */
export function buildCoreKpis(leads: Lead[], range: ResolvedRange): CoreKpis {
  const totalLeads = leads.filter((l) => inRange(l.created_at, range)).length; // entraram no período
  // Agendamentos = TODAS as reuniões marcadas pro período pela data da reunião. O
  // no-show limpa data_agendamento mas guarda a data em last_no_show_em — por isso
  // o fallback, pra incluir os no-shows e o funil fechar (bate com a soma por SDR).
  const agendamentos = leads.filter((l) => inRange(l.data_agendamento ?? l.last_no_show_em, range)).length;
  const reunioesRealizadas = leads.filter((l) => inRange(l.reuniao_realizada_em, range)).length;
  const ganhos = leads.filter((l) => inRange(l.ganho_em, range)).length;
  const perdidos = leads.filter((l) => inRange(l.perdido_em, range)).length;
  const noShow = leads.filter((l) => inRange(l.last_no_show_em, range)).length;

  const winRate = ganhos + perdidos > 0 ? (ganhos / (ganhos + perdidos)) * 100 : 0;
  // Conversão do Closer = vendas ÷ reuniões que REALMENTE aconteceram (não conta
  // no-show, que não é responsabilidade de conversão do Closer).
  const conversionRate = reunioesRealizadas > 0 ? (ganhos / reunioesRealizadas) * 100 : 0;
  // No-show entre as reuniões que chegaram a um desfecho (realizou ou faltou).
  const noShowRate = reunioesRealizadas + noShow > 0 ? (noShow / (reunioesRealizadas + noShow)) * 100 : 0;

  // Faturamento = ganhos DO PERÍODO (por ganho_em).
  const ganhosComValor = leads.filter((l) => inRange(l.ganho_em, range) && l.valor);
  const faturamentoGanho = ganhosComValor.reduce((acc, l) => acc + Number(l.valor), 0);
  const ticketMedio = ganhosComValor.length > 0 ? faturamentoGanho / ganhosComValor.length : 0;

  // Pipeline = FOTO DO MOMENTO (não depende do período): tudo que está ativo agora.
  const ativosComValor = leads.filter((l) => PIPELINE_STATUSES.includes(l.status) && l.valor);
  const pipelineValor = ativosComValor.reduce((acc, l) => acc + Number(l.valor), 0);
  const ticketMedioPipeline = ativosComValor.length > 0 ? pipelineValor / ativosComValor.length : 0;

  // Tempo médio de fechamento (em dias) — entre agendado_em e ganho_em, dos ganhos do período.
  const ganhosComTempo = leads.filter((l) => l.agendado_em && inRange(l.ganho_em, range));
  let tempoMedio: number | null = null;
  if (ganhosComTempo.length > 0) {
    const totalDays = ganhosComTempo.reduce((acc, l) => {
      const a = new Date(l.agendado_em!).getTime();
      const g = new Date(l.ganho_em!).getTime();
      return acc + (g - a) / 86400000;
    }, 0);
    tempoMedio = totalDays / ganhosComTempo.length;
  }

  return {
    totalLeads,
    agendamentos,
    reunioesRealizadas,
    ganhos,
    perdidos,
    noShow,
    winRate,
    conversionRate,
    noShowRate,
    pipelineValor,
    faturamentoGanho,
    ticketMedio,
    ticketMedioPipeline,
    tempoMedioFechamentoDias: tempoMedio,
  };
}

export type LossReasonStat = { motivo: MotivoPerda; label: string; count: number; pct: number };

export function buildLossReasons(leads: Lead[]): LossReasonStat[] {
  const perdidos = leads.filter((l) => l.status === "negocio_perdido");
  const counts = new Map<MotivoPerda | "sem_motivo", number>();
  for (const l of perdidos) {
    const k = (l.motivo_perda ?? "sem_motivo") as MotivoPerda;
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const total = perdidos.length || 1;
  return Array.from(counts.entries())
    .map(([motivo, count]) => ({
      motivo: motivo as MotivoPerda,
      label: MOTIVO_PERDA_LABELS[motivo as MotivoPerda] ?? "Sem motivo",
      count,
      pct: (count / total) * 100,
    }))
    .sort((a, b) => b.count - a.count);
}

export type DisqualReasonStat = { motivo: MotivoDesqualificacao; label: string; count: number; pct: number };

export function buildDisqualReasons(leads: Lead[]): DisqualReasonStat[] {
  const desq = leads.filter((l) => l.status === "desqualificado");
  const counts = new Map<MotivoDesqualificacao | "sem_motivo", number>();
  for (const l of desq) {
    const k = (l.motivo_desqualificacao ?? "sem_motivo") as MotivoDesqualificacao;
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const total = desq.length || 1;
  return Array.from(counts.entries())
    .map(([motivo, count]) => ({
      motivo: motivo as MotivoDesqualificacao,
      label: MOTIVO_DESQUALIFICACAO_LABELS[motivo as MotivoDesqualificacao] ?? "Sem motivo",
      count,
      pct: (count / total) * 100,
    }))
    .sort((a, b) => b.count - a.count);
}

export type PersonStat = { name: string; agendamentos: number; ganhos: number; faturamento: number };

// Performance por pessoa NO PERÍODO: agendou (data_agendamento) e ganhou (ganho_em)
// contados pela data do evento no intervalo. `leads` = lista completa.
export function buildPersonStats(leads: Lead[], role: "SDR" | "Closer", range: ResolvedRange): PersonStat[] {
  const field = role === "SDR" ? "sdr_responsavel" : "closer_responsavel";
  const map = new Map<string, PersonStat>();
  for (const l of leads) {
    const agendou = inRange(l.data_agendamento, range);
    const ganhou = inRange(l.ganho_em, range);
    if (!agendou && !ganhou) continue;
    const name = (l[field] as string | null) ?? "Não atribuído";
    const cur = map.get(name) ?? { name, agendamentos: 0, ganhos: 0, faturamento: 0 };
    if (agendou) cur.agendamentos++;
    if (ganhou) {
      cur.ganhos++;
      if (l.valor) cur.faturamento += Number(l.valor);
    }
    map.set(name, cur);
  }
  return Array.from(map.values()).sort((a, b) => b.ganhos - a.ganhos);
}

// ============================================================
// Insights de performance por SDR e por Closer (tudo pela DATA DO EVENTO)
// ============================================================

// SDR (FUNIL QUE FECHA): agendou = TODAS as reuniões marcadas pro período pela DATA
// DA REUNIÃO (data_agendamento, ou last_no_show_em p/ os que faltaram), atribuídas a
// quem marcou (agendado_por). Realizadas e no-show são SUBCONJUNTOS de agendadas, então
// agendadas = realizadas + no-show + pendentes. Recebidos/qualificados pelo dono (sdr_responsavel).
export type SdrInsight = {
  name: string;
  recebidos: number;      // leads que entraram pro SDR no período (por created_at)
  qualificados: number;   // desses, quantos chegaram à etapa "Qualificado" ou além
  agendadas: number;      // TODAS as reuniões marcadas pro período (incl. no-show) — fecha o funil
  agendadasVenda: number; // dessas reuniões, quantas viraram venda (ganho_em preenchido)
  realizadas: number;     // das agendadas, quantas aconteceram (reuniao_realizada_em)
  noShow: number;         // das agendadas, quantas faltaram (last_no_show_em)
  comparecimento: number; // realizadas ÷ (realizadas + no-show) (%)
  qualidadeAgendamento: number; // agendadasVenda ÷ agendadas (%) — qualidade do agendamento
};

// Etapas que significam "o lead foi qualificado" ("Qualificado" = em_agendamento
// em diante). Fora: Entrada, Pré qualificado, Sem resposta, Desqualificado.
const QUALIFIED_STATUSES = new Set<string>([
  "agendando", "reuniao_agendada", "no_show",
  "follow_up", "carteira", "negocio_ganho", "negocio_perdido",
]);

export function buildSdrInsights(leads: Lead[], range: ResolvedRange, seedNames: string[] = []): SdrInsight[] {
  const map = new Map<string, { recebidos: number; qualificados: number; agendadas: number; agendadasVenda: number; realizadas: number; noShow: number }>();
  const cell = (name: string | null) => {
    const n = name ?? "Não atribuído";
    const cur = map.get(n) ?? { recebidos: 0, qualificados: 0, agendadas: 0, agendadasVenda: 0, realizadas: 0, noShow: 0 };
    map.set(n, cur);
    return cur;
  };
  // Semeia os SDRs do roster pra TODOS aparecerem (mesmo zerados), não só quem teve atividade.
  for (const n of seedNames) cell(n);
  for (const l of leads) {
    // Recebidos/qualificados pela DATA DE ENTRADA do lead (created_at) no período.
    if (inRange(l.created_at, range)) {
      const c = cell(l.sdr_responsavel);
      c.recebidos++;
      if (QUALIFIED_STATUSES.has(l.status)) c.qualificados++;
    }
    // FUNIL QUE FECHA: "Agendadas" = TODAS as reuniões marcadas pro período, pela
    // DATA DA REUNIÃO. O no-show LIMPA data_agendamento, mas guarda a data original
    // em last_no_show_em — por isso recuperamos a data de lá. Com isso Agendadas =
    // Realizadas + No-show + Pendentes (fecha certinho). Custo: fica MAIOR que a
    // agenda, que esconde no-show (quando dá no-show o lead some do calendário).
    const meetingDate = l.data_agendamento ?? l.last_no_show_em;
    if (inRange(meetingDate, range)) {
      // Atribuição = quem marcou (agendado_por). No-show limpa agendado_por, então
      // agendadoPor() cai pro dono (sdr_responsavel) — mesma regra de antes.
      const c = cell(agendadoPor(l));
      c.agendadas++;
      // Desfecho da reunião (subconjuntos de Agendadas):
      if (l.reuniao_realizada_em) c.realizadas++;
      else if (inRange(l.last_no_show_em, range)) c.noShow++;
      // senão: pendente (reunião marcada que ainda não aconteceu).
      if (l.ganho_em) c.agendadasVenda++; // dessas, quantas viraram venda → qualidade
    }
  }
  return Array.from(map.entries())
    .map(([name, v]) => ({
      name, ...v,
      comparecimento: v.realizadas + v.noShow > 0 ? (v.realizadas / (v.realizadas + v.noShow)) * 100 : 0,
      qualidadeAgendamento: v.agendadas > 0 ? (v.agendadasVenda / v.agendadas) * 100 : 0,
    }))
    .sort((a, b) => b.recebidos - a.recebidos || b.agendadas - a.agendadas);
}

// Closer: reuniões que conduziu (realizadas), no-show, ganhos/perdidos, conversão
// (ganho ÷ reuniões realizadas) e faturamento.
export type CloserInsight = {
  name: string;
  realizadas: number;
  noShow: number;
  ganhos: number;
  perdidos: number;
  conversao: number; // ganhos ÷ realizadas (%)
  faturamento: number;
};

export function buildCloserInsights(leads: Lead[], range: ResolvedRange): CloserInsight[] {
  const map = new Map<string, { realizadas: number; noShow: number; ganhos: number; perdidos: number; faturamento: number }>();
  const cell = (name: string | null) => {
    const n = name ?? "Não atribuído";
    const cur = map.get(n) ?? { realizadas: 0, noShow: 0, ganhos: 0, perdidos: 0, faturamento: 0 };
    map.set(n, cur);
    return cur;
  };
  for (const l of leads) {
    if (inRange(l.reuniao_realizada_em, range)) cell(l.closer_responsavel).realizadas++;
    if (inRange(l.last_no_show_em, range)) cell(l.closer_responsavel).noShow++;
    if (inRange(l.perdido_em, range)) cell(l.closer_responsavel).perdidos++;
    if (inRange(l.ganho_em, range)) {
      const c = cell(l.closer_responsavel);
      c.ganhos++;
      if (l.valor) c.faturamento += Number(l.valor);
    }
  }
  return Array.from(map.entries())
    .map(([name, v]) => ({
      name, ...v,
      conversao: v.realizadas > 0 ? (v.ganhos / v.realizadas) * 100 : 0,
    }))
    .sort((a, b) => b.ganhos - a.ganhos);
}

// ============================================================
// Segmento + Perfil dos leads (pra calibrar campanhas de marketing)
// ============================================================

export type SegmentStat = {
  key: string;
  label: string;
  leads: number;
  qualificados: number;
  agendamentos: number;
  ganhos: number;
  faturamento: number;
  convRate: number; // ganhos ÷ leads (%)
};

/** Agrupa os leads por SEGMENTO da confecção: volume, qualificação, agend., ganhos. */
export function buildSegmentStats(leads: Lead[]): SegmentStat[] {
  const map = new Map<string, SegmentStat>();
  for (const l of leads) {
    const k = l.segmento ?? "sem_segmento";
    const cur = map.get(k) ?? {
      key: k,
      label: k === "sem_segmento" ? "Sem segmento" : (SEGMENTO_LABELS[l.segmento!] ?? k),
      leads: 0, qualificados: 0, agendamentos: 0, ganhos: 0, faturamento: 0, convRate: 0,
    };
    cur.leads++;
    if (wasQualified(l)) cur.qualificados++;
    if (l.data_agendamento) cur.agendamentos++;
    if (l.status === "negocio_ganho") {
      cur.ganhos++;
      if (l.valor) cur.faturamento += Number(l.valor);
    }
    map.set(k, cur);
  }
  return Array.from(map.values())
    .map((s) => ({ ...s, convRate: s.leads > 0 ? (s.ganhos / s.leads) * 100 : 0 }))
    .sort((a, b) => b.leads - a.leads);
}

// Distribuição dos leads por uma dimensão de qualificação (pro "Perfil dos leads").
export type ProfileItem = { value: string; label: string; count: number; ganhos: number; pct: number };
export type ProfileDim = { key: string; label: string; total: number; items: ProfileItem[] };

function distribution(
  leads: Lead[],
  get: (l: Lead) => string | null,
  labels: Record<string, string>,
): { total: number; items: ProfileItem[] } {
  const map = new Map<string, { count: number; ganhos: number }>();
  let withValue = 0;
  for (const l of leads) {
    const v = get(l);
    if (!v) continue;
    withValue++;
    const cur = map.get(v) ?? { count: 0, ganhos: 0 };
    cur.count++;
    if (l.status === "negocio_ganho") cur.ganhos++;
    map.set(v, cur);
  }
  const items = Array.from(map.entries())
    .map(([value, v]) => ({ value, label: labels[value] ?? value, count: v.count, ganhos: v.ganhos, pct: withValue > 0 ? (v.count / withValue) * 100 : 0 }))
    .sort((a, b) => b.count - a.count);
  return { total: withValue, items };
}

/** Perfil dos leads: distribuição em cada dimensão de qualificação (calibra público). */
export function buildProfileStats(leads: Lead[]): ProfileDim[] {
  const dims: { key: string; label: string; get: (l: Lead) => string | null; labels: Record<string, string> }[] = [
    { key: "experiencia", label: "Tempo de mercado", get: (l) => l.experiencia, labels: EXPERIENCIA_LABELS },
    { key: "situacao", label: "Situação atual", get: (l) => l.situacao, labels: SITUACAO_LABELS },
    { key: "canal_vendas", label: "Canal de vendas", get: (l) => l.canal_vendas, labels: CANAL_VENDAS_LABELS },
    { key: "estoque", label: "Estoque pronta entrega", get: (l) => l.estoque, labels: ESTOQUE_LABELS },
    { key: "historico", label: "Histórico de tráfego pago", get: (l) => l.historico, labels: HISTORICO_LABELS },
    { key: "estrutura", label: "Estrutura comercial", get: (l) => l.estrutura, labels: ESTRUTURA_LABELS },
  ];
  return dims.map((d) => {
    const { total, items } = distribution(leads, d.get, d.labels);
    return { key: d.key, label: d.label, total, items };
  });
}

// ============================================================
// Ligações — desempenho por SDR (do histórico lead_events tipo='ligacao')
// ============================================================

// Evento de ligação enxuto (vem de lead_events).
export type CallEventLite = {
  lead_id: string;
  actor_name: string | null;
  created_at: string;
  payload: { outcome?: string } | null;
};

type CallCounters = { total: number; atendeu: number; atendeu_desligou: number; rejeitou: number; chamou_ate_cair: number; nao_chamou: number };

export type CallSdrStat = CallCounters & {
  name: string;
  taxaAtendimento: number;   // atendeu ÷ total (%)
  leadsUnicos: number;       // leads distintos que esse SDR ligou
  avgResponseMs: number | null; // tempo médio entrada→1ª ligação (das 1ªs ligações do período dele)
};

export type CallStats = CallCounters & {
  taxaAtendimento: number;
  leadsUnicos: number;       // leads distintos ligados (geral)
  leadsAgendados: number;    // desses, quantos chegaram a agendar (data_agendamento)
  leadsGanhos: number;       // desses, quantos fecharam (negócio ganho)
  mediaPorDia: number;       // ligações ÷ dias com ligação
  avgResponseMs: number | null; // tempo MÉDIO de resposta: entrada do lead → 1ª ligação (no período)
  respCount: number;         // quantos leads entraram nessa média (1ª ligação no período)
  perSdr: CallSdrStat[];
  byDay: { day: string; label: string; total: number; atendeu: number }[];
};

function emptyCallCounters(): CallCounters {
  return { total: 0, atendeu: 0, atendeu_desligou: 0, rejeitou: 0, chamou_ate_cair: 0, nao_chamou: 0 };
}
function tallyOutcome(c: CallCounters, outcome: string | undefined) {
  c.total++;
  if (outcome === "atendeu") c.atendeu++;
  else if (outcome === "atendeu_desligou") c.atendeu_desligou++;
  else if (outcome === "rejeitou") c.rejeitou++;
  else if (outcome === "chamou_ate_cair") c.chamou_ate_cair++;
  else if (outcome === "nao_chamou") c.nao_chamou++;
}

/**
 * Estatísticas de ligações no período: total, resultados, taxa de atendimento,
 * leads ligados (e quantos agendaram/fecharam) e desempenho por SDR + por dia.
 */
export function buildCallStats(events: CallEventLite[], leads: Lead[], range: ResolvedRange): CallStats {
  const inWindow = events.filter((e) => inRange(e.created_at, range));

  const overall = emptyCallCounters();
  const perSdrMap = new Map<string, CallCounters & { leads: Set<string> }>();
  const overallLeads = new Set<string>();
  const dayMap = new Map<string, { total: number; atendeu: number }>();

  for (const e of inWindow) {
    const outcome = e.payload?.outcome;
    tallyOutcome(overall, outcome);
    overallLeads.add(e.lead_id);

    const name = e.actor_name ?? "Não atribuído";
    const cur = perSdrMap.get(name) ?? { ...emptyCallCounters(), leads: new Set<string>() };
    tallyOutcome(cur, outcome);
    cur.leads.add(e.lead_id);
    perSdrMap.set(name, cur);

    const d = new Date(e.created_at);
    const key = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
    const day = dayMap.get(key) ?? { total: 0, atendeu: 0 };
    day.total++;
    if (outcome === "atendeu") day.atendeu++;
    dayMap.set(key, day);
  }

  // Dos leads ligados, quantos agendaram / ganharam (snapshot pelo status atual).
  const byId = new Map(leads.map((l) => [l.id, l]));
  let leadsAgendados = 0, leadsGanhos = 0;
  for (const id of overallLeads) {
    const l = byId.get(id);
    if (!l) continue;
    if (l.data_agendamento) leadsAgendados++;
    if (l.status === "negocio_ganho") leadsGanhos++;
  }

  // Tempo de resposta (speed-to-lead): da ENTRADA do lead (created_at) até a 1ª LIGAÇÃO.
  // Entra na média o lead que CHEGOU no período (created_at no range) E que já recebeu
  // ligação; mede quão rápido foi contatado. Atribuído ao SDR que fez a 1ª ligação.
  // 1ª ligação = menor created_at entre TODOS os eventos buscados (não só os do período).
  const firstCall = new Map<string, { at: number; actor: string }>();
  for (const e of events) {
    const at = new Date(e.created_at).getTime();
    const cur = firstCall.get(e.lead_id);
    if (!cur || at < cur.at) firstCall.set(e.lead_id, { at, actor: e.actor_name ?? "Não atribuído" });
  }
  let respSum = 0, respCount = 0;
  const respPerSdr = new Map<string, { sum: number; count: number }>();
  for (const [leadId, fc] of firstCall) {
    const l = byId.get(leadId);
    if (!l?.created_at) continue;
    if (!inRange(l.created_at, range)) continue;         // lead CHEGOU no período
    const resp = fc.at - new Date(l.created_at).getTime();
    if (!Number.isFinite(resp) || resp < 0) continue;    // guarda contra dado estranho
    respSum += resp; respCount++;
    const r = respPerSdr.get(fc.actor) ?? { sum: 0, count: 0 };
    r.sum += resp; r.count++; respPerSdr.set(fc.actor, r);
  }
  const avgResponseMs = respCount > 0 ? respSum / respCount : null;

  const perSdr: CallSdrStat[] = Array.from(perSdrMap.entries())
    .map(([name, v]) => {
      const r = respPerSdr.get(name);
      return {
        name,
        total: v.total, atendeu: v.atendeu, atendeu_desligou: v.atendeu_desligou, rejeitou: v.rejeitou,
        chamou_ate_cair: v.chamou_ate_cair, nao_chamou: v.nao_chamou,
        taxaAtendimento: v.total > 0 ? (v.atendeu / v.total) * 100 : 0,
        leadsUnicos: v.leads.size,
        avgResponseMs: r && r.count > 0 ? r.sum / r.count : null,
      };
    })
    .sort((a, b) => b.total - a.total);

  const byDay = Array.from(dayMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, v]) => ({ day, label: day.slice(8) + "/" + day.slice(5, 7), total: v.total, atendeu: v.atendeu }));

  return {
    ...overall,
    taxaAtendimento: overall.total > 0 ? (overall.atendeu / overall.total) * 100 : 0,
    leadsUnicos: overallLeads.size,
    leadsAgendados,
    leadsGanhos,
    mediaPorDia: dayMap.size > 0 ? overall.total / dayMap.size : 0,
    avgResponseMs,
    respCount,
    perSdr,
    byDay,
  };
}

// Formata uma duração (ms) de tempo de resposta pra pt-BR curto: "<1min", "12min",
// "2h 5min", "1d 3h". Usado na métrica de tempo de resposta (speed-to-lead).
export function formatResponseTime(ms: number | null): string {
  if (ms == null) return "—";
  const min = ms / 60000;
  if (min < 1) return "<1min";
  if (min < 60) return `${Math.round(min)}min`;
  const totalH = min / 60;
  if (totalH < 24) {
    const h = Math.floor(totalH);
    const m = Math.round(min - h * 60);
    return m > 0 ? `${h}h ${m}min` : `${h}h`;
  }
  const d = Math.floor(totalH / 24);
  const h = Math.round(totalH - d * 24);
  return h > 0 ? `${d}d ${h}h` : `${d}d`;
}

function pad2(n: number) {
  return String(n).padStart(2, "0");
}

// ============================================================
// Por fonte de marketing (Meta Ads / Indicação / Outbound / Outro)
// ============================================================

export type SourceStat = {
  key: LeadFonte | "sem_fonte";
  label: string;
  leads: number;
  qualificados: number;
  agendamentos: number;
  ganhos: number;
  faturamento: number;
  convRate: number; // ganhos ÷ leads (%)
};

/** Agrupa os leads por fonte: quantos chegaram, qualificaram, agendaram, ganharam. */
export function buildSourceStats(leads: Lead[]): SourceStat[] {
  const map = new Map<LeadFonte | "sem_fonte", SourceStat>();
  for (const l of leads) {
    const k = (l.fonte ?? "sem_fonte") as LeadFonte | "sem_fonte";
    const cur = map.get(k) ?? {
      key: k,
      label: k === "sem_fonte" ? "Sem origem" : FONTE_LABELS[k],
      leads: 0, qualificados: 0, agendamentos: 0, ganhos: 0, faturamento: 0, convRate: 0,
    };
    cur.leads++;
    if (wasQualified(l)) cur.qualificados++;
    if (l.data_agendamento) cur.agendamentos++;
    if (l.status === "negocio_ganho") {
      cur.ganhos++;
      if (l.valor) cur.faturamento += Number(l.valor);
    }
    map.set(k, cur);
  }
  return Array.from(map.values())
    .map((s) => ({ ...s, convRate: s.leads > 0 ? (s.ganhos / s.leads) * 100 : 0 }))
    .sort((a, b) => b.leads - a.leads);
}

// ============================================================
// Geografia — distribuição dos leads por estado/cidade (mapa de calor)
// ============================================================

// Qual recorte de leads o mapa mostra.
export type GeoOutcome = "todos" | "ganhos" | "perdidos" | "agendados";

export const GEO_OUTCOME_LABELS: Record<GeoOutcome, string> = {
  todos: "Todos os leads",
  ganhos: "Ganhos",
  perdidos: "Perdidos",
  agendados: "Agendados",
};

// Um lead entra no recorte escolhido?
function matchesOutcome(l: Lead, outcome: GeoOutcome): boolean {
  switch (outcome) {
    case "ganhos": return l.status === "negocio_ganho";
    case "perdidos": return l.status === "negocio_perdido";
    case "agendados": return !!l.data_agendamento;
    default: return true;
  }
}

export type GeoEstadoStat = { uf: string; nome: string; count: number; faturamento: number };
export type GeoCidadeStat = { cidade: string; uf: string; count: number };
export type GeoStats = {
  outcome: GeoOutcome;
  total: number;          // leads com estado no recorte
  semLocal: number;       // leads do recorte sem estado preenchido
  maxCount: number;       // maior contagem por estado (escala do calor)
  byEstado: GeoEstadoStat[];
  byCidade: GeoCidadeStat[];
};

/**
 * Agrupa os leads por estado (UF) e por cidade, dentro do recorte escolhido
 * (todos/ganhos/perdidos/agendados). Base do mapa de calor + pizza/ranking.
 */
export function buildGeoStats(leads: Lead[], outcome: GeoOutcome = "todos"): GeoStats {
  const estados = new Map<string, GeoEstadoStat>();
  const cidades = new Map<string, GeoCidadeStat>();
  let semLocal = 0;
  let total = 0;

  for (const l of leads) {
    if (!matchesOutcome(l, outcome)) continue;
    const uf = (l.estado ?? "").trim().toUpperCase();
    if (!uf || !UF_LABELS[uf]) { semLocal++; continue; }
    total++;

    const e = estados.get(uf) ?? { uf, nome: UF_LABELS[uf], count: 0, faturamento: 0 };
    e.count++;
    if (l.status === "negocio_ganho" && l.valor) e.faturamento += Number(l.valor);
    estados.set(uf, e);

    const cidadeNome = (l.cidade ?? "").trim();
    if (cidadeNome) {
      const key = `${cidadeNome.toLowerCase()}|${uf}`;
      const c = cidades.get(key) ?? { cidade: cidadeNome, uf, count: 0 };
      c.count++;
      cidades.set(key, c);
    }
  }

  const byEstado = Array.from(estados.values()).sort((a, b) => b.count - a.count);
  const byCidade = Array.from(cidades.values()).sort((a, b) => b.count - a.count);
  const maxCount = byEstado.reduce((m, e) => Math.max(m, e.count), 0);

  return { outcome, total, semLocal, maxCount, byEstado, byCidade };
}

// ============================================================
// Análises inteligentes (dia da semana, mensal, criativos)
// ============================================================

/** Lead chegou a ser qualificado? (agendou reunião ou está na etapa Qualificado+) */
function wasQualified(l: Lead): boolean {
  if (l.agendado_em) return true;
  return ["agendando", "reuniao_agendada", "no_show", "follow_up", "carteira", "negocio_ganho"].includes(l.status);
}

const WD_LABELS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const WD_ORDER = [1, 2, 3, 4, 5, 6, 0]; // Seg → Dom

export type WeekdayStat = { label: string; ganhos: number; leadsGanhos: number };

/**
 * Por dia da semana:
 * - ganhos: negócios cujo GANHO caiu nesse dia (qual dia mais sai venda).
 * - leadsGanhos: leads que viraram ganho, contados pelo dia em que CHEGARAM
 *   (qual dia chegam os leads que mais convertem).
 */
export function buildWeekdayStats(leads: Lead[]): WeekdayStat[] {
  const ganhos = Array(7).fill(0);
  const leadsGanhos = Array(7).fill(0);
  for (const l of leads) {
    if (l.status !== "negocio_ganho") continue;
    if (l.ganho_em) ganhos[new Date(l.ganho_em).getDay()]++;
    leadsGanhos[new Date(l.created_at).getDay()]++;
  }
  return WD_ORDER.map((wd) => ({ label: WD_LABELS[wd], ganhos: ganhos[wd], leadsGanhos: leadsGanhos[wd] }));
}

export type MonthStat = { label: string; chegaram: number; qualificados: number; ganhos: number };

/** Coorte por mês de ENTRADA do lead: quantos chegaram, qualificaram e ganharam. */
export function buildMonthlyStats(leads: Lead[], months = 6): MonthStat[] {
  const now = new Date();
  const buckets: { key: string; stat: MonthStat }[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const d = subMonths(now, i);
    buckets.push({
      key: format(d, "yyyy-MM"),
      stat: { label: format(d, "MMM/yy", { locale: ptBR }), chegaram: 0, qualificados: 0, ganhos: 0 },
    });
  }
  const idx = new Map(buckets.map((b, i) => [b.key, i]));
  for (const l of leads) {
    const i = idx.get(format(new Date(l.created_at), "yyyy-MM"));
    if (i == null) continue;
    buckets[i].stat.chegaram++;
    if (wasQualified(l)) buckets[i].stat.qualificados++;
    if (l.status === "negocio_ganho") buckets[i].stat.ganhos++;
  }
  return buckets.map((b) => b.stat);
}

// ============================================================
// Relatório por criativo — RESULTADO REAL no CRM (leads → agendados → reuniões →
// ganhos → faturamento). Sem custo por criativo: a Meta não permite saber o
// criativo exato do gasto, então rateá-lo enganaria. Custo é só no geral.
// ============================================================
export type CreativeReportRow = {
  codigo: string;         // chave canônica (texto) — "C1-08", "27V3", "8"
  label: string;          // "[C1-08]"
  leads: number;          // leads REAIS que entraram no CRM com esse código
  qualificados: number;   // desses, quantos chegaram à etapa "Qualificado" ou além
  agendadas: number;
  realizadas: number;
  ganhos: number;
  faturamento: number;
  ticket: number;         // faturamento ÷ ganhos
  taxaQualif: number;     // qualificados ÷ leads (%)
  taxaAgenda: number;     // agendadas ÷ leads (%)
  convLead: number;       // ganhos ÷ leads (%)
};

export function buildCreativeReport(leads: Lead[], range: ResolvedRange): CreativeReportRow[] {
  type Acc = Omit<CreativeReportRow, "ticket" | "taxaQualif" | "taxaAgenda" | "convLead">;
  const map = new Map<string, Acc>();
  // `display` = rótulo humano preferido (alfanumérico real vindo do lead).
  const cell = (codigo: string, display?: string): Acc => {
    let cur = map.get(codigo);
    if (!cur) {
      cur = { codigo, label: `[${display ?? codigo}]`, leads: 0, qualificados: 0, agendadas: 0, realizadas: 0, ganhos: 0, faturamento: 0 };
      map.set(codigo, cur);
    } else if (display && /[A-Za-z-]/.test(display) && !/[A-Za-z-]/.test(cur.label)) {
      cur.label = `[${display}]`; // prefere o rótulo alfanumérico real ao numérico
    }
    return cur;
  };

  // Resultado real no CRM (cada evento pela sua data) — inclui alfanuméricos.
  for (const l of leads) {
    const k = creativeKey(l.criativo_codigo_txt, l.criativo_codigo);
    if (!k) continue;
    const disp = (l.criativo_codigo_txt || "").trim() || undefined;
    if (inRange(l.created_at, range)) {
      const c = cell(k, disp);
      c.leads++;
      if (QUALIFIED_STATUSES.has(l.status)) c.qualificados++;
    }
    if (inRange(l.data_agendamento, range)) cell(k, disp).agendadas++;
    if (inRange(l.reuniao_realizada_em, range)) cell(k, disp).realizadas++;
    if (inRange(l.ganho_em, range)) {
      const c = cell(k, disp);
      c.ganhos++;
      if (l.valor) c.faturamento += Number(l.valor);
    }
  }

  return Array.from(map.values())
    .map((v) => ({
      ...v,
      ticket: v.ganhos > 0 ? v.faturamento / v.ganhos : 0,
      taxaQualif: v.leads > 0 ? (v.qualificados / v.leads) * 100 : 0,
      taxaAgenda: v.leads > 0 ? (v.agendadas / v.leads) * 100 : 0,
      convLead: v.leads > 0 ? (v.ganhos / v.leads) * 100 : 0,
    }))
    .sort((a, b) => b.ganhos - a.ganhos || b.faturamento - a.faturamento || b.leads - a.leads);
}

// Série temporal do desempenho de criativos (leads/agendados/ganhos atribuídos a
// QUALQUER criativo), por MÊS (últimos N) e por SEMANA (dentro do intervalo).
export type CreativePeriodPoint = { label: string; leads: number; agendadas: number; ganhos: number; faturamento: number };

function isCreative(l: Lead): boolean {
  return creativeKey(l.criativo_codigo_txt, l.criativo_codigo) != null;
}

export function buildCreativeMonthly(leads: Lead[], months = 6): CreativePeriodPoint[] {
  const now = new Date();
  const idx = new Map<string, CreativePeriodPoint>();
  const out: CreativePeriodPoint[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const d = subMonths(now, i);
    const key = format(d, "yyyy-MM");
    const p: CreativePeriodPoint = { label: format(d, "MMM/yy", { locale: ptBR }), leads: 0, agendadas: 0, ganhos: 0, faturamento: 0 };
    idx.set(key, p);
    out.push(p);
  }
  const mk = (iso: string | null) => (iso ? format(new Date(iso), "yyyy-MM") : null);
  for (const l of leads) {
    if (!isCreative(l)) continue;
    const cm = mk(l.created_at); if (cm && idx.has(cm)) idx.get(cm)!.leads++;
    const am = mk(l.data_agendamento); if (am && idx.has(am)) idx.get(am)!.agendadas++;
    const gm = mk(l.ganho_em); if (gm && idx.has(gm)) { const p = idx.get(gm)!; p.ganhos++; if (l.valor) p.faturamento += Number(l.valor); }
  }
  return out;
}

export function buildCreativeWeekly(leads: Lead[], range: ResolvedRange): CreativePeriodPoint[] {
  const end = range.end;
  // Início: range.start ou 8 semanas atrás (evita séries gigantes em "Tempo todo").
  const start = range.start ?? new Date(end.getTime() - 8 * 7 * 86400000);
  const startOfWeek = (d: Date) => { const x = new Date(d); x.setHours(0, 0, 0, 0); const day = (x.getDay() + 6) % 7; x.setDate(x.getDate() - day); return x; };
  const weeks: { s: Date; e: Date; p: CreativePeriodPoint }[] = [];
  let cur = startOfWeek(start);
  let guard = 0;
  while (cur <= end && guard++ < 20) {
    const wEnd = new Date(cur.getTime() + 7 * 86400000 - 1);
    weeks.push({ s: new Date(cur), e: wEnd, p: { label: format(cur, "dd/MM", { locale: ptBR }), leads: 0, agendadas: 0, ganhos: 0, faturamento: 0 } });
    cur = new Date(cur.getTime() + 7 * 86400000);
  }
  const inWk = (iso: string | null, s: Date, e: Date) => { if (!iso) return false; const t = new Date(iso).getTime(); return t >= s.getTime() && t <= e.getTime(); };
  for (const l of leads) {
    if (!isCreative(l)) continue;
    for (const w of weeks) {
      if (inWk(l.created_at, w.s, w.e)) w.p.leads++;
      if (inWk(l.data_agendamento, w.s, w.e)) w.p.agendadas++;
      if (inWk(l.ganho_em, w.s, w.e)) { w.p.ganhos++; if (l.valor) w.p.faturamento += Number(l.valor); }
    }
  }
  return weeks.map((w) => w.p);
}

export type CreativeStat = { codigo: string; label: string; ganhos: number; faturamento: number };

/** Performance por criativo: quais anúncios (códigos) mais vendem. Inclui alfanuméricos. */
export function buildCreativeStats(leads: Lead[]): CreativeStat[] {
  const map = new Map<string, CreativeStat>();
  for (const l of leads) {
    if (l.status !== "negocio_ganho") continue;
    const k = creativeKey(l.criativo_codigo_txt, l.criativo_codigo);
    if (!k) continue;
    const disp = (l.criativo_codigo_txt || "").trim() || k;
    const cur = map.get(k) ?? { codigo: k, label: `[${disp}]`, ganhos: 0, faturamento: 0 };
    cur.ganhos++;
    if (l.valor) cur.faturamento += Number(l.valor);
    map.set(k, cur);
  }
  return Array.from(map.values()).sort((a, b) => b.ganhos - a.ganhos);
}

// ============================================================
// CSV
// ============================================================

function csvEscape(v: unknown): string {
  if (v == null) return "";
  const s = String(v);
  if (s.includes(",") || s.includes("\"") || s.includes("\n")) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function buildLeadsCsv(leads: Lead[]): string {
  const headers = [
    "Criado em",
    "Empresa",
    "Decisor",
    "Telefone",
    "Instagram",
    "Cidade",
    "Estado",
    "Status",
    "Origem",
    "Valor",
    "SDR responsável",
    "Closer responsável",
    "Data da reunião",
    "Ganho em",
    "Local",
    "Estoque",
    "Histórico tráfego",
    "Estrutura comercial",
    "BANT Budget",
    "BANT Authority",
    "BANT Need",
    "BANT Timing",
    "Motivo perda",
    "Motivo desqualificação",
    "Observações",
    "Meet link",
  ];
  const rows = leads.map((l) => [
    new Date(l.created_at).toISOString(),
    l.empresa ?? "",
    l.nome,
    l.telefone,
    l.instagram ?? "",
    l.cidade ?? "",
    l.estado ?? "",
    STATUS_LABELS[l.status],
    l.fonte ? FONTE_LABELS[l.fonte] : "",
    l.valor ?? "",
    l.sdr_responsavel ?? "",
    l.closer_responsavel ?? "",
    l.data_agendamento ?? "",
    l.ganho_em ?? "",
    l.local ?? "",
    l.estoque ?? "",
    l.historico ?? "",
    l.estrutura ?? "",
    l.bant_budget ?? "",
    l.bant_authority ?? "",
    l.bant_need ?? "",
    l.bant_timing ?? "",
    l.motivo_perda ?? "",
    l.motivo_desqualificacao ?? "",
    l.observacoes ?? "",
    l.meet_link ?? "",
  ]);
  const lines = [headers, ...rows].map((row) => row.map(csvEscape).join(","));
  return lines.join("\n");
}

export function downloadCsv(filename: string, content: string) {
  const blob = new Blob(["﻿" + content], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// ============================================================
// INSIGHTS — cruzamentos de conversão/ticket a partir dos dados que já temos.
// Conversão aqui = win rate = ganhos ÷ (ganhos + perdidos) DECIDIDOS no período
// (por ganho_em / perdido_em). Ticket = faturamento ÷ ganhos do grupo.
// ============================================================
export type OutcomeGroup = {
  key: string;
  label: string;
  ganhos: number;
  perdidos: number;
  decididos: number;   // ganhos + perdidos
  winRate: number;     // ganhos / decididos (%)
  faturamento: number;
  ticket: number;      // faturamento / ganhos
};

// Agrupa os leads DECIDIDOS no período por uma chave, somando ganhos/perdidos/faturamento.
function groupOutcomes(
  leads: Lead[],
  range: ResolvedRange,
  keyOf: (l: Lead) => { key: string; label: string } | null,
): OutcomeGroup[] {
  const m = new Map<string, OutcomeGroup>();
  const bump = (k: { key: string; label: string }) => {
    let g = m.get(k.key);
    if (!g) { g = { key: k.key, label: k.label, ganhos: 0, perdidos: 0, decididos: 0, winRate: 0, faturamento: 0, ticket: 0 }; m.set(k.key, g); }
    return g;
  };
  for (const l of leads) {
    const won = inRange(l.ganho_em, range);
    const lost = inRange(l.perdido_em, range);
    if (!won && !lost) continue;
    const k = keyOf(l);
    if (!k) continue;
    const g = bump(k);
    if (won) { g.ganhos++; g.faturamento += Number(l.valor ?? 0); }
    if (lost) g.perdidos++;
  }
  const out = [...m.values()];
  for (const g of out) {
    g.decididos = g.ganhos + g.perdidos;
    g.winRate = g.decididos > 0 ? (g.ganhos / g.decididos) * 100 : 0;
    g.ticket = g.ganhos > 0 ? g.faturamento / g.ganhos : 0;
  }
  // Ordena por volume decidido (mais relevante primeiro), depois win rate.
  return out.sort((a, b) => b.decididos - a.decididos || b.winRate - a.winRate);
}

export type InsightsData = {
  decididos: number;          // total ganhos+perdidos no período
  ganhos: number;
  perdidos: number;
  winRateGeral: number;
  byLocal: OutcomeGroup[];     // Presencial × Online
  bySegmento: OutcomeGroup[];  // por segmento
  byEstado: OutcomeGroup[];    // por localização (UF)
  byCanal: OutcomeGroup[];     // perfil: canal de vendas
  bySituacao: OutcomeGroup[];  // perfil: situação comercial
  byHistorico: OutcomeGroup[]; // perfil: histórico de tráfego
  byTiming: OutcomeGroup[];    // BANT timing (urgência)
  byBudget: OutcomeGroup[];    // BANT budget (verba)
  bestTicket: OutcomeGroup | null;   // segmento com maior ticket médio (mín. 1 ganho)
  bestConvSegmento: OutcomeGroup | null; // segmento que mais converte (mín. 3 decididos)
  ticketGeral: number;
};

export function buildInsights(leads: Lead[], range: ResolvedRange): InsightsData {
  const byLocal = groupOutcomes(leads, range, (l) =>
    l.local ? { key: l.local, label: LOCAL_LABELS[l.local] } : { key: "sem", label: "Sem local definido" });
  const bySegmento = groupOutcomes(leads, range, (l) =>
    l.segmento ? { key: l.segmento, label: SEGMENTO_LABELS[l.segmento] ?? l.segmento } : null);
  const byEstado = groupOutcomes(leads, range, (l) =>
    l.estado ? { key: l.estado, label: UF_LABELS[l.estado] ? `${l.estado} · ${UF_LABELS[l.estado]}` : l.estado } : null);
  const byCanal = groupOutcomes(leads, range, (l) =>
    l.canal_vendas ? { key: l.canal_vendas, label: CANAL_VENDAS_LABELS[l.canal_vendas] } : null);
  const bySituacao = groupOutcomes(leads, range, (l) =>
    l.situacao ? { key: l.situacao, label: SITUACAO_LABELS[l.situacao] } : null);
  const byHistorico = groupOutcomes(leads, range, (l) =>
    l.historico ? { key: l.historico, label: HISTORICO_LABELS[l.historico] } : null);
  const byTiming = groupOutcomes(leads, range, (l) =>
    l.bant_timing ? { key: l.bant_timing, label: BANT_TIMING_LABELS[l.bant_timing] } : null);
  const byBudget = groupOutcomes(leads, range, (l) =>
    l.bant_budget ? { key: l.bant_budget, label: BANT_BUDGET_LABELS[l.bant_budget] } : null);

  const ganhos = leads.filter((l) => inRange(l.ganho_em, range)).length;
  const perdidos = leads.filter((l) => inRange(l.perdido_em, range)).length;
  const decididos = ganhos + perdidos;
  const faturamento = leads.reduce((s, l) => s + (inRange(l.ganho_em, range) ? Number(l.valor ?? 0) : 0), 0);

  const bestTicket = [...bySegmento].filter((g) => g.ganhos >= 1).sort((a, b) => b.ticket - a.ticket)[0] ?? null;
  const bestConvSegmento = [...bySegmento].filter((g) => g.decididos >= 3).sort((a, b) => b.winRate - a.winRate)[0] ?? null;

  return {
    decididos, ganhos, perdidos,
    winRateGeral: decididos > 0 ? (ganhos / decididos) * 100 : 0,
    byLocal, bySegmento, byEstado, byCanal, bySituacao, byHistorico, byTiming, byBudget,
    bestTicket, bestConvSegmento,
    ticketGeral: ganhos > 0 ? faturamento / ganhos : 0,
  };
}

// ============================================================
// INSIGHTS DE HORÁRIO & DIA DA SEMANA (speed-to-lead / picos / perfil de compra).
// Tudo no fuso local do navegador. "Chegada" = created_at; "ganho" = ganho_em;
// "reunião" = data_agendamento. Conversão por hora/dia usa o COORTE que chegou no
// período (won = status negócio_ganho).
// ============================================================
export const DOW_LABELS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

export type HourDatum = { hour: number; leads: number; won: number; rate: number };
export type DowDatum = { dow: number; label: string; leads: number; won: number; rate: number };
export type TimeInsights = {
  totalLeads: number;
  totalWon: number;
  arrivalByHour: number[];   // 24
  arrivalByDow: number[];    // 7
  heat: number[][];          // [7][24] chegadas
  heatMax: number;
  convByHour: HourDatum[];
  convByDow: DowDatum[];
  wonArrivalByHour: number[];
  wonArrivalByDow: number[];
  wonByHour: number[];       // por hora do GANHO
  wonByDow: number[];        // por dia do GANHO
  meetingByHour: number[];   // por hora da reunião (data_agendamento)
  peakArrivalHour: number;
  peakArrivalDow: number;
  bestConvHour: HourDatum | null;
  bestConvDow: DowDatum | null;
  topWonArrivalHour: number;
  topWonDow: number;
  topMeetingHour: number;
};

export function buildTimeInsights(leads: Lead[], range: ResolvedRange): TimeInsights {
  const cohort = filterLeadsByRange(leads, range); // chegaram no período (created_at)
  const arrivalByHour = new Array(24).fill(0);
  const arrivalByDow = new Array(7).fill(0);
  const heat: number[][] = Array.from({ length: 7 }, () => new Array(24).fill(0));
  const hourWon = new Array(24).fill(0);
  const dowWon = new Array(7).fill(0);
  for (const l of cohort) {
    const d = new Date(l.created_at);
    const h = d.getHours(), w = d.getDay();
    arrivalByHour[h]++; arrivalByDow[w]++; heat[w][h]++;
    if (l.status === "negocio_ganho") { hourWon[h]++; dowWon[w]++; }
  }
  const convByHour: HourDatum[] = arrivalByHour.map((n, h) => ({ hour: h, leads: n, won: hourWon[h], rate: n ? (hourWon[h] / n) * 100 : 0 }));
  const convByDow: DowDatum[] = arrivalByDow.map((n, w) => ({ dow: w, label: DOW_LABELS[w], leads: n, won: dowWon[w], rate: n ? (dowWon[w] / n) * 100 : 0 }));

  const wonArrivalByHour = new Array(24).fill(0);
  const wonArrivalByDow = new Array(7).fill(0);
  const wonByHour = new Array(24).fill(0);
  const wonByDow = new Array(7).fill(0);
  let totalWon = 0;
  for (const l of leads) {
    if (!inRange(l.ganho_em, range)) continue;
    totalWon++;
    const g = new Date(l.ganho_em!);
    wonByHour[g.getHours()]++; wonByDow[g.getDay()]++;
    const c = new Date(l.created_at);
    wonArrivalByHour[c.getHours()]++; wonArrivalByDow[c.getDay()]++;
  }

  const meetingByHour = new Array(24).fill(0);
  for (const l of leads) {
    if (!l.data_agendamento || !inRange(l.data_agendamento, range)) continue;
    meetingByHour[new Date(l.data_agendamento).getHours()]++;
  }

  const argmax = (a: number[]) => a.reduce((bi, v, i) => (v > a[bi] ? i : bi), 0);
  const heatMax = Math.max(1, ...heat.flat());
  const bestConvHour = [...convByHour].filter((x) => x.leads >= 5).sort((a, b) => b.rate - a.rate)[0] ?? null;
  const bestConvDow = [...convByDow].filter((x) => x.leads >= 5).sort((a, b) => b.rate - a.rate)[0] ?? null;

  return {
    totalLeads: cohort.length, totalWon,
    arrivalByHour, arrivalByDow, heat, heatMax,
    convByHour, convByDow,
    wonArrivalByHour, wonArrivalByDow, wonByHour, wonByDow, meetingByHour,
    peakArrivalHour: argmax(arrivalByHour), peakArrivalDow: argmax(arrivalByDow),
    bestConvHour, bestConvDow,
    topWonArrivalHour: argmax(wonArrivalByHour), topWonDow: argmax(wonByDow), topMeetingHour: argmax(meetingByHour),
  };
}

// ============================================================
// NEGÓCIOS GANHOS POR DIA DA SEMANA — visão detalhada (Insights).
// Conta pela DATA DO GANHO (ganho_em), no período. Por dia: nº de vendas,
// faturamento, ticket médio e % do total. Também o dia de CHEGADA dos leads
// que viraram venda (pra saber quando entra quem fecha). Ordem Seg→Dom.
// ============================================================
const WD_FULL = ["Domingo", "Segunda-feira", "Terça-feira", "Quarta-feira", "Quinta-feira", "Sexta-feira", "Sábado"];

export type WonWeekdayRow = {
  dow: number;          // 0=Dom .. 6=Sáb
  label: string;        // "Seg"
  fullLabel: string;    // "Segunda-feira"
  ganhos: number;       // vendas fechadas nesse dia (por ganho_em)
  faturamento: number;  // soma do valor fechado
  ticket: number;       // faturamento ÷ ganhos
  pct: number;          // % das vendas do período
  pctFat: number;       // % do faturamento do período
  chegaram: number;     // leads que viraram venda e CHEGARAM nesse dia (created_at)
};
export type WonWeekdayReport = {
  rows: WonWeekdayRow[];            // ordenado Seg→Dom
  totalGanhos: number;
  totalFaturamento: number;
  ticketGeral: number;
  maxGanhos: number;                // pro dimensionamento das barras
  maxFaturamento: number;
  bestDay: WonWeekdayRow | null;        // mais vendas
  bestRevenueDay: WonWeekdayRow | null; // mais faturamento
  bestTicketDay: WonWeekdayRow | null;  // melhor ticket médio (≥1 venda)
  weekdayGanhos: number;            // seg–sex
  weekendGanhos: number;            // sáb + dom
};

/** Negócios ganhos quebrados por dia da semana (contagem, faturamento, ticket). */
export function buildWonByWeekday(leads: Lead[], range: ResolvedRange): WonWeekdayReport {
  const ganhos = new Array(7).fill(0);
  const faturamento = new Array(7).fill(0);
  const chegaram = new Array(7).fill(0);
  for (const l of leads) {
    if (!inRange(l.ganho_em, range)) continue;
    const w = new Date(l.ganho_em!).getDay();
    ganhos[w]++;
    faturamento[w] += Number(l.valor ?? 0) || 0;
    chegaram[new Date(l.created_at).getDay()]++;
  }
  const totalGanhos = ganhos.reduce((a, b) => a + b, 0);
  const totalFaturamento = faturamento.reduce((a, b) => a + b, 0);
  const rows: WonWeekdayRow[] = WD_ORDER.map((w) => ({
    dow: w,
    label: WD_LABELS[w],
    fullLabel: WD_FULL[w],
    ganhos: ganhos[w],
    faturamento: faturamento[w],
    ticket: ganhos[w] > 0 ? faturamento[w] / ganhos[w] : 0,
    pct: totalGanhos > 0 ? (ganhos[w] / totalGanhos) * 100 : 0,
    pctFat: totalFaturamento > 0 ? (faturamento[w] / totalFaturamento) * 100 : 0,
    chegaram: chegaram[w],
  }));
  const withWins = rows.filter((r) => r.ganhos > 0);
  const best = (fn: (r: WonWeekdayRow) => number) =>
    withWins.length ? [...withWins].sort((a, b) => fn(b) - fn(a))[0] : null;
  return {
    rows,
    totalGanhos,
    totalFaturamento,
    ticketGeral: totalGanhos > 0 ? totalFaturamento / totalGanhos : 0,
    maxGanhos: Math.max(0, ...ganhos),
    maxFaturamento: Math.max(0, ...faturamento),
    bestDay: best((r) => r.ganhos * 1e9 + r.faturamento),
    bestRevenueDay: best((r) => r.faturamento),
    bestTicketDay: best((r) => r.ticket),
    weekdayGanhos: ganhos[1] + ganhos[2] + ganhos[3] + ganhos[4] + ganhos[5],
    weekendGanhos: ganhos[0] + ganhos[6],
  };
}

// ============================================================
// REUNIÕES POR DIA DA SEMANA — agendadas × realizadas e no-show (Insights).
// Cada série bate com os KPIs do topo (mesmos filtros de período por data do
// evento): agendadas=data_agendamento (igual à agenda) · realizadas=reuniao_realizada_em
// · no-show=last_no_show_em. O EIXO é o dia da semana da REUNIÃO (data_agendamento; p/
// no-show, last_no_show_em = a reunião perdida). Comparecimento e % de no-show
// são calculados sobre reuniões que tiveram desfecho (realizada + no-show), o
// que mantém a taxa entre 0–100% independente de bordas de período. Ordem Seg→Dom.
// ============================================================
export type MeetingWeekdayRow = {
  dow: number;              // 0=Dom .. 6=Sáb
  label: string;            // "Seg"
  fullLabel: string;        // "Segunda-feira"
  agendadas: number;        // reuniões agendadas (data_agendamento no período)
  realizadas: number;       // reuniões realizadas (reuniao_realizada_em no período)
  noShow: number;           // no-shows (last_no_show_em no período)
  comparecimento: number;   // realizadas ÷ (realizadas + no-show) · %
  noShowRate: number;       // no-show ÷ (realizadas + no-show) · %
};
export type MeetingWeekdayReport = {
  rows: MeetingWeekdayRow[];       // ordenado Seg→Dom
  totalAgendadas: number;
  totalRealizadas: number;
  totalNoShow: number;
  comparecimentoGeral: number;     // realizadas ÷ (realizadas + no-show)
  noShowRateGeral: number;
  maxVolume: number;               // max(agendadas, realizadas) — escala das barras
  maxNoShow: number;
  bestAttendanceDay: MeetingWeekdayRow | null;  // melhor comparecimento (mín. 3 desfechos)
  worstNoShowDay: MeetingWeekdayRow | null;     // mais no-shows
  busiestDay: MeetingWeekdayRow | null;         // mais reuniões agendadas
};

/** Reuniões agendadas × realizadas e no-shows, por dia da semana da reunião. */
export function buildMeetingsByWeekday(leads: Lead[], range: ResolvedRange): MeetingWeekdayReport {
  const agendadas = new Array(7).fill(0);
  const realizadas = new Array(7).fill(0);
  const noShow = new Array(7).fill(0);
  const dowOf = (iso: string | null) => (iso ? new Date(iso).getDay() : null);

  for (const l of leads) {
    // Agendada (IGUAL À AGENDA): reunião com data no período (data_agendamento).
    // Dia = o da reunião. (No-show limpa data_agendamento → cai só na série noShow.)
    if (inRange(l.data_agendamento, range)) {
      const w = dowOf(l.data_agendamento);
      if (w != null) agendadas[w]++;
    }
    // Realizada: a reunião aconteceu no período. Dia = o da reunião.
    if (inRange(l.reuniao_realizada_em, range)) {
      const w = dowOf(l.data_agendamento ?? l.reuniao_realizada_em);
      if (w != null) realizadas[w]++;
    }
    // No-show: dia da reunião perdida (last_no_show_em guarda a data_agendamento antiga).
    if (inRange(l.last_no_show_em, range)) {
      const w = dowOf(l.last_no_show_em);
      if (w != null) noShow[w]++;
    }
  }

  const rows: MeetingWeekdayRow[] = WD_ORDER.map((w) => {
    const desfechos = realizadas[w] + noShow[w];
    return {
      dow: w,
      label: WD_LABELS[w],
      fullLabel: WD_FULL[w],
      agendadas: agendadas[w],
      realizadas: realizadas[w],
      noShow: noShow[w],
      comparecimento: desfechos > 0 ? (realizadas[w] / desfechos) * 100 : 0,
      noShowRate: desfechos > 0 ? (noShow[w] / desfechos) * 100 : 0,
    };
  });

  const totalRealizadas = realizadas.reduce((a, b) => a + b, 0);
  const totalNoShow = noShow.reduce((a, b) => a + b, 0);
  const totalDesfechos = totalRealizadas + totalNoShow;
  const sortTop = (arr: MeetingWeekdayRow[], fn: (r: MeetingWeekdayRow) => number) =>
    arr.length ? [...arr].sort((a, b) => fn(b) - fn(a))[0] : null;

  return {
    rows,
    totalAgendadas: agendadas.reduce((a, b) => a + b, 0),
    totalRealizadas,
    totalNoShow,
    comparecimentoGeral: totalDesfechos > 0 ? (totalRealizadas / totalDesfechos) * 100 : 0,
    noShowRateGeral: totalDesfechos > 0 ? (totalNoShow / totalDesfechos) * 100 : 0,
    maxVolume: Math.max(0, ...agendadas, ...realizadas),
    maxNoShow: Math.max(0, ...noShow),
    bestAttendanceDay: sortTop(rows.filter((r) => r.realizadas + r.noShow >= 3), (r) => r.comparecimento),
    worstNoShowDay: sortTop(rows.filter((r) => r.noShow > 0), (r) => r.noShow),
    busiestDay: sortTop(rows.filter((r) => r.agendadas > 0), (r) => r.agendadas),
  };
}

// ============================================================
// CAMPANHAS — agrupamentos por CANAL e por CAMPANHA (painel tipo UTMIFY).
// Coorte por created_at no período. qualificado = chegou em "Qualificado"+ (snapshot).
// Spend por campanha ainda não vem do sync (só por criativo) — ROAS de campanha
// aparece quando o sync estendido estiver ligado; por ora foca no funil + ganhos.
// ============================================================
export type AdGroupStat = {
  key: string; label: string;
  leads: number; qualificados: number; agendados: number; ganhos: number; perdidos: number;
  faturamento: number; convLead: number; ticket: number;
};

function groupAds(leads: Lead[], range: ResolvedRange, keyOf: (l: Lead) => { key: string; label: string } | null): AdGroupStat[] {
  const m = new Map<string, AdGroupStat>();
  for (const l of leads) {
    if (!inRange(l.created_at, range)) continue; // coorte = entrou no período
    const k = keyOf(l);
    if (!k) continue;
    let g = m.get(k.key);
    if (!g) { g = { key: k.key, label: k.label, leads: 0, qualificados: 0, agendados: 0, ganhos: 0, perdidos: 0, faturamento: 0, convLead: 0, ticket: 0 }; m.set(k.key, g); }
    g.leads++;
    if (QUALIFIED_STATUSES.has(l.status)) g.qualificados++;
    if (l.data_agendamento || ["reuniao_agendada", "no_show", "follow_up", "carteira", "negocio_ganho", "negocio_perdido"].includes(l.status)) g.agendados++;
    if (l.status === "negocio_ganho") { g.ganhos++; g.faturamento += Number(l.valor ?? 0); }
    if (l.status === "negocio_perdido") g.perdidos++;
  }
  const out = [...m.values()];
  for (const g of out) { g.convLead = g.leads > 0 ? (g.ganhos / g.leads) * 100 : 0; g.ticket = g.ganhos > 0 ? g.faturamento / g.ganhos : 0; }
  return out.sort((a, b) => b.leads - a.leads);
}

const CANAL_LABELS: Record<string, string> = { ig: "Instagram", wa: "WhatsApp", fb: "Facebook", mt: "Meta (WA/FB)", ad: "Meta Ads", meta: "Meta", whatsapp: "WhatsApp", manual: "Manual" };

export function buildCanalStats(leads: Lead[], range: ResolvedRange): AdGroupStat[] {
  return groupAds(leads, range, (l) => {
    const c = (l.canal || l.utm_source || "").toString().trim().toLowerCase();
    const key = c || "sem_canal";
    return { key, label: CANAL_LABELS[key] ?? (c ? c : "Sem canal") };
  });
}

export function buildCampaignStats(leads: Lead[], range: ResolvedRange): AdGroupStat[] {
  return groupAds(leads, range, (l) => {
    const c = (l.utm_campaign || l.campaign_id || "").toString().trim();
    if (!c) return null; // só leads com campanha identificada
    return { key: c, label: c };
  });
}

// Métricas do funil (CRM) de um conjunto de leads (coorte já filtrada).
function funnelOf(ls: Lead[]) {
  let leads = 0, qualificados = 0, agendados = 0, ganhos = 0, perdidos = 0, faturamento = 0;
  for (const l of ls) {
    leads++;
    if (QUALIFIED_STATUSES.has(l.status)) qualificados++;
    if (l.data_agendamento || ["reuniao_agendada", "no_show", "follow_up", "carteira", "negocio_ganho", "negocio_perdido"].includes(l.status)) agendados++;
    if (l.status === "negocio_ganho") { ganhos++; faturamento += Number(l.valor ?? 0); }
    if (l.status === "negocio_perdido") perdidos++;
  }
  return {
    leads, qualificados, agendados, ganhos, perdidos, faturamento,
    convLead: leads > 0 ? (ganhos / leads) * 100 : 0,
    ticket: ganhos > 0 ? faturamento / ganhos : 0,
  };
}

export type AdNode = {
  id: string; name: string;
  spend: number; metaLeads: number; impressions: number; clicks: number;
  leads: number; qualificados: number; agendados: number; ganhos: number; perdidos: number;
  faturamento: number; convLead: number; ticket: number;
  cpl: number | null; cac: number | null; roas: number | null;
};
export type AdsetNode = AdNode & { ads: AdNode[] };
export type CampaignNode = AdNode & { adsets: AdsetNode[] };

/**
 * Árvore campanha → conjunto → anúncio (tipo UTMIFY). Em cada nível cruza o GASTO da
 * Meta (meta_campaign_spend_daily) com o FUNIL do CRM (leads pela coorte do período,
 * bucketizados por campaign_id/adset_id/ad_id) → CPL/CAC/ROAS por nível.
 */
export function buildCampaignTree(
  leads: Lead[], range: ResolvedRange, campaignDays: MetaCampaignSpendDay[],
): CampaignNode[] {
  // 1) leads da coorte, bucketizados por nível
  const byCampaign = new Map<string, Lead[]>();
  const byAdset = new Map<string, Lead[]>();
  const byAd = new Map<string, Lead[]>();
  const push = (m: Map<string, Lead[]>, k: string, l: Lead) => { const a = m.get(k); if (a) a.push(l); else m.set(k, [l]); };
  for (const l of leads) {
    if (!inRange(l.created_at, range)) continue;
    const cid = (l.campaign_id || "").trim(); if (cid) push(byCampaign, cid, l);
    const aid = (l.adset_id || "").trim(); if (aid) push(byAdset, aid, l);
    const did = (l.ad_id || "").trim(); if (did) push(byAd, did, l);
  }

  // 2) hierarquia de gasto da Meta na janela
  const startKey = range.start ? format(range.start, "yyyy-MM-dd") : null;
  const endKey = format(range.end, "yyyy-MM-dd");
  type AdAgg = { name: string; spend: number; metaLeads: number; impressions: number; clicks: number };
  type AdsetAgg = { name: string; ads: Map<string, AdAgg> };
  type CampAgg = { name: string; adsets: Map<string, AdsetAgg> };
  const camps = new Map<string, CampAgg>();
  for (const r of campaignDays) {
    if (startKey && r.day < startKey) continue;
    if (r.day > endKey) continue;
    const cid = (r.campaign_id || "").trim();
    const aid = (r.adset_id || "").trim();
    const did = (r.ad_id || "").trim();
    if (!did) continue;
    let c = camps.get(cid); if (!c) { c = { name: r.campaign_name || cid, adsets: new Map() }; camps.set(cid, c); }
    if (r.campaign_name) c.name = r.campaign_name;
    let a = c.adsets.get(aid); if (!a) { a = { name: r.adset_name || aid, ads: new Map() }; c.adsets.set(aid, a); }
    if (r.adset_name) a.name = r.adset_name;
    let ad = a.ads.get(did); if (!ad) { ad = { name: r.ad_name || did, spend: 0, metaLeads: 0, impressions: 0, clicks: 0 }; a.ads.set(did, ad); }
    if (r.ad_name) ad.name = r.ad_name;
    ad.spend += Number(r.spend) || 0;
    ad.metaLeads += Number(r.leads) || 0;
    ad.impressions += Number(r.impressions) || 0;
    ad.clicks += Number(r.clicks) || 0;
  }

  const makeNode = (id: string, name: string, spend: number, metaLeads: number, impressions: number, clicks: number, ls: Lead[]): AdNode => {
    const f = funnelOf(ls);
    return {
      id, name, spend, metaLeads, impressions, clicks, ...f,
      cpl: spend > 0 && f.leads > 0 ? spend / f.leads : null,
      cac: spend > 0 && f.ganhos > 0 ? spend / f.ganhos : null,
      roas: spend > 0 ? f.faturamento / spend : null,
    };
  };

  const out: CampaignNode[] = [];
  for (const [cid, c] of camps) {
    const adsetNodes: AdsetNode[] = [];
    let cS = 0, cML = 0, cI = 0, cC = 0;
    for (const [aid, a] of c.adsets) {
      const adNodes: AdNode[] = [];
      let aS = 0, aML = 0, aI = 0, aC = 0;
      for (const [did, ad] of a.ads) {
        adNodes.push(makeNode(did, ad.name, ad.spend, ad.metaLeads, ad.impressions, ad.clicks, byAd.get(did) || []));
        aS += ad.spend; aML += ad.metaLeads; aI += ad.impressions; aC += ad.clicks;
      }
      adNodes.sort((x, y) => y.spend - x.spend);
      const an = makeNode(aid, a.name, aS, aML, aI, aC, byAdset.get(aid) || []) as AdsetNode;
      an.ads = adNodes;
      adsetNodes.push(an);
      cS += aS; cML += aML; cI += aI; cC += aC;
    }
    adsetNodes.sort((x, y) => y.spend - x.spend);
    const cn = makeNode(cid, c.name, cS, cML, cI, cC, byCampaign.get(cid) || []) as CampaignNode;
    cn.adsets = adsetNodes;
    out.push(cn);
  }
  return out.sort((a, b) => b.spend - a.spend || b.leads - a.leads);
}

export type CampaignReportRow = AdGroupStat & {
  campaignId: string;
  spend: number;       // gasto da Meta na janela (0 se não há dado)
  cpl: number | null;  // gasto ÷ leads
  cac: number | null;  // gasto ÷ ganhos
  roas: number | null; // faturamento ÷ gasto
};

/**
 * Painel de campanhas (tipo UTMIFY): cruza o FUNIL do CRM (leads por campanha, pela
 * coorte do período) com o GASTO da Meta (meta_campaign_spend_daily, nível anúncio
 * agregado por campanha). Chave = campaign_id (o que casa com o gasto); o nome vem do
 * utm_campaign do lead ou do campaign_name da Meta. Campanhas com gasto mas sem lead
 * atribuído aparecem com leads=0 (pra você ver dinheiro sem retorno).
 */
export function buildCampaignReport(
  leads: Lead[], range: ResolvedRange, campaignDays: MetaCampaignSpendDay[],
): CampaignReportRow[] {
  // 1) funil por campaign_id (fallback: nome da campanha, quando não veio o id)
  const base = groupAds(leads, range, (l) => {
    const id = (l.campaign_id || "").toString().trim();
    const name = (l.utm_campaign || "").toString().trim();
    const key = id || name;
    if (!key) return null;
    return { key, label: name || id };
  });

  // 2) gasto da Meta por campaign_id dentro da janela + nome da campanha
  const startKey = range.start ? format(range.start, "yyyy-MM-dd") : null;
  const endKey = format(range.end, "yyyy-MM-dd");
  const spendById = new Map<string, number>();
  const nameById = new Map<string, string>();
  for (const r of campaignDays) {
    if (startKey && r.day < startKey) continue;
    if (r.day > endKey) continue;
    const id = (r.campaign_id || "").trim();
    if (!id) continue;
    spendById.set(id, (spendById.get(id) || 0) + (Number(r.spend) || 0));
    if (r.campaign_name) nameById.set(id, r.campaign_name);
  }

  const withSpend = (g: AdGroupStat): CampaignReportRow => {
    const spend = spendById.get(g.key) || 0;
    return {
      ...g,
      campaignId: g.key,
      spend,
      cpl: spend > 0 && g.leads > 0 ? spend / g.leads : null,
      cac: spend > 0 && g.ganhos > 0 ? spend / g.ganhos : null,
      roas: spend > 0 ? g.faturamento / spend : null,
    };
  };

  const rows = base.map(withSpend);

  // 3) campanhas com GASTO mas sem lead atribuído no período (leads=0)
  for (const [id, spend] of spendById) {
    if (spend <= 0 || rows.some((r) => r.campaignId === id)) continue;
    rows.push({
      key: id, label: nameById.get(id) || id,
      leads: 0, qualificados: 0, agendados: 0, ganhos: 0, perdidos: 0,
      faturamento: 0, convLead: 0, ticket: 0,
      campaignId: id, spend, cpl: null, cac: null, roas: null,
    });
  }

  return rows.sort((a, b) => b.spend - a.spend || b.leads - a.leads);
}
