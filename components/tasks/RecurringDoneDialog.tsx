"use client";

import { useState } from "react";
import { DateTimePicker, joinIso } from "@/components/ui/DateTimePicker";
import type { Task } from "@/lib/types";

export type RecurChoice =
  | { mode: "amanha" }              // recria amanhã no mesmo horário
  | { mode: "hoje"; dueIso: string } // recria hoje no horário escolhido
  | { mode: "encerrar" };           // não recria

function pad2(n: number) { return String(n).padStart(2, "0"); }
function fmtDate(d: Date) { return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; }
function fmtTime(d: Date) { return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`; }

/** Ao concluir uma tarefa RECORRENTE: recria amanhã, recria hoje noutro horário, ou encerra. */
export function RecurringDoneDialog({
  task, onChoose, onCancel,
}: {
  task: Task;
  onChoose: (choice: RecurChoice) => void;
  onCancel: () => void;
}) {
  // Sub-tela de escolher data/horário ("recria hoje" ou "recria em outro dia").
  const [pick, setPick] = useState<null | "hoje" | "outro">(null);
  const plus3 = new Date(Date.now() + 3 * 60 * 60 * 1000); // 3h à frente de agora
  const [dateStr, setDateStr] = useState(fmtDate(plus3));
  const [timeStr, setTimeStr] = useState(fmtTime(plus3));

  function openPick(mode: "hoje" | "outro") {
    // "hoje" = 3h à frente · "outro" = amanhã no mesmo horário (ajustável no picker).
    const base = new Date(Date.now() + (mode === "hoje" ? 3 : 24) * 60 * 60 * 1000);
    setDateStr(fmtDate(base));
    setTimeStr(fmtTime(base));
    setPick(mode);
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" onClick={onCancel}>
      <div className="w-full max-w-sm rounded-xl border border-zinc-800 bg-zinc-950 p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <h2 className="text-base font-semibold text-zinc-100">🔁 Tarefa recorrente</h2>
        <p className="mt-1 truncate text-xs text-zinc-500">{task.titulo}</p>

        {!pick ? (
          <>
            <p className="mt-3 text-sm text-zinc-300">Como quer concluir?</p>
            <div className="mt-4 space-y-2">
              <button
                onClick={() => onChoose({ mode: "amanha" })}
                className="w-full rounded-md bg-[#f5c518] px-4 py-2.5 text-left text-sm font-semibold text-zinc-950 hover:bg-[#ffd633]"
              >
                ✓ Feito — recria amanhã no mesmo horário
              </button>
              <button
                onClick={() => openPick("hoje")}
                className="w-full rounded-md border border-[#f5c518]/40 bg-[#f5c518]/10 px-4 py-2.5 text-left text-sm font-semibold text-[#f5c518] hover:bg-[#f5c518]/20"
              >
                ✓ Feito — recria hoje em outro horário
              </button>
              <button
                onClick={() => openPick("outro")}
                className="w-full rounded-md border border-[#f5c518]/40 bg-[#f5c518]/10 px-4 py-2.5 text-left text-sm font-semibold text-[#f5c518] hover:bg-[#f5c518]/20"
              >
                ✓ Feito — recriar em outro dia e horário
              </button>
              <button
                onClick={() => onChoose({ mode: "encerrar" })}
                className="w-full rounded-md border border-zinc-700 bg-zinc-900 px-4 py-2.5 text-left text-sm text-zinc-200 hover:border-zinc-600"
              >
                ✓ Feito e encerrar <span className="text-zinc-500">(não recria)</span>
              </button>
              <button onClick={onCancel} className="w-full px-4 py-1.5 text-xs text-zinc-500 hover:text-zinc-300">Cancelar</button>
            </div>
          </>
        ) : (
          <>
            <p className="mt-3 text-sm text-zinc-300">{pick === "hoje" ? "Recria hoje às:" : "Escolha o novo dia e horário:"}</p>
            <p className="mb-1 text-[11px] text-zinc-500">{pick === "hoje" ? "Já deixei 3h à frente — ajuste se quiser." : "Mesma tarefa, recriada na data e hora que você escolher."}</p>
            <div className="mt-2">
              <DateTimePicker
                date={dateStr}
                time={timeStr}
                onDateChange={setDateStr}
                onTimeChange={setTimeStr}
                showClear={false}
              />
            </div>
            <div className="mt-4 flex items-center gap-2">
              <button onClick={() => setPick(null)} className="rounded-md border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs text-zinc-300 hover:border-zinc-600">← Voltar</button>
              <button
                onClick={() => { const iso = joinIso(dateStr, timeStr); if (iso) onChoose({ mode: "hoje", dueIso: iso }); }}
                disabled={!dateStr || !timeStr}
                className="flex-1 rounded-md bg-[#f5c518] px-4 py-2 text-sm font-semibold text-zinc-950 hover:bg-[#ffd633] disabled:opacity-40"
              >
                Recriar {pick === "hoje" ? `às ${timeStr || "—"}` : `em ${dateStr ? dateStr.split("-").slice(1).reverse().join("/") : "—"} às ${timeStr || "—"}`}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
