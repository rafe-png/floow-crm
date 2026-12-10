"use client";

import { Fragment, useMemo, useState } from "react";
import { BarChart3, ClipboardList, Clock, Download, FileDown, Lightbulb, Target, TrendingUp, Trophy, Users, Video } from "lucide-react";
import { EvolutionSection } from "@/components/relatorios/EvolutionSection";
import { getSupabase } from "@/lib/supabase/client";
import { buildReportHtml, openReportPrint, type PdfLayout, type ReportData } from "@/lib/reportPdf";
import { TopBar } from "@/components/layout/TopBar";
import { CreativeBars, MonthlyBars, WeekdayBars } from "@/components/relatorios/ReportCharts";
import { GeoReport } from "@/components/relatorios/GeoReport";
import { CallsReport } from "@/components/relatorios/CallsReport";
import { SegmentReport } from "@/components/relatorios/SegmentReport";
import { TimeInsights } from "@/components/relatorios/TimeInsights";
import { WonWeekdayReport } from "@/components/relatorios/WonWeekdayReport";
import { MeetingsWeekdayReport } from "@/components/relatorios/MeetingsWeekdayReport";
import { PeriodPicker } from "@/components/ui/PeriodPicker";
import { useMetaSpendContext } from "@/lib/contexts/MetaSpendContext";
import { usePeriodContext } from "@/lib/contexts/PeriodContext";
import { useLeadsContext } from "@/lib/contexts/LeadsContext";
import { useTeamContext } from "@/lib/contexts/TeamContext";
import { cac, custoPorLead, metaLeadsInWindow, metaSpendInWindow } from "@/lib/finance";
import {
  buildCoreKpis,
  buildCreativeStats,
  buildDisqualReasons,
  buildInsights,
  buildFunnel,
  buildLeadsCsv,
  buildCallStats,
  formatResponseTime,
  buildCloserInsights,
  buildCreativeReport,
  buildCreativeMonthly,
  buildCreativeWeekly,
  wonLeadsForCreative,
  buildLossReasons,
  buildMonthlyStats,
  buildSdrInsights,
  buildSourceStats,
  buildWeekdayStats,
  downloadCsv,
  filterLeadsByRange,
  periodLabel,
  realAdLeadsInRange,
  resolveRange,
  type CallEventLite,
} from "@/lib/reports";
import { canSeeSdrReport, SEGMENTO_LABELS, STATUS_COLORS, UF_LABELS } from "@/lib/types";

// Busca TODOS os lead_events que batem nos filtros, paginando de 1000 em 1000 —
// o PostgREST/Supabase corta em 1000 por request (o "Max rows" do projeto ignora
// o .limit). Sem paginar, o relatório travava em 1000 ligações/mudanças.
async function fetchAllLeadEvents<T>(select: string, eqs: Record<string, string>): Promise<T[]> {
  const sb = getSupabase();
  const PAGE = 1000;
  const all: T[] = [];
  for (let from = 0; from < 200_000; from += PAGE) {
    let q = sb.from("lead_events").select(select);
    for (const [col, val] of Object.entries(eqs)) q = q.eq(col, val);
    const { data, error } = await q
      .order("created_at", { ascending: false })
      .range(from, from + PAGE - 1);
    if (error || !data) break;
    all.push(...(data as T[]));
    if (data.length < PAGE) break;
  }
  return all;
}

export default function RelatoriosPage() {
  const { isAdmin, currentMember } = useTeamContext();
  const allowed = canSeeSdrReport(currentMember, isAdmin);
  if (!allowed) {
    return (
      <>
        <TopBar title="Relatórios" />
        <main className="flex flex-1 items-center justify-center p-8">
          <div className="max-w-sm rounded-xl border border-zinc-800 bg-zinc-950/60 p-6 text-center text-sm text-zinc-400">
            🔒 Relatórios disponíveis para o administrador e SDRs.
          </div>
        </main>
      </>
    );
  }
  return <RelatoriosInner />;
}

type TabKey = "geral" | "evolucao" | "sdr" | "closer" | "criativos" | "icp" | "insights";
const TABS: { key: TabKey; label: string; icon: typeof Target; title: string; subtitle: string }[] = [
  { key: "geral", label: "Geral", icon: BarChart3, title: "Relatório geral", subtitle: "Tudo num só lugar: financeiro, funil, SDR, Closer, anúncios, ICP e insights." },
  { key: "evolucao", label: "Evolução", icon: TrendingUp, title: "Evolução & resultado", subtitle: "Resultado por mês e por semana + visão geral do projeto (funil do CRM + Meta)." },
  { key: "sdr", label: "SDR", icon: Users, title: "Performance do SDR", subtitle: "Recebeu → qualificou → agendou → compareceu, e histórico de ligações." },
  { key: "closer", label: "Closer", icon: Trophy, title: "Performance do Closer", subtitle: "Reuniões conduzidas, taxa de conversão e faturamento gerado." },
  { key: "criativos", label: "Criativos", icon: Video, title: "Criativos", subtitle: "Qual anúncio traz resultado real no CRM — leads, ganhos e conversão." },
  { key: "icp", label: "ICP / Perfil", icon: Target, title: "ICP — perfil do cliente ideal", subtitle: "Onde estão e como são os leads, pra calibrar campanhas." },
  { key: "insights", label: "Insights", icon: Lightbulb, title: "Insights", subtitle: "Cruzamentos de conversão e ticket: formato, segmento, localização e perfil." },
];

