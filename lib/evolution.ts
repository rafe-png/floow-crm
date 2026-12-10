// Relatórios de EVOLUÇÃO (mensal/semanal) + resultado geral — modelo AGÊNCIA (B2B).
// Funil: Leads (conversas de anúncio) → Reuniões agendadas → Reuniões realizadas →
// Vendas (contratos fechados). Financeiro: faturamento (valor dos contratos), gasto
// da Meta, CPL, CAC, ROAS, ticket e lucro (faturamento − ads). Serviço sem COGS de
// produto, então não há "recompra"/"lucro bruto por margem" — cada venda é um cliente.

import type { Lead, MetaAdSpendDay } from "@/lib/types";
import { metaSpendInWindow, metaLeadsInWindow } from "@/lib/finance";

const MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
const MESES_ABREV = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];

export type EvoRow = {
  key: string;
  label: string;
  mes: string;
  ano: number | null;
  // Funil
  leads: number;        // conversas iniciadas (Meta)
  agendadas: number;    // reuniões agendadas pela data da reunião, incl. no-show (funil que fecha)
  realizadas: number;   // reuniões realizadas (reuniao_realizada_em)
  vendas: number;       // contratos fechados (ganho_em)
  // Taxas (%)
  taxaAgend: number | null;      // agendadas ÷ leads
  taxaComparec: number | null;   // realizadas ÷ agendadas
  taxaFech: number | null;       // vendas ÷ realizadas
  taxaConvGeral: number | null;  // vendas ÷ leads
  // Financeiro
  faturamento: number;
  ticket: number | null;         // faturamento ÷ vendas
  lucro: number;                 // faturamento − gasto ads
  roas: number | null;           // faturamento ÷ gasto ads
  gastoAds: number;
  cpl: number | null;            // gasto ÷ leads
  cac: number | null;            // gasto ÷ vendas
  temDados: boolean;
};

type Events = { agendadas: number[]; realizadas: number[]; vendas: { ts: number; valor: number }[] };

function collectEvents(leads: Lead[]): Events {
  const agendadas: number[] = [];
  const realizadas: number[] = [];
  const vendas: { ts: number; valor: number }[] = [];
  for (const l of leads) {
    // Agendadas (FUNIL QUE FECHA) = reunião pela data da reunião, incl. no-show (que
    // limpa data_agendamento mas guarda a data em last_no_show_em). Bate com os cards de SDR.
    const meetingDate = l.data_agendamento ?? l.last_no_show_em;
    if (meetingDate) agendadas.push(new Date(meetingDate).getTime());
    if (l.reuniao_realizada_em) realizadas.push(new Date(l.reuniao_realizada_em).getTime());
    if (l.ganho_em) vendas.push({ ts: new Date(l.ganho_em).getTime(), valor: Number(l.valor) || 0 });
  }
  return { agendadas, realizadas, vendas };
}

function rowForWindow(
  ev: Events, metaDays: MetaAdSpendDay[], start: Date, end: Date,
  meta: { key: string; label: string; mes: string; ano: number | null },
): EvoRow {
  const s = start.getTime(), e = end.getTime();
  const inRange = (t: number) => t >= s && t <= e;
  const agendadas = ev.agendadas.filter(inRange).length;
  const realizadas = ev.realizadas.filter(inRange).length;
  const vendasArr = ev.vendas.filter((v) => inRange(v.ts));
  const vendas = vendasArr.length;
  const faturamento = vendasArr.reduce((a, v) => a + v.valor, 0);
  const leads = metaLeadsInWindow(metaDays, start, end);
  const gastoAds = metaSpendInWindow(metaDays, start, end);
  const lucro = faturamento - gastoAds;
  return {
    ...meta,
    leads, agendadas, realizadas, vendas,
    taxaAgend: leads > 0 ? (agendadas / leads) * 100 : null,
    taxaComparec: agendadas > 0 ? (realizadas / agendadas) * 100 : null,
    taxaFech: realizadas > 0 ? (vendas / realizadas) * 100 : null,
    taxaConvGeral: leads > 0 ? (vendas / leads) * 100 : null,
    faturamento,
    ticket: vendas > 0 ? faturamento / vendas : null,
    lucro,
    roas: gastoAds > 0 ? faturamento / gastoAds : null,
    gastoAds,
    cpl: leads > 0 ? gastoAds / leads : null,
    cac: vendas > 0 ? gastoAds / vendas : null,
    temDados: leads > 0 || agendadas > 0 || realizadas > 0 || vendas > 0 || gastoAds > 0,
  };
}

