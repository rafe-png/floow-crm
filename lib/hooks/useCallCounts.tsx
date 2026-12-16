"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { useAuth } from "@/lib/hooks/useAuth";
import { getSupabase } from "@/lib/supabase/client";

// Contador de LIGAÇÕES por lead (eventos lead_events tipo='ligacao' — WhatsApp + API4COM).
// Dois mapas montados numa carga só (paginada, pois o PostgREST corta em 1000 linhas):
//  - today: ligações criadas HOJE  → badge "📞 N" no RODAPÉ do card
//  - total: TODAS as ligações do histórico → badge "📞 N" no TOPO do card
// Uma query (paginada) + 1 canal realtime pro board inteiro — NÃO uma query por card.
// LeadCard lê via useCallCount(leadId) (hoje) e useCallTotal(leadId) (histórico).
type CountMap = Map<string, number>;
type Counts = { today: CountMap; total: CountMap };
const EMPTY: Counts = { today: new Map(), total: new Map() };
const CallCountsContext = createContext<Counts>(EMPTY);

export function CallCountsProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const [counts, setCounts] = useState<Counts>(EMPTY);

  useEffect(() => {
    if (!userId) return;
    const supabase = getSupabase();
    let cancelled = false;
    const since = (() => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.toISOString(); })();

    (async () => {
      const total: CountMap = new Map();
      const today: CountMap = new Map();
      const PAGE = 1000;
      // Pagina até esgotar (o PostgREST/Supabase devolve no máx. 1000 por request).
      for (let from = 0; from < 200_000; from += PAGE) {
        const { data, error } = await supabase
          .from("lead_events")
          .select("lead_id, created_at")
          .eq("tipo", "ligacao")
          .order("created_at", { ascending: true })
          .range(from, from + PAGE - 1);
        if (error || !data) break;
        for (const e of data as { lead_id: string; created_at: string }[]) {
          total.set(e.lead_id, (total.get(e.lead_id) ?? 0) + 1);
          if (e.created_at >= since) today.set(e.lead_id, (today.get(e.lead_id) ?? 0) + 1);
        }
        if (data.length < PAGE) break;
      }
      if (cancelled) return;
      setCounts({ today, total });
    })();

    const channel = supabase
      .channel("call-counts")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "lead_events" },
        (payload) => {
          const ev = payload.new as { lead_id?: string; tipo?: string; created_at?: string };
          if (ev.tipo !== "ligacao" || !ev.lead_id) return;
          const leadId = ev.lead_id;
          const isToday = !!ev.created_at && ev.created_at >= since;
          setCounts((prev) => {
            const total = new Map(prev.total);
            total.set(leadId, (total.get(leadId) ?? 0) + 1);
            let today = prev.today;
            if (isToday) {
              today = new Map(prev.today);
              today.set(leadId, (today.get(leadId) ?? 0) + 1);
            }
            return { today, total };
          });
        },
      )
      .subscribe();

    return () => { cancelled = true; supabase.removeChannel(channel); };
  }, [userId]);

  return <CallCountsContext.Provider value={counts}>{children}</CallCountsContext.Provider>;
}

// Ligações de HOJE pra esse lead (badge do rodapé).
export function useCallCount(leadId: string): number {
  return useContext(CallCountsContext).today.get(leadId) ?? 0;
}

// Ligações no TOTAL (histórico inteiro) pra esse lead (badge do topo).
export function useCallTotal(leadId: string): number {
  return useContext(CallCountsContext).total.get(leadId) ?? 0;
}
