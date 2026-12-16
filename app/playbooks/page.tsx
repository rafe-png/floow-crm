"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import {
  Bold, Check, ChevronDown, ChevronUp, Eye, Italic, List, ListChecks,
  Plus, Quote, Save, Trash2, X, Heading, Minus, BookOpen, FileText, Brain, Network, Pencil, FolderPlus, Tag,
} from "lucide-react";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { TopBar } from "@/components/layout/TopBar";
import { Markdown } from "@/components/playbooks/Markdown";
import { Mermaid } from "@/components/playbooks/Mermaid";
import { GraphEditor, isGraphJson } from "@/components/playbooks/GraphEditor";

// Editor Notion (BlockNote) só no cliente — evita SSR do ProseMirror.
const NotionEditor = dynamic(() => import("@/components/playbooks/NotionEditor").then((m) => m.NotionEditor), {
  ssr: false,
  loading: () => <div className="flex h-full items-center justify-center text-sm text-zinc-600">Abrindo editor…</div>,
});
import { useTeamContext } from "@/lib/contexts/TeamContext";
import { getSupabase } from "@/lib/supabase/client";
import type { Playbook, PlaybookTipo } from "@/lib/types";

const TABS: { tipo: PlaybookTipo; label: string; icon: typeof FileText; hint: string }[] = [
  { tipo: "documento", label: "Documentos", icon: FileText, hint: "Playbooks e scripts em texto" },
  { tipo: "mapa_mental", label: "Mapa mental", icon: Brain, hint: "Processos em mapa mental (Mermaid)" },
  { tipo: "organograma", label: "Organograma", icon: Network, hint: "Funil e fluxos visuais (Mermaid)" },
];

// Modelos padrão ao criar um item novo em cada guia.
const NEW_BODY: Record<PlaybookTipo, string> = {
  documento: "",
  mapa_mental: '{"nodes":[],"edges":[]}',
  organograma: '{"nodes":[],"edges":[]}',
};

const tipoOf = (p: Playbook): PlaybookTipo => (p.tipo ?? "documento");

type Marcador = { id: string; name: string; ordem: number };

