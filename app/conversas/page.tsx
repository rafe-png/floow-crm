"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { formatDistanceToNow } from "date-fns";
import { ptBR } from "date-fns/locale";
import { Info, MessagesSquare, Search, X } from "lucide-react";
import { TopBar } from "@/components/layout/TopBar";
import { ChatPanel } from "@/components/conversas/ChatPanel";
import { LeadDetailsPanel } from "@/components/lead/LeadDetailsPanel";
import { getSupabase } from "@/lib/supabase/client";
import { useLeadsContext } from "@/lib/contexts/LeadsContext";
import { useTeamContext } from "@/lib/contexts/TeamContext";
import { useFluxoGanho } from "@/lib/hooks/useFluxoGanho";
import { STATUS_COLORS, STATUS_LABELS, STATUS_ORDER, isGanho, type Lead, type LeadStatus } from "@/lib/types";

export default function ConversasPage() {
  return (
    <>
      <TopBar title="Conversas" />
      <Suspense fallback={<div className="flex-1" />}>
        <ConversasInner />
      </Suspense>
    </>
  );
}

type Preview = { body: string | null; type: string; direction: "in" | "out"; ts: string };

function ConversasInner() {
  const { leads, updateLead, deleteLead } = useLeadsContext();
  const { currentMember, isAdmin, members } = useTeamContext();
  const params = useSearchParams();
  // Seleção em estado LOCAL (não depende do router — troca de conversa é instantânea).
  // Inicializa pelo ?lead= da URL (deep-link da "Ver conversa" do painel do lead).
  const [selectedId, setSelectedId] = useState<string | null>(() => params.get("lead"));

  const [q, setQ] = useState("");
  const [stageFilter, setStageFilter] = useState<LeadStatus | "all">("all");
  const [respFilter, setRespFilter] = useState<string>("all");
  const [infoOpen, setInfoOpen] = useState(false);
  const [previews, setPreviews] = useState<Record<string, Preview>>({});

  const myName = currentMember?.name ?? null;

  // Ganho: criativo + valor → cadastro no financeiro → link de pagamento (o servidor grava o ganho).
  const fluxoGanho = useFluxoGanho();
  async function handleUpdate(id: string, patch: Partial<Lead>) {
    const lead = leads.find((l) => l.id === id);
    if (lead && patch.status && patch.status !== lead.status && (isGanho(lead) || patch.status === "negocio_ganho")) {
      const { status: _etapa, ...resto } = patch;
      void _etapa;
      if (Object.keys(resto).length > 0) await updateLead(id, resto);
      // Lead já em ganho não muda de etapa; indo para ganho, abre o fluxo do cadastro.
      if (!isGanho(lead)) fluxoGanho.iniciar({ ...lead, ...resto } as Lead);
      return;
    }
    await updateLead(id, patch);
  }

  // Prévia da última mensagem por lead (estilo WhatsApp) — 1 query + realtime.
  useEffect(() => {
    let active = true;
    getSupabase()
      .from("lead_messages")
      .select("lead_id, body, type, direction, ts")
      .order("ts", { ascending: false })
      .limit(500)
      .then(({ data }) => {
        if (!active) return;
        const map: Record<string, Preview> = {};
        for (const r of (data ?? []) as (Preview & { lead_id: string })[]) {
          if (!map[r.lead_id]) map[r.lead_id] = { body: r.body, type: r.type, direction: r.direction, ts: r.ts };
        }
        setPreviews(map);
      });
    const ch = getSupabase()
      .channel("msg-previews")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "lead_messages" }, (p) => {
        const r = p.new as Preview & { lead_id: string };
        setPreviews((prev) => ({ ...prev, [r.lead_id]: { body: r.body, type: r.type, direction: r.direction, ts: r.ts } }));
      })
      .subscribe();
    return () => { active = false; getSupabase().removeChannel(ch); };
  }, []);

  // Responsáveis (SDR/Closer) pro filtro do admin.
  const respOptions = useMemo(
    () => Array.from(new Set(members.filter((m) => m.active && (m.role === "SDR" || m.role === "Closer") && m.name).map((m) => m.name))),
    [members],
  );

  const visible = useMemo(() => {
    let base = isAdmin
      ? leads
      : leads.filter((l) => myName && (l.sdr_responsavel === myName || l.closer_responsavel === myName));
    if (isAdmin && respFilter !== "all") base = base.filter((l) => l.sdr_responsavel === respFilter || l.closer_responsavel === respFilter);
    if (stageFilter !== "all") base = base.filter((l) => l.status === stageFilter);
    const term = q.trim().toLowerCase();
    if (term) base = base.filter((l) => [l.nome, l.empresa, l.telefone].filter(Boolean).some((v) => String(v).toLowerCase().includes(term)));
    return [...base].sort((a, b) => tsOf(b, previews) - tsOf(a, previews));
  }, [leads, isAdmin, myName, respFilter, stageFilter, q, previews]);

  const selected = selectedId ? leads.find((l) => l.id === selectedId) ?? null : null;

  function select(id: string) {
    setInfoOpen(false);
    setSelectedId(id);
    // Mantém a URL em sincronia (refresh/compartilhar) SEM navegar (evita o travamento).
    try { window.history.replaceState(null, "", `/conversas?lead=${id}`); } catch { /* ok */ }
  }
  function clearSelection() {
    setSelectedId(null);
    try { window.history.replaceState(null, "", "/conversas"); } catch { /* ok */ }
  }

  return (
    <div className="flex min-h-0 flex-1">
      {/* ───────── Coluna 1: lista / navegação (estilo extensão) ───────── */}
      <aside className={`${selected ? "hidden md:flex" : "flex"} w-full flex-col border-r border-zinc-900 md:w-72 lg:w-80`}>
        <div className="space-y-2 border-b border-zinc-900 p-2">
          <div className="flex items-center gap-2 rounded-lg border border-zinc-800 bg-[#0f1218] px-2.5">
            <Search size={14} className="text-zinc-500" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Buscar lead…"
              className="w-full bg-transparent py-2 text-sm text-zinc-100 outline-none placeholder:text-zinc-600"
            />
          </div>
          <div className="flex gap-2">
            <select
              value={stageFilter}
              onChange={(e) => setStageFilter(e.target.value as LeadStatus | "all")}
              className="min-w-0 flex-1 rounded-md border border-zinc-800 bg-[#0f1218] px-2 py-1.5 text-xs text-zinc-300 outline-none focus:border-[#f5c518]"
            >
              <option value="all">Todas as etapas</option>
              {STATUS_ORDER.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
            </select>
            {isAdmin && (
              <select
                value={respFilter}
                onChange={(e) => setRespFilter(e.target.value)}
                className="min-w-0 flex-1 rounded-md border border-zinc-800 bg-[#0f1218] px-2 py-1.5 text-xs text-zinc-300 outline-none focus:border-[#f5c518]"
              >
                <option value="all">Todos</option>
                {respOptions.map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            )}
          </div>
        </div>
        <div className="flex-1 overflow-y-auto">
          {visible.length === 0 ? (
            <p className="p-4 text-center text-xs text-zinc-500">Nenhum lead encontrado.</p>
          ) : (
            visible.map((l) => <ConvRow key={l.id} lead={l} preview={previews[l.id]} active={l.id === selectedId} onClick={() => select(l.id)} />)
          )}
        </div>
      </aside>

      {/* ───────── Coluna 2: chat ───────── */}
      <section className={`${selected ? "flex" : "hidden md:flex"} min-w-0 flex-1 flex-col`}>
        {selected ? (
          <>
            <div className="flex items-center justify-between border-b border-zinc-900 px-2 py-1.5 md:hidden">
              <button onClick={clearSelection} className="px-2 py-1 text-xs text-zinc-400 hover:text-zinc-200">← Voltar</button>
              <button onClick={() => setInfoOpen(true)} className="flex items-center gap-1 px-2 py-1 text-xs text-zinc-400 hover:text-[#f5c518]"><Info size={14} /> Infos</button>
            </div>
            {/* botão "Infos" pra telas médias (quando o painel direito está escondido) */}
            <div className="hidden md:flex xl:hidden items-center justify-end border-b border-zinc-900 px-3 py-1.5">
              <button onClick={() => setInfoOpen(true)} className="flex items-center gap-1 text-xs text-zinc-400 hover:text-[#f5c518]"><Info size={14} /> Infos do lead</button>
            </div>
            <div className="min-h-0 flex-1">
              <ChatPanel key={selected.id} lead={selected} />
            </div>
          </>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 text-zinc-600">
            <MessagesSquare size={32} />
            <p className="text-sm">Selecione uma conversa</p>
          </div>
        )}
      </section>

      {/* ───────── Coluna 3: painel do lead (igual a extensão) ───────── */}
      {selected && (
        <aside className="hidden w-[400px] shrink-0 border-l border-zinc-900 xl:block">
          <LeadDetailsPanel
            key={selected.id}
            lead={selected}
            embedded
            onClose={() => {}}
            onUpdate={handleUpdate}
            onDelete={deleteLead}
          />
        </aside>
      )}

      {/* Painel do lead como drawer (telas < xl) */}
      {selected && infoOpen && (
        <div className="fixed inset-0 z-40 flex xl:hidden" onClick={() => setInfoOpen(false)}>
          <div className="flex-1 bg-black/60 backdrop-blur-sm" />
          <aside onClick={(e) => e.stopPropagation()} className="relative flex h-full w-full max-w-md flex-col border-l border-zinc-800 bg-zinc-950 shadow-2xl">
            <button onClick={() => setInfoOpen(false)} className="absolute right-2 top-2 z-10 rounded p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"><X size={18} /></button>
            <LeadDetailsPanel key={selected.id} lead={selected} embedded onClose={() => setInfoOpen(false)} onUpdate={handleUpdate} onDelete={deleteLead} />
          </aside>
        </div>
      )}

      {fluxoGanho.elementos}
    </div>
  );
}

function ConvRow({ lead, preview, active, onClick }: { lead: Lead; preview?: Preview; active: boolean; onClick: () => void }) {
  const title = lead.empresa || lead.nome;
  const initial = (title || "?").trim().charAt(0).toUpperCase();
  const prev = previewText(preview);
  const t = preview?.ts || lead.last_inbound_at || lead.updated_at;
  return (
    <button
      onClick={onClick}
      className={`flex w-full items-center gap-3 border-b border-zinc-900/60 px-3 py-2.5 text-left hover:bg-zinc-900/60 ${active ? "bg-zinc-900" : ""}`}
    >
      <span className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-zinc-800 text-sm font-semibold text-zinc-300">
        {initial}
        <span className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-zinc-950" style={{ background: STATUS_COLORS[lead.status].dot }} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <span className="truncate text-sm font-medium text-zinc-100">{title}</span>
          {t && <span className="shrink-0 text-[10px] text-zinc-500">{shortTime(t)}</span>}
        </div>
        <div className="truncate text-[11px] text-zinc-500">
          {prev || <span className="text-zinc-600">{STATUS_LABELS[lead.status]}</span>}
        </div>
      </div>
    </button>
  );
}

function previewText(p?: Preview): string {
  if (!p) return "";
  const pre = p.direction === "out" ? "Você: " : "";
  if (p.body) return pre + p.body.replace(/\n/g, " ");
  const map: Record<string, string> = { image: "📷 Imagem", audio: "🎤 Áudio", video: "🎬 Vídeo", document: "📄 Documento", sticker: "Figurinha" };
  return pre + (map[p.type] || "Mensagem");
}
function tsOf(l: Lead, previews: Record<string, Preview>): number {
  const t = previews[l.id]?.ts || l.last_inbound_at || l.updated_at;
  return t ? new Date(t).getTime() : 0;
}
function shortTime(t: string): string {
  return formatDistanceToNow(new Date(t), { locale: ptBR, addSuffix: false });
}
