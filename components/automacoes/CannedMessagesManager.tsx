"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, ChevronDown, ChevronUp, Copy, Film, Loader2, MessageSquareText, Pencil, Plus, Trash2, X } from "lucide-react";
import { useTeamContext } from "@/lib/contexts/TeamContext";
import { getSupabase } from "@/lib/supabase/client";

type Msg = {
  id: string;
  title: string;
  content: string | null;
  video_url: string | null; // null = mensagem de texto (copia); preenchido = vídeo (envia)
  owner: string | null;
  ordem: number;
  active: boolean;
};

// Mensagens prontas (texto) — gerenciadas pelo admin. Na extensão aparecem pelo
// título e, ao clicar, COPIAM o texto (não enviam). Vive na guia "Mensagens
// prontas" de Automações.
export function CannedMessagesManager() {
  const { isAdmin, members } = useTeamContext();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<Msg | null>(null); // null = fechado; {id:""} = novo

  const ownerOptions = useMemo(() => {
    const names = members
      .filter((m) => m.active && (m.role === "SDR" || m.role === "Closer") && m.name)
      .map((m) => m.name);
    return Array.from(new Set(names));
  }, [members]);

  const load = useCallback(async () => {
    const { data } = await getSupabase().from("canned_messages").select("*").order("ordem").order("created_at");
    setMsgs((data as Msg[]) ?? []);
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
    const ch = getSupabase()
      .channel("canned-msgs")
      .on("postgres_changes", { event: "*", schema: "public", table: "canned_messages" }, () => load())
      .subscribe();
    return () => { getSupabase().removeChannel(ch); };
  }, [load]);

  async function remove(m: Msg) {
    if (!confirm(`Excluir a mensagem "${m.title}"?`)) return;
    await getSupabase().from("canned_messages").delete().eq("id", m.id);
    // Best-effort: apaga o vídeo órfão do Storage (não trava a exclusão se falhar).
    if (m.video_url) {
      const path = m.video_url.split("/canned-videos/")[1];
      if (path) await getSupabase().storage.from("canned-videos").remove([path]).catch(() => {});
    }
  }
  async function toggleActive(m: Msg) {
    await getSupabase().from("canned_messages").update({ active: !m.active }).eq("id", m.id);
  }
  async function reorder(m: Msg, dir: -1 | 1) {
    const sorted = [...msgs].sort((a, b) => a.ordem - b.ordem);
    const idx = sorted.findIndex((x) => x.id === m.id);
    const swap = sorted[idx + dir];
    if (!swap) return;
    await Promise.all([
      getSupabase().from("canned_messages").update({ ordem: swap.ordem }).eq("id", m.id),
      getSupabase().from("canned_messages").update({ ordem: m.ordem }).eq("id", swap.id),
    ]);
  }

  if (!isAdmin) {
    return <p className="mx-auto max-w-2xl text-sm text-zinc-400">🔒 Só o administrador gerencia as mensagens prontas.</p>;
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#f5c518]/10 text-[#f5c518]"><MessageSquareText size={18} /></span>
          <div>
            <h2 className="text-lg font-bold leading-tight text-zinc-100">Mensagens prontas</h2>
            <p className="text-xs text-zinc-500">Aparecem na extensão pelo título. Só texto → copia; com vídeo → envia o vídeo pro lead.</p>
          </div>
        </div>
        <button
          onClick={() => setEditing({ id: "", title: "", content: "", video_url: null, owner: null, ordem: (msgs.at(-1)?.ordem ?? 0) + 1, active: true })}
          className="flex items-center gap-1.5 rounded-md bg-[#f5c518] px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-[#ffd633]"
        >
          <Plus size={14} /> Nova mensagem
        </button>
      </div>

      {loading ? (
        <p className="text-xs text-zinc-500">Carregando…</p>
      ) : msgs.length === 0 ? (
        <div className="rounded-xl border border-dashed border-zinc-800 bg-zinc-950/40 p-8 text-center text-sm text-zinc-500">
          Nenhuma mensagem ainda. Clique em <b className="text-zinc-300">Nova mensagem</b> pra colar a primeira.
        </div>
      ) : (
        <div className="space-y-2">
          {[...msgs].sort((a, b) => a.ordem - b.ordem).map((m, i, arr) => (
            <div key={m.id} className={`rounded-xl border border-zinc-800 bg-zinc-950/60 p-3 ${m.active ? "" : "opacity-60"}`}>
              <div className="flex items-start gap-2">
                <div className="flex shrink-0 flex-col">
                  <button onClick={() => reorder(m, -1)} disabled={i === 0} className="p-0.5 text-zinc-600 hover:text-zinc-300 disabled:opacity-30"><ChevronUp size={13} /></button>
                  <button onClick={() => reorder(m, 1)} disabled={i === arr.length - 1} className="p-0.5 text-zinc-600 hover:text-zinc-300 disabled:opacity-30"><ChevronDown size={13} /></button>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-semibold text-zinc-100">{m.title}</span>
                    {m.video_url && <span className="shrink-0 rounded bg-[#f5c518]/15 px-1.5 py-0.5 text-[9px] font-semibold text-[#f5c518]">🎬 vídeo</span>}
                    {m.owner && <span className="shrink-0 rounded bg-zinc-800 px-1.5 py-0.5 text-[9px] font-medium text-zinc-400">{m.owner}</span>}
                    {!m.active && <span className="shrink-0 rounded bg-zinc-800 px-1.5 py-0.5 text-[9px] font-medium text-zinc-500">inativa</span>}
                  </div>
                  {m.video_url ? (
                    <video src={m.video_url} controls preload="metadata" className="mt-1.5 max-h-40 w-full rounded-lg border border-zinc-800 bg-black" />
                  ) : null}
                  {m.content ? <p className="mt-1 line-clamp-3 whitespace-pre-wrap text-xs text-zinc-400">{m.content}</p> : null}
                </div>
                <div className="flex shrink-0 items-center gap-0.5">
                  <button onClick={() => toggleActive(m)} title={m.active ? "Desativar" : "Ativar"} className={`p-1 ${m.active ? "text-emerald-400" : "text-zinc-600"} hover:text-zinc-200`}><Check size={14} /></button>
                  <button onClick={() => setEditing(m)} title="Editar" className="p-1 text-zinc-500 hover:text-zinc-200"><Pencil size={13} /></button>
                  <button onClick={() => remove(m)} title="Excluir" className="p-1 text-zinc-600 hover:text-rose-400"><Trash2 size={13} /></button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {editing && (
        <MessageEditor
          initial={editing}
          ownerOptions={ownerOptions}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

// Limite do WhatsApp pra vídeo é ~16MB; deixo uma folga e barro antes do upload.
const MAX_VIDEO_MB = 16;

function MessageEditor({ initial, ownerOptions, onClose }: { initial: Msg; ownerOptions: string[]; onClose: () => void }) {
  const [title, setTitle] = useState(initial.title);
  const [content, setContent] = useState(initial.content ?? "");
  const [owner, setOwner] = useState(initial.owner ?? "");
  const [videoUrl, setVideoUrl] = useState<string | null>(initial.video_url);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // Prévia local do arquivo escolhido (antes de subir).
  const localPreview = useMemo(() => (videoFile ? URL.createObjectURL(videoFile) : null), [videoFile]);
  useEffect(() => () => { if (localPreview) URL.revokeObjectURL(localPreview); }, [localPreview]);

  const hasVideo = !!videoFile || !!videoUrl;

  function pickVideo(f: File | null) {
    setErr(null);
    if (!f) { setVideoFile(null); return; }
    if (!f.type.startsWith("video/")) { setErr("Escolha um arquivo de vídeo (mp4)."); return; }
    if (f.size > MAX_VIDEO_MB * 1024 * 1024) { setErr(`Vídeo muito grande (máx. ${MAX_VIDEO_MB}MB — limite do WhatsApp).`); return; }
    setVideoFile(f);
    setVideoUrl(null); // substitui o vídeo anterior, se tinha
  }

  async function save() {
    if (!title.trim()) { setErr("Dá um título pra mensagem (é o rótulo do botão)."); return; }
    if (!content.trim() && !hasVideo) { setErr("Preencha a mensagem ou anexe um vídeo."); return; }
    setSaving(true); setErr(null);
    try {
      const sb = getSupabase();

      // Sobe o vídeo novo (se trocou/adicionou) e pega a URL pública.
      let finalVideoUrl = videoUrl;
      if (videoFile) {
        const ext = (videoFile.name.split(".").pop() || "mp4").toLowerCase();
        const path = `${(owner || "todos").toLowerCase().replace(/[^a-z0-9]+/g, "-")}/${crypto.randomUUID()}.${ext}`;
        const up = await sb.storage.from("canned-videos").upload(path, videoFile, {
          contentType: videoFile.type || "video/mp4",
          upsert: false,
        });
        if (up.error) throw new Error("Falha no upload do vídeo: " + up.error.message);
        finalVideoUrl = sb.storage.from("canned-videos").getPublicUrl(path).data.publicUrl;
      }

      const patch = {
        title: title.trim(),
        content: content.trim() || null,
        video_url: finalVideoUrl,
        owner: owner || null,
      };
      const { error } = initial.id
        ? await sb.from("canned_messages").update(patch).eq("id", initial.id)
        : await sb.from("canned_messages").insert({ ...patch, ordem: initial.ordem, active: true });
      if (error) throw new Error(error.message);
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Erro ao salvar.");
    } finally {
      setSaving(false);
    }
  }

  const previewSrc = localPreview || videoUrl;

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" onClick={onClose}>
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-zinc-800 bg-zinc-950 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <header className="sticky top-0 flex items-center justify-between border-b border-zinc-800 bg-zinc-950 px-5 py-3">
          <h3 className="text-base font-semibold text-zinc-100">{initial.id ? "Editar mensagem" : "Nova mensagem"}</h3>
          <button onClick={onClose} className="text-zinc-500 hover:text-zinc-200"><X size={18} /></button>
        </header>
        <div className="space-y-3 px-5 py-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-400">Título (o que aparece na extensão)</label>
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ex: Proposta enviada" maxLength={60}
              className="w-full rounded-md border border-zinc-800 bg-[#0f1218] px-3 py-2 text-sm text-zinc-100 outline-none focus:border-[#f5c518]" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-400">
              Mensagem {hasVideo ? <span className="text-zinc-500">(opcional — vira a legenda do vídeo)</span> : <span className="text-zinc-500">(cole aqui)</span>}
            </label>
            <textarea value={content} onChange={(e) => setContent(e.target.value)} rows={hasVideo ? 3 : 7} placeholder={hasVideo ? "Legenda do vídeo (opcional)…" : "Cole a mensagem pronta…"}
              className="w-full resize-y rounded-md border border-zinc-800 bg-[#0f1218] px-3 py-2 text-sm text-zinc-100 outline-none focus:border-[#f5c518]" />
          </div>

          {/* Vídeo (opcional) — com vídeo, o botão da extensão ENVIA ao invés de copiar. */}
          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-400">Vídeo (opcional · mp4 · máx. {MAX_VIDEO_MB}MB)</label>
            {previewSrc ? (
              <div className="space-y-2 rounded-md border border-zinc-800 bg-[#0f1218] p-2">
                <video src={previewSrc} controls preload="metadata" className="max-h-52 w-full rounded bg-black" />
                <div className="flex items-center justify-between">
                  <span className="truncate text-[11px] text-zinc-500">{videoFile ? videoFile.name : "vídeo salvo"}</span>
                  <button onClick={() => { setVideoFile(null); setVideoUrl(null); }}
                    className="flex items-center gap-1 rounded px-2 py-1 text-[11px] text-rose-400 hover:bg-rose-500/10">
                    <Trash2 size={12} /> Remover vídeo
                  </button>
                </div>
              </div>
            ) : (
              <label className="flex cursor-pointer items-center justify-center gap-2 rounded-md border border-dashed border-zinc-700 bg-[#0f1218] px-3 py-4 text-sm text-zinc-400 hover:border-[#f5c518] hover:text-zinc-200">
                <Film size={16} /> Anexar vídeo mp4
                <input type="file" accept="video/mp4,video/*" className="hidden"
                  onChange={(e) => pickVideo(e.target.files?.[0] ?? null)} />
              </label>
            )}
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-400">Quem vê (opcional)</label>
            <select value={owner} onChange={(e) => setOwner(e.target.value)}
              className="w-full rounded-md border border-zinc-800 bg-[#0f1218] px-3 py-2 text-sm text-zinc-300 outline-none focus:border-[#f5c518]">
              <option value="">Todos</option>
              {ownerOptions.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </div>
          {err && <p className="text-xs text-rose-400">{err}</p>}
        </div>
        <footer className="sticky bottom-0 flex items-center justify-end gap-2 border-t border-zinc-800 bg-zinc-950 px-5 py-3">
          <button onClick={onClose} className="rounded-md border border-zinc-800 px-4 py-2 text-sm text-zinc-300 hover:border-zinc-700">Cancelar</button>
          <button onClick={save} disabled={saving} className="flex items-center gap-1.5 rounded-md bg-[#f5c518] px-4 py-2 text-sm font-semibold text-zinc-950 hover:bg-[#ffd633] disabled:opacity-50">
            {saving ? <Loader2 size={14} className="animate-spin" /> : <Copy size={14} />} Salvar
          </button>
        </footer>
      </div>
    </div>
  );
}
