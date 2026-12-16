"use client";

import { useEffect, useState } from "react";
import { Loader2, Sparkles, Clock } from "lucide-react";
import { getSupabase } from "@/lib/supabase/client";
import { useTeamContext } from "@/lib/contexts/TeamContext";
import { AudiosManager } from "./AudiosManager";

/**
 * Aba "Abordagens" — automação que envia o áudio de abordagem automaticamente
 * ~7s depois que o lead entra no CRM (pelo WhatsApp), escolhendo o áudio do
 * TURNO atual (Dia / Tarde / Noite). Liga/desliga em app_settings.abordagem_auto.
 */
export function AbordagemPanel() {
  const { isAdmin } = useTeamContext();
  const [on, setOn] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    (async () => {
      const { data } = await getSupabase().from("app_settings").select("value").eq("key", "abordagem_auto").maybeSingle();
      setOn(data?.value === "on");
      setLoading(false);
    })();
  }, []);

  async function toggle() {
    if (!isAdmin || saving) return;
    const next = !on;
    setOn(next);
    setSaving(true);
    await getSupabase().from("app_settings").update({ value: next ? "on" : "off", updated_at: new Date().toISOString() }).eq("key", "abordagem_auto");
    setSaving(false);
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      {/* Cartão de controle */}
      <div className="rounded-xl border border-white/10 bg-white/[0.02] p-5">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-base font-semibold text-white">
              <Sparkles size={16} className="text-[#f5c518]" /> Envio automático de abordagem
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-neutral-400">
              Quando um lead novo entra pelo WhatsApp, o CRM manda o áudio de abordagem sozinho, cerca de <b className="text-neutral-200">7 segundos</b> depois
              (com pequena variação pra não parecer robô). O áudio escolhido é o do <b className="text-neutral-200">turno atual</b>.
            </p>
          </div>
          {loading ? (
            <Loader2 className="h-5 w-5 shrink-0 animate-spin text-neutral-500" />
          ) : (
            <button
              onClick={toggle}
              disabled={!isAdmin || saving}
              title={isAdmin ? (on ? "Desligar" : "Ligar") : "Só o admin liga/desliga"}
              className={`relative h-7 w-12 shrink-0 rounded-full transition-colors disabled:opacity-50 ${on ? "bg-emerald-500" : "bg-zinc-700"}`}
            >
              <span className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all ${on ? "left-[22px]" : "left-0.5"}`} />
            </button>
          )}
        </div>

        {!loading && (
          <div className={`mt-3 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${on ? "bg-emerald-500/10 text-emerald-300" : "bg-zinc-800 text-zinc-400"}`}>
            <span className={`h-1.5 w-1.5 rounded-full ${on ? "bg-emerald-400" : "bg-zinc-500"}`} />
            {on ? "Automação ligada" : "Automação desligada"}
          </div>
        )}
        {!isAdmin && !loading && (
          <p className="mt-2 text-xs text-neutral-600">Só o admin pode ligar ou desligar a automação.</p>
        )}

        {/* Turnos */}
        <div className="mt-4 grid grid-cols-3 gap-2 text-center">
          {[
            { e: "🌅", l: "Dia", h: "09h – 12h" },
            { e: "☀️", l: "Tarde", h: "12h – 18h" },
            { e: "🌙", l: "Noite", h: "18h – 09h" },
          ].map((t) => (
            <div key={t.l} className="rounded-lg border border-white/10 bg-black/30 px-2 py-2.5">
              <div className="text-lg">{t.e}</div>
              <div className="text-xs font-medium text-neutral-200">{t.l}</div>
              <div className="flex items-center justify-center gap-1 text-[10px] text-neutral-500"><Clock size={9} />{t.h}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Áudios de abordagem (por turno) */}
      <div>
        <h3 className="mb-1 text-sm font-semibold text-white">Áudios de abordagem</h3>
        <p className="mb-3 text-xs text-neutral-500">
          Marque o turno de cada áudio. A automação sorteia uma variante do áudio do turno atual (por SDR, se você definir um dono).
        </p>
        <AudiosManager onlyAbordagem />
      </div>
    </div>
  );
}
