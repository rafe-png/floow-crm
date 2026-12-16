"use client";

import { useMemo } from "react";
import {
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { CalendarCheck, CalendarX, Percent, TrendingDown } from "lucide-react";
import { buildMeetingsByWeekday, type ResolvedRange } from "@/lib/reports";
import type { Lead } from "@/lib/types";

const axis = { fontSize: 11, fill: "#71717a" };
const tooltipStyle = {
  background: "#0f1218",
  border: "1px solid #27272a",
  borderRadius: 8,
  fontSize: 12,
  color: "#e7e9ee",
};
const pct = (n: number) => `${n.toFixed(0)}%`;
const short = (full: string) => full.replace("-feira", "");

function Kpi({ label, value, hint, accent = "#f5c518" }: { label: string; value: string; hint?: string; accent?: string }) {
  return (
    <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-3.5">
      <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">{label}</div>
      <div className="mt-1 text-xl font-bold tabular-nums leading-tight" style={{ color: accent }}>{value}</div>
      {hint && <div className="mt-0.5 text-[10px] text-zinc-600">{hint}</div>}
    </div>
  );
}

/**
 * Reuniões por dia da semana (Insights):
 *  - Agendadas × Realizadas por dia + taxa de comparecimento.
 *  - No-show por dia + taxa de no-show.
 * Eixo = dia da semana da REUNIÃO. Totais batem com os KPIs (Agendamentos /
 * Reuniões realizadas / No show).
 */
export function MeetingsWeekdayReport({ leads, range }: { leads: Lead[]; range: ResolvedRange }) {
  const m = useMemo(() => buildMeetingsByWeekday(leads, range), [leads, range]);

  const header = (
    <div className="flex items-center gap-2 pt-1">
      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#f5c518]/10 text-[#f5c518]"><CalendarCheck size={16} /></span>
      <div>
        <h3 className="text-base font-bold leading-tight text-zinc-100">Reuniões por dia da semana</h3>
        <p className="text-[11px] text-zinc-500">Agendadas × realizadas e no-shows, pelo dia da semana da reunião — qual dia tem mais presença e qual concentra faltas.</p>
      </div>
    </div>
  );

  if (m.totalAgendadas === 0 && m.totalRealizadas === 0 && m.totalNoShow === 0) {
    return (
      <div className="space-y-4">
        {header}
        <div className="rounded-xl border border-zinc-900 bg-zinc-950/60 p-8 text-center text-xs text-zinc-500">
          Sem reuniões no período — a visão por dia da semana aparece quando houver agendamentos.
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {header}

      {/* Destaques */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi
          label="Comparecimento geral"
          value={pct(m.comparecimentoGeral)}
          hint={`${m.totalRealizadas} realizadas · ${m.totalNoShow} no-show`}
          accent="#34d399"
        />
        <Kpi
          label="Melhor dia (presença)"
          value={m.bestAttendanceDay ? short(m.bestAttendanceDay.fullLabel) : "—"}
          hint={m.bestAttendanceDay ? `${pct(m.bestAttendanceDay.comparecimento)} comparecem` : "mín. 3 reuniões"}
          accent="#34d399"
        />
        <Kpi
          label="Dia + movimentado"
          value={m.busiestDay ? short(m.busiestDay.fullLabel) : "—"}
          hint={m.busiestDay ? `${m.busiestDay.agendadas} agendadas` : undefined}
          accent="#38bdf8"
        />
        <Kpi
          label="Pior dia (no-show)"
          value={m.worstNoShowDay ? short(m.worstNoShowDay.fullLabel) : "—"}
          hint={m.worstNoShowDay ? `${m.worstNoShowDay.noShow} faltas · ${pct(m.worstNoShowDay.noShowRate)}` : "sem faltas"}
          accent="#fb7185"
        />
      </div>

      {/* Agendadas × Realizadas (+ comparecimento) */}
      <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-4">
        <div className="mb-1 flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-300"><Percent size={15} /></span>
          <div>
            <h3 className="text-sm font-semibold text-zinc-200">Agendadas × realizadas por dia</h3>
            <p className="text-[11px] text-zinc-500">barras = volume · linha = % de comparecimento (realizadas ÷ realizadas + no-show)</p>
          </div>
          <span className="ml-auto text-right text-[11px] text-zinc-500">
            <span className="font-semibold text-sky-300">{m.totalAgendadas}</span> agend. · <span className="font-semibold text-emerald-300">{m.totalRealizadas}</span> realiz.
          </span>
        </div>
        <div className="mt-2 h-60 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={m.rows} barGap={2}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1f1f23" vertical={false} />
              <XAxis dataKey="label" tick={axis} axisLine={false} tickLine={false} />
              <YAxis yAxisId="vol" tick={axis} axisLine={false} tickLine={false} allowDecimals={false} width={28} />
              <YAxis yAxisId="pct" orientation="right" domain={[0, 100]} tick={axis} axisLine={false} tickLine={false} width={34} tickFormatter={(v) => `${v}%`} />
              <Tooltip
                contentStyle={tooltipStyle}
                cursor={{ fill: "#ffffff08" }}
                formatter={(value: unknown, name: unknown) => (name === "Comparecimento" ? [`${Number(value).toFixed(0)}%`, String(name)] : [Number(value), String(name)])}
              />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Bar yAxisId="vol" dataKey="agendadas" name="Agendadas" fill="#38bdf8" radius={[3, 3, 0, 0]} />
              <Bar yAxisId="vol" dataKey="realizadas" name="Realizadas" fill="#34d399" radius={[3, 3, 0, 0]} />
              <Line yAxisId="pct" type="monotone" dataKey="comparecimento" name="Comparecimento" stroke="#f5c518" strokeWidth={2} dot={{ r: 3, fill: "#f5c518" }} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* No-show por dia (+ taxa) */}
      <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-4">
        <div className="mb-1 flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-rose-500/10 text-rose-300"><CalendarX size={15} /></span>
          <div>
            <h3 className="text-sm font-semibold text-zinc-200">No-show por dia</h3>
            <p className="text-[11px] text-zinc-500">barras = faltas · linha = % de no-show (no-show ÷ realizadas + no-show)</p>
          </div>
          <span className="ml-auto flex items-center gap-1 text-right text-[11px] text-zinc-500">
            <TrendingDown size={12} className="text-rose-300" />
            <span className="font-semibold text-rose-300">{m.totalNoShow}</span> faltas · {pct(m.noShowRateGeral)}
          </span>
        </div>
        <div className="mt-2 h-56 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={m.rows} barGap={2}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1f1f23" vertical={false} />
              <XAxis dataKey="label" tick={axis} axisLine={false} tickLine={false} />
              <YAxis yAxisId="vol" tick={axis} axisLine={false} tickLine={false} allowDecimals={false} width={28} />
              <YAxis yAxisId="pct" orientation="right" domain={[0, 100]} tick={axis} axisLine={false} tickLine={false} width={34} tickFormatter={(v) => `${v}%`} />
              <Tooltip
                contentStyle={tooltipStyle}
                cursor={{ fill: "#ffffff08" }}
                formatter={(value: unknown, name: unknown) => (name === "Taxa de no-show" ? [`${Number(value).toFixed(0)}%`, String(name)] : [Number(value), String(name)])}
              />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Bar yAxisId="vol" dataKey="noShow" name="No-show" radius={[3, 3, 0, 0]}>
                {m.rows.map((r) => (
                  <Cell key={r.dow} fill={m.worstNoShowDay?.dow === r.dow && r.noShow > 0 ? "#fb7185" : "#f87171aa"} />
                ))}
              </Bar>
              <Line yAxisId="pct" type="monotone" dataKey="noShowRate" name="Taxa de no-show" stroke="#fbbf24" strokeWidth={2} dot={{ r: 3, fill: "#fbbf24" }} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
