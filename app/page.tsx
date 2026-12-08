"use client";

import { useMemo } from "react";
import { TopBar } from "@/components/layout/TopBar";
import { MetaRing } from "@/components/dashboard/MetaRing";
import { Funnel } from "@/components/dashboard/Funnel";
import { UpcomingMeetings } from "@/components/dashboard/UpcomingMeetings";
import { CadenceExpiryPanel } from "@/components/dashboard/CadenceExpiryPanel";
import { useLeadsContext } from "@/lib/contexts/LeadsContext";
import { useGoalsContext } from "@/lib/contexts/GoalsContext";
import { useMetaSpendContext } from "@/lib/contexts/MetaSpendContext";
import { usePeriodContext } from "@/lib/contexts/PeriodContext";
import { PeriodPicker } from "@/components/ui/PeriodPicker";
import { cac, custoPorLead, metaLeadsInWindow, metaSpendInWindow } from "@/lib/finance";
import { faturamentoInRange, filterLeadsByRange, ganhosInRange, periodLabel, realAdLeadsInRange, resolveRange } from "@/lib/reports";
import { GeoReport } from "@/components/relatorios/GeoReport";
import { PIPELINE_STATUSES, type Lead, type Owner } from "@/lib/types";

function startOfIsoWeek(d: Date) {
  const x = new Date(d);
  const day = x.getDay();
  const diff = (day === 0 ? -6 : 1) - day;
  x.setDate(x.getDate() + diff);
  x.setHours(0, 0, 0, 0);
  return x;
}

function startOfMonth(d: Date) {
  const x = new Date(d);
  x.setDate(1);
  x.setHours(0, 0, 0, 0);
  return x;
}

// Meta SDR = agendamentos pela DATA DA REUNIÃO (data_agendamento, igual à agenda);
// meta Closer = vendas por ganho_em. Janela COM limite superior: data_agendamento
// pode ser futura, então sem o teto reuniões de semanas/meses à frente inflavam.
function countWeekMonth(leads: Lead[], owner: Owner) {
  const weekStart = startOfIsoWeek(new Date());
  const weekEnd = new Date(weekStart); weekEnd.setDate(weekStart.getDate() + 7);
  const monthStart = startOfMonth(new Date());
  const monthEnd = new Date(monthStart); monthEnd.setMonth(monthStart.getMonth() + 1);
  let w = 0, m = 0;
  for (const l of leads) {
    const tsField = owner === "SDR" ? l.data_agendamento : l.ganho_em;
    if (!tsField) continue;
    const ref = new Date(tsField);
    if (ref >= weekStart && ref < weekEnd) w++;
    if (ref >= monthStart && ref < monthEnd) m++;
  }
  return { week: w, month: m };
}

function pipelineValue(leads: Lead[]) {
  let total = 0;
  for (const l of leads) {
    if (!PIPELINE_STATUSES.includes(l.status)) continue; // só Qualificado→Carteira
    if (l.valor) total += Number(l.valor);
  }
  return total;
}

