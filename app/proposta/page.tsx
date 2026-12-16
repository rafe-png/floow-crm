"use client";

// Página fina: abre o modal do gerador de proposta pré-preenchido pelo lead
// (?lead=<id>). Usada pelo deep-link da extensão (abre o CRM numa aba). No CRM
// o modal também abre inline (painel do lead + auto ao mover pra Follow up).

import { useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase/client";
import { PropostaModal } from "@/components/proposta/PropostaModal";
import type { Lead } from "@/lib/types";

export default function PropostaPage() {
  const [lead, setLead] = useState<Lead | null>(null);
  const [status, setStatus] = useState<"loading" | "ok" | "notfound">("loading");

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("lead");
    if (!id) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- leitura de URL client-only
      setStatus("notfound");
      return;
    }
    let cancelled = false;
    (async () => {
      const { data } = await getSupabase().from("leads").select("*").eq("id", id).single();
      if (cancelled) return;
      if (data) {
        setLead(data as Lead);
        setStatus("ok");
      } else {
        setStatus("notfound");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const close = () => {
    if (window.history.length > 1) window.history.back();
    else window.location.href = "/kanban";
  };

  if (status === "loading")
    return (
      <div className="flex h-[70vh] items-center justify-center text-zinc-500">
        Carregando proposta…
      </div>
    );

  if (status === "notfound" || !lead)
    return (
      <div className="flex h-[70vh] flex-col items-center justify-center gap-3 text-zinc-400">
        <p>Lead não encontrado.</p>
        <a
          href="/kanban"
          className="rounded-md bg-[#f5c518] px-4 py-2 text-sm font-semibold text-zinc-950"
        >
          Ir pro Kanban
        </a>
      </div>
    );

  return <PropostaModal lead={lead} onClose={close} />;
}
