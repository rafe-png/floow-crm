"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft, Check, Download, ExternalLink, FileText, Film, Folder, FolderPlus, Image as ImageIcon, ImagePlus, Link2, Loader2,
  MessageSquareQuote, Music, Play, Plus, Trash2, Upload, X, Library, ChevronRight,
} from "lucide-react";
import { TopBar } from "@/components/layout/TopBar";
import { useTeamContext } from "@/lib/contexts/TeamContext";
import { getSupabase } from "@/lib/supabase/client";
import { FOLLOWUP_MODELS, modelBgUrl, type FollowupModel } from "@/components/materiais/followupModels";
import { FollowupGenerator } from "@/components/materiais/FollowupGenerator";

type MatTipo = "video" | "imagem" | "pdf" | "audio" | "link" | "depoimento";
type Material = {
  id: string; titulo: string; descricao: string | null; tipo: MatTipo | null;
  url: string | null; categoria: string | null; ordem: number; updated_by: string | null; created_at: string;
};

const TIPOS: { key: MatTipo; label: string; icon: typeof Film }[] = [
  { key: "video", label: "Vídeo", icon: Film },
  { key: "imagem", label: "Imagem", icon: ImageIcon },
  { key: "pdf", label: "PDF", icon: FileText },
  { key: "audio", label: "Áudio", icon: Music },
  { key: "depoimento", label: "Depoimento", icon: MessageSquareQuote },
  { key: "link", label: "Link", icon: Link2 },
];
const tipoMeta = (t: MatTipo | null) => TIPOS.find((x) => x.key === t) ?? TIPOS[5];
function tipoFromFile(f: File): MatTipo {
  const m = f.type;
  if (m.startsWith("video/")) return "video";
  if (m.startsWith("image/")) return "imagem";
  if (m.startsWith("audio/")) return "audio";
  if (m === "application/pdf") return "pdf";
  return "link";
}

type Section = null | "followup" | "biblioteca";

export default function MateriaisPage() {
  const { isAdmin } = useTeamContext();
  const [section, setSection] = useState<Section>(null);
  const [model, setModel] = useState<FollowupModel | null>(null);

  return (
    <>
      <TopBar title="Materiais e mídias" />
      <main className="flex-1 overflow-y-auto px-4 py-6 sm:px-6">
        {section === null && <Hub onPick={setSection} />}
        {section === "biblioteca" && <Biblioteca isAdmin={isAdmin} onBack={() => setSection(null)} />}
        {section === "followup" && (
          <FollowupSection isAdmin={isAdmin} onBack={() => setSection(null)} onOpen={setModel} />
        )}
      </main>
      {model && <FollowupGenerator model={model} onClose={() => setModel(null)} />}
    </>
  );
}