export default function DashboardPage() {
  const { leads } = useLeadsContext();
  const { goals } = useGoalsContext();
  const { period } = usePeriodContext();
  const { days: metaDays } = useMetaSpendContext();

  const range = useMemo(() => resolveRange(period), [period]);

  const sdr = useMemo(() => countWeekMonth(leads, "SDR"), [leads]);
  const closer = useMemo(() => countWeekMonth(leads, "Closer"), [leads]);
  const pipeline = useMemo(() => pipelineValue(leads), [leads]);
  // Faturamento no período selecionado (negócios ganhos dentro do intervalo).
  const faturamento = useMemo(() => faturamentoInRange(leads, range), [leads, range]);

  // Custo de aquisição no período selecionado (gasto Meta ÷ resultados).
  const aquisicao = useMemo(() => {
    const spend = metaSpendInWindow(metaDays, range.start, range.end);
    const adLeads = metaLeadsInWindow(metaDays, range.start, range.end); // conversas iniciadas (Meta)
    const realLeads = realAdLeadsInRange(leads, range);                  // leads reais no CRM
    const ganhos = ganhosInRange(leads, range);
    return {
      spend, adLeads, realLeads,
      convRate: adLeads > 0 ? (realLeads / adLeads) * 100 : null,
      cplConversa: custoPorLead(spend, adLeads),
      cplReal: custoPorLead(spend, realLeads),
      cacVal: cac(spend, ganhos),
    };
  }, [metaDays, leads, range]);

  const sdrWeekly = goals.SDR?.weekly_goal ?? 0;
  const sdrMonthly = sdrWeekly * 4;
  const closerWeekly = goals.Closer?.weekly_goal ?? 0;
  const closerMonthly = closerWeekly * 4;

  const fmtBRL = (n: number) =>
    new Intl.NumberFormat("pt-BR", {
      style: "currency",
      currency: "BRL",
      maximumFractionDigits: 0,
    }).format(n);

  return (
    <>
      <TopBar title="Dashboard" />
      <main className="flex-1 overflow-y-auto px-4 py-6 sm:px-6">
        {/* Aviso dos leads que bateram os 20 dias da cadência (admin troca o SDR) */}
        <CadenceExpiryPanel />

        {/* Seletor de período (vale pra faturamento e custo de aquisição) */}
        <section className="mb-6">
          <PeriodPicker />
          <p className="mt-2 text-[11px] text-zinc-500">
            Faturamento e ads: <span className="text-zinc-300">{periodLabel(period)}</span>
          </p>
        </section>

        {/* Metas SDR + Closer */}
        <section className="mb-6 grid grid-cols-1 gap-3 lg:grid-cols-2">
          <OwnerCard
            owner="SDR"
            metricLabel="Agendamentos"
            weekly={{ current: sdr.week, target: sdrWeekly }}
            monthly={{ current: sdr.month, target: sdrMonthly }}
            accent="#38bdf8"
          />
          <OwnerCard
            owner="Closer"
            metricLabel="Fechamentos"
            weekly={{ current: closer.week, target: closerWeekly }}
            monthly={{ current: closer.month, target: closerMonthly }}
            accent="#e879f9"
          />
        </section>

        {/* Pipeline + Faturamento */}
        <section className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <BigStat
            label="Pipeline ativo"
            value={fmtBRL(pipeline)}
            hint="valor total de leads em andamento"
            accent="#f5c518"
          />
          <BigStat
            label="Faturamento no período"
            value={fmtBRL(faturamento)}
            hint="negócios ganhos no período selecionado"
            accent="#34d399"
          />
        </section>

        {/* Alcance real: conversas iniciadas (Meta) × leads reais (CRM) */}
        <section className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <BigStat label="Investido em ads" value={fmtBRL(aquisicao.spend)} hint="gasto na Meta no período" accent="#f5c518" />
          <BigStat
            label="Conversas iniciadas (Meta)"
            value={aquisicao.adLeads.toString()}
            hint="o que o anúncio reportou"
            accent="#38bdf8"
          />
          <BigStat
            label="Leads reais (CRM)"
            value={aquisicao.realLeads.toString()}
            hint={aquisicao.convRate != null ? `${aquisicao.convRate.toFixed(0)}% mandaram mensagem` : "quem mandou mensagem"}
            accent="#f5c518"
          />
        </section>

        {/* Custo de aquisição (período) — os dois CPLs + CAC */}
        <section className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <BigStat
            label="CPL por conversa"
            value={aquisicao.cplConversa != null ? fmtBRL(aquisicao.cplConversa) : "—"}
            hint="investido ÷ conversas (Meta)"
            accent="#38bdf8"
          />
          <BigStat
            label="CPL por lead real"
            value={aquisicao.cplReal != null ? fmtBRL(aquisicao.cplReal) : "—"}
            hint="investido ÷ leads reais (CRM)"
            accent="#38bdf8"
          />
          <BigStat
            label="CAC"
            value={aquisicao.cacVal != null ? fmtBRL(aquisicao.cacVal) : "—"}
            hint="investido ÷ clientes ganhos"
            accent="#34d399"
          />
        </section>

        {/* Funil + Próximas reuniões */}
        <section className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          <Funnel leads={leads} />
          <UpcomingMeetings leads={leads} />
        </section>

        {/* Localização dos leads (mapa de calor + pizza + filtro) */}
        <section className="mt-6">
          <GeoReport leads={filterLeadsByRange(leads, range)} />
        </section>
      </main>
    </>
  );
}

function OwnerCard({
  owner,
  metricLabel,
  weekly,
  monthly,
  accent,
}: {
  owner: Owner;
  metricLabel: string;
  weekly: { current: number; target: number };
  monthly: { current: number; target: number };
  accent: string;
}) {
  return (
    <div className="rounded-2xl border border-zinc-900 bg-zinc-950/60 p-5">
      <div className="mb-5 flex items-center gap-2">
        <span
          className="h-2.5 w-2.5 rounded-full"
          style={{ backgroundColor: accent }}
        />
        <h2 className="text-base font-bold text-zinc-100">{owner}</h2>
        <span className="text-xs text-zinc-500">· {metricLabel}</span>
      </div>

      <div className="flex items-center justify-around gap-4">
        <MetaRing
          label="Semana"
          current={weekly.current}
          target={weekly.target}
          accent={accent}
        />
        <MetaRing
          label="Mês"
          current={monthly.current}
          target={monthly.target}
          accent={accent}
        />
      </div>
    </div>
  );
}

function BigStat({
  label,
  value,
  hint,
  accent,
}: {
  label: string;
  value: string;
  hint?: string;
  accent: string;
}) {
  return (
    <div className="rounded-2xl border border-zinc-900 bg-zinc-950/60 p-5">
      <div className="flex items-center gap-2">
        <span
          className="h-2 w-2 rounded-full"
          style={{ backgroundColor: accent }}
        />
        <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
          {label}
        </span>
      </div>
      <div
        className="mt-3 text-3xl font-bold sm:text-4xl"
        style={{ color: accent }}
      >
        {value}
      </div>
      {hint && <div className="mt-1 text-[11px] text-zinc-500">{hint}</div>}
    </div>
  );
}