export function buildMonthlyEvolution(leads: Lead[], metaDays: MetaAdSpendDay[], year: number): EvoRow[] {
  const ev = collectEvents(leads);
  const rows: EvoRow[] = [];
  for (let m = 0; m < 12; m++) {
    const start = new Date(year, m, 1, 0, 0, 0, 0);
    const end = new Date(year, m + 1, 0, 23, 59, 59, 999);
    rows.push(rowForWindow(ev, metaDays, start, end, {
      key: `${year}-${String(m + 1).padStart(2, "0")}`, label: MESES[m], mes: MESES_ABREV[m], ano: year,
    }));
  }
  return rows;
}

function mondayOf(d: Date): Date {
  const x = new Date(d); x.setHours(0, 0, 0, 0);
  const dow = x.getDay();
  x.setDate(x.getDate() + ((dow === 0 ? -6 : 1) - dow));
  return x;
}
function isoWeek(d: Date): number {
  const x = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const dayNum = (x.getUTCDay() + 6) % 7;
  x.setUTCDate(x.getUTCDate() - dayNum + 3);
  const firstThu = new Date(Date.UTC(x.getUTCFullYear(), 0, 4));
  return 1 + Math.round(((x.getTime() - firstThu.getTime()) / 86400000 - 3 + ((firstThu.getUTCDay() + 6) % 7)) / 7);
}
const dm = (d: Date) => `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`;

export function buildWeeklyEvolution(leads: Lead[], metaDays: MetaAdSpendDay[], nowMs: number): EvoRow[] {
  const ev = collectEvents(leads);
  const firstVenda = ev.vendas.length ? Math.min(...ev.vendas.map((v) => v.ts)) : Infinity;
  const firstAgend = ev.agendadas.length ? Math.min(...ev.agendadas) : Infinity;
  const metaTimes = metaDays.filter((d) => (Number(d.spend) || 0) > 0 || (Number(d.leads) || 0) > 0).map((d) => new Date(d.day + "T12:00:00").getTime());
  const firstMeta = metaTimes.length ? Math.min(...metaTimes) : Infinity;
  const startMs = Math.min(firstVenda, firstAgend, firstMeta);
  const rows: EvoRow[] = [];
  if (!isFinite(startMs)) return rows;
  let cur = mondayOf(new Date(startMs));
  const limit = mondayOf(new Date(nowMs));
  let guard = 0;
  while (cur.getTime() <= limit.getTime() && guard < 160) {
    guard++;
    const start = new Date(cur); start.setHours(0, 0, 0, 0);
    const end = new Date(cur); end.setDate(end.getDate() + 6); end.setHours(23, 59, 59, 999);
    const wn = isoWeek(start);
    rows.push(rowForWindow(ev, metaDays, start, end, {
      key: `${start.getFullYear()}-W${wn}`,
      label: `Sem ${wn}: ${dm(start)} a ${dm(end)}`,
      mes: MESES_ABREV[start.getMonth()], ano: start.getFullYear(),
    }));
    cur = new Date(cur); cur.setDate(cur.getDate() + 7);
  }
  return rows;
}

