"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AudioLines, Check, Loader2, Pencil, Trash2, Upload, X } from "lucide-react";
import { useTeamContext } from "@/lib/contexts/TeamContext";
import { getSupabase } from "@/lib/supabase/client";

type Snippet = {
  id: string;
  name: string;
  emoji: string | null;
  owner: string | null;
  urls: string[];
  active: boolean;
  ordem: number;
  turno: string | null;
  abordagem: boolean;
};

const EMOJI_PICKS = ["🌅", "☀️", "🌙", "👋", "💬", "🎤", "🔥", "✨"];
const TURNO_LABELS: Record<string, string> = { dia: "🌅 Dia", tarde: "☀️ Tarde", noite: "🌙 Noite" };

// Biblioteca de áudios da extensão (upload + gestão). Só admin. Sem TopBar —
// vive dentro da guia "Áudios" da página de Automações.
// onlyAbordagem: filtra/prioriza os áudios de abordagem (turno obrigatório).
export function AudiosManager({ onlyAbordagem = false }: { onlyAbordagem?: boolean } = {}) {
  const { isAdmin, members } = useTeamContext();

  const [snippets, setSnippets] = useState<Snippet[]>([]);
  const [loading, setLoading] = useState(true);

  // form
  const [name, setName] = useState("");
  const [emoji, setEmoji] = useState("🎤");
  const [owner, setOwner] = useState<string>(""); // "" = Todos
  const [turno, setTurno] = useState<string>(onlyAbordagem ? "dia" : "");
  const [abordagem, setAbordagem] = useState<boolean>(onlyAbordagem);
  const [files, setFiles] = useState<File[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);

  // Donos possíveis: Todos + cada pessoa que usa a extensão (SDR/Closer), sem repetir nome.
  const ownerOptions = useMemo(() => {
    const names = members
      .filter((m) => m.active && (m.role === "SDR" || m.role === "Closer") && m.name)
      .map((m) => m.name);
    return Array.from(new Set(names));
  }, [members]);

  const load = useCallback(async () => {
    setLoading(true);
    const { data } = await getSupabase()
      .from("audio_snippets")
      .select("id,name,emoji,owner,urls,active,ordem,turno,abordagem")
      .order("owner", { nullsFirst: true })
      .order("ordem");
    setSnippets((data as Snippet[]) ?? []);
    setLoading(false);
  }, []);

  async function updateSnippet(id: string, patch: Partial<Snippet>) {
    const snapshot = snippets;
    setSnippets((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
    // Escrita só via service_role (RLS da 040) → vai pela rota server. Reverte a UI se recusar.
    const res = await fetch("/api/audios/update", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, patch }),
    });
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      setSnippets(snapshot);
      alert("Não consegui salvar a edição: " + (j?.error || "erro"));
    }
  }

  useEffect(() => {
    load();
  }, [load]);

  function pickFiles(list: FileList | null) {
    if (!list) return;
    const arr = Array.from(list).slice(0, 3); // no máximo 3 variantes
    setFiles(arr);
  }

  async function handleSave() {
    setError(null);
    setOkMsg(null);
    if (!name.trim()) return setError("Dá um nome pro áudio (ex: Abordagem — bom dia).");
    if (files.length === 0) return setError("Selecione de 1 a 3 arquivos de áudio.");
    if (abordagem && !turno) return setError("Escolha o turno (Dia, Tarde ou Noite) do áudio de abordagem.");

    setSaving(true);
    try {
      const supa = getSupabase();
      const folder = (owner || "todos").toLowerCase().replace(/[^a-z0-9]+/g, "-");
      const urls: string[] = [];
      for (const file of files) {
        const ext = (file.name.split(".").pop() || "ogg").toLowerCase();
        const path = `${folder}/${crypto.randomUUID()}.${ext}`;
        const up = await supa.storage.from("audios").upload(path, file, {
          contentType: file.type || "audio/ogg",
          upsert: false,
        });
        if (up.error) throw new Error("Falha no upload: " + up.error.message);
        const { data: pub } = supa.storage.from("audios").getPublicUrl(path);
        urls.push(pub.publicUrl);
      }

      const res = await fetch("/api/audios/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), emoji, owner: owner || null, urls, turno: turno || null, abordagem }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || "Erro ao salvar.");

      setOkMsg(`Áudio "${name.trim()}" salvo com ${urls.length} variante(s).`);
      setName("");
      setFiles([]);
      setEmoji("🎤");
      setOwner("");
      setTurno(onlyAbordagem ? "dia" : "");
      setAbordagem(onlyAbordagem);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro inesperado.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(s: Snippet) {
    if (!confirm(`Excluir o áudio "${s.name}"? Isso apaga as ${s.urls.length} variante(s).`)) return;
    const res = await fetch("/api/audios/delete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: s.id }),
    });
    if (res.ok) setSnippets((prev) => prev.filter((x) => x.id !== s.id));
    else alert("Erro ao excluir.");
  }

  if (!isAdmin) {
    return (
      <div className="mx-auto max-w-2xl rounded-xl border border-white/10 bg-white/[0.03] p-6 text-sm text-neutral-400">
        Só o administrador gerencia a biblioteca de áudios.
      </div>
    );
  }

  const ownerLabel = (o: string | null) => (o ? o : "Todos");
  const shown = onlyAbordagem ? snippets.filter((s) => s.abordagem) : snippets;
  const grouped = groupByOwner(shown);

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      {/* ---- Novo áudio ---- */}
      <section className="rounded-xl border border-white/10 bg-white/[0.03] p-5">
        <div className="mb-4 flex items-center gap-2">
          <AudioLines className="h-5 w-5 text-[#f5c518]" />
          <h2 className="text-base font-semibold text-white">Novo áudio</h2>
        </div>

        <p className="mb-4 text-xs leading-relaxed text-neutral-400">
          Suba de <strong>1 a 3 variantes</strong> do mesmo áudio (mesma mensagem, gravada/velocidade
          um pouco diferente). A extensão manda uma variante aleatória a cada envio — assim não é o
          mesmo arquivo toda vez (mitiga o risco de bloqueio).
        </p>

        {/* nome */}
        <label className="mb-1 block text-xs font-medium text-neutral-300">Nome</label>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Ex: Abordagem — bom dia"
          className="mb-4 w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-sm text-white outline-none focus:border-[#f5c518]/50"
        />

        {/* emoji */}
        <label className="mb-1 block text-xs font-medium text-neutral-300">Ícone</label>
        <div className="mb-4 flex flex-wrap gap-1.5">
          {EMOJI_PICKS.map((em) => (
            <button
              key={em}
              type="button"
              onClick={() => setEmoji(em)}
              className={`h-9 w-9 rounded-lg border text-lg ${
                emoji === em ? "border-[#f5c518] bg-[#f5c518]/10" : "border-white/10 bg-black/40"
              }`}
            >
              {em}
            </button>
          ))}
        </div>

        {/* dono */}
        <label className="mb-1 block text-xs font-medium text-neutral-300">Aparece para</label>
        <select
          value={owner}
          onChange={(e) => setOwner(e.target.value)}
          className="mb-4 w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-sm text-white outline-none focus:border-[#f5c518]/50"
        >
          <option value="">Todos</option>
          {ownerOptions.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>

        {/* abordagem (automação) + turno */}
        <label className="mb-2 flex cursor-pointer items-center gap-2 text-xs font-medium text-neutral-300">
          <input type="checkbox" checked={abordagem} onChange={(e) => setAbordagem(e.target.checked)} className="h-4 w-4 accent-[#f5c518]" />
          Usar na automação de <b className="text-[#f5c518]">abordagem</b> (envio automático quando o lead entra)
        </label>
        {abordagem && (
          <div className="mb-4">
            <label className="mb-1 block text-xs font-medium text-neutral-300">Turno *</label>
            <div className="flex flex-wrap gap-1.5">
              {(["dia", "tarde", "noite"] as const).map((t) => (
                <button key={t} type="button" onClick={() => setTurno(t)}
                  className={`rounded-lg border px-3 py-1.5 text-xs ${turno === t ? "border-[#f5c518] bg-[#f5c518]/10 text-[#f5c518]" : "border-white/10 bg-black/40 text-neutral-300"}`}>
                  {TURNO_LABELS[t]}
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-[10px] text-neutral-500">Dia 09h–12h · Tarde 12h–18h · Noite 18h–09h</p>
          </div>
        )}

        {/* arquivos */}
        <label className="mb-1 block text-xs font-medium text-neutral-300">
          Arquivos de áudio (até 3)
        </label>
        <label className="mb-2 flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-white/20 bg-black/40 px-3 py-4 text-sm text-neutral-300 hover:border-[#f5c518]/40">
          <Upload className="h-4 w-4" />
          Escolher arquivos (.ogg, .mp3, .m4a…)
          <input
            type="file"
            accept="audio/*"
            multiple
            className="hidden"
            onChange={(e) => pickFiles(e.target.files)}
          />
        </label>
        {files.length > 0 && (
          <ul className="mb-3 space-y-1">
            {files.map((f, i) => (
              <li key={i} className="flex items-center justify-between rounded-md bg-white/5 px-2.5 py-1.5 text-xs text-neutral-300">
                <span className="truncate">🎵 {f.name}</span>
                <button
                  type="button"
                  onClick={() => setFiles((prev) => prev.filter((_, j) => j !== i))}
                  className="ml-2 text-neutral-500 hover:text-red-400"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}

        {error && <div className="mb-3 rounded-md bg-red-500/10 px-3 py-2 text-xs text-red-400">{error}</div>}
        {okMsg && (
          <div className="mb-3 flex items-center gap-1.5 rounded-md bg-emerald-500/10 px-3 py-2 text-xs text-emerald-400">
            <Check className="h-3.5 w-3.5" /> {okMsg}
          </div>
        )}

        <button
          onClick={handleSave}
          disabled={saving}
          className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#f5c518] px-4 py-2.5 text-sm font-semibold text-black hover:bg-[#ffd633] disabled:opacity-60"
        >
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
          {saving ? "Salvando…" : "Salvar áudio"}
        </button>
      </section>

      {/* ---- Biblioteca ---- */}
      <section className="rounded-xl border border-white/10 bg-white/[0.03] p-5">
        <h2 className="mb-4 text-base font-semibold text-white">Biblioteca</h2>
        {loading ? (
          <div className="flex items-center gap-2 text-sm text-neutral-400">
            <Loader2 className="h-4 w-4 animate-spin" /> Carregando…
          </div>
        ) : snippets.length === 0 ? (
          <p className="text-sm text-neutral-400">Nenhum áudio ainda. Sobe o primeiro acima. 👆</p>
        ) : (
          <div className="space-y-5">
            {grouped.map(([o, list]) => (
              <div key={o ?? "todos"}>
                <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-neutral-500">
                  {ownerLabel(o)}
                </div>
                <ul className="space-y-2">
                  {list.map((s) => (
                    <SnippetItem key={s.id} s={s} ownerOptions={ownerOptions} onUpdate={updateSnippet} onDelete={handleDelete} />
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

// Item da biblioteca: modo leitura + painel de edição (nome, ícone, dono,
// turno/abordagem) e toggle Ativo/Inativo. Admin tem autonomia total aqui.
function SnippetItem({ s, ownerOptions, onUpdate, onDelete }: {
  s: Snippet;
  ownerOptions: string[];
  onUpdate: (id: string, patch: Partial<Snippet>) => void;
  onDelete: (s: Snippet) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [d, setD] = useState({ name: s.name, emoji: s.emoji ?? "🎤", owner: s.owner ?? "", turno: s.turno ?? "", abordagem: s.abordagem });

  function start() {
    setD({ name: s.name, emoji: s.emoji ?? "🎤", owner: s.owner ?? "", turno: s.turno ?? "", abordagem: s.abordagem });
    setEditing(true);
  }
  function save() {
    onUpdate(s.id, { name: d.name.trim() || s.name, emoji: d.emoji, owner: d.owner || null, turno: d.turno || null, abordagem: d.abordagem });
    setEditing(false);
  }

  return (
    <li className={`rounded-lg border border-white/10 bg-black/30 px-3 py-2.5 ${s.active ? "" : "opacity-60"}`}>
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 truncate text-sm text-white">
            <span className="truncate">{s.emoji ? s.emoji + " " : "🎤 "}{s.name}</span>
            {s.turno && <span className="shrink-0 rounded bg-[#f5c518]/15 px-1.5 py-0.5 text-[10px] font-medium text-[#f5c518]">{TURNO_LABELS[s.turno] ?? s.turno}</span>}
            {s.abordagem && <span className="shrink-0 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">abordagem</span>}
            {!s.active && <span className="shrink-0 rounded bg-neutral-600/30 px-1.5 py-0.5 text-[10px] font-medium text-neutral-400">inativo</span>}
          </div>
          <div className="text-[11px] text-neutral-500">
            {s.urls.length} variante{s.urls.length > 1 ? "s" : ""} · {s.owner || "Todos"}
          </div>
        </div>
        <div className="ml-3 flex shrink-0 items-center gap-1.5">
          <button
            onClick={() => onUpdate(s.id, { active: !s.active })}
            title={s.active ? "Desativar (some da extensão)" : "Ativar"}
            className={`rounded-md px-2 py-1 text-[11px] font-medium ${s.active ? "bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25" : "bg-neutral-700/40 text-neutral-400 hover:bg-neutral-700/60"}`}
          >
            {s.active ? "Ativo" : "Inativo"}
          </button>
          <button onClick={() => (editing ? setEditing(false) : start())} title="Editar" className="rounded-md p-1.5 text-neutral-400 hover:bg-white/5 hover:text-white">
            <Pencil className="h-4 w-4" />
          </button>
          <button onClick={() => onDelete(s)} className="rounded-md p-1.5 text-neutral-500 hover:bg-red-500/10 hover:text-red-400" title="Excluir">
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </div>

      {editing && (
        <div className="mt-3 space-y-3 border-t border-white/10 pt-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-neutral-300">Nome</label>
            <input value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })}
              className="w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-sm text-white outline-none focus:border-[#f5c518]/50" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-neutral-300">Ícone</label>
            <div className="flex flex-wrap gap-1.5">
              {EMOJI_PICKS.map((em) => (
                <button key={em} type="button" onClick={() => setD({ ...d, emoji: em })}
                  className={`h-8 w-8 rounded-lg border text-base ${d.emoji === em ? "border-[#f5c518] bg-[#f5c518]/10" : "border-white/10 bg-black/40"}`}>{em}</button>
              ))}
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-neutral-300">Aparece para</label>
            <select value={d.owner} onChange={(e) => setD({ ...d, owner: e.target.value })}
              className="w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-sm text-white outline-none focus:border-[#f5c518]/50">
              <option value="">Todos</option>
              {ownerOptions.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-neutral-300">Turno / abordagem</label>
            <div className="flex flex-wrap items-center gap-1.5">
              {(["dia", "tarde", "noite"] as const).map((t) => (
                <button key={t} type="button" onClick={() => setD({ ...d, turno: t, abordagem: true })}
                  className={`rounded-lg border px-2.5 py-1 text-[11px] ${d.turno === t ? "border-[#f5c518] bg-[#f5c518]/10 text-[#f5c518]" : "border-white/10 bg-black/40 text-neutral-300"}`}>{TURNO_LABELS[t]}</button>
              ))}
              <button type="button" onClick={() => setD({ ...d, turno: "", abordagem: false })}
                className="rounded-lg border border-white/10 bg-black/40 px-2.5 py-1 text-[11px] text-neutral-400">— sem turno —</button>
            </div>
            <label className="mt-2 flex cursor-pointer items-center gap-2 text-[11px] text-neutral-300">
              <input type="checkbox" checked={d.abordagem} onChange={(e) => setD({ ...d, abordagem: e.target.checked })} className="h-4 w-4 accent-[#f5c518]" />
              Usar na automação de abordagem
            </label>
          </div>
          <div className="flex gap-2">
            <button onClick={save} className="flex-1 rounded-lg bg-[#f5c518] px-3 py-2 text-sm font-semibold text-black hover:bg-[#ffd633]">Salvar alterações</button>
            <button onClick={() => setEditing(false)} className="rounded-lg border border-white/10 px-3 py-2 text-sm text-neutral-300 hover:bg-white/5">Cancelar</button>
          </div>
        </div>
      )}
    </li>
  );
}

function groupByOwner(snippets: Snippet[]): [string | null, Snippet[]][] {
  const map = new Map<string | null, Snippet[]>();
  for (const s of snippets) {
    const key = s.owner ?? null;
    if (!map.has(key)) map.set(key, []);
    map.get(key)!.push(s);
  }
  // "Todos" (null) primeiro
  return Array.from(map.entries()).sort((a, b) => {
    if (a[0] === null) return -1;
    if (b[0] === null) return 1;
    return a[0].localeCompare(b[0]);
  });
}
