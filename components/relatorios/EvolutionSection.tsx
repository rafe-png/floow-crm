"use client";

import { useMemo, useState } from "react";
import type { Lead, MetaAdSpendDay } from "@/lib/types";
import {
  buildMonthlyEvolution, buildWeeklyEvolution, sumEvoRows, buildProjectResult,
  type EvoRow,
} from "@/lib/evolution";

const brl0 = (n: number) => `R$ ${Math.round(n).toLocaleString("pt-BR")}`;
const int = (n: number) => n.toLocaleString("pt-BR");
const pct = (n: number | null) => (n == null ? "—" : `${n.toFixed(1)}%`);
const roasFmt = (n: number | null) => (n == null ? "—" : `${n.toFixed(1)}x`);

export function EvolutionSection({ leads, metaDays }: { leads: Lead[]; metaDays: MetaAdSpendDay[] }) {
  const [nowMs] = useState(() => Date.now());

  // Anos disponíveis (dos ganhos + gasto Meta). Default: ano mais recente.
  const anos = useMemo(() => {
    const set = new Set<number>();
    for (const l of leads) if (l.ganho_em) set.add(new Date(l.ganho_em).getFullYear());
    for (const d of metaDays) if (d.day) set.add(Number(d.day.slice(0, 4)));
    set.add(new Date(nowMs).getFullYear());
    return [...set].filter((y) => y > 2000).sort((a, b) => b - a);
  }, [leads, metaDays, nowMs]);
  const [ano, setAno] = useState<number>(() => new Date(nowMs).getFullYear());

  const monthly = useMemo(() => buildMonthlyEvolution(leads, metaDays, ano), [leads, metaDays, ano]);
  const monthlyShown = useMemo(() => monthly.filter((r) => r.temDados), [monthly]);
  const monthlyTotal = useMemo(() => sumEvoRows(monthly, "TOTAL ANUAL"), [monthly]);
  const weekly = useMemo(() => buildWeeklyEvolution(leads, metaDays, nowMs).filter((r) => r.ano === ano), [leads, metaDays, nowMs, ano]);
  const weeklyTotal = useMemo(() => sumEvoRows(weekly, "TOTAL"), [weekly]);
  const result = useMemo(() => buildProjectResult(monthlyTotal), [monthlyTotal]);

  return (
    <section className="space-y-5">
      {/* Cabeçalho + seletor de ano */}
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-zinc-100">📈 Evolução & Resultado</h2>
          <p className="text-xs text-zinc-500">Baseado no funil do CRM + gasto da Meta · ano {ano}</p>
        </div>
        {anos.length > 1 && (
          <select value={ano} onChange={(e) => setAno(Number(e.target.value))}
            className="rounded-md border border-zinc-800 bg-[#0f1218] px-3 py-1.5 text-sm text-zinc-200 outline-none focus:border-[#f5c518]">
            {anos.map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
        )}
      </div>

      {/* RESULTADO GERAL — dashboard */}
      <div className="rounded-2xl border border-zinc-800 bg-gradient-to-b from-zinc-900/60 to-zinc-950 p-4">
        <div className="mb-3 text-center">
          <div className="text-[11px] font-bold uppercase tracking-[0.2em] text-[#f5c518]">Resultado geral do projeto</div>
          <div className="text-[10px] text-zinc-500">ano {ano} · preenchido automaticamente</div>
        </div>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
          <BigKpi label="Leads / oportunidades" value={int(result.leads)} sub="conversas de anúncio" tone="sky" />
          <BigKpi label="Reuniões agendadas" value={int(result.agendadas)} sub={pct(result.taxaAgend) + " dos leads"} tone="sky" />
          <BigKpi label="Reuniões realizadas" value={int(result.realizadas)} sub={pct(result.taxaComparec) + " comparec."} tone="violet" />
          <BigKpi label="Vendas (clientes)" value={int(result.vendas)} sub={pct(result.taxaFech) + " das reuniões"} tone="emerald" />
          <BigKpi label="Conversão geral" value={pct(result.taxaConvGeral)} sub="vendas ÷ leads" tone="violet" />
          <BigKpi label="Faturamento" value={brl0(result.faturamento)} sub="valor dos contratos" tone="amber" />
          <BigKpi label="Ticket médio" value={result.ticket != null ? brl0(result.ticket) : "—"} sub="por contrato" tone="emerald" />
          <BigKpi label="Investido em ads" value={brl0(result.investido)} sub="gasto na Meta" tone="amber" />
          <BigKpi label="CPL" value={result.cpl != null ? brl0(result.cpl) : "—"} sub="gasto ÷ leads" tone="amber" />
          <BigKpi label="CAC" value={result.cac != null ? brl0(result.cac) : "—"} sub="gasto ÷ clientes" tone="amber" />
          <BigKpi label="ROAS" value={roasFmt(result.roas)} sub="faturamento ÷ gasto" tone="amber" />
          <BigKpi label="Lucro (fat − ads)" value={brl0(result.lucro)} sub="retorno após anúncios" tone={result.lucro >= 0 ? "emerald" : "rose"} />
        </div>

        {/* Semáforo */}
        <div className="mt-3 border-t border-zinc-800 pt-3">
          <div className="mb-2 text-center text-[10px] font-semibold uppercase tracking-wide text-zinc-500">Semáforo de performance</div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
            {result.semaforo.map((s) => (
              <div key={s.label} className="flex items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-950/60 px-2.5 py-2">
                <span className="text-base leading-none">{s.status === "good" ? "🟢" : s.status === "warn" ? "🟡" : "🔴"}</span>
                <div className="min-w-0">
                  <div className="truncate text-[11px] font-semibold text-zinc-200">{s.label}</div>
                  <div className="truncate text-[10px] text-zinc-500">{s.detalhe}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* EVOLUÇÃO MENSAL */}
      <EvoTable title="Evolução mensal — resultado por mês" first="Mês" rows={monthlyShown} total={monthlyTotal} />

      {/* EVOLUÇÃO SEMANAL */}
      <EvoTable title="Evolução semanal — conversão e resultados" first="Semana" rows={weekly.filter((r) => r.temDados)} total={weeklyTotal} week />
    </section>
  );
}

const TONE: Record<string, string> = {
  emerald: "text-emerald-300", sky: "text-sky-300", amber: "text-amber-300", violet: "text-violet-300", rose: "text-rose-300",
};
function BigKpi({ label, value, sub, tone }: { label: string; value: string; sub: string; tone: string }) {
  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 px-3 py-2.5 text-center">
      <div className="text-[10px] font-medium uppercase tracking-wide text-zinc-500">{label}</div>
      <div className={`mt-0.5 text-lg font-bold ${TONE[tone] ?? "text-zinc-100"}`}>{value}</div>
      <div className="text-[9px] text-zinc-600">{sub}</div>
    </div>
  );
}

// Grupos de colunas (cores como na planilha: performance / resultado / saídas).
const COLS: { key: string; label: string; group: "perf" | "res" | "out"; fmt: (r: EvoRow) => string }[] = [
  { key: "leads", label: "Leads", group: "perf", fmt: (r) => int(r.leads) },
  { key: "agendadas", label: "Agendadas", group: "perf", fmt: (r) => int(r.agendadas) },
  { key: "realizadas", label: "Realizadas", group: "perf", fmt: (r) => int(r.realizadas) },
  { key: "vendas", label: "Vendas", group: "perf", fmt: (r) => int(r.vendas) },
  { key: "taxaComparec", label: "Comparec.", group: "perf", fmt: (r) => pct(r.taxaComparec) },
  { key: "taxaFech", label: "Fech.", group: "perf", fmt: (r) => pct(r.taxaFech) },
  { key: "taxaConvGeral", label: "Conv. geral", group: "perf", fmt: (r) => pct(r.taxaConvGeral) },
  { key: "faturamento", label: "Faturamento", group: "res", fmt: (r) => brl0(r.faturamento) },
  { key: "ticket", label: "Ticket", group: "res", fmt: (r) => (r.ticket != null ? brl0(r.ticket) : "—") },
  { key: "lucro", label: "Lucro", group: "res", fmt: (r) => brl0(r.lucro) },
  { key: "roas", label: "ROAS", group: "res", fmt: (r) => roasFmt(r.roas) },
  { key: "gastoAds", label: "Gasto ads", group: "out", fmt: (r) => brl0(r.gastoAds) },
  { key: "cpl", label: "CPL", group: "out", fmt: (r) => (r.cpl != null ? brl0(r.cpl) : "—") },
  { key: "cac", label: "CAC", group: "out", fmt: (r) => (r.cac != null ? brl0(r.cac) : "—") },
];
const GROUP_BG: Record<string, string> = { perf: "bg-sky-500/5", res: "bg-emerald-500/5", out: "bg-amber-500/5" };
const GROUP_TH: Record<string, string> = { perf: "text-sky-300/80", res: "text-emerald-300/80", out: "text-amber-300/80" };

function EvoTable({ title, first, rows, total, week }: { title: string; first: string; rows: EvoRow[]; total: EvoRow; week?: boolean }) {
  return (
    <div className="rounded-2xl border border-zinc-800 bg-zinc-950/40">
      <div className="border-b border-zinc-800 px-4 py-2.5 text-sm font-semibold text-zinc-200">{title}</div>
      {rows.length === 0 ? (
        <p className="px-4 py-6 text-center text-xs text-zinc-500">Sem dados no período.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] border-collapse text-xs">
            <thead>
              <tr className="text-[10px] uppercase tracking-wide text-zinc-500">
                <th className="sticky left-0 z-10 bg-zinc-950 px-3 py-2 text-left">{first}</th>
                {COLS.map((c) => (
                  <th key={c.label} className={`px-2.5 py-2 text-right ${GROUP_BG[c.group]} ${GROUP_TH[c.group]}`}>{c.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.key} className={`border-t border-zinc-900 ${i % 2 ? "bg-zinc-900/20" : ""}`}>
                  <th className={`sticky left-0 z-10 ${i % 2 ? "bg-[#14161b]" : "bg-zinc-950"} px-3 py-1.5 text-left font-medium text-zinc-200`}>
                    {week ? r.label : (<span>{r.label} <span className="text-zinc-600">{r.ano}</span></span>)}
                  </th>
                  {COLS.map((c) => (
                    <td key={c.label} className={`px-2.5 py-1.5 text-right tabular-nums ${GROUP_BG[c.group]} ${cellTone(c, r)}`}>{c.fmt(r)}</td>
                  ))}
                </tr>
              ))}
              <tr className="border-t-2 border-[#f5c518]/40 bg-[#f5c518]/[0.06] font-bold text-[#f5c518]">
                <th className="sticky left-0 z-10 bg-[#201d0a] px-3 py-2 text-left">{total.label}</th>
                {COLS.map((c) => (
                  <td key={c.label} className="px-2.5 py-2 text-right tabular-nums">{c.fmt(total)}</td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// Realce leve: lucro negativo em vermelho, ROAS alto em verde.
function cellTone(c: { key: string }, r: EvoRow): string {
  if (c.key === "lucro") return r.lucro < 0 ? "text-rose-300" : "text-emerald-300/90";
  if (c.key === "roas") return r.roas != null && r.roas >= 3 ? "text-emerald-300/90" : "text-zinc-300";
  if (c.key === "faturamento") return "text-zinc-100";
  return "text-zinc-300";
}
