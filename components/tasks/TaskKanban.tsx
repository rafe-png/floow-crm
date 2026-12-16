"use client";

import { useMemo, useState } from "react";
import {
  DndContext,
  DragEndEvent,
  DragOverlay,
  DragStartEvent,
  PointerSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { CSS } from "@dnd-kit/utilities";
import { format, isPast, isToday } from "date-fns";
import { ptBR } from "date-fns/locale";
import { Calendar, User } from "lucide-react";
import { useTasksContext } from "@/lib/contexts/TasksContext";
import { useLeadsContext } from "@/lib/contexts/LeadsContext";
import { InstagramIcon } from "@/components/icons/BrandIcons";
import { RecurringDoneDialog } from "@/components/tasks/RecurringDoneDialog";
import { TASK_TIPO_ICONS, TASK_TIPO_LABELS, TASK_TIPO_COLORS, type Task } from "@/lib/types";

type ColKey = "afazer" | "feito";
const COLUMNS: { key: ColKey; label: string; done: boolean; accent: string }[] = [
  { key: "afazer", label: "A fazer", done: false, accent: "#f5c518" },
  { key: "feito", label: "Feito", done: true, accent: "#34d399" },
];

// Ordena "A fazer": atrasadas → com data mais próxima → sem data no fim.
function sortAfazer(a: Task, b: Task) {
  const ad = a.due_at ? new Date(a.due_at).getTime() : Infinity;
  const bd = b.due_at ? new Date(b.due_at).getTime() : Infinity;
  return ad - bd;
}
// "Feito": mais recentes primeiro (por data da tarefa).
function sortFeito(a: Task, b: Task) {
  const ad = a.due_at ? new Date(a.due_at).getTime() : 0;
  const bd = b.due_at ? new Date(b.due_at).getTime() : 0;
  return bd - ad;
}

export function TaskKanban({ tasks, onClickTask }: { tasks: Task[]; onClickTask: (t: Task) => void }) {
  const { toggleDone, completeTask } = useTasksContext();
  const [active, setActive] = useState<Task | null>(null);
  const [askRecur, setAskRecur] = useState<Task | null>(null);

  const cols = useMemo(() => {
    const afazer = tasks.filter((t) => !t.done).sort(sortAfazer);
    const feito = tasks.filter((t) => t.done).sort(sortFeito);
    return { afazer, feito };
  }, [tasks]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 6 } }),
  );

  function handleDragStart(e: DragStartEvent) {
    const t = e.active.data.current?.task as Task | undefined;
    if (t) setActive(t);
  }
  async function handleDragEnd(e: DragEndEvent) {
    setActive(null);
    const { active: a, over } = e;
    if (!over) return;
    const t = a.data.current?.task as Task | undefined;
    const target = over.id as ColKey;
    if (!t) return;
    const wantDone = target === "feito";
    if (t.done === wantDone) return;
    if (wantDone && t.recorrente) { setAskRecur(t); return; } // recorrente → pergunta
    try {
      await toggleDone(t.id, wantDone);
    } catch (err) {
      console.error("Falha ao mover tarefa:", err);
    }
  }

  return (
    <DndContext sensors={sensors} onDragStart={handleDragStart} onDragEnd={handleDragEnd}>
      <div className="flex h-full gap-3 overflow-x-auto px-2 pb-4 pt-1 sm:px-4">
        {COLUMNS.map((c) => (
          <TaskColumn key={c.key} col={c} tasks={c.done ? cols.feito : cols.afazer} onClickTask={onClickTask} />
        ))}
      </div>

      {askRecur && (
        <RecurringDoneDialog task={askRecur} onCancel={() => setAskRecur(null)} onChoose={(c) => { const t = askRecur; setAskRecur(null); completeTask(t, c.mode === "hoje" ? { hojeIso: c.dueIso } : c.mode); }} />
      )}

      <DragOverlay>
        {active ? (
          <div className="w-[280px] rotate-2">
            <TaskCardBody task={active} />
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}

function TaskColumn({
  col,
  tasks,
  onClickTask,
}: {
  col: { key: ColKey; label: string; done: boolean; accent: string };
  tasks: Task[];
  onClickTask: (t: Task) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: col.key });
  return (
    <div className="flex min-w-[280px] flex-1 flex-col sm:min-w-[320px]">
      <div className="mb-2 flex items-center gap-2 px-1">
        <span className="h-2 w-2 rounded-full" style={{ background: col.accent }} />
        <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">{col.label}</h2>
        <span className="rounded bg-zinc-900 px-1.5 py-0.5 text-[10px] text-zinc-400">{tasks.length}</span>
      </div>
      <div
        ref={setNodeRef}
        className={`flex-1 space-y-2 overflow-y-auto rounded-xl border p-2 transition-colors ${
          isOver ? "border-[#f5c518]/40 bg-[#f5c518]/[0.04]" : "border-zinc-900 bg-zinc-950/40"
        }`}
      >
        {tasks.length === 0 ? (
          <div className="px-2 py-8 text-center text-xs text-zinc-600">
            {col.done ? "Nada concluído ainda." : "Nenhuma tarefa aberta."}
          </div>
        ) : (
          tasks.map((t) => <TaskCard key={t.id} task={t} onClick={() => onClickTask(t)} />)
        )}
      </div>
    </div>
  );
}

function TaskCard({ task, onClick }: { task: Task; onClick: () => void }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: task.id,
    data: { task },
  });
  const style = { transform: CSS.Translate.toString(transform), opacity: isDragging ? 0.4 : 1 };
  return (
    <div
      ref={setNodeRef}
      style={style}
      {...listeners}
      {...attributes}
      onClick={(e) => {
        if (!isDragging) { e.stopPropagation(); onClick(); }
      }}
      className="cursor-grab active:cursor-grabbing select-none"
    >
      <TaskCardBody task={task} />
    </div>
  );
}

