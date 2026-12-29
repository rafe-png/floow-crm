"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@/lib/hooks/useAuth";
import { getSupabase } from "@/lib/supabase/client";
import { syncCreateEvent, syncDeleteEvent, syncUpdateEvent } from "@/lib/calendar-sync";
import type { Lead, LeadEvent, LeadStatus } from "@/lib/types";

export type NewLeadInput = Omit<
  Lead,
  | "id"
  | "created_at"
  | "updated_at"
  | "dono"
  | "status"
  | "observacoes"
  | "motivo_desqualificacao"
  | "motivo_carteira"
  | "google_event_id"
  | "google_calendar_id"
  | "meet_link"
  | "motivo_perda"
  | "agendado_em"
  | "reuniao_realizada_em"
  | "ganho_em"
  | "perdido_em"
  | "origem"
  | "agendado_por"
  | "no_show_count"
  | "last_no_show_em"
  | "last_inbound_at"
  | "canal"
  | "utm_source"
  | "utm_medium"
  | "utm_campaign"
  | "utm_content"
  | "utm_term"
  | "campaign_id"
  | "adset_id"
  | "ad_id"
  | "fbclid"
  | "fbc"
  | "fbp"
  | "client_ip_address"
  | "client_user_agent"
  | "prioridade"
  | "ciclo_entrada_em"
>;

// Permite editar `created_at` (data de entrada no funil, editável no painel do
// lead). `updated_at` continua fora (é mantido pelo banco).
type UpdateLeadInput = Partial<Omit<Lead, "id" | "updated_at">>;

