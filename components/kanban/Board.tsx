"use client";

import { useMemo, useState } from "react";
import {
  DndContext,
  DragEndEvent,
  DragOverlay,
  DragStartEvent,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { Column } from "./Column";
import { EntradaColumn } from "./EntradaColumn";
import { LeadCard } from "./LeadCard";
import { canMoveTo, isGanho, STATUS_ORDER, type Lead, type LeadStatus, type Owner } from "@/lib/types";

type Props = {
  leads: Lead[];
  onMove: (id: string, status: LeadStatus) => Promise<void>;
  onCardClick: (lead: Lead) => void;
  onCreate: (status: LeadStatus) => void;
  viewerRole: Owner | null;
  isAdmin: boolean;
  /** Login com função Closer ativa: só ele solta card em "Negócio ganho". */
  isCloser: boolean;
};

export function Board({ leads, onMove, onCardClick, onCreate, viewerRole, isAdmin, isCloser }: Props) {
  const [activeLead, setActiveLead] = useState<Lead | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 6 } }),
  );

  const byStatus = useMemo(() => {
    const map: Record<LeadStatus, Lead[]> = {
      qualificado: [],
      pre_qualificado: [],
      em_agendamento: [],
      agendando: [],
      reuniao_agendada: [],
      no_show: [],
      follow_up: [],
      carteira: [],
      negocio_ganho: [],
      negocio_perdido: [],
      sem_resposta: [],
      desqualificado: [],
    };
    for (const l of leads) map[l.status].push(l);
    // Estrela de prioridade (manual) SEMPRE no topo de qualquer coluna.
    const star = (l: Lead) => (l.prioridade ? 1 : 0);
    // Entrada e Reaquecimento: dentro do mesmo nível de estrela, ordena por
    // TEMPERATURA (mais quente no topo) — última resposta do lead (ou entrada).
    const heat = (l: Lead) => new Date(l.last_inbound_at || l.created_at).getTime();
    for (const status of Object.keys(map) as LeadStatus[]) {
      if (status === "qualificado" || status === "sem_resposta") {
        map[status].sort((a, b) => star(b) - star(a) || heat(b) - heat(a));
      } else {
        // Sort estável: só reordena por estrela, preserva a ordem original no resto.
        map[status].sort((a, b) => star(b) - star(a));
      }
    }
    return map;
  }, [leads]);

  function handleDragStart(e: DragStartEvent) {
    const lead = e.active.data.current?.lead as Lead | undefined;
    if (lead) setActiveLead(lead);
  }

  async function handleDragEnd(e: DragEndEvent) {
    setActiveLead(null);
    const { active, over } = e;
    if (!over) return;
    const lead = active.data.current?.lead as Lead | undefined;
    const newStatus = over.id as LeadStatus;
    if (!lead || lead.status === newStatus) return;
    // Ganho é definitivo: card em "Negócio ganho" não sai de lá.
    if (isGanho(lead)) return;
    // Trava: SDR não solta card nas etapas do Closer (depois de "reunião agendada");
    // em "Negócio ganho" só solta quem tem a função Closer.
    if (!canMoveTo(newStatus, { role: viewerRole, isAdmin, isCloser })) return;
    try {
      await onMove(lead.id, newStatus);
    } catch (err) {
      console.error("Falha ao mover lead:", err);
    }
  }

  return (
    <DndContext sensors={sensors} onDragStart={handleDragStart} onDragEnd={handleDragEnd}>
      <div className="kanban-scroll flex h-full gap-3 overflow-x-auto overflow-y-hidden px-4 pb-4 pt-3">
        {STATUS_ORDER.map((status) =>
          status === "qualificado" ? (
            <EntradaColumn
              key={status}
              leads={byStatus.qualificado}
              onCardClick={onCardClick}
              onCreate={onCreate}
              locked={!canMoveTo(status, { role: viewerRole, isAdmin, isCloser })}
            />
          ) : (
            <Column
              key={status}
              status={status}
              leads={byStatus[status]}
              onCardClick={onCardClick}
              onCreate={onCreate}
              locked={!canMoveTo(status, { role: viewerRole, isAdmin, isCloser })}
            />
          ),
        )}
      </div>

      <DragOverlay>
        {activeLead ? (
          <div className="w-[260px] rotate-2">
            <LeadCard lead={activeLead} onClick={() => {}} />
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}
