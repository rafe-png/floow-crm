// Cálculos da aba INDICADORES — metas de time e individuais, pro-rata e semáforo.
// Guarda-se só a meta MENSAL do time + share/rampa; o resto é derivado aqui.

export type Periodo = "mensal" | "semanal" | "diaria";

export const PERIODO_LABELS: Record<Periodo, string> = {
  mensal: "Mensal", semanal: "Semanal", diaria: "Diária",
};

// Indicadores da meta do time (ordem: ATIVIDADE embaixo → RESULTADO em cima,
// mas exibimos de atividade→resultado conforme o brief). key = coluna do banco.
export type MetaKey = "leads" | "ligacoes" | "qualificados" | "agendadas" | "realizadas" | "vendas" | "faturamento" | "investimento";
export const META_INFO: { key: MetaKey; label: string; dono: string; money?: boolean }[] = [
  { key: "leads", label: "Leads recebidos", dono: "Ads" },
  { key: "ligacoes", label: "Ligações", dono: "SDR" },
  { key: "qualificados", label: "Leads qualificados", dono: "SDR" },
  { key: "agendadas", label: "Reuniões agendadas", dono: "SDR" },
  { key: "realizadas", label: "Reuniões realizadas", dono: "SDR + Closer" },
  { key: "vendas", label: "Vendas", dono: "Closer" },
  { key: "faturamento", label: "Faturamento", dono: "Closer", money: true },
  { key: "investimento", label: "Investimento em ads", dono: "Admin", money: true },
];

// KPIs alvo (taxas/custos). histSource marca de onde puxar o realizado histórico.
export type KpiKey =
  | "lead_qual" | "qual_agend" | "agend_realiz" | "realiz_ganho" | "lead_ganho"
  | "lig_por_lead" | "lig_por_agend" | "atend_ligacoes"
  | "cpl" | "cpl_qual" | "cpr_agend" | "cpr_realiz" | "cac" | "ticket" | "roas";
export const KPI_INFO: { key: KpiKey; label: string; unidade: "pct" | "num" | "money" | "x" }[] = [
  { key: "lead_qual", label: "Lead recebido → qualificado", unidade: "pct" },
  { key: "qual_agend", label: "Qualificado → reunião agendada", unidade: "pct" },
  { key: "agend_realiz", label: "Agendada → realizada (show rate)", unidade: "pct" },
  { key: "realiz_ganho", label: "Realizada → negócio ganho", unidade: "pct" },
  { key: "lead_ganho", label: "Lead recebido → ganho", unidade: "pct" },
  { key: "lig_por_lead", label: "Ligações por lead", unidade: "num" },
  { key: "lig_por_agend", label: "Ligações por reunião agendada", unidade: "num" },
  { key: "atend_ligacoes", label: "Taxa de atendimento das ligações", unidade: "pct" },
  { key: "cpl", label: "Custo por lead (CPL)", unidade: "money" },
  { key: "cpl_qual", label: "Custo por lead qualificado", unidade: "money" },
  { key: "cpr_agend", label: "Custo por reunião agendada", unidade: "money" },
  { key: "cpr_realiz", label: "Custo por reunião realizada", unidade: "money" },
  { key: "cac", label: "Custo por venda (CAC)", unidade: "money" },
  { key: "ticket", label: "Ticket médio", unidade: "money" },
  { key: "roas", label: "ROAS", unidade: "x" },
];

// ---- Datas / dias úteis (seg–sex) ----
function isBizDay(d: Date) { const w = d.getDay(); return w >= 1 && w <= 5; }
function startOfDay(d: Date) { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; }
function startOfMonth(d: Date) { const x = startOfDay(d); x.setDate(1); return x; }
function startOfWeek(d: Date) { const x = startOfDay(d); const day = (x.getDay() + 6) % 7; x.setDate(x.getDate() - day); return x; } // segunda

// Conta dias úteis de `from` até `to` (inclusive).
function bizDaysBetween(from: Date, to: Date): number {
  let n = 0; const d = startOfDay(from); const end = startOfDay(to);
  while (d <= end) { if (isBizDay(d)) n++; d.setDate(d.getDate() + 1); }
  return n;
}

// Janela do período atual + dias úteis decorridos/totais (pra pro-rata).
export function periodoWindow(periodo: Periodo, now: Date = new Date()): { start: Date; end: Date; bizElapsed: number; bizTotal: number } {
  if (periodo === "mensal") {
    const start = startOfMonth(now);
    return { start, end: now, bizElapsed: bizDaysBetween(start, now), bizTotal: 20 };
  }
  if (periodo === "semanal") {
    const start = startOfWeek(now);
    return { start, end: now, bizElapsed: Math.min(5, bizDaysBetween(start, now)), bizTotal: 5 };
  }
  const start = startOfDay(now);
  return { start, end: now, bizElapsed: 1, bizTotal: 1 };
}

// Meta do time no período escolhido (mensal = base; semanal = ÷4; diária = ÷20).
export function metaNoPeriodo(mensal: number, periodo: Periodo): number {
  if (periodo === "semanal") return mensal / 4;
  if (periodo === "diaria") return mensal / 20;
  return mensal;
}

// Pro-rata: quanto já deveria ter sido feito até hoje.
export function proRata(metaPeriodo: number, w: { bizElapsed: number; bizTotal: number }): number {
  return metaPeriodo * (w.bizElapsed / w.bizTotal);
}

// Projeção de fechamento no ritmo atual.
export function projecao(realizado: number, w: { bizElapsed: number; bizTotal: number }): number {
  if (w.bizElapsed <= 0) return 0;
  return realizado * (w.bizTotal / w.bizElapsed);
}

export type Semaforo = "verde" | "amarelo" | "vermelho";
export function semaforo(realizado: number, proRataVal: number): Semaforo {
  if (proRataVal <= 0) return realizado > 0 ? "verde" : "amarelo";
  const pct = realizado / proRataVal;
  if (pct >= 1) return "verde";
  if (pct >= 0.8) return "amarelo";
  return "vermelho";
}
export const SEMAFORO_COR: Record<Semaforo, { text: string; bar: string; bg: string }> = {
  verde:   { text: "text-emerald-300", bar: "bg-emerald-500", bg: "bg-emerald-500/10" },
  amarelo: { text: "text-amber-300",   bar: "bg-amber-500",   bg: "bg-amber-500/10" },
  vermelho:{ text: "text-rose-300",    bar: "bg-rose-500",    bg: "bg-rose-500/10" },
};

// Reparte um total inteiro por shares (%) com método do MAIOR RESTO,
// garantindo que a soma bata exatamente com o total.
export function repartirInteiro(total: number, shares: number[]): number[] {
  const somaShare = shares.reduce((a, b) => a + b, 0) || 1;
  const brutos = shares.map((s) => (total * s) / somaShare);
  const baixo = brutos.map((b) => Math.floor(b));
  let resto = Math.round(total) - baixo.reduce((a, b) => a + b, 0);
  const ordem = brutos.map((b, i) => ({ i, frac: b - Math.floor(b) })).sort((a, b) => b.frac - a.frac);
  const out = [...baixo];
  for (let k = 0; k < ordem.length && resto > 0; k++, resto--) out[ordem[k].i]++;
  return out;
}

// Formatação padrão: inteiro pra contagem, 1 casa pra fracionário < 10.
export function fmtMeta(v: number, money = false): string {
  if (money) return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }).format(Math.round(v));
  if (Number.isInteger(v)) return String(v);
  if (v < 10) return v.toFixed(1).replace(".", ",");
  return String(Math.round(v));
}