export function useLeads() {
  const { user } = useAuth();
  const userId = user?.id ?? null;

  const [leads, setLeads] = useState<Lead[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Espelho da lista para as travas do ganho em updateLead (sem depender do render).
  const leadsRef = useRef<Lead[]>([]);
  useEffect(() => { leadsRef.current = leads; }, [leads]);

  useEffect(() => {
    if (!userId) return;
    const supabase = getSupabase();
    let cancelled = false;

    async function fetchLeads() {
      // Pagina de 1000 em 1000 — o PostgREST corta em 1000 por request. Sem isso,
      // leads antigos (além dos 1000 mais recentes) somem do funil/relatórios/agenda.
      const all: Lead[] = [];
      const page = 1000;
      for (let from = 0; ; from += page) {
        const { data, error } = await supabase
          .from("leads")
          .select("*")
          .order("created_at", { ascending: false })
          .range(from, from + page - 1);
        if (cancelled) return;
        if (error) { setError(error.message); break; }
        const rows = (data ?? []) as Lead[];
        all.push(...rows);
        if (rows.length < page) break;
      }
      if (cancelled) return;
      setLeads(all);
      setLoading(false);
    }
    fetchLeads();

    const channel = supabase
      .channel("leads-changes")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "leads" },
        (payload) => {
          setLeads((prev) => {
            if (payload.eventType === "INSERT") {
              const next = payload.new as Lead;
              if (prev.some((l) => l.id === next.id)) return prev;
              return [next, ...prev];
            }
            if (payload.eventType === "UPDATE") {
              const next = payload.new as Lead;
              return prev.map((l) => (l.id === next.id ? next : l));
            }
            if (payload.eventType === "DELETE") {
              const old = payload.old as Lead;
              return prev.filter((l) => l.id !== old.id);
            }
            return prev;
          });
        },
      )
      .subscribe();

    // Reforço: ao voltar pra aba, refaz a busca (o websocket pode perder
    // eventos enquanto a aba fica em segundo plano).
    const onVisible = () => {
      if (document.visibilityState === "visible") fetchLeads();
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
      supabase.removeChannel(channel);
    };
  }, [userId]);

  const createLead = useCallback(async (input: NewLeadInput & { status?: LeadStatus }) => {
    const supabase = getSupabase();
    const { status, ...rest } = input;
    // Ninguém nasce em "Negócio ganho": o ganho só vem do cadastro no financeiro.
    if (status === "negocio_ganho") {
      throw new Error("Não dá para criar um lead direto em Negócio ganho. Crie em outra etapa e marque o ganho pelo cadastro do cliente.");
    }
    const { data, error } = await supabase
      .from("leads")
      .insert({ ...rest, status: status ?? "reuniao_agendada" })
      .select()
      .single();
    if (error) throw error;
    const lead = data as Lead;

    // Cria evento no Google Calendar se tiver data agendada
    if (lead.data_agendamento) {
      const evt = await syncCreateEvent(lead);
      if (evt) {
        await supabase
          .from("leads")
          .update({ google_event_id: evt.eventId, meet_link: evt.meetLink })
          .eq("id", lead.id);
        return { ...lead, google_event_id: evt.eventId, meet_link: evt.meetLink };
      }
    }
    return lead;
  }, []);

  const updateLead = useCallback(async (id: string, patch: UpdateLeadInput) => {
    // Travas do ganho (o banco também barra, migração 077):
    //  - o navegador nunca grava "negocio_ganho": quem grava é /api/financeiro/cadastro;
    //  - ganho é definitivo: lead em ganho não muda de etapa;
    //  - o vínculo financeiro_* só o servidor grava.
    {
      const atual = leadsRef.current.find((l) => l.id === id);
      const limpo: Record<string, unknown> = { ...patch };
      for (const k of Object.keys(limpo)) if (k.startsWith("financeiro_")) delete limpo[k];
      if ("status" in limpo) {
        const paraGanho = limpo.status === "negocio_ganho";
        const saindoDeGanho = atual?.status === "negocio_ganho" && limpo.status !== "negocio_ganho";
        if (paraGanho || saindoDeGanho) {
          if (!(paraGanho && atual?.status === "negocio_ganho")) {
            console.warn("updateLead: mudança de etapa ignorada (ganho só pelo cadastro no financeiro e é definitivo).");
          }
          delete limpo.status;
        }
      }
      patch = limpo as UpdateLeadInput;
      if (Object.keys(patch).length === 0) return;
    }

    // Sair de "Agendado" SEM a reunião ter acontecido limpa o agendamento INTEIRO
    // (data + quem agendou + local) e, via lógica abaixo, deleta o evento do Google
    // Calendar + limpa google_event_id/meet_link — tirando a reunião da agenda.
    // Vale pras etapas anteriores (Entrada/Pré-qual/Qualificado/Em agendamento),
    // No-show, Desqualificado e Carteira. NÃO limpa em Ganho/Perdido/Follow-up —
    // nesses a reunião aconteceu e a data fica como histórico.
    // O histórico do lead (lead_events) é preservado em qualquer caso.
    if (
      patch.status === "qualificado" ||
      patch.status === "pre_qualificado" ||
      patch.status === "em_agendamento" ||
      patch.status === "agendando" ||
      patch.status === "no_show" ||
      patch.status === "desqualificado" ||
      patch.status === "carteira"
    ) {
      patch = { ...patch, data_agendamento: null, agendado_por: null, local: null };
    }

    const supabase = getSupabase();
    let prevSnapshot: Lead[] = [];
    let prevLead: Lead | undefined;
    setLeads((prev) => {
      prevSnapshot = prev;
      prevLead = prev.find((l) => l.id === id);
      return prev.map((l) => (l.id === id ? { ...l, ...patch } : l));
    });
    const { error } = await supabase.from("leads").update(patch).eq("id", id);
    if (error) {
      setLeads(prevSnapshot);
      throw error;
    }

    if (!prevLead) return;
    const updated = { ...prevLead, ...patch } as Lead;

    // Decide o que fazer no Google Calendar
    const dateChanged =
      "data_agendamento" in patch && patch.data_agendamento !== prevLead.data_agendamento;
    const contentChanged =
      "nome" in patch || "empresa" in patch || "observacoes" in patch;
    // Trocar o formato (online/presencial) também re-sincroniza o evento — assim o
    // meet_link é (re)buscado. Conserta reuniões que ficaram sem o link na criação.
    const localChanged = "local" in patch && patch.local !== prevLead.local;

    if (!dateChanged && !contentChanged && !localChanged) return;

    if (prevLead.google_event_id) {
      // Já existe evento
      if (updated.data_agendamento) {
        const r = await syncUpdateEvent(prevLead.google_event_id, updated);
        if (r?.meetLink && r.meetLink !== prevLead.meet_link) {
          await supabase.from("leads").update({ meet_link: r.meetLink }).eq("id", id);
        }
      } else {
        // Data foi removida → deleta evento
        await syncDeleteEvent(prevLead.google_event_id);
        await supabase
          .from("leads")
          .update({ google_event_id: null, meet_link: null })
          .eq("id", id);
      }
    } else if (updated.data_agendamento) {
      // Não tinha evento, agora tem data → cria
      const evt = await syncCreateEvent(updated);
      if (evt) {
        await supabase
          .from("leads")
          .update({ google_event_id: evt.eventId, meet_link: evt.meetLink })
          .eq("id", id);
      }
    }
  }, []);

  // Relê um lead do banco (depois que o servidor marcou o ganho, por exemplo).
  const refreshLead = useCallback(async (id: string) => {
    const { data, error } = await getSupabase().from("leads").select("*").eq("id", id).maybeSingle();
    if (error || !data) return null;
    const lead = data as Lead;
    setLeads((prev) => prev.map((l) => (l.id === id ? lead : l)));
    return lead;
  }, []);

  const moveLead = useCallback(
    async (id: string, newStatus: LeadStatus) => {
      await updateLead(id, { status: newStatus });
    },
    [updateLead],
  );

  const deleteLead = useCallback(async (id: string) => {
    const supabase = getSupabase();
    // Busca o lead pra ver se tem evento Google
    let leadToDelete: Lead | undefined;
    setLeads((prev) => {
      leadToDelete = prev.find((l) => l.id === id);
      return prev;
    });

    if (leadToDelete?.google_event_id) {
      await syncDeleteEvent(leadToDelete.google_event_id);
    }

    const { error } = await supabase.from("leads").delete().eq("id", id);
    if (error) throw error;
  }, []);

  return { leads, loading, error, createLead, updateLead, moveLead, deleteLead, refreshLead };
}

