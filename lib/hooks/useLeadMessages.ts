"use client";

import { useCallback, useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase/client";

export type LeadMessage = {
  id: string;
  lead_id: string;
  zapi_message_id: string | null;
  direction: "in" | "out";
  type: string; // text | image | audio | video | document | sticker | other
  body: string | null;
  media_url: string | null;
  media_mime: string | null;
  media_filename: string | null;
  author_name: string | null; // qual número/pessoa da empresa falou
  sender_name: string | null;
  instance_id: string | null;
  ts: string;
};

// Mensagens de UM lead: lê lead_messages, dispara o backfill (histórico via Z-API)
// e escuta inserts em tempo real.
export function useLeadMessages(leadId: string | null) {
  const [messages, setMessages] = useState<LeadMessage[]>([]);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async (id: string) => {
    const { data } = await getSupabase()
      .from("lead_messages")
      .select("*")
      .eq("lead_id", id)
      .order("ts", { ascending: true });
    setMessages((data as LeadMessage[]) ?? []);
    setLoading(false);
  }, []);

  useEffect(() => {
    if (!leadId) { setMessages([]); setLoading(false); return; }
    setLoading(true);
    load(leadId);

    // Tempo real: novas mensagens (webhook) aparecem na hora.
    // (Histórico PASSADO não é puxável: o Z-API não expõe mensagens antigas no
    //  WhatsApp multi-dispositivo. A conversa é registrada daqui pra frente.)
    const ch = getSupabase()
      .channel("lead-msgs-" + leadId)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "lead_messages", filter: `lead_id=eq.${leadId}` },
        (payload) => {
          const row = payload.new as LeadMessage;
          setMessages((prev) => (prev.some((m) => m.id === row.id) ? prev : [...prev, row].sort((a, b) => a.ts.localeCompare(b.ts))));
        },
      )
      .subscribe();

    return () => { getSupabase().removeChannel(ch); };
  }, [leadId, load]);

  return { messages, loading, reload: useCallback(() => { if (leadId) load(leadId); }, [leadId, load]) };
}
