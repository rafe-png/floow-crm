"use client";

import { useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import { AudioPlayer } from "@/components/ui/AudioPlayer";
import { getSupabase } from "@/lib/supabase/client";

// Gravação de ligação anexada a um evento do histórico (lead_events tipo='ligacao').
// O bucket `call-recordings` é privado → buscamos uma URL assinada (válida ~1h) na
// hora de tocar. Player com seek + velocidade (AudioPlayer).
export type CallRecording = { name?: string; path?: string; url?: string; durationMs?: number; descricao?: string };

export function CallRecordingPlayer({ rec, eventId, canDelete }: { rec: CallRecording; eventId: string; canDelete: boolean }) {
  const [url, setUrl] = useState<string | null>(null);
  const [err, setErr] = useState(false);
  const [gone, setGone] = useState(false);
  const [deleting, setDeleting] = useState(false);

  async function del() {
    if (!confirm("Excluir esta gravação? O áudio some do card do lead e do Backlog. O registro da ligação continua.")) return;
    setDeleting(true);
    const r = await fetch("/api/recordings/delete", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ eventId }),
    });
    const j = await r.json().catch(() => ({}));
    setDeleting(false);
    if (!r.ok) { alert("Não consegui excluir: " + (j?.error || "erro")); return; }
    setGone(true);
  }

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!rec.path) { setUrl(rec.url ?? null); return; }
      const { data, error } = await getSupabase().storage.from("call-recordings").createSignedUrl(rec.path, 3600);
      if (cancelled) return;
      if (error || !data?.signedUrl) { setErr(true); return; }
      setUrl(data.signedUrl);
    })();
    return () => { cancelled = true; };
  }, [rec.path, rec.url]);

  const dur = rec.durationMs ? Math.round(rec.durationMs / 1000) : null;
  const durTxt = dur != null ? (dur >= 60 ? `${Math.floor(dur / 60)}m${String(dur % 60).padStart(2, "0")}s` : `${dur}s`) : null;

  if (gone) return null;

  return (
    <div className="mt-1.5 rounded-lg border border-zinc-800 bg-zinc-950/60 p-2">
      <div className="mb-1 flex items-center gap-1.5 text-[11px] text-zinc-300">
        <span>🎙️</span>
        <span className="min-w-0 flex-1 truncate" title={rec.name}>{rec.name || "Gravação da ligação"}</span>
        {durTxt && <span className="shrink-0 tabular-nums text-zinc-500">{durTxt}</span>}
        {canDelete && (
          <button
            onClick={del}
            disabled={deleting}
            title="Excluir gravação"
            className="shrink-0 text-zinc-600 hover:text-rose-400 disabled:opacity-50"
          >
            <Trash2 size={12} />
          </button>
        )}
      </div>
      {rec.descricao && <p className="mb-1 text-[11px] italic text-zinc-400">“{rec.descricao}”</p>}
      {err ? (
        <p className="text-[10px] text-rose-400">Não foi possível carregar a gravação.</p>
      ) : url ? (
        <AudioPlayer src={url} durationMs={rec.durationMs} />
      ) : (
        <p className="text-[10px] text-zinc-500">Carregando áudio…</p>
      )}
    </div>
  );
}
