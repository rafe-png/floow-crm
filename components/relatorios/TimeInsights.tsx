"use client";

import { useMemo } from "react";
import { Clock, Flame, Phone } from "lucide-react";
import { buildTimeInsights, DOW_LABELS, type ResolvedRange, type HourDatum } from "@/lib/reports";
import type { Lead } from "@/lib/types";

const hh = (h: number) => `${String(h).padStart(2, "0")}h`;
// Faixa do dia que importa (leads B2B raramente chegam de madrugada). Fora disso some.
const HOURS = Array.from({ length: 18 }, (_, i) => i + 6); // 6h → 23h

// Mapa de calor DIA × HORA — o destaque. Estilo punch-card (GitHub/Amplitude):
// linha = dia da semana, coluna = hora, cor = volume. Total por dia à direita.
function Heatmap({ heat, max }: { heat: number[][]; max: number }) {
  const dayTotals = heat.map((row) => row.reduce((a, b) => a + b, 0));
  const peak = { w: 0, h: 0, v: 0 };
  heat.forEach((row, w) => row.forEach((v, h) => { if (v > peak.v) { peak.w = w; peak.h = h; peak.v = v; } }));
  const cellColor = (v: number) => {
    if (v === 0) return "rgba(255,255,255,0.035)";
    const t = 0.18 + 0.82 * (v / max);
    return `rgba(245,197,24,${t.toFixed(2)})`;
  };
  return (
    <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-4">
      <div className="mb-3 flex items-center gap-2">
        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#f5c518]/10 text-[#f5c518]"><Flame size={15} /></span>
        <div>
          <h3 className="text-sm font-semibold text-zinc-200">Quando os leads chegam</h3>
          <p className="text-[11px] text-zinc-500">dia × hora · célula mais forte = mais leads</p>
        </div>
      </div>
      <div className="overflow-x-auto">
        <div className="min-w-[600px]">
          {/* eixo de horas */}
          <div className="flex items-center gap-[3px] pl-9 pr-14">
            {HOURS.map((h) => (
              <div key={h} className="flex-1 text-center text-[8px] tabular-nums text-zinc-600">{h % 3 === 0 ? h : ""}</div>
            ))}
          </div>
          {heat.map((row, w) => (
            <div key={w} className="mt-[3px] flex items-center gap-[3px]">
              <div className="w-9 shrink-0 text-[10px] font-medium text-zinc-400">{DOW_LABELS[w]}</div>
              {HOURS.map((h) => {
                const v = row[h];
                const isPeak = w === peak.w && h === peak.h && v > 0;
                return (
                  <div key={h} className="flex-1" title={`${DOW_LABELS[w]} ${hh(h)}: ${v} lead(s)`}>
                    <div style={{ height: 18, background: cellColor(v), borderRadius: 3, boxShadow: isPeak ? "0 0 0 1.5px #f5c518" : undefined }} />
                  </div>
                );
              })}
              <div className="w-14 shrink-0 pl-2 text-right text-[10px] font-semibold tabular-nums text-zinc-300">{dayTotals[w] || ""}</div>
            </div>
          ))}
          {/* legenda */}
          <div className="mt-3 flex items-center justify-end gap-1.5 pr-14 text-[9px] text-zinc-600">
            <span>menos</span>
            {[0.05, 0.3, 0.55, 0.8, 1].map((t, i) => (
              <div key={i} style={{ width: 12, height: 12, borderRadius: 2, background: t === 0.05 ? "rgba(255,255,255,0.035)" : `rgba(245,197,24,${(0.18 + 0.82 * t).toFixed(2)})` }} />
            ))}
            <span>mais</span>
          </div>
        </div>
      </div>
    </div>
  );
}

// Recomendação acionável: melhores janelas de chegada por conversão.
function BestWindows({ rows }: { rows: HourDatum[] }) {
  const top = rows.filter((r) => r.leads >= 5).sort((a, b) => b.rate - a.rate).slice(0, 5);
  return (
    <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-4">
      <div className="mb-3 flex items-center gap-2">
        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-300"><Phone size={15} /></span>
        <div>
          <h3 className="text-sm font-semibold text-zinc-200">Melhores horários (conversão)</h3>
          <p className="text-[11px] text-zinc-500">quem chega nessas horas vira cliente mais — mín. 5 leads</p>
        </div>
      </div>
      {top.length === 0 ? (
        <p className="py-6 text-center text-xs text-zinc-500">Volume insuficiente no período pra recomendar horário.</p>
      ) : (
        <div className="space-y-2">
          {top.map((r) => (
            <div key={r.hour} className="flex items-center gap-3">
              <div className="w-12 shrink-0 text-xs font-semibold tabular-nums text-zinc-200">{hh(r.hour)}</div>
              <div className="h-5 flex-1 overflow-hidden rounded-md bg-zinc-900">
                <div className="flex h-full items-center justify-end rounded-md bg-gradient-to-r from-emerald-600/40 to-emerald-400 pr-2" style={{ width: `${Math.min(100, Math.max(r.rate, 8))}%` }}>
                  <span className="text-[10px] font-bold text-emerald-50">{r.rate.toFixed(0)}%</span>
                </div>
              </div>
              <div className="w-20 shrink-0 text-right text-[10px] tabular-nums text-zinc-500">{r.won}/{r.leads} vendas</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Kpi({ label, value, hint, accent = "#f5c518" }: { label: string; value: string; hint?: string; accent?: string }) {
  return (
    <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-3.5">
      <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">{label}</div>
      <div className="mt-1 text-xl font-bold tabular-nums" style={{ color: accent }}>{value}</div>
      {hint && <div className="mt-0.5 text-[10px] text-zinc-600">{hint}</div>}
    </div>
  );
}

export function TimeInsights({ leads, range }: { leads: Lead[]; range: ResolvedRange }) {
  const t = useMemo(() => buildTimeInsights(leads, range), [leads, range]);

  if (t.totalLeads === 0) {
    return <p className="rounded-xl border border-zinc-900 bg-zinc-950/60 p-6 text-center text-xs text-zinc-500">Sem leads no período pra analisar horários.</p>;
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Clock size={15} className="text-zinc-500" />
        <h2 className="text-sm font-bold text-zinc-200">Horários & dias</h2>
        <span className="text-[11px] text-zinc-500">quando chega e quando converte</span>
      </div>

      {/* 4 destaques acionáveis */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Pico de chegada" value={hh(t.peakArrivalHour)} hint="hora com mais leads" accent="#f5c518" />
        <Kpi label="Dia + movimentado" value={DOW_LABELS[t.peakArrivalDow]} hint="mais leads chegam" accent="#f5c518" />
        <Kpi label="Melhor hora p/ converter" value={t.bestConvHour ? hh(t.bestConvHour.hour) : "—"} hint={t.bestConvHour ? `${t.bestConvHour.rate.toFixed(0)}% viram cliente` : "mín. 5 leads"} accent="#34d399" />
        <Kpi label="Melhor dia p/ converter" value={t.bestConvDow ? t.bestConvDow.label : "—"} hint={t.bestConvDow ? `${t.bestConvDow.rate.toFixed(0)}% viram cliente` : "mín. 5 leads"} accent="#34d399" />
      </div>

      {/* Heatmap (destaque) */}
      <Heatmap heat={t.heat} max={t.heatMax} />

      {/* Recomendação de horário */}
      <BestWindows rows={t.convByHour} />
    </div>
  );
}