export function sumEvoRows(rows: EvoRow[], label = "TOTAL"): EvoRow {
  const a = rows.reduce((x, r) => ({
    leads: x.leads + r.leads, agendadas: x.agendadas + r.agendadas,
    realizadas: x.realizadas + r.realizadas, vendas: x.vendas + r.vendas,
    faturamento: x.faturamento + r.faturamento, gastoAds: x.gastoAds + r.gastoAds,
  }), { leads: 0, agendadas: 0, realizadas: 0, vendas: 0, faturamento: 0, gastoAds: 0 });
  return {
    key: "total", label, mes: "", ano: null, ...a,
    taxaAgend: a.leads > 0 ? (a.agendadas / a.leads) * 100 : null,
    taxaComparec: a.agendadas > 0 ? (a.realizadas / a.agendadas) * 100 : null,
    taxaFech: a.realizadas > 0 ? (a.vendas / a.realizadas) * 100 : null,
    taxaConvGeral: a.leads > 0 ? (a.vendas / a.leads) * 100 : null,
    ticket: a.vendas > 0 ? a.faturamento / a.vendas : null,
    lucro: a.faturamento - a.gastoAds,
    roas: a.gastoAds > 0 ? a.faturamento / a.gastoAds : null,
    cpl: a.leads > 0 ? a.gastoAds / a.leads : null,
    cac: a.vendas > 0 ? a.gastoAds / a.vendas : null,
    temDados: true,
  };
}

export type SemaforoItem = { label: string; status: "good" | "warn" | "bad"; detalhe: string };
export type ProjectResult = {
  leads: number; agendadas: number; realizadas: number; vendas: number;
  faturamento: number; ticket: number | null; lucro: number;
  investido: number; cpl: number | null; cac: number | null; roas: number | null;
  taxaAgend: number | null; taxaComparec: number | null; taxaFech: number | null; taxaConvGeral: number | null;
  semaforo: SemaforoItem[];
};

export function buildProjectResult(total: EvoRow): ProjectResult {
  const ticket = total.ticket ?? 0;
  const semaforo: SemaforoItem[] = [
    sem("Conversão geral", gw(total.taxaConvGeral, 4, 2), total.taxaConvGeral != null ? `${total.taxaConvGeral.toFixed(1)}%` : "—"),
    sem("Comparecimento", gw(total.taxaComparec, 70, 50), total.taxaComparec != null ? `${total.taxaComparec.toFixed(0)}%` : "—"),
    sem("Fechamento", gw(total.taxaFech, 30, 15), total.taxaFech != null ? `${total.taxaFech.toFixed(0)}%` : "—"),
    sem("ROAS", gw(total.roas, 3, 1.5), total.roas != null ? `${total.roas.toFixed(1)}x` : "—"),
    sem("CPL", lw(total.cpl, 15, 30), total.cpl != null ? brl(total.cpl) : "—"),
    sem("CAC", total.cac != null && ticket > 0 ? (total.cac <= ticket * 0.3 ? "good" : total.cac <= ticket ? "warn" : "bad") : "bad", total.cac != null ? brl(total.cac) : "—"),
    sem("Operação", total.lucro > 0 ? "good" : "bad", total.lucro > 0 ? "lucrativa" : "no vermelho"),
    sem("Ticket", gw(ticket, 1000, 500), brl(ticket)),
  ];
  return {
    leads: total.leads, agendadas: total.agendadas, realizadas: total.realizadas, vendas: total.vendas,
    faturamento: total.faturamento, ticket: total.ticket, lucro: total.lucro,
    investido: total.gastoAds, cpl: total.cpl, cac: total.cac, roas: total.roas,
    taxaAgend: total.taxaAgend, taxaComparec: total.taxaComparec, taxaFech: total.taxaFech, taxaConvGeral: total.taxaConvGeral,
    semaforo,
  };
}

// Maior-é-melhor (green/warn/bad) e menor-é-melhor.
function gw(v: number | null, good: number, warn: number): "good" | "warn" | "bad" {
  if (v == null) return "bad";
  return v >= good ? "good" : v >= warn ? "warn" : "bad";
}
function lw(v: number | null, good: number, warn: number): "good" | "warn" | "bad" {
  if (v == null) return "bad";
  return v <= good ? "good" : v <= warn ? "warn" : "bad";
}
function sem(label: string, status: "good" | "warn" | "bad", detalhe: string): SemaforoItem { return { label, status, detalhe }; }
function brl(n: number): string { return `R$ ${Math.round(n).toLocaleString("pt-BR")}`; }
