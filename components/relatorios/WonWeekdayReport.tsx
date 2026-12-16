"use client";

import { useMemo } from "react";
import { CalendarDays, Trophy, TrendingUp, CalendarRange } from "lucide-react";
import { buildWonByWeekday, type ResolvedRange, type WonWeekdayRow } from "@/lib/reports";
import type { Lead } from "@/lib/types";

const fmtBRL = (n: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }).format(n || 0);

function Kpi({ label, value, hint, accent = "#f5c518" }: { label: string; value: string; hint?: string; accent?: string }) {
  return (
    <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-3.5">
      <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">{label}</div>
      <div className="mt-1 text-xl font-bold tabular-nums leading-tight" style={{ color: accent }}>{value}</div>
      {hint && <div className="mt-0.5 text-[10px] text-zinc-600">{hint}</div>}
    </div>
  );
}

// Uma linha por dia da semana: nº de vendas (barra) + faturamento + ticket + %.
function DayRow({ r, maxGanhos, isTop }: { r: WonWeekdayRow; maxGanhos: number; isTop: boolean }) {
  const widthPct = maxGanhos > 0 ? (r.ganhos / maxGanhos) * 100 : 0;
  const barMin = r.ganhos > 0 ? Math.max(widthPct, 6) : 0;
  return (
    <div className="flex items-center gap-3">
      {/* dia */}
      <div className="flex w-24 shrink-0 items-center gap-2 sm:w-28">
        {isTop && r.ganhos > 0 && <Trophy size={12} className="shrink-0 text-[#f5c518]" />}
        <span className={`truncate text-xs ${isTop && r.ganhos > 0 ? "font-semibold text-zinc-100" : "text-zinc-300"}`}>{r.fullLabel}</span>
      </div>
      {/* barra de nº de vendas */}
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        <div className="h-6 flex-1 overflow-hidden rounded-md bg-zinc-900">
          {r.ganhos > 0 && (
            <div
              className={`flex h-full items-center justify-end rounded-md pr-2 ${
                isTop ? "bg-gradient-to-r from-emerald-600/50 to-emerald-400" : "bg-gradient-to-r from-emerald-700/40 to-emerald-500/70"
              }`}
              style={{ width: `${barMin}%` }}
            >
              <span className="text-[11px] font-bold tabular-nums text-emerald-50">{r.ganhos}</span>
            </div>
          )}
        </div>
        {/* números à direita */}
        <div className="w-[150px] shrink-0 text-right">
          <div className="text-xs font-semibold tabular-nums text-emerald-300">{r.faturamento > 0 ? fmtBRL(r.faturamento) : "—"}</div>
          <div className="text-[10px] tabular-nums text-zinc-500">
            {r.ganhos > 0 ? `${r.pct.toFixed(0)}% das vendas · ticket ${fmtBRL(r.ticket)}` : "sem vendas"}
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Visão detalhada de negócios GANHOS por dia da semana (por data do ganho, no período):
 * destaques, barras por dia (vendas + faturamento + ticket) e dia de chegada de quem fecha.
 */
export function WonWeekdayReport({ leads, range }: { leads: Lead[]; range: ResolvedRange }) {
  const w = useMemo(() => buildWonByWeekday(leads, range), [leads, range]);

  const header = (
    <div className="flex items-center gap-2 pt-1">
      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-300"><CalendarDays size={16} /></span>
      <div>
        <h3 className="text-base font-bold leading-tight text-zinc-100">Negócios ganhos por dia da semana</h3>
        <p className="text-[11px] text-zinc-500">Em que dia saem as vendas (pela data do fechamento), quanto faturam e o ticket médio.</p>
      </div>
    </div>
  );

  if (w.totalGanhos === 0) {
    return (
      <div className="space-y-4">
        {header}
        <div className="rounded-xl border border-zinc-900 bg-zinc-950/60 p-8 text-center text-xs text-zinc-500">
          Nenhum negócio ganho no período — a visão por dia da semana aparece quando houver fechamentos.
        </div>
      </div>
    );
  }

  const pctWeekday = w.totalGanhos > 0 ? (w.weekdayGanhos / w.totalGanhos) * 100 : 0;
  const topArrival = [...w.rows].filter((r) => r.chegaram > 0).sort((a, b) => b.chegaram - a.chegaram)[0] ?? null;

  return (
    <div className="space-y-4">
      {header}

      {/* 4 destaques */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi
          label="Dia que mais vende"
          value={w.bestDay ? w.bestDay.fullLabel.replace("-feira", "") : "—"}
          hint={w.bestDay ? `${w.bestDay.ganhos} venda${w.bestDay.ganhos === 1 ? "" : "s"} · ${w.bestDay.pct.toFixed(0)}% do total` : undefined}
          accent="#34d399"
        />
        <Kpi
          label="Maior faturamento"
          value={w.bestRevenueDay ? w.bestRevenueDay.fullLabel.replace("-feira", "") : "—"}
          hint={w.bestRevenueDay ? fmtBRL(w.bestRevenueDay.faturamento) : undefined}
          accent="#34d399"
        />
        <Kpi
          label="Melhor ticket médio"
          value={w.bestTicketDay ? w.bestTicketDay.fullLabel.replace("-feira", "") : "—"}
          hint={w.bestTicketDay ? fmtBRL(w.bestTicketDay.ticket) : undefined}
          accent="#f5c518"
        />
        <Kpi
          label="Dias úteis × fim de semana"
          value={`${pctWeekday.toFixed(0)}% / ${(100 - pctWeekday).toFixed(0)}%`}
          hint={`${w.weekdayGanhos} em dia útil · ${w.weekendGanhos} no fim de semana`}
          accent="#38bdf8"
        />
      </div>

      {/* Barras por dia */}
      <section className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-4">
        <div className="mb-3 flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-300"><Trophy size={15} /></span>
          <div>
            <h3 className="text-sm font-semibold text-zinc-200">Vendas por dia da semana</h3>
            <p className="text-[11px] text-zinc-500">barra = nº de vendas · à direita, faturamento, participação e ticket médio</p>
          </div>
          <span className="ml-auto text-right text-[11px] text-zinc-500">
            <span className="font-semibold text-emerald-300">{w.totalGanhos}</span> vendas · {fmtBRL(w.totalFaturamento)}
          </span>
        </div>
        <div className="space-y-2.5">
          {w.rows.map((r) => (
            <DayRow key={r.dow} r={r} maxGanhos={w.maxGanhos} isTop={w.bestDay?.dow === r.dow} />
          ))}
        </div>
      </section>

      {/* Quando chega quem fecha (dia de entrada dos leads que viraram venda) */}
      <section className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-4">
        <div className="mb-3 flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-sky-500/10 text-sky-300"><CalendarRange size={15} /></span>
          <div>
            <h3 className="text-sm font-semibold text-zinc-200">Quando chega quem fecha</h3>
            <p className="text-[11px] text-zinc-500">dia da semana em que entraram (chegada) os leads que viraram venda</p>
          </div>
          {topArrival && (
            <span className="ml-auto flex items-center gap-1 text-[11px] text-zinc-500">
              <TrendingUp size={12} className="text-sky-300" />
              pico: <span className="font-semibold text-sky-300">{topArrival.fullLabel.replace("-feira", "")}</span>
            </span>
          )}
        </div>
        <div className="flex items-end justify-between gap-1.5" style={{ height: 110 }}>
          {w.rows.map((r) => {
            const maxCheg = Math.max(1, ...w.rows.map((x) => x.chegaram));
            const isTop = topArrival?.dow === r.dow && r.chegaram > 0;
            return (
              <div key={r.dow} className="flex flex-1 flex-col items-center justify-end gap-1" title={`${r.fullLabel}: ${r.chegaram} lead(s) que fecharam chegaram nesse dia`}>
                <span className="text-[10px] font-semibold tabular-nums text-zinc-300">{r.chegaram || ""}</span>
                <div className="flex w-full items-end justify-center" style={{ height: 72 }}>
                  <div
                    className={`w-full max-w-[30px] rounded-t ${isTop ? "bg-sky-400" : "bg-sky-500/55"}`}
                    style={{ height: `${(r.chegaram / maxCheg) * 100}%` }}
                  />
                </div>
                <span className="text-[10px] tabular-nums text-zinc-600">{r.label}</span>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