function RelatoriosInner() {
  const { isAdmin, sdrs, closers } = useTeamContext();
  const { leads } = useLeadsContext();
  const { period } = usePeriodContext();
  const { days: metaDays } = useMetaSpendContext();
  const [selectedCreative, setSelectedCreative] = useState<string | null>(null);
  const [tab, setTab] = useState<TabKey>("geral");
  // Não-admin (SDR) só enxerga a aba de performance de SDR — as demais (Geral,
  // Evolução, Closer, Criativos, Insights) trazem faturamento/CAC/ROAS/ticket.
  const visibleTabs = useMemo(() => (isAdmin ? TABS : TABS.filter((t) => t.key === "sdr")), [isAdmin]);
  const effectiveTab: TabKey = isAdmin ? tab : "sdr";

  const range = useMemo(() => resolveRange(period), [period]);
  const filtered = useMemo(() => filterLeadsByRange(leads, range), [leads, range]);
  // KPIs e performance contam eventos pela DATA DO EVENTO no período (não pela
  // entrada do lead) → usam a lista completa `leads` + o intervalo `range`.
  const kpis = useMemo(() => buildCoreKpis(leads, range), [leads, range]);
  const funnel = useMemo(() => buildFunnel(filtered), [filtered]);
  const lossReasons = useMemo(() => buildLossReasons(filtered), [filtered]);
  const disqualReasons = useMemo(() => buildDisqualReasons(filtered), [filtered]);
  const insights = useMemo(() => buildInsights(leads, range), [leads, range]);
  const creativeReport = useMemo(() => buildCreativeReport(leads, range), [leads, range]);
  const maxCreativeLeads = useMemo(() => Math.max(1, ...creativeReport.map((c) => c.leads)), [creativeReport]);
  const sdrInsights = useMemo(() => buildSdrInsights(leads, range, [...new Set(sdrs.map((s) => s.name))]), [leads, range, sdrs]);
  const closerInsights = useMemo(() => buildCloserInsights(leads, range), [leads, range]);
  const sourceStats = useMemo(() => buildSourceStats(filtered), [filtered]);
  const monthly = useMemo(() => buildMonthlyStats(leads, 6), [leads]);
  const weekday = useMemo(() => buildWeekdayStats(filtered), [filtered]);
  const creatives = useMemo(() => buildCreativeStats(filtered), [filtered]);

  // ===== Agregados por aba (KPIs-chave de cada relatório) =====
  const sdrTotals = useMemo(() => {
    const t = sdrInsights.reduce((a, s) => ({
      recebidos: a.recebidos + s.recebidos, qualificados: a.qualificados + s.qualificados,
      agendadas: a.agendadas + s.agendadas, agendadasVenda: a.agendadasVenda + s.agendadasVenda,
      realizadas: a.realizadas + s.realizadas, noShow: a.noShow + s.noShow,
    }), { recebidos: 0, qualificados: 0, agendadas: 0, agendadasVenda: 0, realizadas: 0, noShow: 0 });
    return {
      ...t,
      taxaQualif: t.recebidos > 0 ? (t.qualificados / t.recebidos) * 100 : 0,
      comparecimento: t.realizadas + t.noShow > 0 ? (t.realizadas / (t.realizadas + t.noShow)) * 100 : 0,
      qualidadeAgendamento: t.agendadas > 0 ? (t.agendadasVenda / t.agendadas) * 100 : 0,
    };
  }, [sdrInsights]);

  const closerTotals = useMemo(() => {
    const t = closerInsights.reduce((a, c) => ({
      realizadas: a.realizadas + c.realizadas, ganhos: a.ganhos + c.ganhos,
      perdidos: a.perdidos + c.perdidos, faturamento: a.faturamento + c.faturamento,
    }), { realizadas: 0, ganhos: 0, perdidos: 0, faturamento: 0 });
    return {
      ...t,
      conversao: t.realizadas > 0 ? (t.ganhos / t.realizadas) * 100 : 0,
      ticket: t.ganhos > 0 ? t.faturamento / t.ganhos : 0,
    };
  }, [closerInsights]);

  const creativeTotals = useMemo(() => {
    const comLeads = creativeReport.filter((c) => c.leads > 0);
    const leads = comLeads.reduce((s, c) => s + c.leads, 0);
    const qualificados = creativeReport.reduce((s, c) => s + c.qualificados, 0);
    const agendadas = creativeReport.reduce((s, c) => s + c.agendadas, 0);
    const ganhos = creativeReport.reduce((s, c) => s + c.ganhos, 0);
    const faturamento = creativeReport.reduce((s, c) => s + c.faturamento, 0);
    const topBy = (fn: (c: (typeof creativeReport)[number]) => number, min = 0) =>
      [...creativeReport].filter((c) => c.leads >= min).sort((a, b) => fn(b) - fn(a))[0];
    return {
      qtd: comLeads.length, leads, qualificados, agendadas, ganhos, faturamento,
      topLead: topBy((c) => c.leads),
      topQualif: topBy((c) => c.qualificados),
      topAgend: topBy((c) => c.agendadas),
      topGanho: topBy((c) => c.ganhos * 1e6 + c.faturamento),
      topFat: topBy((c) => c.faturamento),
      topConv: topBy((c) => c.convLead, 5), // mín 5 leads pra taxa fazer sentido
    };
  }, [creativeReport]);
  const creativeMonthly = useMemo(() => buildCreativeMonthly(leads, 6), [leads]);
  const creativeWeekly = useMemo(() => buildCreativeWeekly(leads, range), [leads, range]);

  const icpTotals = useMemo(() => {
    const top = (key: "estado" | "cidade" | "segmento") => {
      const m = new Map<string, number>();
      for (const l of filtered) { const v = (l[key] as string | null)?.trim(); if (v) m.set(v, (m.get(v) ?? 0) + 1); }
      const best = [...m.entries()].sort((a, b) => b[1] - a[1])[0];
      return best ? { nome: best[0], n: best[1] } : null;
    };
    const comLocal = filtered.filter((l) => l.estado || l.cidade).length;
    return {
      topEstado: top("estado"), topCidade: top("cidade"),
      topSegmento: (() => { const m = new Map<string, number>(); for (const l of filtered) { if (l.segmento) m.set(l.segmento, (m.get(l.segmento) ?? 0) + 1); } const b = [...m.entries()].sort((a, c) => c[1] - a[1])[0]; return b ? { nome: SEGMENTO_LABELS[b[0] as keyof typeof SEGMENTO_LABELS] ?? b[0], n: b[1] } : null; })(),
      pctLocal: filtered.length > 0 ? (comLocal / filtered.length) * 100 : 0,
    };
  }, [filtered]);

  const motivosTotals = useMemo(() => {
    const perdidos = lossReasons.reduce((s, m) => s + m.count, 0);
    const desqual = disqualReasons.reduce((s, m) => s + m.count, 0);
    return {
      perdidos, desqual,
      topPerda: [...lossReasons].sort((a, b) => b.count - a.count)[0],
      topDesqual: [...disqualReasons].sort((a, b) => b.count - a.count)[0],
    };
  }, [lossReasons, disqualReasons]);


  // Investimento (Meta) + custo de aquisição no período selecionado.
  const finance = useMemo(() => {
    const spend = metaSpendInWindow(metaDays, range.start, range.end);
    const adLeads = metaLeadsInWindow(metaDays, range.start, range.end); // conversas iniciadas (Meta)
    const realLeads = realAdLeadsInRange(leads, range);                  // leads reais no CRM
    const faturamento = kpis.faturamentoGanho;
    const lucro = faturamento - spend;                                   // faturamento − investimento
    const roas = spend > 0 ? faturamento / spend : null;                 // retorno por R$ investido
    return {
      spend,
      adLeads,
      realLeads,
      faturamento,
      lucro,
      roas,
      ticket: kpis.ticketMedio,
      convRate: adLeads > 0 ? (realLeads / adLeads) * 100 : null,
      cplConversa: custoPorLead(spend, adLeads),
      cplReal: custoPorLead(spend, realLeads),
      cacVal: cac(spend, kpis.ganhos),
    };
  }, [metaDays, range, leads, kpis.ganhos, kpis.faturamentoGanho, kpis.ticketMedio]);

  function exportCsv() {
    const csv = buildLeadsCsv(filtered);
    const date = new Date().toISOString().slice(0, 10);
    downloadCsv(`floow_leads_${date}.csv`, csv);
  }

  const fmtBRL = (n: number) =>
    new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }).format(n);
  const fmtPct = (n: number) => `${n.toFixed(1)}%`;

  // Cores (hex) do funil pro PDF — impressão não entende classes Tailwind.
  const STATUS_HEX: Record<string, string> = {
    qualificado: "#818cf8", pre_qualificado: "#c084fc", em_agendamento: "#2dd4bf", agendando: "#38bdf8",
    reuniao_agendada: "#60a5fa", no_show: "#fbbf24", follow_up: "#fb923c", carteira: "#a3a3a3",
    negocio_ganho: "#34d399", negocio_perdido: "#f87171", sem_resposta: "#9ca3af", desqualificado: "#94a3b8",
  };

  const [pdfMenu, setPdfMenu] = useState(false);
  function exportPdf(layout: PdfLayout) {
    setPdfMenu(false);
    // Distribuição (top 8) por segmento e estado — pro bloco de ICP no PDF.
    const distTop = (key: "segmento" | "estado", labelOf: (k: string) => string) => {
      const m = new Map<string, number>();
      for (const l of filtered) { const v = (l[key] as string | null)?.trim(); if (v) m.set(v, (m.get(v) ?? 0) + 1); }
      const total = [...m.values()].reduce((s, n) => s + n, 0);
      return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8)
        .map(([k, n]) => ({ label: labelOf(k), count: n, pct: total > 0 ? (n / total) * 100 : 0 }));
    };
    const outRows = (gs: typeof insights.byLocal) =>
      gs.map((g) => ({ label: g.label, decididos: g.decididos, ganhos: g.ganhos, winRate: g.winRate, ticket: fmtBRL(g.ticket) }));

    const data: ReportData = {
      periodoLabel: periodLabel(period),
      totalLeads: filtered.length,
      isAdmin,
      kpis: [
        { label: "Leads no período", value: kpis.totalLeads.toString(), accent: "sky" },
        { label: "Agendamentos", value: kpis.agendamentos.toString() },
        { label: "Reuniões realizadas", value: kpis.reunioesRealizadas.toString() },
        { label: "Negócios ganhos", value: kpis.ganhos.toString(), accent: "emerald" },
        { label: "Win rate", value: fmtPct(kpis.winRate), hint: "ganho ÷ (ganho+perdido)", accent: "yellow" },
        { label: "Conversão Closer", value: fmtPct(kpis.conversionRate), hint: "ganho ÷ reuniões", accent: "emerald" },
        { label: "No show", value: fmtPct(kpis.noShowRate), accent: "rose" },
        { label: "Tempo médio fechar", value: kpis.tempoMedioFechamentoDias != null ? `${kpis.tempoMedioFechamentoDias.toFixed(1)}d` : "—" },
      ],
      valores: [
        { label: "Pipeline ativo", value: fmtBRL(kpis.pipelineValor), accent: "yellow" },
        { label: "Faturamento ganho", value: fmtBRL(kpis.faturamentoGanho), accent: "emerald" },
        { label: "Ticket médio", value: fmtBRL(kpis.ticketMedio), hint: "entre ganhos" },
        { label: "Leads reais (CRM)", value: finance.realLeads.toString(), hint: "vindos de anúncio", accent: "sky" },
      ],
      financeiro: isAdmin ? [
        { label: "Investido em ads", value: fmtBRL(finance.spend), accent: "yellow" },
        { label: "Faturamento", value: fmtBRL(finance.faturamento), accent: "emerald" },
        { label: "Lucro (fat. − ads)", value: fmtBRL(finance.lucro), accent: finance.lucro >= 0 ? "emerald" : "rose" },
        { label: "ROAS", value: finance.roas != null ? `${finance.roas.toFixed(2)}x` : "—", accent: "sky" },
        { label: "CPL por lead real", value: finance.cplReal != null ? fmtBRL(finance.cplReal) : "—", accent: "sky" },
        { label: "CAC", value: finance.cacVal != null ? fmtBRL(finance.cacVal) : "—" },
        { label: "Ticket médio", value: fmtBRL(finance.ticket), accent: "emerald" },
        { label: "Pipeline ativo", value: fmtBRL(kpis.pipelineValor), accent: "yellow" },
      ] : undefined,
      funil: funnel.map((f) => ({ label: f.label, count: f.count, pct: f.pct, color: STATUS_HEX[f.status] ?? "#f5c518" })),
      criativos: creativeReport.slice(0, 20).map((c) => ({ label: c.label, leads: c.leads, qualificados: c.qualificados, agendadas: c.agendadas, ganhos: c.ganhos, faturamento: fmtBRL(c.faturamento), conv: fmtPct(c.convLead) })),
      origem: sourceStats.map((s) => ({ label: s.label, leads: s.leads, qualificados: s.qualificados, agendou: s.agendamentos, ganhou: s.ganhos, conv: fmtPct(s.convRate), faturamento: fmtBRL(s.faturamento) })),
      sdr: sdrInsights.map((s) => ({ name: s.name, recebidos: s.recebidos, qualificados: s.qualificados, agendadas: s.agendadas, agendVenda: `${s.agendadasVenda} · ${fmtPct(s.qualidadeAgendamento)}`, realizadas: s.realizadas, noShow: s.noShow, comparec: fmtPct(s.comparecimento) })),
      closer: closerInsights.map((c) => ({ name: c.name, realizadas: c.realizadas, ganhos: c.ganhos, perdidos: c.perdidos, conversao: fmtPct(c.conversao), faturamento: fmtBRL(c.faturamento) })),
      icpKpis: [
        { label: "Segmento nº 1", value: icpTotals.topSegmento ? icpTotals.topSegmento.nome : "—", hint: icpTotals.topSegmento ? `${icpTotals.topSegmento.n} leads` : undefined, accent: "yellow" },
        { label: "Estado nº 1", value: icpTotals.topEstado ? icpTotals.topEstado.nome : "—", hint: icpTotals.topEstado ? `${icpTotals.topEstado.n} leads` : undefined, accent: "sky" },
        { label: "Cidade nº 1", value: icpTotals.topCidade ? icpTotals.topCidade.nome : "—", hint: icpTotals.topCidade ? `${icpTotals.topCidade.n} leads` : undefined, accent: "sky" },
        { label: "Com localização", value: fmtPct(icpTotals.pctLocal), hint: "leads com cidade/estado" },
      ],
      segmentos: distTop("segmento", (k) => SEGMENTO_LABELS[k as keyof typeof SEGMENTO_LABELS] ?? k),
      estados: distTop("estado", (k) => UF_LABELS[k] ? `${k} · ${UF_LABELS[k]}` : k),
      insightsKpis: [
        { label: "Negócios decididos", value: insights.decididos.toString(), hint: "ganhos + perdidos" },
        { label: "Win rate geral", value: fmtPct(insights.winRateGeral), accent: "emerald" },
        { label: "Melhor ticket (segmento)", value: insights.bestTicket ? fmtBRL(insights.bestTicket.ticket) : "—", hint: insights.bestTicket?.label, accent: "yellow" },
        { label: "Segmento que + converte", value: insights.bestConvSegmento ? insights.bestConvSegmento.label : "—", hint: insights.bestConvSegmento ? `${fmtPct(insights.bestConvSegmento.winRate)} · ${insights.bestConvSegmento.decididos} decid.` : undefined, accent: "emerald" },
      ],
      insightsTables: [
        { title: "Presencial × Online", labelCol: "Formato", rows: outRows(insights.byLocal) },
        { title: "Por segmento", labelCol: "Segmento", rows: outRows(insights.bySegmento) },
        { title: "Por localização (UF)", labelCol: "Estado", rows: outRows(insights.byEstado) },
        { title: "Perfil — canal de vendas", labelCol: "Canal", rows: outRows(insights.byCanal) },
        { title: "Perfil — situação comercial", labelCol: "Situação", rows: outRows(insights.bySituacao) },
        { title: "Perfil — histórico de tráfego", labelCol: "Histórico", rows: outRows(insights.byHistorico) },
        { title: "BANT — urgência (timing)", labelCol: "Timing", rows: outRows(insights.byTiming) },
      ],
      motivosPerda: lossReasons.map((m) => ({ label: m.label, count: m.count, pct: m.pct, color: "#fb7185" })),
      motivosDesq: disqualReasons.map((m) => ({ label: m.label, count: m.count, pct: m.pct, color: "#94a3b8" })),
    };
    openReportPrint(buildReportHtml(data, layout));
  }

  // ===== Copiar relatório (texto) — resumo do período por SDR e Closer =====
  const [copying, setCopying] = useState(false);
  const [copied, setCopied] = useState(false);

  async function buildDailyText(): Promise<string> {
    const inR = (iso: string | null) => {
      if (!iso) return false;
      const t = new Date(iso);
      if (range.start && t < range.start) return false;
      return t <= range.end;
    };

    // Ligações do período (por SDR). Paginado — o PostgREST corta em 1000/request.
    const callEv = await fetchAllLeadEvents<CallEventLite>("lead_id, actor_name, created_at, payload", { tipo: "ligacao" });
    const callStats = buildCallStats(callEv, leads, range);

    // Mudanças de etapa no período → pré-qualificados, qualificados e follow-up.
    // Qualificado = cruzou pra "Qualificado" (em_agendamento) OU qualquer etapa
    // além disso. Pré-qualificado = chegou na etapa "Pré qualificado" (e NÃO passou
    // pra qualificado+ no período — pra não contar em dobro).
    const QUALIFIED_PLUS = new Set(["agendando", "reuniao_agendada", "no_show", "follow_up", "carteira", "negocio_ganho"]);
    // Paginado — o PostgREST corta em 1000/request (senão perdia mudanças antigas).
    const scEv = await fetchAllLeadEvents<{ lead_id: string; created_at: string; to_status: string | null }>(
      "lead_id, created_at, to_status",
      { tipo: "status_change" },
    );
    const leadById = new Map(leads.map((l) => [l.id, l]));
    const addTo = (m: Map<string, Set<string>>, key: string | null | undefined, id: string) => {
      if (!key) return; if (!m.has(key)) m.set(key, new Set()); m.get(key)!.add(id);
    };
    const preSet = new Set<string>(), quSet = new Set<string>(), fuTotalSet = new Set<string>(), agSet = new Set<string>();
    const preBySdr = new Map<string, Set<string>>(), quBySdr = new Map<string, Set<string>>(), fuByCloser = new Map<string, Set<string>>(), agBySdr = new Map<string, Set<string>>();
    for (const e of scEv) {
      if (!inR(e.created_at)) continue;
      const l = leadById.get(e.lead_id);
      const sdr = l?.sdr_responsavel ?? null;
      if (e.to_status === "pre_qualificado") { preSet.add(e.lead_id); addTo(preBySdr, sdr, e.lead_id); }
      if (e.to_status && QUALIFIED_PLUS.has(e.to_status)) { quSet.add(e.lead_id); addTo(quBySdr, sdr, e.lead_id); }
      // Follow-up: entrou no período E continua em follow-up (bate com a coluna).
      if (e.to_status === "follow_up" && l?.status === "follow_up") { fuTotalSet.add(e.lead_id); addTo(fuByCloser, l?.closer_responsavel, e.lead_id); }
    }
    // Pré-qualificado não conta quem já avançou pra qualificado+ (evita dobra).
    for (const id of quSet) { preSet.delete(id); for (const s of preBySdr.values()) s.delete(id); }

    // Reuniões AGENDADAS (FUNIL QUE FECHA) = reunião marcada pro período pela data da
    // reunião (data_agendamento, ou last_no_show_em p/ os que faltaram), atribuída a
    // quem marcou (agendado_por, caindo pro dono). Inclui no-show → bate com os cards
    // de SDR (buildSdrInsights) e com o total de Agendamentos do Geral.
    for (const l of leads) {
      if (!inR(l.data_agendamento ?? l.last_no_show_em)) continue;
      agSet.add(l.id);
      addTo(agBySdr, l.agendado_por ?? l.sdr_responsavel, l.id);
    }

    // Split das agendadas por data da reunião: pra HOJE vs futuras (só no relatório do dia).
    const _todayEnd = new Date(); _todayEnd.setHours(23, 59, 59, 999);
    const _todayStart = new Date(); _todayStart.setHours(0, 0, 0, 0);
    let agHoje = 0, agFut = 0;
    for (const id of agSet) {
      const d = leadById.get(id)?.data_agendamento;
      if (!d) continue;
      const dt = new Date(d);
      if (dt >= _todayStart && dt <= _todayEnd) agHoje++;
      else if (dt > _todayEnd) agFut++;
    }

    const callsByName = (name: string) => callStats.perSdr.find((p) => p.name === name)?.total ?? 0;
    const sdrByName = (name: string) => sdrInsights.find((s) => s.name === name);
    const closerByName = (name: string) => closerInsights.find((c) => c.name === name);
    const preCount = (name: string) => preBySdr.get(name)?.size ?? 0;
    const quCount = (name: string) => quBySdr.get(name)?.size ?? 0;
    const agCount = (name: string) => agBySdr.get(name)?.size ?? 0;

    const isToday = period.kind === "preset" && period.preset === "hoje";
    const suf = isToday ? " hoje" : " no período";
    const hoje = new Date().toLocaleDateString("pt-BR");
    const header = isToday ? `Desempenho do dia | ${hoje}` : `Desempenho | ${periodLabel(period)}`;
    const SEP = "\n\n_________________\n\n";

    // Cabeçalho de SEMANA (1–4) e MÊS. Regra: a semana (seg–dom) pertence ao mês da
    // sua QUINTA-FEIRA (ISO) — então uma semana que começa no fim de setembro mas cai
    // majoritariamente em outubro conta como "Semana 1 de Outubro".
    const ref = new Date(range.end);
    const dow = ref.getDay(); // 0=dom..6=sáb
    const monday = new Date(ref); monday.setHours(0, 0, 0, 0); monday.setDate(ref.getDate() + ((dow === 0 ? -6 : 1) - dow));
    const thu = new Date(monday); thu.setDate(monday.getDate() + 3);
    const mes = thu.toLocaleDateString("pt-BR", { month: "long" }).toUpperCase();
    const semana = Math.min(4, Math.ceil(thu.getDate() / 7));
    const semHeader = `📆 SEMANA ${semana} | ${mes}`;

    const parts: string[] = [];

    // 1) Cabeçalho (semana + período).
    parts.push(`*${semHeader}*\n*${header}*`);

    // 2) Financeiro (período selecionado) — mesmas métricas do bloco Financeiro da tela.
    // SÓ ADMIN: o SDR copia o relatório sem faturamento/CAC/ROAS/ticket.
    if (isAdmin) {
      const txaConv = kpis.totalLeads > 0 ? (kpis.ganhos / kpis.totalLeads) * 100 : null;
      parts.push(
        `*💰 FINANCEIRO${suf}*\n\n` +
        `Investimento (ads): ${fmtBRL(finance.spend)}\n` +
        `Faturamento: ${fmtBRL(finance.faturamento)}\n` +
        `Lucro bruto: ${fmtBRL(finance.lucro)}\n` +
        `ROAS: ${finance.roas != null ? finance.roas.toFixed(2) + "x" : "—"}\n` +
        `CPL (por lead): ${finance.cplReal != null ? fmtBRL(finance.cplReal) : "—"}\n` +
        `CAC: ${finance.cacVal != null ? fmtBRL(finance.cacVal) : "—"}\n` +
        `Ticket médio: ${fmtBRL(finance.ticket)}\n` +
        `Taxa de conversão (lead→venda): ${txaConv != null ? fmtPct(txaConv) : "—"}`,
      );
    }

    // 3) Métricas gerais (totais do período).
    parts.push(
      `*💰 MÉTRICAS gerais${suf}*\n\n` +
      `Leads recebidos totais${suf}: ${kpis.totalLeads}\n` +
      `Ligações feitas totais${suf}: ${callStats.total}\n` +
      `Tempo de resposta médio${suf}: ${formatResponseTime(callStats.avgResponseMs)}\n` +
      `Leads pré-qualificados totais${suf}: ${preSet.size}\n` +
      `Leads qualificados em agendamento totais${suf}: ${quSet.size}\n` +
      `Reuniões agendadas totais${suf}: ${agSet.size}${isToday && agSet.size > 0 ? ` (${agHoje} p/ hoje · ${agFut} futuras)` : ""}\n` +
      `Agendamentos que viraram venda totais${suf}: ${sdrTotals.agendadasVenda} (${fmtPct(sdrTotals.qualidadeAgendamento)} dos ${sdrTotals.agendadas} agendamentos)\n` +
      `Negócios em follow-up totais${suf}: ${fuTotalSet.size}\n` +
      `Negócios ganhos totais${suf}: ${kpis.ganhos}\n` +
      `Negócios perdidos totais${suf}: ${kpis.perdidos}`,
    );

    // SDRs (roster fixo do time, sem duplicar nomes).
    const sdrNames = [...new Set(sdrs.map((s) => s.name))];
    for (const name of sdrNames) {
      const s = sdrByName(name);
      parts.push(
        `*Desempenho SDR ${name}*\n\n` +
        `Leads recebidos${suf}: ${s?.recebidos ?? 0}\n` +
        `Ligações feitas${suf}: ${callsByName(name)}\n` +
        `Tempo de resposta médio${suf}: ${formatResponseTime(callStats.perSdr.find((p) => p.name === name)?.avgResponseMs ?? null)}\n` +
        `Leads pré-qualificados${suf}: ${preCount(name)}\n` +
        `Leads qualificados em agendamento${suf}: ${quCount(name)}\n` +
        `Reuniões agendadas${suf}: ${agCount(name)}\n` +
        `Agendamentos que viraram venda${suf}: ${s?.agendadasVenda ?? 0} (${fmtPct(s?.qualidadeAgendamento ?? 0)} dos ${s?.agendadas ?? 0} agendamentos)`,
      );
    }

    // Closers.
    const closerNames = [...new Set(closers.map((c) => c.name))];
    for (const name of closerNames) {
      const c = closerByName(name);
      parts.push(
        `*Desempenho Closer ${name}*\n\n` +
        `Reuniões realizadas${suf}: ${c?.realizadas ?? 0}\n` +
        `Negócios em follow-up${suf}: ${fuByCloser.get(name)?.size ?? 0}\n` +
        `Negócios ganhos${suf}: ${c?.ganhos ?? 0}\n` +
        `Negócios perdidos${suf}: ${c?.perdidos ?? 0}`,
      );
    }

    return parts.join(SEP);
  }

  async function copyReport() {
    setCopying(true);
    try {
      const text = await buildDailyText();
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch (e) {
      alert("Não consegui copiar o relatório: " + (e instanceof Error ? e.message : "erro"));
    } finally {
      setCopying(false);
    }
  }

  // ===== Resumo de reuniões (vendas fechadas + follow-up) do período =====
  const [copyingMeet, setCopyingMeet] = useState(false);
  const [copiedMeet, setCopiedMeet] = useState(false);

  async function buildMeetingsSummary(): Promise<string> {
    const inR = (iso: string | null) => !!iso && (!range.start || new Date(iso) >= range.start) && new Date(iso) <= range.end;
    const isToday = period.kind === "preset" && period.preset === "hoje";
    const p2 = (n: number) => String(n).padStart(2, "0");
    const fmtHora = (iso: string) => {
      const d = new Date(iso);
      return isToday ? `${p2(d.getHours())}:${p2(d.getMinutes())}` : `${p2(d.getDate())}/${p2(d.getMonth() + 1)} às ${p2(d.getHours())}:${p2(d.getMinutes())}`;
    };
    const brl = (n: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }).format(n || 0);
    const cod = (l: (typeof leads)[number]) => (l.criativo_codigo_txt && l.criativo_codigo_txt.trim()) || (l.criativo_codigo != null ? String(l.criativo_codigo) : "-");
    const marca = (l: (typeof leads)[number]) => l.empresa || l.nome || "—";
    const decisor = (l: (typeof leads)[number]) => (l.empresa && l.nome ? ` (decisor: ${l.nome})` : "");

    // Vendas fechadas no período (por ganho_em).
    const wons = leads.filter((l) => inR(l.ganho_em)).sort((a, b) => (a.ganho_em ?? "").localeCompare(b.ganho_em ?? ""));

    // Follow-up: entrou em follow_up no período e continua lá. Paginado.
    const fuEv = await fetchAllLeadEvents<{ lead_id: string; created_at: string; to_status: string | null }>(
      "lead_id, created_at, to_status",
      { tipo: "status_change", to_status: "follow_up" },
    );
    const byId = new Map(leads.map((l) => [l.id, l]));
    const seen = new Set<string>();
    const fus: (typeof leads)[number][] = [];
    for (const e of fuEv) {
      if (!inR(e.created_at)) continue;
      const l = byId.get(e.lead_id);
      if (!l || l.status !== "follow_up" || seen.has(l.id)) continue;
      seen.add(l.id); fus.push(l);
    }

    const wonBlock = (l: (typeof leads)[number]) =>
      `Marca: ${marca(l)}${decisor(l)}\n` +
      `Valor: ${brl(Number(l.valor ?? 0))}\n` +
      `Fechada às: ${l.ganho_em ? fmtHora(l.ganho_em) : "—"} · Closer: ${l.closer_responsavel || "-"} · SDR: ${l.sdr_responsavel || "-"}\n` +
      `Código do criativo: ${cod(l)}`;
    const fuBlock = (l: (typeof leads)[number]) =>
      `Marca: ${marca(l)}${decisor(l)}\n` +
      `Valor: ${l.valor ? brl(Number(l.valor)) : "______"}\n` +
      `Fechamento previsto para: ______ · Closer: ${l.closer_responsavel || "-"} · SDR: ${l.sdr_responsavel || "-"}\n` +
      `Código do criativo: ${cod(l)}`;

    const SEP = "\n_________________\n";
    const titulo = isToday ? `Resumo de reuniões | Hoje ${new Date().toLocaleDateString("pt-BR")}` : `Resumo de reuniões | ${periodLabel(period)}`;
    const secWon = `*✅ Vendas fechadas (${wons.length})*` + (wons.length ? "\n\n" + wons.map(wonBlock).join(SEP) : "\n\nNenhuma no período.");
    const secFu = `*🔄 Em follow-up (${fus.length})*` + (fus.length ? "\n\n" + fus.map(fuBlock).join(SEP) : "\n\nNenhum no período.");
    return `*${titulo}*\n\n${secWon}\n\n${secFu}`;
  }

  async function copyMeetings() {
    setCopyingMeet(true);
    try {
      const text = await buildMeetingsSummary();
      await navigator.clipboard.writeText(text);
      setCopiedMeet(true);
      setTimeout(() => setCopiedMeet(false), 2200);
    } catch (e) {
      alert("Não consegui copiar o resumo: " + (e instanceof Error ? e.message : "erro"));
    } finally {
      setCopyingMeet(false);
    }
  }

  return (
    <>
      <TopBar title="Relatórios" />

      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-zinc-900 px-4 py-2.5 sm:px-6">
        <div>
          <PeriodPicker />
          <p className="mt-2 text-[11px] text-zinc-500">
            Mostrando <span className="text-zinc-300">{periodLabel(period)}</span> · {filtered.length} leads
          </p>
        </div>

        <div className="flex items-center gap-2">
          {/* Exportar PDF — escolhe orientação (retrato/paisagem) */}
          <div className="relative">
            <button
              onClick={() => setPdfMenu((v) => !v)}
              className="flex items-center gap-1.5 rounded-md border border-[#f5c518]/40 bg-[#f5c518]/10 px-3 py-1.5 text-xs font-medium text-[#f5c518] hover:bg-[#f5c518]/20"
            >
              <FileDown size={13} />
              Exportar PDF
            </button>
            {pdfMenu && (
              <>
                <div className="fixed inset-0 z-10" onClick={() => setPdfMenu(false)} />
                <div className="absolute right-0 z-20 mt-1 w-56 overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950 shadow-2xl">
                  <div className="border-b border-zinc-900 px-3 py-2 text-[10px] uppercase tracking-wider text-zinc-500">Relatório geral · {periodLabel(period)}</div>
                  <button onClick={() => exportPdf("retrato")} className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-xs text-zinc-200 hover:bg-zinc-900">
                    📱 <span><b>Retrato</b> · celular <span className="block text-[10px] text-zinc-500">A4 em pé, 1 coluna</span></span>
                  </button>
                  <button onClick={() => exportPdf("paisagem")} className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-xs text-zinc-200 hover:bg-zinc-900">
                    💻 <span><b>Paisagem</b> · computador <span className="block text-[10px] text-zinc-500">A4 deitado, mais largo</span></span>
                  </button>
                  <div className="border-t border-zinc-900 px-3 py-1.5 text-[10px] text-zinc-600">Abre a impressão → escolha “Salvar como PDF”.</div>
                </div>
              </>
            )}
          </div>

          <button
            onClick={copyReport}
            disabled={copying}
            title="Copia um resumo em texto do período (totais + por SDR e Closer)"
            className={`flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-50 ${
              copied ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300" : "border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-zinc-700 hover:text-zinc-100"
            }`}
          >
            <ClipboardList size={13} />
            {copied ? "Copiado ✓" : copying ? "Gerando…" : "Copiar relatório"}
          </button>

          <button
            onClick={copyMeetings}
            disabled={copyingMeet}
            title="Copia o resumo das reuniões do período: vendas fechadas + follow-up"
            className={`flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-50 ${
              copiedMeet ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300" : "border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-zinc-700 hover:text-zinc-100"
            }`}
          >
            <Trophy size={13} />
            {copiedMeet ? "Copiado ✓" : copyingMeet ? "Gerando…" : "Resumo de reuniões"}
          </button>

          <button
            onClick={exportCsv}
            className="flex items-center gap-1.5 rounded-md border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-300 hover:border-zinc-700 hover:text-zinc-100"
          >
            <Download size={13} />
            CSV ({filtered.length})
          </button>
        </div>
      </div>

      {/* Abas por tipo de relatório */}
      <div className="flex items-center gap-1 overflow-x-auto border-b border-zinc-900 bg-zinc-950/40 px-3 sm:px-6">
        {visibleTabs.map((t) => {
          const Icon = t.icon;
          const on = t.key === effectiveTab;
          return (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={`flex shrink-0 items-center gap-2 border-b-2 px-3.5 py-2.5 text-sm transition-colors ${
                on ? "border-[#f5c518] text-[#f5c518]" : "border-transparent text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <Icon size={15} strokeWidth={on ? 2.5 : 2} />
              {t.label}
            </button>
          );
        })}
      </div>

      <main className="flex-1 overflow-y-auto px-4 py-5 sm:px-6">
        <div className="mx-auto max-w-5xl space-y-6">
          {/* Cabeçalho da aba ativa */}
          {(() => {
            const a = TABS.find((t) => t.key === effectiveTab)!;
            return (
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#f5c518]/10 text-[#f5c518]">
                  <a.icon size={18} />
                </span>
                <div>
                  <h2 className="text-lg font-bold leading-tight text-zinc-100">{a.title}</h2>
                  <p className="text-xs text-zinc-500">{a.subtitle}</p>
                </div>
              </div>
            );
          })()}

          {/* ===== EVOLUÇÃO (resultado por mês/semana + geral) ===== */}
          {(effectiveTab === "geral" || effectiveTab === "evolucao") && (
            <>
              {effectiveTab === "geral" && <SectionDivider icon={TrendingUp} title="Evolução & resultado" subtitle="Resultado por mês e por semana + visão geral do projeto." />}
              <EvolutionSection leads={leads} metaDays={metaDays} />
            </>
          )}

          {/* ===== GERAL ===== */}
          {effectiveTab === "geral" && (<>
          {/* Financeiro — métricas-chave, SÓ ADMIN */}
          {isAdmin && (
            <section className="rounded-xl border border-emerald-500/25 bg-emerald-500/[0.04] p-4">
              <div className="mb-3 flex items-center gap-2">
                <h3 className="text-sm font-semibold text-emerald-200">💰 Financeiro</h3>
                <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-emerald-300/80">
                  só admin
                </span>
                <span className="ml-auto text-[10px] text-zinc-500">no período selecionado</span>
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Kpi label="Investido em ads" value={fmtBRL(finance.spend)} hint="gasto na Meta" accent="yellow" />
                <Kpi label="Faturamento" value={fmtBRL(finance.faturamento)} hint={`${kpis.ganhos} ganho${kpis.ganhos === 1 ? "" : "s"}`} accent="emerald" />
                <Kpi label="Lucro (fat. − ads)" value={fmtBRL(finance.lucro)} hint="faturamento − investimento" accent={finance.lucro >= 0 ? "emerald" : "rose"} />
                <Kpi label="ROAS" value={finance.roas != null ? `${finance.roas.toFixed(2)}x` : "—"} hint="retorno por R$ investido" accent="sky" />
                <Kpi label="CPL por lead real" value={finance.cplReal != null ? fmtBRL(finance.cplReal) : "—"} hint="investido ÷ leads reais" accent="sky" />
                <Kpi label="CAC" value={finance.cacVal != null ? fmtBRL(finance.cacVal) : "—"} hint="investido ÷ clientes ganhos" />
                <Kpi label="Ticket médio" value={fmtBRL(finance.ticket)} hint="faturamento ÷ ganhos" accent="emerald" />
                <Kpi label="Pipeline ativo" value={fmtBRL(kpis.pipelineValor)} hint="valor em aberto" accent="yellow" />
              </div>
            </section>
          )}

          {/* KPIs principais */}
          <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Kpi label="Leads no período"     value={kpis.totalLeads.toString()} />
            <Kpi label="Agendamentos"          value={kpis.agendamentos.toString()} />
            <Kpi label="Reuniões realizadas"   value={kpis.reunioesRealizadas.toString()} />
            <Kpi label="Negócios ganhos"       value={kpis.ganhos.toString()} accent="emerald" />
            <Kpi label="Win rate"              value={fmtPct(kpis.winRate)} hint="ganho ÷ (ganho + perdido)" accent="yellow" />
            <Kpi label="Conversão do Closer"   value={fmtPct(kpis.conversionRate)} hint="ganho ÷ reuniões realizadas" accent="emerald" />
            <Kpi label="No show"               value={fmtPct(kpis.noShowRate)} hint="no_show ÷ (realizadas + no_show)" accent="rose" />
            <Kpi label="Tempo médio fechar"
              value={kpis.tempoMedioFechamentoDias != null ? `${kpis.tempoMedioFechamentoDias.toFixed(1)}d` : "—"}
              hint="agendar → ganhar"
            />
          </section>

          {/* Valores + alcance real (Meta × CRM) — custo/CPL fica no bloco Financeiro (admin) */}
          <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Kpi label="Pipeline ativo"        value={fmtBRL(kpis.pipelineValor)} accent="yellow" />
            <Kpi label="Faturamento ganho"     value={fmtBRL(kpis.faturamentoGanho)} accent="emerald" />
            <Kpi label="Ticket médio"          value={fmtBRL(kpis.ticketMedio)} hint="entre ganhos" />
            <Kpi label="Leads reais (CRM)"     value={finance.realLeads.toString()} hint={finance.convRate != null ? `${finance.convRate.toFixed(0)}% das conversas viraram lead` : "vindos de anúncio"} accent="sky" />
          </section>

          {/* Gráficos inteligentes */}
          <MonthlyBars data={monthly} />
          <section className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            <WeekdayBars data={weekday} />
            <CreativeBars data={creatives} />
          </section>

          {/* Funil */}
          <section className="rounded-xl border border-zinc-900 bg-zinc-950/60 p-4">
            <div className="mb-3 flex items-baseline justify-between">
              <h3 className="text-sm font-semibold text-zinc-200">Funil</h3>
              <span className="text-[11px] text-zinc-500">distribuição dos leads por etapa</span>
            </div>
            <div className="space-y-2.5">
              {funnel.map((s) => {
                const c = STATUS_COLORS[s.status];
                return (
                  <div key={s.status} className="flex items-center gap-3">
                    <div className="flex w-36 shrink-0 items-center gap-2 text-xs sm:w-44">
                      <span className={`h-2 w-2 shrink-0 rounded-full ${c.dot}`} />
                      <span className="truncate text-zinc-300">{s.label}</span>
                    </div>
                    <div className="flex flex-1 items-center gap-2.5">
                      <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-zinc-900">
                        <div className={`h-full rounded-full ${c.bg}`} style={{ width: `${Math.max(s.pct, s.count > 0 ? 2 : 0)}%` }} />
                      </div>
                      <span className="w-[72px] shrink-0 text-right text-[11px] tabular-nums text-zinc-500">
                        <span className="font-semibold text-zinc-200">{s.count}</span> · {s.pct.toFixed(0)}%
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Por origem (fonte de marketing) */}
          <section className="rounded-xl border border-zinc-900 bg-zinc-950/60">
            <div className="flex items-baseline justify-between px-4 py-3">
              <h3 className="text-sm font-semibold text-zinc-200">Por origem (fonte)</h3>
              <span className="text-[11px] text-zinc-500">jornada do lead por canal</span>
            </div>
            {sourceStats.length === 0 ? (
              <p className="px-4 pb-4 text-xs text-zinc-500">Sem dados no período.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[560px] text-xs">
                  <thead>
                    <tr className="border-y border-zinc-900 text-left text-[10px] uppercase tracking-wider text-zinc-500">
                      <th className="px-4 py-2 font-medium">Origem</th>
                      <th className="px-2 py-2 text-right font-medium">Leads</th>
                      <th className="px-2 py-2 text-right font-medium">Qualif.</th>
                      <th className="px-2 py-2 text-right font-medium">Agendou</th>
                      <th className="px-2 py-2 text-right font-medium">Ganhou</th>
                      <th className="px-2 py-2 text-right font-medium">Conversão</th>
                      <th className="px-4 py-2 text-right font-medium">Faturamento</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sourceStats.map((s) => (
                      <tr key={s.key} className="border-t border-zinc-900/70 transition-colors hover:bg-zinc-900/40">
                        <td className="px-4 py-2.5 font-medium text-zinc-200">{s.label}</td>
                        <td className="px-2 py-2.5 text-right font-medium tabular-nums text-zinc-100">{s.leads}</td>
                        <td className="px-2 py-2.5 text-right tabular-nums text-zinc-400">{s.qualificados}</td>
                        <td className="px-2 py-2.5 text-right tabular-nums text-zinc-400">{s.agendamentos}</td>
                        <td className="px-2 py-2.5 text-right tabular-nums text-emerald-300">{s.ganhos}</td>
                        <td className="px-2 py-2.5 text-right font-semibold tabular-nums text-[#f5c518]">{fmtPct(s.convRate)}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums text-emerald-300">{fmtBRL(s.faturamento)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          </>)}

          {/* ===== CRIATIVOS / ANÚNCIOS ===== */}
          {(effectiveTab === "geral" || effectiveTab === "criativos") && (<>
          {effectiveTab === "geral" && <SectionDivider icon={Video} title="Anúncios / Criativos" subtitle="Qual anúncio traz resultado real no CRM." />}
          {/* KPIs-chave dos criativos */}
          <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <Kpi label="Criativos c/ lead" value={creativeTotals.qtd.toString()} hint="ativos no período" accent="sky" />
            <Kpi label="Leads" value={creativeTotals.leads.toString()} hint="atribuídos a criativos" accent="sky" />
            <Kpi label="Qualificados" value={creativeTotals.qualificados.toString()} accent="yellow" />
            <Kpi label="Agendamentos" value={creativeTotals.agendadas.toString()} />
            <Kpi label="Vendas" value={creativeTotals.ganhos.toString()} accent="emerald" />
            <Kpi label="Faturamento" value={fmtBRL(creativeTotals.faturamento)} accent="emerald" />
          </section>

          {/* Destaques — o campeão de cada categoria */}
          <section>
            <div className="mb-2 flex items-baseline justify-between">
              <h3 className="text-sm font-semibold text-zinc-200">🏅 Destaques do período</h3>
              <span className="text-[11px] text-zinc-500">o melhor criativo em cada métrica</span>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              <TopCard emoji="🔥" title="Mais leads" code={creativeTotals.topLead?.leads ? creativeTotals.topLead.label : null} sub={creativeTotals.topLead?.leads ? `${creativeTotals.topLead.leads} leads` : undefined} accent="text-sky-300" />
              <TopCard emoji="✅" title="Mais qualificados" code={creativeTotals.topQualif?.qualificados ? creativeTotals.topQualif.label : null} sub={creativeTotals.topQualif?.qualificados ? `${creativeTotals.topQualif.qualificados} qualif.` : undefined} accent="text-[#f5c518]" />
              <TopCard emoji="🎯" title="Mais agendamentos" code={creativeTotals.topAgend?.agendadas ? creativeTotals.topAgend.label : null} sub={creativeTotals.topAgend?.agendadas ? `${creativeTotals.topAgend.agendadas} agend.` : undefined} />
              <TopCard emoji="🏆" title="Mais vendas" code={creativeTotals.topGanho?.ganhos ? creativeTotals.topGanho.label : null} sub={creativeTotals.topGanho?.ganhos ? `${creativeTotals.topGanho.ganhos} ganhos` : undefined} accent="text-emerald-300" />
              <TopCard emoji="💰" title="Mais faturamento" code={creativeTotals.topFat?.faturamento ? creativeTotals.topFat.label : null} sub={creativeTotals.topFat?.faturamento ? fmtBRL(creativeTotals.topFat.faturamento) : undefined} accent="text-emerald-300" />
              <TopCard emoji="📈" title="Melhor conversão" code={creativeTotals.topConv?.convLead ? creativeTotals.topConv.label : null} sub={creativeTotals.topConv?.convLead ? `${fmtPct(creativeTotals.topConv.convLead)} · ${creativeTotals.topConv.leads} leads` : "mín. 5 leads"} accent="text-[#f5c518]" />
            </div>
          </section>

          {/* Desempenho no tempo */}
          <section className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            <MiniBars title="Por mês" subtitle="últimos 6 meses" data={creativeMonthly} />
            <MiniBars title="Por semana" subtitle={range.start ? "no período" : "últimas 8 semanas"} data={creativeWeekly} />
          </section>

          <section>
            <div className="mb-2 flex items-baseline justify-between">
              <h3 className="text-sm font-semibold text-zinc-200">Criativos — o que traz resultado</h3>
              <span className="text-[11px] text-zinc-500">resultado real no CRM · {creativeReport.length} códigos</span>
            </div>

            {creativeReport.length === 0 ? (
              <div className="rounded-xl border border-zinc-900 bg-zinc-950/60 p-4">
                <p className="text-xs text-zinc-500">Nenhum criativo com resultado no período.</p>
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-zinc-900 bg-zinc-950/60">
                <table className="w-full min-w-[680px] text-xs">
                  <thead>
                    <tr className="border-b border-zinc-900 text-left text-[10px] uppercase tracking-wider text-zinc-500">
                      <th className="px-4 py-2.5 font-medium">#</th>
                      <th className="px-2 py-2.5 font-medium">Criativo</th>
                      <th className="px-2 py-2.5 font-medium">Volume de leads</th>
                      <th className="px-2 py-2.5 text-right font-medium">Leads</th>
                      <th className="px-2 py-2.5 text-right font-medium">Qualif.</th>
                      <th className="px-2 py-2.5 text-right font-medium">Agendou</th>
                      <th className="px-2 py-2.5 text-right font-medium">Reuniões</th>
                      <th className="px-2 py-2.5 text-right font-medium">Ganhos</th>
                      <th className="px-2 py-2.5 text-right font-medium">Faturamento</th>
                      <th className="px-4 py-2.5 text-right font-medium">Conversão</th>
                    </tr>
                  </thead>
                  <tbody>
                    {creativeReport.map((c, i) => {
                      const open = selectedCreative === c.codigo;
                      const wons = open ? wonLeadsForCreative(leads, c.codigo, range) : [];
                      return (
                        <Fragment key={c.codigo}>
                          <tr
                            onClick={() => setSelectedCreative(open ? null : c.codigo)}
                            className={`cursor-pointer border-t border-zinc-900/70 transition-colors hover:bg-zinc-900/40 ${open ? "bg-[#f5c518]/[0.05]" : ""}`}
                          >
                            <td className="px-4 py-2.5 tabular-nums text-zinc-600">{i + 1}</td>
                            <td className="px-2 py-2.5 font-semibold tabular-nums text-[#f5c518]">{c.label}</td>
                            <td className="px-2 py-2.5">
                              <div className="h-2 w-full max-w-[150px] overflow-hidden rounded-full bg-zinc-900">
                                <div className="h-full rounded-full bg-sky-500/70" style={{ width: `${maxCreativeLeads > 0 ? Math.max(4, (c.leads / maxCreativeLeads) * 100) : 0}%` }} />
                              </div>
                            </td>
                            <td className="px-2 py-2.5 text-right font-medium tabular-nums text-zinc-100">{c.leads}</td>
                            <td className="px-2 py-2.5 text-right tabular-nums text-[#f5c518]">{c.qualificados}</td>
                            <td className="px-2 py-2.5 text-right tabular-nums text-zinc-400">{c.agendadas}</td>
                            <td className="px-2 py-2.5 text-right tabular-nums text-zinc-400">{c.realizadas}</td>
                            <td className="px-2 py-2.5 text-right font-medium tabular-nums text-emerald-300">{c.ganhos}</td>
                            <td className="px-2 py-2.5 text-right tabular-nums text-emerald-300">{fmtBRL(c.faturamento)}</td>
                            <td className={`px-4 py-2.5 text-right font-semibold tabular-nums ${c.convLead > 0 ? "text-[#f5c518]" : "text-zinc-600"}`}>{fmtPct(c.convLead)}</td>
                          </tr>
                          {open && (
                            <tr className="border-t border-[#f5c518]/15 bg-[#f5c518]/[0.03]">
                              <td colSpan={10} className="px-4 py-3">
                                <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                                  <StatMini label="Leads" value={c.leads} color="text-zinc-100" />
                                  <StatMini label="Qualif." value={c.qualificados} color="text-[#f5c518]" />
                                  <StatMini label="Taxa qualif." value={fmtPct(c.taxaQualif)} color="text-[#f5c518]" />
                                  <StatMini label="Taxa agend." value={fmtPct(c.taxaAgenda)} color="text-sky-300" />
                                  <StatMini label="Conversão" value={fmtPct(c.convLead)} color="text-emerald-300" />
                                  <StatMini label="Ticket" value={fmtBRL(c.ticket)} color="text-zinc-100" />
                                </div>
                                <div className="mt-3 border-t border-[#f5c518]/15 pt-3">
                                  <div className="mb-2 flex items-baseline justify-between">
                                    <span className="text-xs font-semibold text-emerald-300">🏆 Clientes ganhos ({wons.length})</span>
                                    {wons.length > 0 && (
                                      <span className="text-[11px] tabular-nums text-zinc-500">{fmtBRL(wons.reduce((s, l) => s + Number(l.valor ?? 0), 0))}</span>
                                    )}
                                  </div>
                                  {wons.length === 0 ? (
                                    <p className="text-[11px] text-zinc-500">Nenhum cliente ganho por este criativo no período.</p>
                                  ) : (
                                    <ul className="space-y-1">
                                      {wons.map((l) => (
                                        <li key={l.id} className="flex items-center gap-2 rounded-md bg-zinc-900/50 px-2.5 py-1.5">
                                          <span className="min-w-0 flex-1 truncate text-xs text-zinc-100">
                                            {l.empresa || l.nome}
                                            {l.cidade && <span className="text-zinc-500"> · {l.cidade}{l.estado ? `/${l.estado}` : ""}</span>}
                                          </span>
                                          {l.ganho_em && <span className="shrink-0 text-[10px] tabular-nums text-zinc-500">{new Date(l.ganho_em).toLocaleDateString("pt-BR")}</span>}
                                          <span className="shrink-0 text-xs font-semibold tabular-nums text-emerald-300">{fmtBRL(Number(l.valor ?? 0))}</span>
                                        </li>
                                      ))}
                                    </ul>
                                  )}
                                </div>
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
                <p className="border-t border-zinc-900 px-4 py-2.5 text-[10px] text-zinc-600">
                  Clique num criativo pra ver os clientes ganhos. Ordenado por ganhos → faturamento → leads. <b className="text-zinc-500">Custo/CPL não é por criativo</b> — a Meta não identifica o anúncio exato do gasto (o custo geral fica no Financeiro).
                </p>
              </div>
            )}
          </section>
          </>)}

          {/* ===== SDR ===== */}
          {(effectiveTab === "geral" || effectiveTab === "sdr") && (<>
          {effectiveTab === "geral" && <SectionDivider icon={Users} title="Performance do SDR" subtitle="Recebeu → qualificou → agendou → compareceu." />}
          {/* KPIs-chave do SDR (soma do time) */}
          <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-7">
            <Kpi label="Leads recebidos" value={sdrTotals.recebidos.toString()} accent="sky" />
            <Kpi label="Qualificados" value={sdrTotals.qualificados.toString()} hint={`${fmtPct(sdrTotals.taxaQualif)} dos recebidos`} accent="yellow" />
            <Kpi label="Agendamentos" value={sdrTotals.agendadas.toString()} />
            <Kpi label="Reuniões" value={sdrTotals.realizadas.toString()} accent="emerald" />
            <Kpi label="Comparecimento" value={fmtPct(sdrTotals.comparecimento)} hint="realizadas ÷ (realizadas + no-show)" accent="emerald" />
            <Kpi label="Agend. → venda" value={`${sdrTotals.agendadasVenda}/${sdrTotals.agendadas}`} hint={`qualidade: ${fmtPct(sdrTotals.qualidadeAgendamento)}`} accent="emerald" />
            <Kpi label="No-shows" value={sdrTotals.noShow.toString()} accent="rose" />
          </section>

          {/* Insights do SDR — cards visuais */}
          <section>
            <div className="mb-2 flex items-baseline justify-between">
              <h3 className="text-sm font-semibold text-zinc-200">Insights do SDR</h3>
              <span className="text-[11px] text-zinc-500">recebeu → qualificou → agendou → compareceu</span>
            </div>
            {sdrInsights.length === 0 ? (
              <p className="rounded-xl border border-zinc-900 bg-zinc-950/60 p-4 text-xs text-zinc-500">Sem atividade de SDR no período.</p>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {sdrInsights.map((s) => {
                  return (
                    <div key={s.name} className="rounded-xl border border-zinc-900 bg-zinc-950/60 p-4">
                      <div className="mb-3 flex items-center gap-2">
                        <span className="h-2 w-2 rounded-full bg-sky-400" />
                        <span className="text-sm font-semibold text-zinc-100">{s.name}</span>
                      </div>
                      <div className="mb-2 grid grid-cols-2 gap-2">
                        <StatMini label="Leads recebidos" value={s.recebidos} color="text-sky-300" />
                        <StatMini label="Qualificados" value={s.qualificados} color="text-[#f5c518]" />
                      </div>
                      <div className="mb-3 grid grid-cols-3 gap-2">
                        <StatMini label="Agendadas" value={s.agendadas} color="text-zinc-100" />
                        <StatMini label="Realizadas" value={s.realizadas} color="text-emerald-300" />
                        <StatMini label="No-show" value={s.noShow} color="text-amber-300" />
                      </div>
                      <Meter label="Taxa de qualificação" pct={s.recebidos > 0 ? (s.qualificados / s.recebidos) * 100 : 0} />
                      {/* Funil das agendadas: Realizadas + No-show + Pendentes = Agendadas */}
                      <SegBar
                        total={s.agendadas}
                        segs={[
                          { value: s.realizadas, cls: "bg-emerald-500", label: "Realizadas" },
                          { value: s.noShow, cls: "bg-amber-500", label: "No-show" },
                          { value: Math.max(0, s.agendadas - s.realizadas - s.noShow), cls: "bg-zinc-600", label: "Pendentes" },
                        ]}
                      />
                      <Meter label="Comparecimento" pct={s.comparecimento} />

                      {/* Agendamentos que viraram venda — taxa de qualidade (ganhos ÷ agendamentos) */}
                      <div className="mt-3 rounded-lg border border-emerald-500/25 bg-emerald-500/[0.05] p-2.5">
                        <div className="flex items-baseline justify-between">
                          <span className="text-[11px] font-medium text-emerald-200">Agendamentos que viraram venda</span>
                          <span className="tabular-nums">
                            <span className="text-xl font-bold text-emerald-300">{s.agendadasVenda}</span>
                            <span className="text-sm text-zinc-500">/{s.agendadas}</span>
                            <span className="ml-1.5 text-xs font-semibold text-emerald-400/90">{fmtPct(s.qualidadeAgendamento)}</span>
                          </span>
                        </div>
                        <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-zinc-900">
                          <div className="h-full rounded-full bg-emerald-500" style={{ width: `${Math.min(100, Math.max(0, s.qualidadeAgendamento))}%` }} />
                        </div>
                        <p className="mt-1 text-[10px] text-zinc-500">taxa de qualidade do agendamento = ganhos ÷ agendamentos no período</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Ligações — desempenho por SDR (histórico de ligações) */}
          <CallsReport leads={leads} range={range} />
          </>)}

          {/* ===== CLOSER ===== */}
          {(effectiveTab === "geral" || effectiveTab === "closer") && (<>
          {effectiveTab === "geral" && <SectionDivider icon={Trophy} title="Performance do Closer" subtitle="Reuniões conduzidas, conversão e faturamento." />}
          {/* KPIs-chave do Closer (soma do time) */}
          <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <Kpi label="Reuniões realizadas" value={closerTotals.realizadas.toString()} />
            <Kpi label="Negócios ganhos" value={closerTotals.ganhos.toString()} accent="emerald" />
            <Kpi label="Perdidos" value={closerTotals.perdidos.toString()} accent="rose" />
            <Kpi label="Conversão" value={fmtPct(closerTotals.conversao)} hint="ganho ÷ reuniões" accent="yellow" />
            <Kpi label="Faturamento" value={fmtBRL(closerTotals.faturamento)} accent="emerald" />
            <Kpi label="Ticket médio" value={fmtBRL(closerTotals.ticket)} hint="entre ganhos" />
          </section>

          <section>
            <div className="mb-2 flex items-baseline justify-between">
              <h3 className="text-sm font-semibold text-zinc-200">Insights do Closer</h3>
              <span className="text-[11px] text-zinc-500">conversão = ganho ÷ reuniões realizadas</span>
            </div>
            {closerInsights.length === 0 ? (
              <p className="rounded-xl border border-zinc-900 bg-zinc-950/60 p-4 text-xs text-zinc-500">Sem atividade de Closer no período.</p>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {closerInsights.map((c) => {
                  const emAberto = Math.max(0, c.realizadas - c.ganhos - c.perdidos);
                  return (
                    <div key={c.name} className="rounded-xl border border-zinc-900 bg-zinc-950/60 p-4">
                      <div className="mb-3 flex items-center justify-between gap-2">
                        <span className="flex items-center gap-2">
                          <span className="h-2 w-2 rounded-full bg-fuchsia-400" />
                          <span className="text-sm font-semibold text-zinc-100">{c.name}</span>
                        </span>
                        <span className="text-sm font-bold tabular-nums text-emerald-300">{fmtBRL(c.faturamento)}</span>
                      </div>
                      <div className="mb-3 grid grid-cols-4 gap-2">
                        <StatMini label="Realizadas" value={c.realizadas} color="text-zinc-100" />
                        <StatMini label="Ganhos" value={c.ganhos} color="text-emerald-300" />
                        <StatMini label="Perdidos" value={c.perdidos} color="text-rose-300" />
                        <StatMini label="No-show" value={c.noShow} color="text-amber-300" />
                      </div>
                      <SegBar
                        total={c.realizadas}
                        segs={[
                          { value: c.ganhos, cls: "bg-emerald-500", label: "Ganhos" },
                          { value: c.perdidos, cls: "bg-rose-500", label: "Perdidos" },
                          { value: emAberto, cls: "bg-zinc-700", label: "Em aberto" },
                        ]}
                      />
                      <Meter label="Conversão" pct={c.conversao} />
                    </div>
                  );
                })}
              </div>
            )}
          </section>
          </>)}

          {/* ===== ICP / PERFIL ===== */}
          {(effectiveTab === "geral" || effectiveTab === "icp") && (<>
          {effectiveTab === "geral" && <SectionDivider icon={Target} title="ICP / Perfil do cliente" subtitle="Onde estão e como são os leads, pra calibrar campanhas." />}
          {/* KPIs-chave do perfil */}
          <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Kpi label="Segmento nº 1" value={icpTotals.topSegmento ? icpTotals.topSegmento.nome : "—"} hint={icpTotals.topSegmento ? `${icpTotals.topSegmento.n} leads` : undefined} accent="yellow" />
            <Kpi label="Estado nº 1" value={icpTotals.topEstado ? icpTotals.topEstado.nome : "—"} hint={icpTotals.topEstado ? `${icpTotals.topEstado.n} leads` : undefined} accent="sky" />
            <Kpi label="Cidade nº 1" value={icpTotals.topCidade ? icpTotals.topCidade.nome : "—"} hint={icpTotals.topCidade ? `${icpTotals.topCidade.n} leads` : undefined} accent="sky" />
            <Kpi label="Com localização" value={fmtPct(icpTotals.pctLocal)} hint="leads com cidade/estado" />
          </section>

          {/* Localização dos leads — mapa de calor + pizza + ranking + filtro */}
          <GeoReport leads={filtered} />

          {/* Segmento + perfil dos leads (calibragem de campanhas) */}
          <SegmentReport leads={filtered} />
          </>)}

          {/* ===== INSIGHTS ===== */}
          {(effectiveTab === "geral" || effectiveTab === "insights") && (<>
          {effectiveTab === "geral" && <SectionDivider icon={Lightbulb} title="Insights" subtitle="Cruzamentos de conversão e ticket a partir dos seus dados." />}
          {/* KPIs-chave dos insights */}
          <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Kpi label="Negócios decididos" value={insights.decididos.toString()} hint="ganhos + perdidos no período" />
            <Kpi label="Win rate geral" value={fmtPct(insights.winRateGeral)} hint="ganho ÷ (ganho + perdido)" accent="emerald" />
            <Kpi label="Melhor ticket (segmento)" value={insights.bestTicket ? fmtBRL(insights.bestTicket.ticket) : "—"} hint={insights.bestTicket ? insights.bestTicket.label : "sem ganhos"} accent="yellow" />
            <Kpi label="Segmento que + converte" value={insights.bestConvSegmento ? insights.bestConvSegmento.label : "—"} hint={insights.bestConvSegmento ? `${fmtPct(insights.bestConvSegmento.winRate)} · ${insights.bestConvSegmento.decididos} decididos` : "mín. 3 decididos"} accent="emerald" />
          </section>

          {/* ===== HORÁRIOS & DIAS ===== */}
          <div className="flex items-center gap-2 pt-1">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#f5c518]/10 text-[#f5c518]"><Clock size={16} /></span>
            <div>
              <h3 className="text-base font-bold leading-tight text-zinc-100">Horários & dias</h3>
              <p className="text-[11px] text-zinc-500">Volume por hora e dia da semana, picos e o perfil de horário de quem compra (no seu fuso).</p>
            </div>
          </div>
          <TimeInsights leads={leads} range={range} />

          {/* ===== NEGÓCIOS GANHOS POR DIA DA SEMANA ===== */}
          <WonWeekdayReport leads={leads} range={range} />

          {/* ===== REUNIÕES (AGENDADAS × REALIZADAS + NO-SHOW) POR DIA DA SEMANA ===== */}
          <MeetingsWeekdayReport leads={leads} range={range} />

          {insights.decididos === 0 ? (
            <div className="rounded-xl border border-zinc-900 bg-zinc-950/60 p-8 text-center text-xs text-zinc-500">
              Sem negócios ganhos ou perdidos no período — os cruzamentos de conversão aparecem quando houver fechamentos.
            </div>
          ) : (<>
          {/* Presencial × Online */}
          <OutcomeTable title="Presencial × Online" subtitle="conversão da reunião por formato" labelCol="Formato" groups={insights.byLocal} />

          <section className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            <OutcomeTable title="Por segmento" subtitle="win rate e ticket por nicho" labelCol="Segmento" groups={insights.bySegmento} />
            <OutcomeTable title="Por localização (UF)" subtitle="conversão por estado" labelCol="Estado" groups={insights.byEstado} />
          </section>

          <section className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            <OutcomeTable title="Perfil — canal de vendas" subtitle="onde o cliente já vende" labelCol="Canal" groups={insights.byCanal} />
            <OutcomeTable title="Perfil — situação comercial" subtitle="momento do cliente" labelCol="Situação" groups={insights.bySituacao} />
          </section>

          <section className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            <OutcomeTable title="Perfil — histórico de tráfego" subtitle="já anunciou antes?" labelCol="Histórico" groups={insights.byHistorico} />
            <OutcomeTable title="BANT — urgência (timing)" subtitle="quanto antes quer começar" labelCol="Timing" groups={insights.byTiming} />
          </section>
          </>)}

          {/* Motivos de saída (perda / desqualificação) */}
          <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Kpi label="Perdidos" value={motivosTotals.perdidos.toString()} accent="rose" />
            <Kpi label="Maior motivo de perda" value={motivosTotals.topPerda ? motivosTotals.topPerda.label : "—"} hint={motivosTotals.topPerda ? `${motivosTotals.topPerda.count} · ${motivosTotals.topPerda.pct.toFixed(0)}%` : undefined} accent="rose" />
            <Kpi label="Desqualificados" value={motivosTotals.desqual.toString()} />
            <Kpi label="Maior motivo de desqualif." value={motivosTotals.topDesqual ? motivosTotals.topDesqual.label : "—"} hint={motivosTotals.topDesqual ? `${motivosTotals.topDesqual.count} · ${motivosTotals.topDesqual.pct.toFixed(0)}%` : undefined} />
          </section>

          {lossReasons.length > 0 && (
            <section className="rounded-xl border border-zinc-900 bg-zinc-950/60 p-4">
              <div className="mb-3 flex items-baseline justify-between">
                <h3 className="text-sm font-semibold text-zinc-200">Motivos de perda</h3>
                <span className="text-[11px] text-zinc-500">{motivosTotals.perdidos} perdidos</span>
              </div>
              <div className="space-y-2.5">
                {lossReasons.map((m) => (
                  <ReasonBar key={m.motivo} label={m.label} count={m.count} pct={m.pct} bar="bg-rose-500/60" />
                ))}
              </div>
            </section>
          )}

          {disqualReasons.length > 0 && (
            <section className="rounded-xl border border-zinc-900 bg-zinc-950/60 p-4">
              <div className="mb-3 flex items-baseline justify-between">
                <h3 className="text-sm font-semibold text-zinc-200">Motivos de desqualificação</h3>
                <span className="text-[11px] text-zinc-500">{motivosTotals.desqual} desqualificados</span>
              </div>
              <div className="space-y-2.5">
                {disqualReasons.map((m) => (
                  <ReasonBar key={m.motivo} label={m.label} count={m.count} pct={m.pct} bar="bg-slate-400/60" />
                ))}
              </div>
            </section>
          )}
          </>)}
        </div>
      </main>
    </>
  );
}

function Kpi({
  label, value, hint, accent = "neutral",
}: {
  label: string;
  value: string;
  hint?: string;
  accent?: "yellow" | "emerald" | "rose" | "sky" | "neutral";
}) {
  const a = {
    yellow:  { text: "text-[#f5c518]",   bar: "bg-[#f5c518]",   glow: "from-[#f5c518]/[0.08]" },
    emerald: { text: "text-emerald-300", bar: "bg-emerald-400", glow: "from-emerald-500/[0.08]" },
    rose:    { text: "text-rose-300",    bar: "bg-rose-400",    glow: "from-rose-500/[0.08]" },
    sky:     { text: "text-sky-300",     bar: "bg-sky-400",     glow: "from-sky-500/[0.08]" },
    neutral: { text: "text-zinc-100",    bar: "bg-zinc-600",    glow: "from-white/[0.03]" },
  }[accent];
  return (
    <div className={`relative overflow-hidden rounded-xl border border-zinc-800/80 bg-zinc-950/60 bg-gradient-to-br ${a.glow} to-transparent p-4`}>
      <span className={`absolute left-0 top-0 h-full w-1 ${a.bar} opacity-70`} />
      <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">{label}</div>
      <div className={`mt-1.5 text-[26px] font-bold leading-none tabular-nums ${a.text}`}>{value}</div>
      {hint && <div className="mt-1.5 text-[10px] text-zinc-600">{hint}</div>}
    </div>
  );
}

// Separador de seção (usado no relatório Geral pra dividir SDR / Closer / Ads / …).
function SectionDivider({ icon: Icon, title, subtitle }: { icon: typeof Target; title: string; subtitle: string }) {
  return (
    <div className="flex items-center gap-2.5 border-t border-zinc-800 pt-5">
      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#f5c518]/10 text-[#f5c518]">
        <Icon size={16} />
      </span>
      <div>
        <h3 className="text-base font-bold leading-tight text-zinc-100">{title}</h3>
        <p className="text-[11px] text-zinc-500">{subtitle}</p>
      </div>
    </div>
  );
}

// Tabela de conversão por grupo (formato, segmento, localização, perfil…).
// Mostra volume decidido, ganhos, win rate (barra) e ticket médio. Ordenada por volume.
function OutcomeTable({
  title, subtitle, labelCol, groups,
}: {
  title: string;
  subtitle: string;
  labelCol: string;
  groups: import("@/lib/reports").OutcomeGroup[];
}) {
  const fmtBRL = (n: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }).format(n);
  const rows = groups.filter((g) => g.decididos > 0);
  return (
    <section className="rounded-xl border border-zinc-900 bg-zinc-950/60">
      <div className="flex items-baseline justify-between px-4 py-3">
        <h3 className="text-sm font-semibold text-zinc-200">{title}</h3>
        <span className="text-[11px] text-zinc-500">{subtitle}</span>
      </div>
      {rows.length === 0 ? (
        <p className="px-4 pb-4 text-xs text-zinc-500">Sem negócios decididos no período.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[440px] text-xs">
            <thead>
              <tr className="border-y border-zinc-900 text-left text-[10px] uppercase tracking-wider text-zinc-500">
                <th className="px-4 py-2 font-medium">{labelCol}</th>
                <th className="px-2 py-2 text-right font-medium">Decid.</th>
                <th className="px-2 py-2 text-right font-medium">Ganhos</th>
                <th className="px-2 py-2 font-medium">Conversão</th>
                <th className="px-4 py-2 text-right font-medium">Ticket</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((g) => (
                <tr key={g.key} className="border-t border-zinc-900/70 transition-colors hover:bg-zinc-900/40">
                  <td className="px-4 py-2.5 font-medium text-zinc-200">{g.label}</td>
                  <td className="px-2 py-2.5 text-right tabular-nums text-zinc-300">{g.decididos}</td>
                  <td className="px-2 py-2.5 text-right tabular-nums text-emerald-300">{g.ganhos}</td>
                  <td className="px-2 py-2.5">
                    <div className="flex items-center gap-2">
                      <div className="h-1.5 w-full max-w-[80px] overflow-hidden rounded-full bg-zinc-900">
                        <div className="h-full rounded-full bg-[#f5c518]" style={{ width: `${Math.min(100, Math.max(g.winRate, g.ganhos > 0 ? 3 : 0))}%` }} />
                      </div>
                      <span className="shrink-0 font-semibold tabular-nums text-[#f5c518]">{g.winRate.toFixed(0)}%</span>
                    </div>
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-zinc-300">{g.ganhos > 0 ? fmtBRL(g.ticket) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

// Medidor de porcentagem com barra de progresso.
function Meter({ label, pct }: { label: string; pct: number }) {
  return (
    <div className="mt-3">
      <div className="mb-1 flex items-baseline justify-between">
        <span className="text-[11px] font-medium text-zinc-400">{label}</span>
        <span className="text-sm font-bold tabular-nums text-[#f5c518]">{pct.toFixed(0)}%</span>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-900">
        <div className="h-full rounded-full bg-[#f5c518]" style={{ width: `${Math.min(100, Math.max(0, pct))}%` }} />
      </div>
    </div>
  );
}

// Card de destaque "vencedor" (o criativo campeão de uma categoria).
function TopCard({ emoji, title, code, sub, accent = "text-zinc-100" }: { emoji: string; title: string; code: string | null; sub?: string; accent?: string }) {
  return (
    <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-3.5">
      <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
        <span className="text-sm">{emoji}</span> {title}
      </div>
      <div className={`mt-1.5 truncate text-xl font-bold tabular-nums ${code ? accent : "text-zinc-600"}`}>{code ?? "—"}</div>
      {sub && <div className="mt-0.5 truncate text-[11px] text-zinc-500">{sub}</div>}
    </div>
  );
}

// Mini gráfico de barras por período (leads = barra · ganhos = número embaixo).
function MiniBars({ title, subtitle, data }: { title: string; subtitle: string; data: { label: string; leads: number; agendadas: number; ganhos: number }[] }) {
  const max = Math.max(1, ...data.map((d) => d.leads));
  return (
    <div className="rounded-xl border border-zinc-900 bg-zinc-950/60 p-4">
      <div className="mb-3 flex items-baseline justify-between">
        <h3 className="text-sm font-semibold text-zinc-200">{title}</h3>
        <span className="text-[11px] text-zinc-500">{subtitle}</span>
      </div>
      <div className="flex items-end gap-1.5" style={{ height: 120 }}>
        {data.map((d, i) => (
          <div key={i} className="flex flex-1 flex-col items-center justify-end gap-1" title={`${d.label}: ${d.leads} leads · ${d.agendadas} agend. · ${d.ganhos} ganhos`}>
            <span className="text-[10px] font-semibold tabular-nums text-zinc-300">{d.leads || ""}</span>
            <div className="flex w-full items-end justify-center" style={{ height: 78 }}>
              <div className="w-full max-w-[26px] rounded-t bg-sky-500/70" style={{ height: `${(d.leads / max) * 100}%` }} />
            </div>
            <span className="text-[9px] tabular-nums text-zinc-600">{d.label}</span>
            {d.ganhos > 0 && <span className="text-[9px] font-semibold tabular-nums text-emerald-400">{d.ganhos}✓</span>}
          </div>
        ))}
      </div>
      <p className="mt-2 text-[10px] text-zinc-600">Barra = leads atribuídos a criativos · <span className="text-emerald-400">✓</span> = ganhos no período.</p>
    </div>
  );
}

// Tile de número compacto (dentro dos cards de insight).
function StatMini({ label, value, color }: { label: string; value: number | string; color: string }) {
  return (
    <div className="rounded-lg border border-zinc-900 bg-zinc-900/40 px-1 py-2 text-center">
      <div className={`text-lg font-bold tabular-nums ${color}`}>{value}</div>
      <div className="mt-0.5 text-[9px] font-medium uppercase tracking-wide text-zinc-500">{label}</div>
    </div>
  );
}

// Barra segmentada (funil): mostra a composição de um total em fatias coloridas.
function SegBar({ total, segs }: { total: number; segs: { value: number; cls: string; label: string }[] }) {
  const t = total || 1;
  const shown = segs.filter((s) => s.value > 0);
  return (
    <div>
      <div className="flex h-2.5 w-full gap-px overflow-hidden rounded-full bg-zinc-900">
        {segs.map((s, i) =>
          s.value > 0 ? (
            <div key={i} className={s.cls} style={{ width: `${(s.value / t) * 100}%` }} title={`${s.label}: ${s.value}`} />
          ) : null,
        )}
      </div>
      {shown.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1">
          {shown.map((s, i) => (
            <span key={i} className="flex items-center gap-1 text-[10px] text-zinc-400">
              <span className={`h-1.5 w-1.5 rounded-full ${s.cls}`} />
              {s.label} <span className="tabular-nums text-zinc-300">{s.value}</span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

// Barra de motivo (rótulo + barra + contagem/porcentagem à direita).
function ReasonBar({ label, count, pct, bar }: { label: string; count: number; pct: number; bar: string }) {
  return (
    <div className="flex items-center gap-3">
      <div className="w-36 shrink-0 truncate text-xs text-zinc-300 sm:w-52">{label}</div>
      <div className="flex flex-1 items-center gap-2.5">
        <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-zinc-900">
          <div className={`h-full rounded-full ${bar}`} style={{ width: `${Math.max(pct, count > 0 ? 2 : 0)}%` }} />
        </div>
        <span className="w-[72px] shrink-0 text-right text-[11px] tabular-nums text-zinc-500">
          <span className="font-semibold text-zinc-200">{count}</span> · {pct.toFixed(0)}%
        </span>
      </div>
    </div>
  );
}