/* ---------- Hub: cards no centro (estilo Notion) ---------- */
function Hub({ onPick }: { onPick: (s: Section) => void }) {
  const CARDS = [
    { key: "followup" as const, emoji: "📸", title: "Follow-up criativo", desc: "Gere imagens de follow-up com o nome/foto do cliente." },
    { key: "biblioteca" as const, emoji: "🗂️", title: "Biblioteca", desc: "Depoimentos, vídeos, provas sociais e PDFs do time." },
  ];
  return (
    <div className="mx-auto flex min-h-[60vh] max-w-3xl flex-col items-center justify-center">
      <h2 className="mb-1 text-center text-lg font-semibold text-white">O que você precisa?</h2>
      <p className="mb-8 text-center text-sm text-neutral-500">Escolha uma seção pra começar.</p>
      <div className="grid w-full gap-4 sm:grid-cols-2">
        {CARDS.map((c) => (
          <button key={c.key} onClick={() => onPick(c.key)}
            className="group flex flex-col items-start gap-2 rounded-2xl border border-white/10 bg-white/[0.03] p-6 text-left transition hover:border-[#f5c518]/40 hover:bg-white/[0.05]">
            <span className="text-3xl">{c.emoji}</span>
            <span className="flex items-center gap-1.5 text-base font-semibold text-white">
              {c.title} <ChevronRight size={16} className="text-zinc-600 transition group-hover:translate-x-0.5 group-hover:text-[#f5c518]" />
            </span>
            <span className="text-sm text-neutral-400">{c.desc}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

/* ---------- Follow-up: grade de modelos ---------- */
function FollowupSection({ isAdmin, onBack, onOpen }: { isAdmin: boolean; onBack: () => void; onOpen: (m: FollowupModel) => void }) {
  return (
    <div className="mx-auto max-w-4xl">
      <BackBar onBack={onBack} label="Follow-up criativo" />
      <p className="mb-5 text-sm text-neutral-400">Escolha um modelo. Você sobe a foto do cliente e baixa a arte pronta pra mandar no WhatsApp.</p>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {FOLLOWUP_MODELS.map((m, i) => (
          <button key={m.id} onClick={() => onOpen(m)}
            className="group overflow-hidden rounded-xl border border-white/10 bg-black/30 text-left transition hover:border-[#f5c518]/40">
            <ModelThumb model={m} />
            <div className="p-3">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-neutral-500">Modelo {i + 1}</div>
              <div className="text-sm font-medium text-white">{m.nome}</div>
              <div className="mt-0.5 line-clamp-2 text-xs text-neutral-400">{m.descricao}</div>
            </div>
          </button>
        ))}
      </div>
      {!isAdmin && (
        <p className="mt-4 text-xs text-neutral-600">Se algum modelo aparecer sem imagem, peça pro admin subir a arte.</p>
      )}
    </div>
  );
}

function ModelThumb({ model }: { model: FollowupModel }) {
  const [err, setErr] = useState(false);
  if (err) {
    return (
      <div className="flex aspect-square w-full items-center justify-center bg-[#1B1D20]">
        <ImagePlus size={30} className="text-zinc-700" />
      </div>
    );
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={modelBgUrl(model.bgPath, model.bgVer)} alt={model.nome} onError={() => setErr(true)} className="aspect-square w-full object-cover transition group-hover:scale-[1.02]" />;
}

/* ---------- Biblioteca: upload + lista (o que já existia) ---------- */
const MAX_UPLOAD = 50 * 1024 * 1024; // 50 MB — teto do Storage

// Extrai o ID de um link do Google Drive (vários formatos) e do YouTube.
function driveId(url: string): string | null {
  for (const p of [/\/file\/d\/([-\w]{20,})/, /[?&]id=([-\w]{20,})/, /\/d\/([-\w]{20,})/]) {
    const m = url.match(p); if (m) return m[1];
  }
  return null;
}
function ytId(url: string): string | null {
  const m = url.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|shorts\/|live\/))([-\w]{11})/);
  return m ? m[1] : null;
}

type Folder = { id: string; name: string; parent_id: string | null; created_at: string };

function Biblioteca({ isAdmin, onBack }: { isAdmin: boolean; onBack: () => void }) {
  const { currentMember } = useTeamContext();
  const [folders, setFolders] = useState<Folder[]>([]);
  const [items, setItems] = useState<Material[]>([]);
  const [loading, setLoading] = useState(true);
  const [path, setPath] = useState<{ id: string; name: string }[]>([]); // trilha de pastas (vazio = raiz)
  const [adding, setAdding] = useState(false);
  const [viewing, setViewing] = useState<Material | null>(null);

  const currentId = path.length ? path[path.length - 1].id : null;

  const [titulo, setTitulo] = useState("");
  const [descricao, setDescricao] = useState("");
  const [tipo, setTipo] = useState<MatTipo>("video");
  const [file, setFile] = useState<File | null>(null);
  const [url, setUrl] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async (folderId: string | null) => {
    setLoading(true);
    const supa = getSupabase();
    const fq = supa.from("materiais_folders").select("id,name,parent_id,created_at").order("name");
    const iq = supa.from("materiais").select("*").order("created_at");
    const [{ data: fd }, { data: md }] = await Promise.all([
      folderId ? fq.eq("parent_id", folderId) : fq.is("parent_id", null),
      folderId ? iq.eq("folder_id", folderId) : iq.is("folder_id", null),
    ]);
    setFolders((fd as Folder[]) ?? []);
    setItems((md as Material[]) ?? []);
    setLoading(false);
  }, []);

  useEffect(() => {
    load(currentId);
    const ch = getSupabase().channel("materiais-page")
      .on("postgres_changes", { event: "*", schema: "public", table: "materiais" }, () => load(currentId))
      .on("postgres_changes", { event: "*", schema: "public", table: "materiais_folders" }, () => load(currentId))
      .subscribe();
    return () => { getSupabase().removeChannel(ch); };
  }, [load, currentId]);

  function resetForm() { setTitulo(""); setDescricao(""); setTipo("video"); setFile(null); setUrl(""); setError(null); if (fileRef.current) fileRef.current.value = ""; }
  function pickFile(f: File | null) {
    setFile(f);
    if (f) {
      setTipo(tipoFromFile(f));
      if (!titulo.trim()) setTitulo(f.name.replace(/\.[^.]+$/, ""));
      setError(f.size > MAX_UPLOAD ? `Arquivo de ${(f.size / 1048576).toFixed(0)} MB — acima do limite de 50 MB. Use o link (Drive/YouTube) pra vídeos grandes.` : null);
    } else { setError(null); }
  }

  function enterFolder(f: Folder) { setPath((p) => [...p, { id: f.id, name: f.name }]); setAdding(false); }
  function goTo(i: number) { setPath((p) => p.slice(0, i + 1)); setAdding(false); }
  function goRoot() { setPath([]); setAdding(false); }

  async function newFolder() {
    const name = window.prompt("Nome da nova pasta:")?.trim();
    if (!name) return;
    const { error: e } = await getSupabase().from("materiais_folders").insert({ name, parent_id: currentId, created_by: currentMember?.name ?? null });
    if (e) alert("Erro ao criar pasta: " + e.message); else load(currentId);
  }

  async function deleteFolder(f: Folder) {
    const supa = getSupabase();
    const [{ count: subs }, { count: mats }] = await Promise.all([
      supa.from("materiais_folders").select("id", { count: "exact", head: true }).eq("parent_id", f.id),
      supa.from("materiais").select("id", { count: "exact", head: true }).eq("folder_id", f.id),
    ]);
    if ((subs ?? 0) > 0 || (mats ?? 0) > 0) { alert("A pasta não está vazia. Esvazie (mova/exclua o que está dentro) antes de excluí-la."); return; }
    if (!confirm(`Excluir a pasta "${f.name}"?`)) return;
    await supa.from("materiais_folders").delete().eq("id", f.id);
    load(currentId);
  }

  async function handleSave() {
    setError(null);
    if (!titulo.trim()) return setError("Dá um título pro material.");
    if (!file && !url.trim()) return setError("Suba um arquivo ou cole um link.");
    if (file && file.size > MAX_UPLOAD) {
      return setError(`Este arquivo tem ${(file.size / 1048576).toFixed(0)} MB, e o limite de upload é 50 MB. Pra vídeos grandes, suba no Google Drive/YouTube e cole o link no campo ao lado.`);
    }
    setSaving(true);
    try {
      const supa = getSupabase();
      let finalUrl = url.trim();
      if (file) {
        const ext = (file.name.split(".").pop() || "bin").toLowerCase();
        const p = `lib/${crypto.randomUUID()}.${ext}`;
        const up = await supa.storage.from("materiais").upload(p, file, { contentType: file.type || "application/octet-stream", upsert: false });
        if (up.error) throw new Error("Falha no upload: " + up.error.message);
        finalUrl = supa.storage.from("materiais").getPublicUrl(p).data.publicUrl;
      }
      const { error: insErr } = await supa.from("materiais").insert({
        titulo: titulo.trim(), descricao: descricao.trim() || null, tipo, url: finalUrl,
        folder_id: currentId, ordem: 0, updated_by: currentMember?.name ?? null,
      });
      if (insErr) throw new Error(insErr.message);
      resetForm(); setAdding(false); await load(currentId);
    } catch (e) { setError(e instanceof Error ? e.message : "Erro inesperado."); } finally { setSaving(false); }
  }

  async function handleDelete(m: Material) {
    if (!confirm(`Excluir "${m.titulo}"?`)) return;
    const supa = getSupabase();
    if (m.url && m.url.includes("/materiais/")) {
      const p = m.url.split("/materiais/")[1]?.split("?")[0];
      if (p) await supa.storage.from("materiais").remove([decodeURIComponent(p)]);
    }
    await supa.from("materiais").delete().eq("id", m.id);
    setItems((prev) => prev.filter((x) => x.id !== m.id));
  }

  const empty = folders.length === 0 && items.length === 0;

  return (
    <div className="mx-auto max-w-4xl">
      {/* Trilha (breadcrumb) + ações */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1 text-sm text-neutral-400">
          <button onClick={onBack} className="flex items-center gap-1 hover:text-white"><ArrowLeft size={15} /> Materiais</button>
          <span className="text-neutral-600">/</span>
          <button onClick={goRoot} className={path.length ? "hover:text-white" : "font-medium text-white"}>Biblioteca</button>
          {path.map((f, i) => (
            <span key={f.id} className="flex items-center gap-1">
              <span className="text-neutral-600">/</span>
              <button onClick={() => goTo(i)} className={i === path.length - 1 ? "max-w-[160px] truncate font-medium text-white" : "max-w-[120px] truncate hover:text-white"}>{f.name}</button>
            </span>
          ))}
        </div>
        {isAdmin && !adding && (
          <div className="flex gap-2">
            <button onClick={newFolder} className="flex items-center gap-1.5 rounded-lg border border-white/15 px-3 py-2 text-sm text-neutral-200 hover:border-[#f5c518]/40 hover:text-[#f5c518]"><FolderPlus size={16} /> Pasta</button>
            <button onClick={() => setAdding(true)} className="flex items-center gap-1.5 rounded-lg bg-[#f5c518] px-3 py-2 text-sm font-semibold text-zinc-950 hover:bg-[#ffd633]"><Plus size={16} /> Material</button>
          </div>
        )}
      </div>

      {isAdmin && adding && (
        <section className="mb-6 rounded-xl border border-white/10 bg-white/[0.03] p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-base font-semibold text-white"><Library size={18} className="text-[#f5c518]" /> Novo material {path.length ? <span className="text-xs font-normal text-neutral-500">em “{path[path.length - 1].name}”</span> : null}</h2>
            <button onClick={() => { setAdding(false); resetForm(); }} className="rounded-md p-1 text-neutral-500 hover:bg-white/5 hover:text-white"><X size={16} /></button>
          </div>
          <label className="mb-1 block text-xs font-medium text-neutral-300">Título</label>
          <input value={titulo} onChange={(e) => setTitulo(e.target.value)} placeholder="Ex: Depoimento — Marca X" className="w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-sm text-white outline-none focus:border-[#f5c518]/50" />
          <label className="mb-1 mt-4 block text-xs font-medium text-neutral-300">Descrição (opcional)</label>
          <input value={descricao} onChange={(e) => setDescricao(e.target.value)} placeholder="Contexto de quando usar" className="w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-sm text-white outline-none focus:border-[#f5c518]/50" />
          <label className="mb-1 mt-4 block text-xs font-medium text-neutral-300">Tipo</label>
          <div className="mb-4 flex flex-wrap gap-1.5">
            {TIPOS.map((t) => { const Icon = t.icon; return (
              <button key={t.key} type="button" onClick={() => setTipo(t.key)} className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs ${tipo === t.key ? "border-[#f5c518] bg-[#f5c518]/10 text-[#f5c518]" : "border-white/10 bg-black/40 text-neutral-300"}`}><Icon size={13} /> {t.label}</button>
            ); })}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-neutral-300">Arquivo</label>
              <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-white/20 bg-black/40 px-3 py-3 text-sm text-neutral-300 hover:border-[#f5c518]/40">
                <Upload size={15} /> {file ? "Trocar arquivo" : "Escolher arquivo"}
                <input ref={fileRef} type="file" className="hidden" onChange={(e) => pickFile(e.target.files?.[0] ?? null)} />
              </label>
              {file && (<div className="mt-1.5 flex items-center justify-between rounded-md bg-white/5 px-2.5 py-1.5 text-xs text-neutral-300"><span className="truncate">📎 {file.name} <span className="text-neutral-500">({(file.size / 1048576).toFixed(1)} MB)</span></span><button onClick={() => pickFile(null)} className="ml-2 text-neutral-500 hover:text-red-400"><X size={13} /></button></div>)}
              <p className="mt-1.5 text-[10px] text-neutral-500">Máx. 50 MB. Vídeo maior? Suba no Drive/YouTube e cole o link ao lado →</p>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-neutral-300">…ou link (YouTube, Drive, etc.)</label>
              <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" disabled={!!file} className="w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-sm text-white outline-none focus:border-[#f5c518]/50 disabled:opacity-40" />
            </div>
          </div>
          {error && <div className="mt-3 rounded-md bg-red-500/10 px-3 py-2 text-xs text-red-400">{error}</div>}
          <button onClick={handleSave} disabled={saving} className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg bg-[#f5c518] px-4 py-2.5 text-sm font-semibold text-black hover:bg-[#ffd633] disabled:opacity-60">
            {saving ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />} {saving ? "Salvando…" : "Salvar material"}
          </button>
        </section>
      )}

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-neutral-400"><Loader2 size={16} className="animate-spin" /> Carregando…</div>
      ) : empty ? (
        <div className="rounded-xl border border-dashed border-white/15 bg-white/[0.02] p-10 text-center">
          <Folder size={26} className="mx-auto mb-2 text-neutral-600" />
          <p className="text-sm text-neutral-400">Pasta vazia.{isAdmin ? " Crie uma pasta ou suba um material. 👆" : ""}</p>
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {/* Pastas primeiro */}
          {folders.map((f) => (
            <div key={f.id} className="group flex items-center gap-2 rounded-xl border border-white/10 bg-black/30 p-3 hover:border-[#f5c518]/30">
              <button onClick={() => enterFolder(f)} className="flex min-w-0 flex-1 items-center gap-2 text-left">
                <Folder size={20} className="shrink-0 text-[#f5c518]" />
                <span className="truncate text-sm font-medium text-white">{f.name}</span>
              </button>
              {isAdmin && (
                <button onClick={() => deleteFolder(f)} title="Excluir pasta" className="shrink-0 rounded-md p-1 text-neutral-600 opacity-0 transition hover:bg-red-500/10 hover:text-red-400 group-hover:opacity-100"><Trash2 size={14} /></button>
              )}
            </div>
          ))}
          {/* Materiais */}
          {items.map((m) => {
            const meta = tipoMeta(m.tipo); const Icon = meta.icon; const isImg = m.tipo === "imagem" && m.url;
            return (
              <div key={m.id} className="group flex flex-col overflow-hidden rounded-xl border border-white/10 bg-black/30">
                <button onClick={() => setViewing(m)} className="flex flex-1 flex-col text-left">
                  {isImg && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={m.url!} alt={m.titulo} className="h-28 w-full object-cover" />
                  )}
                  <div className="flex flex-1 items-start justify-between gap-2 p-3">
                    <div className="min-w-0">
                      <div className="mb-0.5 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-neutral-500"><Icon size={12} /> {meta.label}</div>
                      <div className="truncate text-sm font-medium text-white">{m.titulo}</div>
                      {m.descricao && <div className="mt-0.5 line-clamp-2 text-xs text-neutral-400">{m.descricao}</div>}
                    </div>
                    {isAdmin && (<span onClick={(e) => { e.stopPropagation(); handleDelete(m); }} title="Excluir" className="shrink-0 cursor-pointer rounded-md p-1.5 text-neutral-600 opacity-0 transition hover:bg-red-500/10 hover:text-red-400 group-hover:opacity-100"><Trash2 size={15} /></span>)}
                  </div>
                </button>
                {m.url && (<button onClick={() => setViewing(m)} className="flex items-center justify-center gap-1.5 border-t border-white/10 py-2 text-xs font-medium text-[#f5c518] hover:bg-[#f5c518]/5"><Play size={13} /> Ver / baixar</button>)}
              </div>
            );
          })}
        </div>
      )}

      {viewing && <MaterialViewer m={viewing} onClose={() => setViewing(null)} />}
    </div>
  );
}

// Visualizador: toca/mostra o material DENTRO do CRM + baixar + abrir original.
function MaterialViewer({ m, onClose }: { m: Material; onClose: () => void }) {
  const url = m.url || "";
  const dId = driveId(url);
  const yId = ytId(url);
  const lower = url.toLowerCase();
  const isImg = m.tipo === "imagem" || /\.(png|jpe?g|webp|gif|bmp)(\?|$)/.test(lower);
  const isVid = m.tipo === "video" || /\.(mp4|webm|mov|m4v|ogv)(\?|$)/.test(lower);
  const isAudio = m.tipo === "audio" || /\.(mp3|ogg|m4a|wav|aac)(\?|$)/.test(lower);
  const isPdf = m.tipo === "pdf" || /\.pdf(\?|$)/.test(lower);
  const isStorage = url.includes("/storage/v1/object/public/");
  const download = dId
    ? `https://drive.google.com/uc?export=download&id=${dId}`
    : isStorage ? url + (url.includes("?") ? "&" : "?") + "download" : url;

  let body: React.ReactNode;
  if (dId) body = <iframe title={m.titulo} src={`https://drive.google.com/file/d/${dId}/preview`} className="h-full w-full" allow="autoplay" allowFullScreen />;
  else if (yId) body = <iframe title={m.titulo} src={`https://www.youtube.com/embed/${yId}`} className="h-full w-full" allow="autoplay; fullscreen; encrypted-media" allowFullScreen />;
  else if (isImg) { /* eslint-disable-next-line @next/next/no-img-element */ body = <img src={url} alt={m.titulo} className="max-h-full max-w-full object-contain" />; }
  else if (isVid) body = <video src={url} controls autoPlay className="max-h-full max-w-full" />;
  else if (isAudio) body = <audio src={url} controls autoPlay className="w-[min(560px,90vw)]" />;
  else if (isPdf) body = <iframe title={m.titulo} src={url} className="h-full w-full bg-white" />;
  else body = (
    <div className="p-8 text-center text-sm text-neutral-400">
      Não dá pra pré-visualizar esse tipo aqui.<br />Use “Abrir original”.
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black/80 backdrop-blur-sm sm:p-4" onClick={onClose}>
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden border-zinc-800 bg-[#141517] sm:rounded-2xl sm:border" onClick={(e) => e.stopPropagation()}>
        <header className="flex items-center justify-between gap-3 border-b border-zinc-800 px-4 py-2.5">
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold text-white">{m.titulo}</div>
            {m.descricao && <div className="truncate text-[11px] text-neutral-500">{m.descricao}</div>}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {url && (
              <a href={download} target="_blank" rel="noopener noreferrer"
                className="flex items-center gap-1.5 rounded-lg bg-[#f5c518] px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-[#ffd633]">
                <Download size={14} /> Baixar
              </a>
            )}
            {url && (
              <a href={url} target="_blank" rel="noopener noreferrer"
                className="hidden items-center gap-1.5 rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800 sm:flex">
                <ExternalLink size={13} /> Abrir original
              </a>
            )}
            <button onClick={onClose} className="rounded-md p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-white"><X size={18} /></button>
          </div>
        </header>
        <main className="flex min-h-0 flex-1 items-center justify-center overflow-auto bg-black p-2">{body}</main>
      </div>
    </div>
  );
}

function BackBar({ onBack, label, right }: { onBack: () => void; label: string; right?: React.ReactNode }) {
  return (
    <div className="mb-4 flex items-center justify-between gap-3">
      <button onClick={onBack} className="flex items-center gap-1.5 text-sm text-neutral-400 hover:text-white">
        <ArrowLeft size={16} /> Materiais <span className="text-neutral-600">/</span> <span className="text-white">{label}</span>
      </button>
      {right}
    </div>
  );
}