export function useLeadEvents(leadId: string) {
  const [events, setEvents] = useState<LeadEvent[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const supabase = getSupabase();
    let cancelled = false;

    (async () => {
      const { data } = await supabase
        .from("lead_events")
        .select("*")
        .eq("lead_id", leadId)
        .order("created_at", { ascending: false });
      if (cancelled) return;
      setEvents((data ?? []) as LeadEvent[]);
      setLoading(false);
    })();

    const channel = supabase
      .channel(`lead-events-${leadId}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "lead_events", filter: `lead_id=eq.${leadId}` },
        (payload) => {
          setEvents((prev) => [payload.new as LeadEvent, ...prev]);
        },
      )
      .subscribe();

    return () => {
      cancelled = true;
      supabase.removeChannel(channel);
    };
  }, [leadId]);

  return { events, loading };
}

export function useAllLeadEvents() {
  const { user } = useAuth();
  const userId = user?.id ?? null;

  const [events, setEvents] = useState<LeadEvent[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!userId) return;
    const supabase = getSupabase();
    let cancelled = false;

    (async () => {
      const { data } = await supabase
        .from("lead_events")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(2000);
      if (cancelled) return;
      setEvents((data ?? []) as LeadEvent[]);
      setLoading(false);
    })();

    const channel = supabase
      .channel("lead-events-all")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "lead_events" },
        (payload) => {
          setEvents((prev) => [payload.new as LeadEvent, ...prev]);
        },
      )
      .subscribe();

    return () => {
      cancelled = true;
      supabase.removeChannel(channel);
    };
  }, [userId]);

  return { events, loading };
}