function TaskCardBody({ task }: { task: Task }) {
  const { leads } = useLeadsContext();
  const lead = task.lead_id ? leads.find((l) => l.id === task.lead_id) : null;
  const due = task.due_at ? new Date(task.due_at) : null;
  const overdue = due && !task.done && isPast(due) && !isToday(due);
  const dueToday = due && isToday(due);
  return (
    <div
      className={`rounded-lg border bg-zinc-900/70 p-3 transition-colors hover:border-zinc-700 ${
        task.done ? "border-zinc-900 opacity-70" : overdue ? "border-rose-500/30 bg-rose-500/5" : "border-zinc-800"
      }`}
    >
      {task.tipo && task.tipo !== "outro" && (
        <span
          className="mb-1 inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold"
          style={{ color: TASK_TIPO_COLORS[task.tipo], background: `${TASK_TIPO_COLORS[task.tipo]}1f` }}
        >
          {TASK_TIPO_ICONS[task.tipo]} {TASK_TIPO_LABELS[task.tipo]}
        </span>
      )}
      <div className={`text-sm ${task.done ? "text-zinc-500 line-through" : "text-zinc-100"}`}>{task.titulo}</div>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-zinc-500">
        {due && (
          <span className={`flex items-center gap-1 ${overdue ? "text-rose-400" : dueToday ? "text-[#f5c518]" : ""}`}>
            <Calendar size={10} />
            {format(due, "d MMM · HH:mm", { locale: ptBR })}
            {overdue && " · atrasada"}
          </span>
        )}
        {task.assignee && (
          <span className="flex items-center gap-1">
            <User size={10} />
            {task.assignee}
          </span>
        )}
        {lead && <span className="truncate rounded bg-zinc-800 px-1.5 py-0.5 text-zinc-400">{lead.empresa || lead.nome}</span>}
        {lead?.instagram && (
          <a
            href={`https://instagram.com/${lead.instagram.replace(/^@/, "")}`}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            className="flex items-center gap-1 rounded bg-[#E1306C]/10 px-1.5 py-0.5 font-medium text-[#E1306C] hover:bg-[#E1306C]/20"
            title={`@${lead.instagram.replace(/^@/, "")} no Instagram`}
          >
            <InstagramIcon size={10} />
            Instagram
          </a>
        )}
      </div>
    </div>
  );
}
