"use client";

import { useMemo, useState } from "react";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { TopBar } from "@/components/layout/TopBar";
import { MeetingModal } from "@/components/agenda/MeetingModal";
import { DayView } from "@/components/agenda/DayView";
import { MonthView } from "@/components/agenda/MonthView";
import { WeekView } from "@/components/agenda/WeekView";
import { LostReasonDialog } from "@/components/lead/LostReasonDialog";
import { PropostaModal } from "@/components/proposta/PropostaModal";
import { CreativeCodeDialog } from "@/components/lead/CreativeCodeDialog";
import { NewTaskDialog } from "@/components/tasks/NewTaskDialog";
import { codeToLeadFields } from "@/lib/hooks/useAdCodes";
import { useLeadsContext } from "@/lib/contexts/LeadsContext";
import { useTeamContext } from "@/lib/contexts/TeamContext";
import { STAGE_TASK_TIPO, type Lead, type MotivoPerda, type TaskTipo } from "@/lib/types";

type ViewMode = "dia" | "semana" | "mes";

const VIEW_LABELS: Record<ViewMode, string> = {
  dia: "Dia",
  semana: "Semana",
  mes: "Mês",
};

export default function AgendaPage() {
  const { leads, updateLead, deleteLead } = useLeadsContext();
  const { isAdmin } = useTeamContext();
  const [filterSdr, setFilterSdr] = useState<string | null>(null); // só admin
  const [filterCloser, setFilterCloser] = useState<string | null>(null); // só admin
  const [view, setView] = useState<ViewMode>("semana");
  const [cursor, setCursor] = useState(new Date());
  const [selected, setSelected] = useState<Lead | null>(null);
  const [pendingTask, setPendingTask] = useState<{ lead: Lead; tipo: TaskTipo } | null>(null);
  // Follow-up: popup obrigatório "Enviar proposta" antes da tarefa (igual ao funil).
  const [pendingProposta, setPendingProposta] = useState<Lead | null>(null);
  const [pendingLost, setPendingLost] = useState<{
    id: string;
    name: string;
    extraPatch: Partial<Lead>;
  } | null>(null);
  const [pendingWin, setPendingWin] = useState<{
    id: string;
    name: string;
    extraPatch: Partial<Lead>;
    valor: number | null;
  } | null>(null);

  const selectedLead = selected ? leads.find((l) => l.id === selected.id) ?? null : null;

  // Filtro por SDR que agendou (agendado_por) — só admin. Lista quem de fato agendou.
  const agendadores = useMemo(() => {
    const set = new Set<string>();
    for (const l of leads) if (l.data_agendamento && l.agendado_por) set.add(l.agendado_por);
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [leads]);
  // Filtro por Closer responsável da reunião (closer_responsavel) — só admin.
  const closers = useMemo(() => {
    const set = new Set<string>();
    for (const l of leads) if (l.data_agendamento && l.closer_responsavel) set.add(l.closer_responsavel);
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [leads]);
  const visibleLeads = useMemo(() => {
    if (!isAdmin) return leads;
    if (!filterSdr && !filterCloser) return leads;
    return leads.filter(
      (l) =>
        (!filterSdr || l.agendado_por === filterSdr) &&
        (!filterCloser || l.closer_responsavel === filterCloser),
    );
  }, [leads, isAdmin, filterSdr, filterCloser]);

  async function handleUpdate(id: string, patch: Partial<Lead>) {
    const lead = leads.find((l) => l.id === id);
    if (
      patch.status === "negocio_perdido" &&
      lead?.status !== "negocio_perdido"
    ) {
      setPendingLost({
        id,
        name: lead?.empresa || lead?.nome || "este lead",
        extraPatch: patch,
      });
      return;
    }
    // Ganho: valor da venda é OBRIGATÓRIO — abre o popup antes de fechar.
    if (patch.status === "negocio_ganho" && lead?.status !== "negocio_ganho") {
      setPendingWin({ id, name: lead?.empresa || lead?.nome || "este lead", extraPatch: patch, valor: lead?.valor ?? null });
      return;
    }
    await updateLead(id, patch);
    // Moveu de etapa → popups da etapa (proposta no follow-up) + tarefa sugerida.
    if (patch.status && lead && patch.status !== lead.status) {
      const merged = { ...lead, ...patch } as Lead;
      // Follow-up: manda a proposta ANTES da tarefa (igual funil/extensão).
      if (patch.status === "follow_up") {
        setPendingProposta(merged); // abre o gerador de proposta (modal)
        return;
      }
      const tipo = STAGE_TASK_TIPO[patch.status];
      if (tipo) setPendingTask({ lead: merged, tipo });
    }
  }

  async function handleConfirmLost(motivo: MotivoPerda) {
    if (!pendingLost) return;
    await updateLead(pendingLost.id, { ...pendingLost.extraPatch, motivo_perda: motivo });
    setPendingLost(null);
  }

  async function handleConfirmWin(criativo: string | null, valor: number) {
    if (!pendingWin) return;
    await updateLead(pendingWin.id, {
      ...pendingWin.extraPatch,
      valor,
      ...(criativo != null ? codeToLeadFields(criativo) : {}),
    });
    setPendingWin(null);
  }

  function step(dir: 1 | -1) {
    const d = new Date(cursor);
    if (view === "mes") d.setMonth(d.getMonth() + dir);
    else if (view === "semana") d.setDate(d.getDate() + 7 * dir);
    else d.setDate(d.getDate() + dir);
    setCursor(d);
  }

  function prev() {
    step(-1);
  }

  function next() {
    step(1);
  }

  function goToday() {
    setCursor(new Date());
  }

  const title =
    view === "mes"
      ? format(cursor, "MMMM 'de' yyyy", { locale: ptBR })
      : view === "semana"
        ? `Semana de ${format(startOfWeek(cursor), "d MMM", { locale: ptBR })}`
        : format(cursor, "EEEE, d 'de' MMMM", { locale: ptBR });

  return (
    <>
      <TopBar title="Agenda" />

      <div className="flex items-center justify-between border-b border-zinc-900 px-4 py-2 sm:px-6">
        <div className="flex items-center gap-1.5">
          <button
            onClick={prev}
            className="rounded p-1.5 text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100"
            aria-label="Anterior"
          >
            <ChevronLeft size={16} />
          </button>
          <button
            onClick={goToday}
            className="rounded-md border border-zinc-800 bg-zinc-900 px-3 py-1 text-xs text-zinc-300 hover:border-zinc-700 hover:text-zinc-100"
          >
            Hoje
          </button>
          <button
            onClick={next}
            className="rounded p-1.5 text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100"
            aria-label="Próximo"
          >
            <ChevronRight size={16} />
          </button>
          <h2 className="ml-2 text-sm font-semibold capitalize text-zinc-200">{title}</h2>
        </div>

        <div className="flex items-center gap-2">
        {isAdmin && agendadores.length > 0 && (
          <select
            value={filterSdr ?? ""}
            onChange={(e) => setFilterSdr(e.target.value || null)}
            title="Filtrar por SDR que agendou"
            className={`rounded-md border bg-zinc-900 px-2.5 py-1.5 text-xs outline-none [color-scheme:dark] hover:border-zinc-700 ${filterSdr ? "border-[#f5c518]/50 text-[#f5c518]" : "border-zinc-800 text-zinc-300"}`}
          >
            <option value="">👤 Todos que agendaram</option>
            {agendadores.map((n) => (
              <option key={n} value={n}>{n}</option>
            ))}
          </select>
        )}
        {isAdmin && closers.length > 0 && (
          <select
            value={filterCloser ?? ""}
            onChange={(e) => setFilterCloser(e.target.value || null)}
            title="Filtrar por Closer responsável da reunião"
            className={`rounded-md border bg-zinc-900 px-2.5 py-1.5 text-xs outline-none [color-scheme:dark] hover:border-zinc-700 ${filterCloser ? "border-[#f5c518]/50 text-[#f5c518]" : "border-zinc-800 text-zinc-300"}`}
          >
            <option value="">🤝 Todos os closers</option>
            {closers.map((n) => (
              <option key={n} value={n}>{n}</option>
            ))}
          </select>
        )}
        <div className="flex rounded-md border border-zinc-800 bg-zinc-900 p-0.5 text-xs">
          {(["dia", "semana", "mes"] as ViewMode[]).map((v) => (
            <button
              key={v}
              onClick={() => setView(v)}
              className={`rounded px-3 py-1 transition-colors ${
                view === v
                  ? "bg-[#f5c518] font-semibold text-zinc-950"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              {VIEW_LABELS[v]}
            </button>
          ))}
        </div>
        </div>
      </div>

      <main className="flex flex-1 flex-col overflow-hidden">
        {view === "mes" ? (
          <MonthView cursor={cursor} leads={visibleLeads} onClickLead={setSelected} />
        ) : view === "semana" ? (
          <WeekView cursor={cursor} leads={visibleLeads} onClickLead={setSelected} />
        ) : (
          <DayView cursor={cursor} leads={visibleLeads} onClickLead={setSelected} />
        )}
      </main>

      {selectedLead && (
        <MeetingModal
          key={selectedLead.id}
          lead={selectedLead}
          onClose={() => setSelected(null)}
          onUpdate={handleUpdate}
          onDelete={async (id) => {
            await deleteLead(id);
          }}
        />
      )}

      <LostReasonDialog
        open={pendingLost != null}
        leadName={pendingLost?.name ?? ""}
        onCancel={() => setPendingLost(null)}
        onConfirm={handleConfirmLost}
      />

      <CreativeCodeDialog
        open={pendingWin != null}
        leadName={pendingWin?.name ?? ""}
        initialValor={pendingWin?.valor ?? null}
        onCancel={() => setPendingWin(null)}
        onConfirm={handleConfirmWin}
      />

      {/* Follow-up: abre o gerador de proposta (modal). A tarefa sai da validade. */}
      {pendingProposta && (
        <PropostaModal lead={pendingProposta} onClose={() => setPendingProposta(null)} />
      )}

      {/* Tarefa sugerida ao mover de etapa pela agenda (pré-preenchida, pode pular). */}
      <NewTaskDialog
        open={pendingTask != null}
        lead={pendingTask?.lead}
        initialTipo={pendingTask?.tipo}
        onClose={() => setPendingTask(null)}
      />
    </>
  );
}

function startOfWeek(d: Date) {
  const x = new Date(d);
  const day = x.getDay();
  const diff = (day === 0 ? -6 : 1) - day;
  x.setDate(x.getDate() + diff);
  x.setHours(0, 0, 0, 0);
  return x;
}
