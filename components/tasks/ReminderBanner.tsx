"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { format, isToday } from "date-fns";
import { ptBR } from "date-fns/locale";
import { Bell, Check, ChevronDown, Clock } from "lucide-react";
import { useTasksContext } from "@/lib/contexts/TasksContext";
import { useTeamContext } from "@/lib/contexts/TeamContext";
import { useLeadsContext } from "@/lib/contexts/LeadsContext";
import { TASK_TIPO_LABELS, type Task } from "@/lib/types";

// Painel FIXO de lembretes: mostra toda tarefa vencida / na hora, atribuída ao
// usuário logado, e só some quando ele marca "Feito" ou adia. Não depende de
// permissão de notificação do navegador (que falha fácil) — é in-app, sempre visível.
export function ReminderBanner() {
  const { tasks, completeTask, updateTask } = useTasksContext();
  const { currentMember } = useTeamContext();
  const { leads } = useLeadsContext();
  const myName = currentMember?.name ?? null;

  const [now, setNow] = useState(() => Date.now());
  const [collapsed, setCollapsed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  // "Agora" reativo (sem Date.now no render) — reavalia o que está vencido a cada 20s.
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 20_000);
    return () => clearInterval(id);
  }, []);

  const due = useMemo(() => {
    if (!myName) return [];
    return tasks
      .filter((t) => !t.done && t.assignee === myName && t.due_at && new Date(t.due_at).getTime() <= now + 60_000)
      .sort((a, b) => new Date(a.due_at!).getTime() - new Date(b.due_at!).getTime());
  }, [tasks, myName, now]);

  function leadName(id: string | null): string | null {
    if (!id) return null;
    const l = leads.find((x) => x.id === id);
    return l ? (l.empresa || l.nome) : null;
  }

  async function marcarFeito(t: Task) {
    setBusy(t.id);
    try { await completeTask(t, t.recorrente ? "amanha" : "encerrar"); }
    catch { /* mantém na lista se falhar */ }
    finally { setBusy(null); }
  }
  async function adiar(t: Task, mins: number) {
    setBusy(t.id);
    try { await updateTask(t.id, { due_at: new Date(Date.now() + mins * 60_000).toISOString() }); }
    catch { /* ok */ }
    finally { setBusy(null); }
  }

  if (!due.length) return null;

  return (
    <div className="floow-toast-in fixed bottom-20 right-4 z-[85] w-80 max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-[#f5c518]/40 bg-zinc-950 shadow-2xl md:bottom-4">
      {/* Cabeçalho */}
      <button
        onClick={() => setCollapsed((c) => !c)}
        className="flex w-full items-center gap-2 border-b border-zinc-800 bg-[#f5c518]/10 px-3 py-2.5 text-left"
      >
        <Bell size={16} className="text-[#f5c518]" />
        <span className="flex-1 text-sm font-semibold text-[#f5c518]">
          {due.length} lembrete{due.length > 1 ? "s" : ""} pra agora
        </span>
        <ChevronDown size={16} className={`text-[#f5c518] transition-transform ${collapsed ? "-rotate-90" : ""}`} />
      </button>

      {/* Lista */}
      {!collapsed && (
        <div className="max-h-[60vh] overflow-y-auto">
          {due.map((t) => {
            const lead = leadName(t.lead_id);
            const d = new Date(t.due_at!);
            const quando = isToday(d) ? `venceu ${format(d, "HH:mm")}` : `venceu ${format(d, "d MMM · HH:mm", { locale: ptBR })}`;
            const working = busy === t.id;
            return (
              <div key={t.id} className="border-b border-zinc-900/70 px-3 py-2.5 last:border-b-0">
                <div className="flex items-center gap-1.5">
                  <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[9px] font-medium uppercase tracking-wide text-zinc-400">
                    {TASK_TIPO_LABELS[t.tipo]}
                  </span>
                  <span className="flex items-center gap-1 text-[10px] text-rose-300"><Clock size={10} /> {quando}</span>
                </div>
                <div className="mt-1 text-sm font-medium text-zinc-100">{t.titulo}</div>
                {lead && (
                  <Link href={`/conversas?lead=${t.lead_id}`} className="mt-0.5 block truncate text-[11px] text-sky-300 hover:underline">
                    {lead}
                  </Link>
                )}
                {t.descricao && <div className="mt-0.5 line-clamp-2 text-[11px] text-zinc-400">{t.descricao}</div>}

                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <button
                    onClick={() => marcarFeito(t)}
                    disabled={working}
                    className="flex items-center gap-1 rounded-md bg-[#f5c518] px-2.5 py-1 text-xs font-semibold text-zinc-950 hover:bg-[#ffd633] disabled:opacity-50"
                  >
                    <Check size={13} /> Feito
                  </button>
                  <button onClick={() => adiar(t, 60)} disabled={working} className="rounded-md border border-zinc-700 px-2 py-1 text-xs text-zinc-300 hover:border-zinc-500 disabled:opacity-50">+1h</button>
                  <button onClick={() => adiar(t, 180)} disabled={working} className="rounded-md border border-zinc-700 px-2 py-1 text-xs text-zinc-300 hover:border-zinc-500 disabled:opacity-50">+3h</button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