export default function PlaybooksPage() {
  const { isAdmin, currentMember } = useTeamContext();
  const [items, setItems] = useState<Playbook[]>([]);
  const [marcadores, setMarcadores] = useState<Marcador[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<PlaybookTipo>("documento");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [preview, setPreview] = useState(false);
  const [docMode, setDocMode] = useState<"notion" | "md">("notion"); // editor de documentos

  // Campos em edição.
  const [fTitle, setFTitle] = useState("");
  const [fEmoji, setFEmoji] = useState("");
  const [fCat, setFCat] = useState("");
  const [fBody, setFBody] = useState("");
  const [saving, setSaving] = useState(false);
  const taRef = useRef<HTMLTextAreaElement>(null);

  const load = useCallback(async () => {
    const { data } = await getSupabase()
      .from("playbooks")
      .select("*")
      .order("categoria", { nullsFirst: true })
      .order("ordem");
    setItems((data as Playbook[]) ?? []);
    setLoading(false);
  }, []);

  const loadMarcadores = useCallback(async () => {
    const { data } = await getSupabase().from("playbook_marcadores").select("*").order("ordem").order("name");
    setMarcadores((data as Marcador[]) ?? []);
  }, []);

  useEffect(() => {
    load();
    loadMarcadores();
    const ch = getSupabase()
      .channel("playbooks-page")
      .on("postgres_changes", { event: "*", schema: "public", table: "playbooks" }, () => { if (!editing) load(); })
      .on("postgres_changes", { event: "*", schema: "public", table: "playbook_marcadores" }, () => loadMarcadores())
      .subscribe();
    return () => { getSupabase().removeChannel(ch); };
  }, [load, loadMarcadores, editing]);

  // Itens da guia ativa.
  const tabItems = useMemo(() => items.filter((p) => tipoOf(p) === tab), [items, tab]);
  const isDoc = tab === "documento";

  const selected = useMemo(
    () => tabItems.find((p) => p.id === selectedId) ?? tabItems[0] ?? null,
    [tabItems, selectedId],
  );

  // Documentos agrupados por MARCADOR (inclui marcadores vazios + "Outros" p/ órfãos).
  const docGroups = useMemo(() => {
    const byCat = new Map<string, Playbook[]>();
    for (const p of tabItems) { const k = p.categoria || ""; if (!byCat.has(k)) byCat.set(k, []); byCat.get(k)!.push(p); }
    const known = new Set(marcadores.map((m) => m.name));
    const out: { name: string; id: string | null; docs: Playbook[] }[] = marcadores.map((m) => ({ name: m.name, id: m.id, docs: byCat.get(m.name) ?? [] }));
    const orphan: Playbook[] = [];
    for (const [k, arr] of byCat) if (k && !known.has(k)) orphan.push(...arr);
    if (orphan.length) out.push({ name: "Outros", id: null, docs: orphan });
    return out;
  }, [tabItems, marcadores]);

  function switchTab(t: PlaybookTipo) {
    setTab(t); setEditing(false); setSelectedId(null);
  }

  function startEdit(p: Playbook) {
    setFTitle(p.title); setFEmoji(p.emoji ?? ""); setFCat(p.categoria ?? ""); setFBody(p.conteudo);
    setEditing(true); setPreview(false);
  }

  async function handleSave() {
    if (!selected) return;
    if (!fTitle.trim()) return;
    setSaving(true);
    const patch = {
      title: fTitle.trim(), emoji: fEmoji.trim() || null, categoria: isDoc ? (fCat.trim() || null) : null,
      conteudo: fBody, updated_by: currentMember?.name ?? null,
    };
    const { error } = await getSupabase().from("playbooks").update(patch).eq("id", selected.id);
    setSaving(false);
    if (error) { alert("Erro ao salvar: " + error.message); return; }
    setEditing(false);
    load();
  }

  async function handleCreate(marcadorName?: string) {
    const maxOrder = tabItems.reduce((m, p) => Math.max(m, p.ordem), 0);
    const label = TABS.find((t) => t.tipo === tab)!.label;
    const cat = marcadorName ?? selected?.categoria ?? marcadores[0]?.name ?? "FUNDAMENTOS";
    const { data, error } = await getSupabase()
      .from("playbooks")
      .insert({
        title: isDoc ? "Novo documento" : `Novo ${label.toLowerCase()}`,
        emoji: isDoc ? null : tab === "mapa_mental" ? "🧠" : "🗺️",
        categoria: isDoc ? cat : null,
        conteudo: NEW_BODY[tab], tipo: tab, ordem: maxOrder + 1, updated_by: currentMember?.name ?? null,
      })
      .select()
      .single();
    if (error) { alert("Erro: " + error.message); return; }
    const p = data as Playbook;
    setItems((prev) => [...prev, p]);
    setSelectedId(p.id);
    startEdit(p);
  }

  // ---- Marcadores (categorias gerenciáveis) — só admin ----
  async function createMarcador() {
    const name = prompt("Nome do novo marcador (ex: SDR):")?.trim();
    if (!name) return;
    const maxOrder = marcadores.reduce((m, x) => Math.max(m, x.ordem), 0);
    const { error } = await getSupabase().from("playbook_marcadores").insert({ name, ordem: maxOrder + 1 });
    if (error) { alert(/duplicate|unique/i.test(error.message) ? "Já existe um marcador com esse nome." : "Erro: " + error.message); return; }
    loadMarcadores();
  }
  async function renameMarcador(m: Marcador) {
    const name = prompt("Renomear marcador:", m.name)?.trim();
    if (!name || name === m.name) return;
    const { error } = await getSupabase().from("playbook_marcadores").update({ name }).eq("id", m.id);
    if (error) { alert(/duplicate|unique/i.test(error.message) ? "Já existe um marcador com esse nome." : "Erro: " + error.message); return; }
    // Move os documentos daquele marcador pro novo nome.
    await getSupabase().from("playbooks").update({ categoria: name }).eq("categoria", m.name);
    await Promise.all([loadMarcadores(), load()]);
  }
  async function deleteMarcador(m: Marcador) {
    const count = items.filter((p) => tipoOf(p) === "documento" && (p.categoria || "") === m.name).length;
    if (count > 0) { alert(`O marcador "${m.name}" tem ${count} documento(s). Mova ou exclua os documentos antes de excluir o marcador.`); return; }
    if (!confirm(`Excluir o marcador "${m.name}"?`)) return;
    const { error } = await getSupabase().from("playbook_marcadores").delete().eq("id", m.id);
    if (error) { alert("Erro: " + error.message); return; }
    loadMarcadores();
  }

  async function handleDelete(p: Playbook) {
    if (!confirm(`Excluir "${p.title}"?`)) return;
    await getSupabase().from("playbooks").delete().eq("id", p.id);
    setItems((prev) => prev.filter((x) => x.id !== p.id));
    if (selectedId === p.id) setSelectedId(null);
    setEditing(false);
  }

  async function reorder(p: Playbook, dir: -1 | 1) {
    const cat = isDoc ? (p.categoria || "Geral") : "";
    const same = tabItems.filter((x) => (isDoc ? (x.categoria || "Geral") : "") === cat).sort((a, b) => a.ordem - b.ordem);
    const idx = same.findIndex((x) => x.id === p.id);
    const swap = same[idx + dir];
    if (!swap) return;
    await getSupabase().from("playbooks").update({ ordem: swap.ordem }).eq("id", p.id);
    await getSupabase().from("playbooks").update({ ordem: p.ordem }).eq("id", swap.id);
    load();
  }

  // Toolbar do editor (Markdown): insere na posição do cursor.
  function wrap(before: string, after = before) {
    const ta = taRef.current; if (!ta) return;
    const s = ta.selectionStart, e = ta.selectionEnd;
    const sel = fBody.slice(s, e) || "texto";
    const next = fBody.slice(0, s) + before + sel + after + fBody.slice(e);
    setFBody(next);
    setTimeout(() => { ta.focus(); ta.selectionStart = s + before.length; ta.selectionEnd = s + before.length + sel.length; }, 0);
  }
  function linePrefix(prefix: string) {
    const ta = taRef.current; if (!ta) return;
    const s = ta.selectionStart;
    const lineStart = fBody.lastIndexOf("\n", s - 1) + 1;
    const next = fBody.slice(0, lineStart) + prefix + fBody.slice(lineStart);
    setFBody(next);
    setTimeout(() => { ta.focus(); ta.selectionStart = ta.selectionEnd = s + prefix.length; }, 0);
  }

  const activeTab = TABS.find((t) => t.tipo === tab)!;

  // Linha de um item na sidebar (documento ou diagrama).
  function docRow(p: Playbook, i: number, arr: Playbook[]) {
    const active = p.id === selected?.id;
    return (
      <div key={p.id} className={`group flex items-center gap-1 rounded-md ${active ? "bg-[#f5c518]/10" : "hover:bg-zinc-900"}`}>
        <button
          onClick={() => { setSelectedId(p.id); setEditing(false); }}
          className={`flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-left text-sm ${active ? "text-[#f5c518]" : "text-zinc-300"}`}
        >
          <span className="shrink-0">{p.emoji || (isDoc ? "📄" : tab === "mapa_mental" ? "🧠" : "🗺️")}</span>
          <span className="truncate">{p.title}</span>
        </button>
        {isAdmin && (
          <div className="flex shrink-0 items-center opacity-0 transition-opacity group-hover:opacity-100">
            <button onClick={() => reorder(p, -1)} disabled={i === 0} title="Subir" className="p-0.5 text-zinc-600 hover:text-zinc-300 disabled:opacity-30"><ChevronUp size={13} /></button>
            <button onClick={() => reorder(p, 1)} disabled={i === arr.length - 1} title="Descer" className="p-0.5 text-zinc-600 hover:text-zinc-300 disabled:opacity-30"><ChevronDown size={13} /></button>
          </div>
        )}
      </div>
    );
  }

  return (
    <>
      <TopBar title="Playbooks" />

      {/* Guias: Documentos · Mapa mental · Organograma */}
      <div className="flex items-center gap-1 border-b border-zinc-900 bg-zinc-950/40 px-3">
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = t.tipo === tab;
          return (
            <button
              key={t.tipo}
              onClick={() => switchTab(t.tipo)}
              title={t.hint}
              className={`flex items-center gap-2 border-b-2 px-3.5 py-2.5 text-sm transition-colors ${
                active ? "border-[#f5c518] text-[#f5c518]" : "border-transparent text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <Icon size={15} strokeWidth={active ? 2.5 : 2} />
              {t.label}
            </button>
          );
        })}
      </div>

      <div className="flex flex-1 overflow-hidden">
        {/* Sidebar de itens da guia */}
        <aside className="flex w-60 shrink-0 flex-col border-r border-zinc-900 bg-zinc-950/40">
          <div className="flex items-center justify-between px-3 py-2.5">
            <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-500">
              <BookOpen size={13} /> {activeTab.label}
            </span>
            {isAdmin && (
              isDoc ? (
                <button onClick={createMarcador} title="Novo marcador" className="flex items-center gap-1 rounded-md px-1.5 py-1 text-[10px] font-medium text-zinc-400 hover:bg-zinc-900 hover:text-[#f5c518]">
                  <FolderPlus size={14} /> Marcador
                </button>
              ) : (
                <button onClick={() => handleCreate()} title={`Novo em ${activeTab.label}`} className="rounded-md p-1 text-zinc-400 hover:bg-zinc-900 hover:text-[#f5c518]">
                  <Plus size={15} />
                </button>
              )
            )}
          </div>
          <div className="flex-1 overflow-y-auto px-2 pb-4">
            {loading ? (
              <p className="px-2 text-xs text-zinc-600">Carregando…</p>
            ) : isDoc ? (
              /* ---- Documentos: agrupados por MARCADOR (com CRUD do marcador) ---- */
              docGroups.length === 0 ? (
                <p className="px-2 text-xs text-zinc-600">Nenhum marcador ainda.{isAdmin ? " Clique em “Marcador”." : ""}</p>
              ) : (
                docGroups.map((g) => (
                  <div key={g.id ?? g.name} className="mb-3">
                    <div className="group/mk flex items-center gap-1 px-1 py-1">
                      <Tag size={11} className="shrink-0 text-zinc-600" />
                      <span className="flex-1 truncate text-[10px] font-semibold uppercase tracking-wider text-zinc-500">{g.name}</span>
                      {isAdmin && g.id && (
                        <div className="flex shrink-0 items-center opacity-0 transition-opacity group-hover/mk:opacity-100">
                          <button onClick={() => handleCreate(g.name)} title="Novo documento aqui" className="p-0.5 text-zinc-500 hover:text-[#f5c518]"><Plus size={13} /></button>
                          <button onClick={() => renameMarcador({ id: g.id!, name: g.name, ordem: 0 })} title="Renomear marcador" className="p-0.5 text-zinc-600 hover:text-zinc-300"><Pencil size={11} /></button>
                          <button onClick={() => deleteMarcador({ id: g.id!, name: g.name, ordem: 0 })} title="Excluir marcador" className="p-0.5 text-zinc-600 hover:text-rose-400"><Trash2 size={11} /></button>
                        </div>
                      )}
                    </div>
                    {g.docs.length === 0 ? (
                      <p className="px-2 py-0.5 text-[10px] italic text-zinc-700">vazio</p>
                    ) : g.docs.map((p, i) => docRow(p, i, g.docs))}
                  </div>
                ))
              )
            ) : tabItems.length === 0 ? (
              <p className="px-2 text-xs text-zinc-600">Nada aqui ainda.{isAdmin ? " Clique em +" : ""}</p>
            ) : (
              /* ---- Mapa mental / Organograma: lista simples ---- */
              <div className="mb-3">{tabItems.map((p, i) => docRow(p, i, tabItems))}</div>
            )}
          </div>
        </aside>

        {/* Conteúdo */}
        <main className="flex-1 overflow-y-auto">
          {!selected ? (
            <div className="flex h-full items-center justify-center p-8 text-center text-sm text-zinc-500">
              {tabItems.length === 0 ? `Nada em ${activeTab.label} ainda.` : "Selecione um item à esquerda."}
            </div>
          ) : editing ? (
            /* ---- Editor (admin) ---- */
            <div className="mx-auto flex h-full max-w-5xl flex-col p-4 sm:p-6">
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <input value={fEmoji} onChange={(e) => setFEmoji(e.target.value)} placeholder="📄" maxLength={4}
                  className="w-14 rounded-md border border-zinc-800 bg-[#0f1218] px-2 py-2 text-center text-lg outline-none focus:border-[#f5c518]" />
                <input value={fTitle} onChange={(e) => setFTitle(e.target.value)} placeholder="Título"
                  className="min-w-0 flex-1 rounded-md border border-zinc-800 bg-[#0f1218] px-3 py-2 text-base font-semibold text-zinc-100 outline-none focus:border-[#f5c518]" />
                {isDoc && (
                  <select value={fCat} onChange={(e) => setFCat(e.target.value)}
                    className="w-44 rounded-md border border-zinc-800 bg-[#0f1218] px-3 py-2 text-sm text-zinc-300 outline-none focus:border-[#f5c518]">
                    <option value="">Sem marcador</option>
                    {marcadores.map((m) => (
                      <option key={m.id} value={m.name}>{m.name}</option>
                    ))}
                    {fCat && !marcadores.some((m) => m.name === fCat) && (
                      <option value={fCat}>{fCat}</option>
                    )}
                  </select>
                )}
              </div>

              {/* Alternador de editor (só documentos): Notion (WYSIWYG) ou Markdown */}
              {isDoc && (
                <div className="mb-2 flex items-center gap-1 self-start rounded-lg border border-zinc-800 bg-zinc-900/60 p-0.5 text-xs">
                  <button onClick={() => setDocMode("notion")}
                    className={`rounded-md px-2.5 py-1 font-medium ${docMode === "notion" ? "bg-[#f5c518] text-zinc-950" : "text-zinc-400 hover:text-zinc-200"}`}>
                    Notion
                  </button>
                  <button onClick={() => setDocMode("md")}
                    className={`rounded-md px-2.5 py-1 font-medium ${docMode === "md" ? "bg-[#f5c518] text-zinc-950" : "text-zinc-400 hover:text-zinc-200"}`}>
                    Markdown
                  </button>
                </div>
              )}

              {/* Toolbar Markdown (só documentos, modo Markdown) */}
              {isDoc && docMode === "md" && (
                <div className="mb-1 flex flex-wrap items-center gap-1 rounded-t-md border border-zinc-800 bg-zinc-900/60 px-2 py-1.5">
                  <TB title="Título (H2)" onClick={() => linePrefix("## ")}><Heading size={15} /></TB>
                  <TB title="Subtítulo (H3)" onClick={() => linePrefix("### ")}><span className="text-xs font-bold">H3</span></TB>
                  <span className="mx-1 h-4 w-px bg-zinc-800" />
                  <TB title="Negrito" onClick={() => wrap("**")}><Bold size={15} /></TB>
                  <TB title="Itálico" onClick={() => wrap("_")}><Italic size={15} /></TB>
                  <span className="mx-1 h-4 w-px bg-zinc-800" />
                  <TB title="Lista" onClick={() => linePrefix("- ")}><List size={15} /></TB>
                  <TB title="Checklist" onClick={() => linePrefix("- [ ] ")}><ListChecks size={15} /></TB>
                  <TB title="Citação/destaque" onClick={() => linePrefix("> ")}><Quote size={15} /></TB>
                  <TB title="Divisória" onClick={() => linePrefix("\n---\n")}><Minus size={15} /></TB>
                  <span className="ml-auto" />
                  <TB title={preview ? "Editar" : "Prévia"} onClick={() => setPreview((v) => !v)}><Eye size={15} className={preview ? "text-[#f5c518]" : ""} /></TB>
                </div>
              )}

              <div className="flex min-h-0 flex-1 gap-3">
                {/* Documentos — Notion (WYSIWYG) */}
                {isDoc && docMode === "notion" && (
                  <div className="min-h-0 flex-1">
                    <NotionEditor key={selected.id} initialMarkdown={fBody} onChange={setFBody} />
                  </div>
                )}
                {/* Documentos — Markdown cru */}
                {isDoc && docMode === "md" && !preview && (
                  <textarea ref={taRef} value={fBody} onChange={(e) => setFBody(e.target.value)}
                    placeholder={"Escreva em Markdown…\n\n## Seção\n- item\n- [ ] tarefa\n\n> Dica"}
                    className="min-h-0 flex-1 resize-none rounded-b-md border border-t-0 border-zinc-800 bg-[#0f1218] p-4 font-mono text-sm leading-relaxed text-zinc-200 outline-none focus:border-[#f5c518]" />
                )}
                {isDoc && docMode === "md" && preview && (
                  <div className="min-h-0 flex-1 overflow-y-auto rounded-b-md border border-t-0 border-zinc-800 bg-zinc-950/40 p-4">
                    <Markdown>{fBody}</Markdown>
                  </div>
                )}
                {/* Diagramas: editor visual arrastar-e-soltar. Mermaid legado como fallback. */}
                {!isDoc && (
                  <div className="min-h-0 flex-1">
                    {isGraphJson(fBody) || fBody.trim() === "" || fBody.trim().startsWith("{")
                      ? <GraphEditor value={fBody} onChange={setFBody} editable />
                      : <Mermaid code={fBody} />}
                  </div>
                )}
              </div>

              <div className="mt-3 flex items-center justify-between">
                <button onClick={() => handleDelete(selected)} className="flex items-center gap-1.5 rounded-md border border-rose-500/30 px-3 py-1.5 text-xs text-rose-300 hover:bg-rose-500/10">
                  <Trash2 size={13} /> Excluir
                </button>
                <div className="flex gap-2">
                  <button onClick={() => setEditing(false)} className="flex items-center gap-1.5 rounded-md px-4 py-1.5 text-sm text-zinc-400 hover:text-zinc-200">
                    <X size={14} /> Cancelar
                  </button>
                  <button onClick={handleSave} disabled={saving} className="flex items-center gap-1.5 rounded-md bg-[#f5c518] px-4 py-1.5 text-sm font-semibold text-zinc-950 hover:bg-[#ffd633] disabled:opacity-50">
                    <Save size={14} /> {saving ? "Salvando…" : "Salvar"}
                  </button>
                </div>
              </div>
            </div>
          ) : (
            /* ---- Leitura ---- */
            <article className={`mx-auto px-4 py-6 sm:px-8 sm:py-10 ${isDoc ? "max-w-3xl" : "flex h-full max-w-6xl flex-col"}`}>
              <div className="mb-1 flex items-start justify-between gap-3">
                <h1 className="flex items-center gap-3 text-3xl font-extrabold tracking-tight text-zinc-50">
                  <span>{selected.emoji || (isDoc ? "📄" : tab === "mapa_mental" ? "🧠" : "🗺️")}</span> {selected.title}
                </h1>
                {isAdmin && (
                  <button onClick={() => startEdit(selected)} className="mt-1 flex shrink-0 items-center gap-1.5 rounded-md border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-300 hover:border-[#f5c518]/40 hover:text-[#f5c518]">
                    <Check size={13} /> Editar
                  </button>
                )}
              </div>
              <p className={`text-[11px] text-zinc-600 ${isDoc ? "mb-6" : "mb-4"}`}>
                {selected.categoria ? `${selected.categoria} · ` : ""}
                atualizado {format(new Date(selected.updated_at), "d 'de' MMM 'às' HH:mm", { locale: ptBR })}
                {selected.updated_by ? ` por ${selected.updated_by}` : ""}
              </p>
              {isDoc ? (
                <Markdown>{selected.conteudo}</Markdown>
              ) : (
                <div className="min-h-0 flex-1">
                  {isGraphJson(selected.conteudo)
                    ? <GraphEditor value={selected.conteudo} editable={false} />
                    : <Mermaid code={selected.conteudo} />}
                </div>
              )}
            </article>
          )}
        </main>
      </div>
    </>
  );
}

function TB({ title, onClick, children }: { title: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" title={title} onClick={onClick}
      className="flex h-7 min-w-7 items-center justify-center rounded px-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100">
      {children}
    </button>
  );
}
