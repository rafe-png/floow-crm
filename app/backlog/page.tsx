"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { Download, Mic, Play, RefreshCw, Trash2 } from "lucide-react";
import { TopBar } from "@/components/layout/TopBar";
import { AudioPlayer } from "@/components/ui/AudioPlayer";
import { getSupabase } from "@/lib/supabase/client";
import { useLeadsContext } from "@/lib/contexts/LeadsContext";
import { useTeamContext } from "@/lib/contexts/TeamContext";
import {
  CALL_OUTCOME_LABELS, STATUS_COLORS, STATUS_LABELS, STATUS_ORDER,
  type CallOutcome, type LeadEvent, type LeadStatus,
} from "@/lib/types";

type Recording = { name?: string; path?: string; url?: string; durationMs?: number; mime?: string; size?: number; descricao?: string };
type LeadLite = { nome: string; empresa: string | null; sdr: string | null; closer: string | null; status: LeadStatus };
type Row = {
  id: string;
  leadId: string;
  createdAt: string;
  outcome: string | null;
  by: string | null;
  rec: Recording;
};

export default function BacklogPage() {
  const { isAdmin, currentMember } = useTeamContext();
  const role = currentMember?.role;
  if (!isAdmin && role !== "SDR" && role !== "Closer") {
    return (
      <>
        <TopBar title="Backlog" />
        <main className="flex flex-1 items-center justify-center p-8">
          <div className="max-w-sm rounded-xl border border-zinc-800 bg-zinc-950/60 p-6 text-center text-sm text-zinc-400">
            🔒 Backlog de gravações disponível para a equipe comercial.
          </div>
        </main>
      </>
    );
  }
  return <BacklogInner isAdmin={isAdmin} />;
}

