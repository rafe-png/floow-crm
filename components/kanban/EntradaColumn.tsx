"use client";

import { useMemo, useState } from "react";
import { useDroppable } from "@dnd-kit/core";
import { Plus } from "lucide-react";
import { LeadCard } from "./LeadCard";
import {
  ENTRADA_BANDS,
  STATUS_COLORS,
  STATUS_LABELS,
  TEMP_META,
  leadTemperature,
  type Lead,
  type LeadTempKey,
} from "@/lib/types";

// Coluna ESPECIAL da Entrada (status "qualificado"): larga, com 4 sub-colunas por
// faixa de temperatura (data de entrada no CRM): Cold → Warm → Hot → Super hot
// (super hot na "última fila", a pedido do Rafe). Dentro de cada faixa, mais novo no
// topo. Leads +30d (frio) aparecem junto do Cold até a automação diária movê-los pra
// Reaquecimento. O drop na área inteira cai em "qualificado" (um único droppable).

type Props = {
  leads: Lead[];
  onCardClick: (lead: Lead) => void;
  onCreate: (status: "qualificado") => void;
  locked?: boolean;
};

export function EntradaColumn({ leads, onCardClick, onCreate, locked = false }: Props) {
  const { setNodeRef, isOver } = useDroppable({ id: "qualificado", disabled: locked });
  const colors = STATUS_COLORS["qualificado"];
  const [nowMs] = useState(() => Date.now());

  // Agrupa por faixa + ordena cada faixa por data de entrada (mais novo no topo).
  const byBand = useMemo(() => {
    const map: Record<LeadTempKey, Lead[]> = { super_hot: [], hot: [], warm: [], cold: [], frio: [] };
    for (const l of leads) map[leadTemperature(l, nowMs).key].push(l);
    const ts = (l: Lead) => new Date(l.created_at).getTime();
    const star = (l: Lead) => (l.prioridade ? 1 : 0);
    // Estrelado no topo da faixa; depois, mais novo primeiro.
    const colFor = (band: LeadTempKey) =>
      (band === "cold" ? [...map.cold, ...map.frio] : map[band]).sort(
        (a, b) => star(b) - star(a) || ts(b) - ts(a),
      );
    return { get: colFor };
  }, [leads, nowMs]);

  return (
    <div
      className={`flex h-full w-[900px] shrink-0 flex-col rounded-xl border ${
        locked ? "border-zinc-900 bg-black/60" : "border-zinc-800/80 bg-zinc-950/40"
      }`}
    >
      <div className={`flex items-center justify-between gap-2 border-b px-3 py-2.5 border-zinc-800/80 ${colors.bg}`}>
        <div className="flex items-center gap-2">
          <span className={`h-2 w-2 rounded-full ${colors.dot}`} />
          <h3 className={`text-xs font-semibold uppercase tracking-wide ${colors.text}`}>
            {STATUS_LABELS["qualificado"]}
          </h3>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="rounded-md bg-zinc-900 px-1.5 py-0.5 text-[10px] font-medium text-zinc-400">
            {leads.length}
          </span>
          {!locked && (
            <button
              type="button"
              onClick={() => onCreate("qualificado")}
              className={`rounded-md p-1 text-zinc-400 hover:bg-zinc-900 ${colors.text}`}
              title={`Criar lead em "${STATUS_LABELS["qualificado"]}"`}
              aria-label={`Criar lead em ${STATUS_LABELS["qualificado"]}`}
            >
              <Plus size={14} />
            </button>
          )}
        </div>
      </div>

      <div
        ref={setNodeRef}
        className={`flex flex-1 gap-2 overflow-hidden p-2 transition-colors ${isOver && !locked ? "bg-zinc-800/30" : ""}`}
      >
        {ENTRADA_BANDS.map((band) => {
          const meta = TEMP_META[band];
          const bandLeads = byBand.get(band);
          return (
            <div key={band} className="flex min-w-0 flex-1 flex-col rounded-lg border border-zinc-800/60 bg-zinc-950/40">
              <div className="flex items-center justify-between gap-1 border-b border-zinc-800/60 px-2 py-1.5">
                <div className="flex min-w-0 items-center gap-1.5">
                  <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${meta.dot}`} />
                  <span className={`truncate text-[10px] font-bold uppercase tracking-wide ${meta.text}`}>{meta.label}</span>
                </div>
                <span className="shrink-0 rounded bg-zinc-900 px-1 py-0.5 text-[9px] font-medium text-zinc-400 tabular-nums">
                  {bandLeads.length}
                </span>
              </div>
              <div className="no-scrollbar flex flex-1 flex-col gap-2 overflow-y-auto p-1.5">
                {bandLeads.length === 0 ? (
                  <div className="flex flex-1 items-center justify-center py-6 text-center text-[10px] text-zinc-700">—</div>
                ) : (
                  bandLeads.map((lead) => (
                    <LeadCard key={lead.id} lead={lead} onClick={() => onCardClick(lead)} />
                  ))
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