function BacklogInner({ isAdmin }: { isAdmin: boolean }) {
  const { leads } = useLeadsContext();
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [stage, setStage] = useState<LeadStatus | "todos">("todos");
  const [sdrFilter, setSdrFilter] = useState("");
  const [outcomeFilter, setOutcomeFilter] = useState("");
  const [query, setQuery] = useState("");

  const leadById = useMemo(() => {
    const m = new Map<string, LeadLite>();
    for (const l of leads) m.set(l.id, { nome: l.nome, empresa: l.empresa, sdr: l.sdr_responsavel, closer: l.closer_responsavel, status: l.status });
    return m;
  }, [leads]);

  const load = useCallback(async () => {
    setLoading(true);
    // Pagina os eventos de ligação e fica só com os que têm gravação anexada.
    const all: LeadEvent[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await getSupabase()
        .from("lead_events")
        .select("*")
        .eq("tipo", "ligacao")
        .order("created_at", { ascending: false })
        .range(from, from + 999);
      if (error) break;
      const page = (data ?? []) as LeadEvent[];
      all.push(...page);
      if (page.length < 1000) break;
    }
    const withRec: Row[] = [];
    for (const ev of all) {
      const rec = (ev.payload?.recording ?? null) as Recording | null;
      if (!rec || !rec.path) continue;
      withRec.push({
        id: ev.id,
        leadId: ev.lead_id,
        createdAt: ev.created_at,
        outcome: (ev.payload?.outcome as string) ?? null,
        by: (ev.payload?.by as string) ?? ev.actor_name ?? null,
        rec,
      });
    }
    setRows(withRec);
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  // Contagem por ETAPA — pela etapa ATUAL do lead de cada gravação (não por quem ligou).
  // Todos (admin e SDR/Closer) veem TODAS as gravações.
  const myRows = rows;

  const countByStage = useMemo(() => {
    const m = new Map<LeadStatus, number>();
    for (const r of myRows) {
      const st = leadById.get(r.leadId)?.status;
      if (st) m.set(st, (m.get(st) ?? 0) + 1);
    }
    return m;
  }, [myRows, leadById]);

  // SDRs (dono do lead) e resultados distintos, pros filtros.
  const sdrOptions = useMemo(() => {
    const s = new Set<string>();
    for (const r of rows) { const sdr = leadById.get(r.leadId)?.sdr; if (sdr) s.add(sdr); }
    return [...s].sort();
  }, [rows, leadById]);
  const outcomeOptions = useMemo(() => {
    const s = new Set<string>();
    for (const r of rows) if (r.outcome) s.add(r.outcome);
    return [...s];
  }, [rows]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return myRows.filter((r) => {
      const l = leadById.get(r.leadId);
      if (stage !== "todos" && l?.status !== stage) return false;
      if (sdrFilter && l?.sdr !== sdrFilter) return false;
      if (outcomeFilter && r.outcome !== outcomeFilter) return false;
      if (q) {
        const hit =
          (r.rec.name ?? "").toLowerCase().includes(q) ||
          (r.rec.descricao ?? "").toLowerCase().includes(q) ||
          (l?.empresa ?? "").toLowerCase().includes(q) ||
          (l?.nome ?? "").toLowerCase().includes(q) ||
          (r.by ?? "").toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [myRows, stage, sdrFilter, outcomeFilter, query, leadById]);

  // Medidor de espaço: soma o tamanho e a duração salvos em cada gravação.
  const usage = useMemo(() => {
    let bytes = 0, ms = 0;
    for (const r of myRows) { bytes += Number(r.rec.size ?? 0); ms += Number(r.rec.durationMs ?? 0); }
    return { bytes, ms, count: myRows.length };
  }, [myRows]);

  return (
    <>
      <TopBar title="Backlog" />

      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-900 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#f5c518]/10 text-[#f5c518]">
            <Mic size={18} />
          </span>
          <div>
            <h2 className="text-lg font-bold leading-tight text-zinc-100">Backlog de gravações</h2>
            <p className="text-xs text-zinc-500">Gravações de ligação, organizadas pela etapa atual do lead no funil.</p>
          </div>
        </div>
        <button
          onClick={load}
          className="flex items-center gap-1.5 rounded-md border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-300 hover:border-zinc-700 hover:text-zinc-100"
        >
          <RefreshCw size={13} /> Atualizar
        </button>
      </div>

      <main className="flex-1 overflow-y-auto px-4 py-5 sm:px-6">
        <div className="mx-auto max-w-4xl space-y-5">
          {/* Medidor de espaço das gravações */}
          {isAdmin && <StorageMeter bytes={usage.bytes} count={usage.count} ms={usage.ms} loading={loading} />}

          {/* Pastas por ETAPA do funil */}
          <div>
            <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">Pastas por etapa do funil</div>
            <div className="flex flex-wrap gap-2">
              <StageChip label="Todas" count={myRows.length} on={stage === "todos"} onClick={() => setStage("todos")} />
              {STATUS_ORDER.map((st) => (
                <StageChip
                  key={st}
                  label={STATUS_LABELS[st]}
                  count={countByStage.get(st) ?? 0}
                  dot={STATUS_COLORS[st].dot}
                  on={stage === st}
                  onClick={() => setStage(st)}
                />
              ))}
            </div>
          </div>

          {/* Filtros */}
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={sdrFilter}
              onChange={(e) => setSdrFilter(e.target.value)}
              className="rounded-lg border border-zinc-800 bg-[#0f1218] px-2.5 py-2 text-sm text-zinc-200 outline-none focus:border-[#f5c518]"
            >
              <option value="">SDR: todos</option>
              {sdrOptions.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
            <select
              value={outcomeFilter}
              onChange={(e) => setOutcomeFilter(e.target.value)}
              className="rounded-lg border border-zinc-800 bg-[#0f1218] px-2.5 py-2 text-sm text-zinc-200 outline-none focus:border-[#f5c518]"
            >
              <option value="">Resultado: todos</option>
              {outcomeOptions.map((o) => <option key={o} value={o}>{CALL_OUTCOME_LABELS[o as CallOutcome] ?? o}</option>)}
            </select>
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar por lead, empresa, descrição…"
              className="min-w-[180px] flex-1 rounded-lg border border-zinc-800 bg-[#0f1218] px-3 py-2 text-sm text-zinc-200 outline-none focus:border-[#f5c518]"
            />
          </div>

          {/* Lista */}
          {loading ? (
            <p className="rounded-xl border border-zinc-900 bg-zinc-950/60 p-8 text-center text-xs text-zinc-500">Carregando gravações…</p>
          ) : filtered.length === 0 ? (
            <p className="rounded-xl border border-zinc-900 bg-zinc-950/60 p-8 text-center text-xs text-zinc-500">
              {myRows.length === 0 ? "Nenhuma gravação salva ainda." : "Nenhuma gravação nesse filtro."}
            </p>
          ) : (
            <div className="space-y-2">
              {filtered.map((r) => (
                <RecordingRow key={r.id} row={r} lead={leadById.get(r.leadId)} onDeleted={() => setRows((prev) => prev.filter((x) => x.id !== r.id))} />
              ))}
            </div>
          )}
        </div>
      </main>
    </>
  );
}

function StageChip({ label, count, dot, on, onClick }: { label: string; count: number; dot?: string; on: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className={`flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs transition-colors ${
        on ? "border-[#f5c518]/60 bg-[#f5c518]/[0.08] text-[#f5c518]" : "border-zinc-800 bg-zinc-950/60 text-zinc-300 hover:border-zinc-700"
      }`}
    >
      {dot && <span className={`h-2 w-2 rounded-full ${dot}`} />}
      <span className="font-medium">{label}</span>
      <span className={`rounded-full px-1.5 py-0.5 text-[10px] tabular-nums ${on ? "bg-[#f5c518]/15" : "bg-zinc-800 text-zinc-400"}`}>{count}</span>
    </button>
  );
}

function RecordingRow({ row, lead, onDeleted }: { row: Row; lead?: LeadLite; onDeleted: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);

  async function del() {
    if (!confirm("Excluir esta gravação? O áudio some do card do lead e do Backlog. O registro da ligação continua.")) return;
    setDeleting(true);
    const r = await fetch("/api/recordings/delete", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ eventId: row.id }),
    });
    const j = await r.json().catch(() => ({}));
    setDeleting(false);
    if (!r.ok) { alert("Não consegui excluir: " + (j?.error || "erro")); return; }
    onDeleted();
  }

  const dur = row.rec.durationMs ? Math.round(row.rec.durationMs / 1000) : null;
  const durTxt = dur != null ? (dur >= 60 ? `${Math.floor(dur / 60)}m${String(dur % 60).padStart(2, "0")}s` : `${dur}s`) : null;
  const outcome = row.outcome ? (CALL_OUTCOME_LABELS[row.outcome as CallOutcome] ?? row.outcome) : null;
  const titulo = lead?.empresa || lead?.nome || row.rec.name || "Ligação";
  const sc = lead ? STATUS_COLORS[lead.status] : null;

  async function signed(download: boolean): Promise<string | null> {
    if (!row.rec.path) return row.rec.url ?? null;
    const opts = download ? { download: (row.rec.name || "gravacao") + fileExt(row.rec) } : undefined;
    const { data, error } = await getSupabase().storage.from("call-recordings").createSignedUrl(row.rec.path, 3600, opts);
    if (error || !data?.signedUrl) return null;
    return data.signedUrl;
  }

  async function togglePlay() {
    if (open) { setOpen(false); return; }
    if (!url) { setBusy(true); const u = await signed(false); setBusy(false); if (!u) return; setUrl(u); }
    setOpen(true);
  }

  async function download() {
    setBusy(true);
    const u = await signed(true);
    setBusy(false);
    if (!u) return;
    const a = document.createElement("a");
    a.href = u;
    a.download = (row.rec.name || "gravacao") + fileExt(row.rec);
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-3">
      <div className="flex items-center gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-zinc-900 text-[#f5c518]">🎙️</span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="truncate text-sm font-medium text-zinc-100" title={row.rec.name}>{titulo}</span>
            {lead && sc && (
              <span className={`shrink-0 rounded-full border px-1.5 py-0.5 text-[9px] font-medium ${sc.bg} ${sc.text} ${sc.border}`}>
                {STATUS_LABELS[lead.status]}
              </span>
            )}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-zinc-500">
            <span>{format(new Date(row.createdAt), "d MMM yyyy 'às' HH:mm", { locale: ptBR })}</span>
            {outcome && <><span>·</span><span className="text-zinc-400">{outcome}</span></>}
            {durTxt && <><span>·</span><span className="tabular-nums">{durTxt}</span></>}
            {row.by && <><span>·</span><span>{row.by}</span></>}
          </div>
          {row.rec.descricao && (
            <div className="mt-1 text-[11px] italic text-zinc-400" title={row.rec.descricao}>“{row.rec.descricao}”</div>
          )}
        </div>
        <button
          onClick={togglePlay}
          disabled={busy}
          className="flex shrink-0 items-center gap-1 rounded-md border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-200 hover:border-zinc-700 disabled:opacity-50"
        >
          <Play size={13} /> {open ? "Fechar" : "Ouvir"}
        </button>
        <button
          onClick={download}
          disabled={busy}
          className="flex shrink-0 items-center gap-1 rounded-md border border-[#f5c518]/40 bg-[#f5c518]/10 px-2.5 py-1.5 text-xs font-medium text-[#f5c518] hover:bg-[#f5c518]/20 disabled:opacity-50"
        >
          <Download size={13} /> Baixar
        </button>
        <button
          onClick={del}
          disabled={deleting}
          title="Excluir gravação"
          className="flex shrink-0 items-center gap-1 rounded-md border border-zinc-800 bg-zinc-900 px-2 py-1.5 text-xs text-zinc-500 hover:border-rose-500/40 hover:text-rose-400 disabled:opacity-50"
        >
          <Trash2 size={13} />
        </button>
      </div>
      {open && url && <AudioPlayer src={url} durationMs={row.rec.durationMs} autoPlay className="mt-2" />}
    </div>
  );
}

function fileExt(rec: Recording): string {
  if (rec.name && /\.\w{2,4}$/.test(rec.name)) return ""; // já tem extensão
  // Usa a extensão REAL do arquivo salvo (path) e, se não der, o mime.
  const fromPath = rec.path?.match(/\.(\w{2,4})$/)?.[1];
  const ext = fromPath || ((rec.mime || "").includes("mp4") ? "mp4" : (rec.mime || "").includes("ogg") ? "ogg" : "webm");
  return "." + ext;
}

function fmtBytes(b: number): string {
  if (b <= 0) return "0 MB";
  const gb = b / (1024 ** 3);
  if (gb >= 1) return `${gb.toFixed(2)} GB`;
  return `${(b / (1024 ** 2)).toFixed(1)} MB`;
}
function fmtHoras(ms: number): string {
  const min = ms / 60000;
  if (min >= 60) return `${(min / 60).toFixed(1)}h`;
  return `${Math.round(min)} min`;
}

// Medidor de espaço das gravações. A barra usa 1 GB como REFERÊNCIA (plano Free);
// no Pro o teto é ~100 GB — por isso a barra é só um guia, não um limite rígido.
const REF_BYTES = 1024 ** 3; // 1 GB (referência do plano Free)
function StorageMeter({ bytes, count, ms, loading }: { bytes: number; count: number; ms: number; loading: boolean }) {
  const pct = Math.min(100, (bytes / REF_BYTES) * 100);
  const near = pct >= 80;
  return (
    <section className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-4">
      <div className="mb-2 flex items-baseline justify-between">
        <h3 className="text-sm font-semibold text-zinc-200">💾 Espaço das gravações</h3>
        <span className="text-[11px] text-zinc-500">{loading ? "somando…" : `${count} gravaç${count === 1 ? "ão" : "ões"} · ~${fmtHoras(ms)}`}</span>
      </div>
      <div className="flex items-end justify-between gap-3">
        <div className="text-[26px] font-bold leading-none tabular-nums text-[#f5c518]">{fmtBytes(bytes)}</div>
        <div className="text-right text-[11px] text-zinc-500">de <span className="text-zinc-300">1 GB</span> (ref. Free)</div>
      </div>
      <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-zinc-900">
        <div className={`h-full rounded-full ${near ? "bg-rose-500" : "bg-[#f5c518]"}`} style={{ width: `${Math.max(pct, bytes > 0 ? 2 : 0)}%` }} />
      </div>
      <p className="mt-2 text-[10px] text-zinc-600">
        Referência: plano Free ~1 GB · Pro ~100 GB. ~0,5 MB por minuto de ligação. A barra é um guia — o limite real depende do seu plano no Supabase.
      </p>
    </section>
  );
}
