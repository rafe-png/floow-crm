"use client";

import { useMemo, useState } from "react";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import Link from "next/link";
import { ArrowRight, BadgeCheck, Calendar, Check, FileText, Loader2, Lock, MessagesSquare, Pencil, Phone, Star, Trash2, X } from "lucide-react";
import { InstagramIcon, WhatsAppIcon } from "@/components/icons/BrandIcons";
import { DateTimePicker, busyStartsForDate, joinIso, splitIso } from "@/components/ui/DateTimePicker";
import { LocalSelect } from "@/components/ui/LocalSelect";
import { PersonSelect } from "@/components/ui/PersonSelect";
import { SegmentoSelect } from "@/components/ui/SegmentoSelect";
import { EstadoCidadeSelect } from "@/components/ui/EstadoCidadeSelect";
import { CallRecordingPlayer, type CallRecording } from "@/components/lead/CallRecordingPlayer";
import { LeadTasks } from "@/components/tasks/LeadTasks";
import { CreativeCodePicker, codeLabel } from "@/components/lead/CreativeCodeDialog";
import { ReuniaoMensagens } from "@/components/lead/ReuniaoMensagens";
import { PropostaModal } from "@/components/proposta/PropostaModal";
import { codeToLeadFields } from "@/lib/hooks/useAdCodes";
import { webphoneManager } from "@/lib/api4com/webphone";
import { useLeadEvents } from "@/lib/hooks/useLeads";
import { useLeadsContext } from "@/lib/contexts/LeadsContext";
import { useTeamContext } from "@/lib/contexts/TeamContext";
import {
  canMoveLeadTo,
  isGanho,
  motivoBloqueio,
  CALL_OUTCOME_LABELS,
  BANT_AUTHORITY_LABELS,
  BANT_BUDGET_LABELS,
  BANT_NEED_LABELS,
  BANT_TIMING_LABELS,
  ESTOQUE_LABELS,
  ESTRUTURA_LABELS,
  CANAL_LABELS,
  creativeCodeClean,
  FONTE_LABELS,
  FONTE_OPTIONS,
  HISTORICO_LABELS,
  LOCAL_ICONS,
  LOCAL_LABELS,
  MOTIVO_PERDA_LABELS,
  MOTIVO_CARTEIRA_LABELS,
  MOTIVO_DESQUALIFICACAO_LABELS,
  STATUS_COLORS,
  STATUS_LABELS,
  STATUS_ORDER,
  type BantAuthority,
  type BantBudget,
  type BantNeed,
  type BantTiming,
  type CallOutcome,
  type EstoqueNivel,
  type EstruturaComercial,
  type HistoricoTrafego,
  type Lead,
  type LeadFonte,
  type LeadStatus,
  type LocalReuniao,
  type Owner,
  type SegmentoConfeccao,
  whatsappLink,
  WHATSAPP_TAB,
} from "@/lib/types";

type Props = {
  lead: Lead;
  onClose: () => void;
  onUpdate: (id: string, patch: Partial<Lead>) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  embedded?: boolean; // true = coluna fixa (ex.: página Conversas), sem overlay/backdrop
};

export function LeadDetailsPanel({ lead, onClose, onUpdate, onDelete, embedded = false }: Props) {
  const { leads } = useLeadsContext();
  const { isAdmin, isCloser, currentMember } = useTeamContext();
  const viewerRole: Owner | null =
    isAdmin || currentMember?.role === "Trafego" ? null : currentMember?.role ?? null;
  const initialDateTime = splitIso(lead.data_agendamento);

  const [nome, setNome] = useState(lead.nome);
  const [telefone, setTelefone] = useState(lead.telefone);
  const [empresa, setEmpresa] = useState(lead.empresa ?? "");
  const [instagram, setInstagram] = useState(lead.instagram ?? "");
  const [segmento, setSegmento] = useState<SegmentoConfeccao | null>(lead.segmento);
  const [cidade, setCidade] = useState<string | null>(lead.cidade);
  const [estado, setEstado] = useState<string | null>(lead.estado);
  const [fonte, setFonte] = useState<LeadFonte | null>(lead.fonte);
  const [valor, setValor] = useState(lead.valor != null ? String(lead.valor) : "");
  const [observacoes, setObservacoes] = useState(lead.observacoes ?? "");
  const [sdrResp, setSdrResp] = useState<string | null>(lead.sdr_responsavel);
  const [closerResp, setCloserResp] = useState<string | null>(lead.closer_responsavel);
  // Estrela de prioridade (manual) — otimista; o painel remonta por lead (key).
  const [starred, setStarred] = useState<boolean>(!!lead.prioridade);
  function toggleStar() {
    const next = !starred;
    setStarred(next);
    onUpdate(lead.id, { prioridade: next }).catch(() => setStarred(!next));
  }
  const [editCreative, setEditCreative] = useState(false);
  const [dateStr, setDateStr] = useState(initialDateTime.date);
  const [timeStr, setTimeStr] = useState(initialDateTime.time);
  const [local, setLocal] = useState<LocalReuniao | null>(lead.local);

  // Ligação por telefone (API4COM) pelo webphone EMBUTIDO. Garante o webphone online
  // (pede permissão de microfone no 1º uso) e origina a ligação; o widget flutuante
  // assume o controle da chamada (cronômetro/mudo/desligar).
  const [calling, setCalling] = useState(false);
  const [callMsg, setCallMsg] = useState<string | null>(null);
  // Gerador de proposta (PNG 9:16) — abre inline no mesmo painel.
  const [showProposta, setShowProposta] = useState(false);
  async function handleTelefone() {
    if (calling) return;
    setCalling(true);
    setCallMsg("Conectando o telefone… atenda no fone 📞");
    try {
      await webphoneManager.placeCall({
        leadId: lead.id,
        phone: lead.telefone,
        label: empresa || nome || lead.telefone,
      });
      setCallMsg(null); // widget do webphone assume daqui
    } catch (e) {
      setCallMsg(e instanceof Error ? e.message : "Erro ao ligar.");
    } finally {
      setCalling(false);
      setTimeout(() => setCallMsg((m) => (m === null ? m : null)), 6000);
    }
  }

  const busyStarts = useMemo(
    () => busyStartsForDate(leads, dateStr, { excludeId: lead.id, closerName: closerResp }),
    [leads, dateStr, lead.id, closerResp],
  );

  // Qualificação + BANT (editáveis via card "Resumo pré-reunião")
  const [estoque, setEstoque] = useState<EstoqueNivel | null>(lead.estoque);
  const [historico, setHistorico] = useState<HistoricoTrafego | null>(lead.historico);
  const [estrutura, setEstrutura] = useState<EstruturaComercial | null>(lead.estrutura);
  const [bantBudget, setBantBudget] = useState<BantBudget | null>(lead.bant_budget);
  const [bantAuthority, setBantAuthority] = useState<BantAuthority | null>(lead.bant_authority);
  const [bantNeed, setBantNeed] = useState<BantNeed | null>(lead.bant_need);
  const [bantTiming, setBantTiming] = useState<BantTiming | null>(lead.bant_timing);

  const [editingQual, setEditingQual] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  const { events } = useLeadEvents(lead.id);

  async function handleStatusChange(newStatus: LeadStatus) {
    if (!canMoveLeadTo(lead, newStatus, { role: viewerRole, isAdmin, isCloser })) return;
    await onUpdate(lead.id, { status: newStatus });
  }

  async function handleSave() {
    setSaving(true);
    try {
      const parsedValor = valor.trim() ? Number(valor.replace(/\./g, "").replace(",", ".")) : null;
      await onUpdate(lead.id, {
        nome: nome.trim(),
        telefone: telefone.trim(),
        empresa: empresa.trim() || null,
        instagram: instagram.trim().replace(/^@/, "") || null,
        segmento,
        cidade: cidade?.trim() || null,
        estado,
        fonte,
        valor: parsedValor != null && !Number.isNaN(parsedValor) ? parsedValor : null,
        observacoes: observacoes.trim() || null,
        sdr_responsavel: sdrResp,
        closer_responsavel: closerResp,
        data_agendamento: joinIso(dateStr, timeStr),
        local,
        estoque,
        historico,
        estrutura,
        bant_budget: bantBudget,
        bant_authority: bantAuthority,
        bant_need: bantNeed,
        bant_timing: bantTiming,
      });
      setDirty(false);
      setEditingQual(false);
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    const ans = window.prompt(`⚠️ EXCLUIR "${lead.nome}" é PERMANENTE (não dá pra desfazer).\n\nPra confirmar, digite EXCLUIR:`);
    if (ans?.trim().toUpperCase() !== "EXCLUIR") return;
    await onDelete(lead.id);
    onClose();
  }

  function markDirty<T>(setter: (v: T) => void) {
    return (v: T) => {
      setter(v);
      setDirty(true);
    };
  }

  const colors = STATUS_COLORS[lead.status];

  // Motivo preenchido ao mover o lead pra esta etapa (desqualificado / perdido /
  // carteira). Prioriza o motivo da etapa ATUAL; se mudou de etapa, mostra o
  // último motivo registrado como histórico.
  const motivoDesq = lead.motivo_desqualificacao
    ? { titulo: "Motivo da desqualificação", texto: MOTIVO_DESQUALIFICACAO_LABELS[lead.motivo_desqualificacao] }
    : null;
  const motivoPerda = lead.motivo_perda
    ? { titulo: "Motivo da perda", texto: MOTIVO_PERDA_LABELS[lead.motivo_perda] }
    : null;
  const motivoCart = lead.motivo_carteira
    ? { titulo: "Motivo da carteira", texto: MOTIVO_CARTEIRA_LABELS[lead.motivo_carteira] }
    : null;
  const motivoInfo: { titulo: string; texto: string } | null =
    (lead.status === "desqualificado" && motivoDesq) ||
    (lead.status === "negocio_perdido" && motivoPerda) ||
    (lead.status === "carteira" && motivoCart) ||
    motivoDesq || motivoPerda || motivoCart || null;

  const content = (
      <aside
        onClick={embedded ? undefined : (e) => e.stopPropagation()}
        className={embedded
          ? "flex h-full w-full flex-col bg-zinc-950"
          : "flex h-full w-full max-w-md flex-col border-l border-zinc-800 bg-zinc-950 shadow-2xl sm:w-[480px]"}
      >
        <header className="flex items-center justify-between border-b border-zinc-800 px-5 py-3">
          <div className="flex items-center gap-2">
            <span className={`h-2 w-2 rounded-full ${colors.dot}`} />
            <span className={`text-xs font-semibold uppercase tracking-wide ${colors.text}`}>
              {STATUS_LABELS[lead.status]}
            </span>
          </div>
          <div className="flex items-center gap-1">
            {!embedded && (
              <Link
                href={`/conversas?lead=${lead.id}`}
                className="rounded p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-[#f5c518]"
                title="Ver conversa"
              >
                <MessagesSquare size={16} />
              </Link>
            )}
            <a
              href={whatsappLink(lead.telefone)}
              target={WHATSAPP_TAB}
              className="rounded p-1.5 text-[#25D366] hover:bg-[#25D366]/10"
              title="WhatsApp"
            >
              <WhatsAppIcon size={16} />
            </a>
            <button
              onClick={handleTelefone}
              disabled={calling}
              className="rounded p-1.5 text-sky-400 hover:bg-sky-400/10 disabled:opacity-50"
              title="Ligar por telefone (API4COM)"
            >
              {calling ? <Loader2 size={16} className="animate-spin" /> : <Phone size={16} />}
            </button>
            {lead.instagram && (
              <a
                href={`https://instagram.com/${lead.instagram}`}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded p-1.5 text-[#E1306C] hover:bg-[#E1306C]/10"
                title={`@${lead.instagram}`}
              >
                <InstagramIcon size={16} />
              </a>
            )}
            <button
              onClick={toggleStar}
              className={`rounded p-1.5 transition-colors ${
                starred ? "text-[#f5c518] hover:bg-[#f5c518]/10 hover:text-[#ffd633]" : "text-zinc-500 hover:bg-[#f5c518]/10 hover:text-[#f5c518]"
              }`}
              title={starred ? "Remover prioridade (estrela) — tira do topo" : "Marcar como prioridade — sobe pro topo da coluna"}
              aria-label={starred ? "Remover prioridade" : "Marcar prioridade"}
              aria-pressed={starred}
            >
              <Star size={16} fill={starred ? "currentColor" : "none"} />
            </button>
            <button
              onClick={() => setShowProposta(true)}
              className="rounded p-1.5 text-zinc-400 hover:bg-[#f5c518]/10 hover:text-[#f5c518]"
              title="Gerar proposta (PNG pro WhatsApp)"
              aria-label="Gerar proposta"
            >
              <FileText size={16} />
            </button>
            {isAdmin && (
              <button onClick={handleDelete} className="rounded p-1.5 text-zinc-500 hover:bg-rose-500/10 hover:text-rose-400" aria-label="Excluir">
                <Trash2 size={16} />
              </button>
            )}
            {!embedded && (
              <button onClick={onClose} className="rounded p-1.5 text-zinc-500 hover:bg-zinc-900 hover:text-zinc-300" aria-label="Fechar">
                <X size={18} />
              </button>
            )}
          </div>
          {callMsg && (
            <div className="pointer-events-none fixed bottom-6 left-1/2 z-[80] -translate-x-1/2 rounded-lg border border-zinc-700 bg-zinc-900 px-4 py-2 text-xs text-zinc-100 shadow-xl">
              {callMsg}
            </div>
          )}
        </header>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
          {/* Motivo da etapa (desqualificado / perdido / carteira) */}
          {motivoInfo && (
            <div className="rounded-lg border border-amber-500/25 bg-amber-500/[0.06] px-3.5 py-2.5">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-amber-500/80">
                {motivoInfo.titulo}
              </div>
              <div className="mt-0.5 text-sm font-medium text-amber-100">{motivoInfo.texto}</div>
            </div>
          )}

          {/* Resumo pré-reunião (editável) */}
          <PreReuniaoCard
            editing={editingQual}
            onToggleEdit={() => setEditingQual((v) => !v)}
            dataAgendamentoIso={joinIso(dateStr, timeStr)}
            local={local}
            estoque={estoque}      onEstoque={markDirty(setEstoque)}
            historico={historico}  onHistorico={markDirty(setHistorico)}
            estrutura={estrutura}  onEstrutura={markDirty(setEstrutura)}
            bantBudget={bantBudget}        onBantBudget={markDirty(setBantBudget)}
            bantAuthority={bantAuthority}  onBantAuthority={markDirty(setBantAuthority)}
            bantNeed={bantNeed}            onBantNeed={markDirty(setBantNeed)}
            bantTiming={bantTiming}        onBantTiming={markDirty(setBantTiming)}
          />

          {/* Informações do negócio (Pré qualificado) */}
          <Section title="Informações do negócio">
            <Field label="Nome do decisor">
              <input value={nome} onChange={(e) => { setNome(e.target.value); setDirty(true); }} className="ds-input" />
            </Field>
            <Field label="WhatsApp">
              <input value={telefone} onChange={(e) => { setTelefone(e.target.value); setDirty(true); }} className="ds-input" inputMode="tel" />
            </Field>
            <Field label="Empresa">
              <input value={empresa} onChange={(e) => { setEmpresa(e.target.value); setDirty(true); }} className="ds-input" />
            </Field>
            <Field label="Instagram">
              <div className="flex items-center rounded-md border border-zinc-800 bg-[#0f1218] focus-within:border-[#f5c518]">
                <span className="pl-3 text-sm text-zinc-500">@</span>
                <input
                  value={instagram}
                  onChange={(e) => { setInstagram(e.target.value.replace(/^@/, "")); setDirty(true); }}
                  className="flex-1 bg-transparent px-2 py-2 text-sm text-zinc-100 outline-none"
                />
              </div>
            </Field>
            <Field label="Segmento da confecção">
              <SegmentoSelect value={segmento} onChange={(v) => { setSegmento(v); setDirty(true); }} />
            </Field>
            <Field label="Estado e cidade">
              <EstadoCidadeSelect
                estado={estado}
                cidade={cidade}
                onChange={(v) => { setEstado(v.estado); setCidade(v.cidade); setDirty(true); }}
              />
            </Field>
            {lead.canal && (
              <Field label="Canal (detectado)">
                <div className="ds-input flex items-center text-zinc-300">{CANAL_LABELS[lead.canal] ?? lead.canal}</div>
              </Field>
            )}
            <Field label="Origem (classificação)">
              <select
                value={fonte ?? ""}
                onChange={(e) => { setFonte((e.target.value || null) as LeadFonte | null); setDirty(true); }}
                className="ds-input [color-scheme:dark]"
              >
                <option value="">Selecionar…</option>
                {FONTE_OPTIONS.map((f) => (
                  <option key={f} value={f}>{FONTE_LABELS[f]}</option>
                ))}
              </select>
            </Field>
            <Field label="Valor">
              <input value={valor} onChange={(e) => { setValor(e.target.value); setDirty(true); }} className="ds-input" placeholder="R$ 0,00" inputMode="decimal" />
            </Field>
          </Section>

          {/* Responsáveis */}
          <Section title="Responsáveis">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="SDR responsável">
                <PersonSelect
                  role="SDR"
                  value={sdrResp}
                  onChange={(v) => { setSdrResp(v); setDirty(true); }}
                />
              </Field>
              <Field label="Closer responsável">
                <PersonSelect
                  role="Closer"
                  value={closerResp}
                  onChange={(v) => { setCloserResp(v); setDirty(true); }}
                />
              </Field>
            </div>
          </Section>

          {/* Agendamento */}
          <Section title="Agendamento da reunião">
            <DateTimePicker
              date={dateStr}
              time={timeStr}
              onDateChange={(v) => { setDateStr(v); setDirty(true); }}
              onTimeChange={(v) => { setTimeStr(v); setDirty(true); }}
              busyStarts={busyStarts}
              showClear
            />
            <Field label="Local">
              <LocalSelect value={local} onChange={(v) => { setLocal(v); setDirty(true); }} />
            </Field>
            {lead.agendado_por && (
              <div className="text-[11px] text-zinc-500">
                Agendado por <span className="text-zinc-300">{lead.agendado_por}</span>
              </div>
            )}
            <ReuniaoMensagens lead={lead} />
          </Section>

          {/* Tarefas */}
          <LeadTasks lead={lead} />

          {/* Status selector */}
          <Section title="Mover para">
            {lead.financeiro_cliente_numero != null && (
              <div className="mb-2 flex items-center gap-1.5 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-xs font-medium text-emerald-200">
                <BadgeCheck size={13} className="shrink-0" />
                <span>Cadastrado no financeiro: cliente #{lead.financeiro_cliente_numero}</span>
              </div>
            )}
            {isGanho(lead) && (
              <p className="mb-2 text-[11px] text-zinc-500">Negócio ganho é definitivo: este lead não muda mais de etapa.</p>
            )}
            <div className="grid grid-cols-2 gap-1.5">
              {STATUS_ORDER.map((s) => {
                const c = STATUS_COLORS[s];
                const active = s === lead.status;
                const locked = !active && !canMoveLeadTo(lead, s, { role: viewerRole, isAdmin, isCloser });
                return (
                  <button
                    key={s}
                    onClick={() => handleStatusChange(s)}
                    disabled={active || locked}
                    title={locked ? motivoBloqueio(lead, s) : undefined}
                    className={`flex items-center gap-1.5 rounded-md border px-2 py-1.5 text-left text-xs transition-colors ${
                      active
                        ? `${c.bg} ${c.border} ${c.text} cursor-default`
                        : locked
                          ? "cursor-not-allowed border-zinc-900 bg-black/40 text-zinc-600"
                          : "border-zinc-800 bg-zinc-900 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                    }`}
                  >
                    {locked ? (
                      <Lock size={11} className="shrink-0 text-zinc-700" />
                    ) : (
                      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${c.dot}`} />
                    )}
                    <span className="truncate">{STATUS_LABELS[s]}</span>
                  </button>
                );
              })}
            </div>
          </Section>

          {/* Observações */}
          <Field label="Observações">
            <textarea
              value={observacoes}
              onChange={(e) => { setObservacoes(e.target.value); setDirty(true); }}
              rows={4}
              className="ds-input resize-y"
              placeholder="Notas sobre o lead, contexto da reunião, próximos passos…"
            />
          </Field>

          {dirty && (
            <button
              onClick={handleSave}
              disabled={saving}
              className="w-full rounded-md bg-[#f5c518] px-3 py-2 text-sm font-semibold text-zinc-950 hover:bg-[#ffd633] disabled:opacity-50"
            >
              {saving ? "Salvando…" : "Salvar alterações"}
            </button>
          )}

          {/* Datas-chave + rastreio de criativo */}
          <Section title="Datas e rastreio">
            <dl className="space-y-1.5 text-xs">
              <EditableDateRow
                label="Entrou no funil"
                iso={lead.created_at}
                allowClear={false}
                onSave={(v) => onUpdate(lead.id, { created_at: v ?? lead.created_at })}
              />
              <EditableDateRow
                label="Reunião realizada"
                iso={lead.reuniao_realizada_em}
                onSave={(v) => onUpdate(lead.id, { reuniao_realizada_em: v })}
              />
              <EditableDateRow
                label="Negócio ganho"
                iso={lead.ganho_em}
                accent
                onSave={(v) => onUpdate(lead.id, { ganho_em: v })}
              />

              <div className="flex items-start justify-between gap-2 pt-1">
                <dt className="pt-1 text-zinc-500">Código do criativo</dt>
                <dd className="flex-1 text-right">
                  {editCreative ? (
                    <div className="text-left">
                      <CreativeCodePicker
                        value={lead.criativo_codigo_txt ?? (lead.criativo_codigo != null ? String(lead.criativo_codigo) : null)}
                        onChange={async (code) => {
                          await onUpdate(lead.id, codeToLeadFields(code));
                          setEditCreative(false);
                        }}
                      />
                      <button
                        onClick={() => setEditCreative(false)}
                        className="mt-2 text-[11px] text-zinc-500 hover:text-zinc-300"
                      >
                        Cancelar
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={() => setEditCreative(true)}
                      className="inline-flex items-center gap-1.5 rounded-md border border-zinc-800 bg-zinc-900 px-2 py-1 text-zinc-300 hover:border-zinc-700"
                    >
                      <span className="font-semibold">
                        {codeLabel(creativeCodeClean(lead.criativo_codigo_txt), lead.criativo_codigo)}
                      </span>
                      <Pencil size={10} className="text-zinc-500" />
                    </button>
                  )}
                </dd>
              </div>
            </dl>
          </Section>

          {/* Timeline */}
          <Section title="Histórico">
            <ul className="space-y-2">
              {events.length === 0 && <li className="text-xs text-zinc-600">Sem eventos.</li>}
              {events.map((ev) => (
                <li key={ev.id} className="rounded-md border border-zinc-800/70 bg-zinc-900/40 p-2.5">
                  <div className="flex items-center gap-1.5 text-[11px] text-zinc-500">
                    <Calendar size={11} />
                    {format(new Date(ev.created_at), "d 'de' MMM 'às' HH:mm", { locale: ptBR })}
                  </div>
                  <div className="mt-1 text-xs text-zinc-200">
                    {ev.tipo === "created" && (
                      <span>Lead criado em <strong>{STATUS_LABELS[ev.to_status!]}</strong></span>
                    )}
                    {ev.tipo === "status_change" && (
                      <span className="flex items-center gap-1.5 flex-wrap">
                        <span className={STATUS_COLORS[ev.from_status!].text}>{STATUS_LABELS[ev.from_status!]}</span>
                        <ArrowRight size={12} className="text-zinc-500" />
                        <span className={STATUS_COLORS[ev.to_status!].text}>{STATUS_LABELS[ev.to_status!]}</span>
                      </span>
                    )}
                    {ev.tipo === "note" && (
                      <span>{String(ev.payload?.note ?? "Observações atualizadas")}</span>
                    )}
                    {ev.tipo === "ligacao" && (
                      <span>
                        📞 Ligação
                        {ev.payload?.outcome ? (
                          <> — <strong>{CALL_OUTCOME_LABELS[ev.payload.outcome as CallOutcome] ?? String(ev.payload.outcome)}</strong></>
                        ) : null}
                      </span>
                    )}
                  </div>
                  {ev.tipo === "ligacao" && ev.payload?.recording ? (
                    <CallRecordingPlayer rec={ev.payload.recording as CallRecording} eventId={ev.id} canDelete={isAdmin} />
                  ) : null}
                  {(ev.actor_name || ev.actor_email || ev.payload?.via === "whatsapp_ext") && (
                    <div className="mt-1 text-[10px] text-zinc-500">
                      por {ev.actor_name || ev.actor_email || "—"}
                      {ev.payload?.via === "whatsapp_ext" && (
                        <span className="ml-1 rounded bg-[#25D366]/10 px-1 py-0.5 text-[#25D366]">via WhatsApp</span>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </Section>
        </div>

        <style jsx>{`
          .ds-input {
            width: 100%;
            background: #0f1218;
            border: 1px solid #2a2f3a;
            border-radius: 6px;
            padding: 8px 12px;
            color: #e7e9ee;
            font-size: 14px;
            outline: none;
            transition: border-color 0.15s;
          }
          .ds-input:focus { border-color: #f5c518; }
        `}</style>
      </aside>
  );
  const propostaModal = showProposta ? (
    <PropostaModal lead={lead} onClose={() => setShowProposta(false)} />
  ) : null;
  if (embedded)
    return (
      <>
        {content}
        {propostaModal}
      </>
    );
  return (
    <>
      <div className="fixed inset-0 z-40 flex" onClick={onClose}>
        <div className="flex-1 bg-black/60 backdrop-blur-sm" />
        {content}
      </div>
      {propostaModal}
    </>
  );
}

// ============================================================
// Pre-Reunião Card — modo visualização (chips) ou edição (pills)
// ============================================================

type PreReuniaoProps = {
  editing: boolean;
  onToggleEdit: () => void;
  dataAgendamentoIso: string | null;
  local: LocalReuniao | null;
  estoque: EstoqueNivel | null;       onEstoque: (v: EstoqueNivel | null) => void;
  historico: HistoricoTrafego | null;  onHistorico: (v: HistoricoTrafego | null) => void;
  estrutura: EstruturaComercial | null; onEstrutura: (v: EstruturaComercial | null) => void;
  bantBudget: BantBudget | null;        onBantBudget: (v: BantBudget | null) => void;
  bantAuthority: BantAuthority | null;  onBantAuthority: (v: BantAuthority | null) => void;
  bantNeed: BantNeed | null;            onBantNeed: (v: BantNeed | null) => void;
  bantTiming: BantTiming | null;        onBantTiming: (v: BantTiming | null) => void;
};

function PreReuniaoCard(props: PreReuniaoProps) {
  const {
    editing, onToggleEdit, dataAgendamentoIso, local,
    estoque, onEstoque, historico, onHistorico, estrutura, onEstrutura,
    bantBudget, onBantBudget, bantAuthority, onBantAuthority,
    bantNeed, onBantNeed, bantTiming, onBantTiming,
  } = props;

  const hasAny =
    estoque || historico || estrutura ||
    bantBudget || bantAuthority || bantNeed || bantTiming ||
    dataAgendamentoIso || local;

  return (
    <div className="rounded-lg border border-[#f5c518]/20 bg-[#f5c518]/5 p-3">
      <div className="mb-2 flex items-center justify-between">
        <div className="text-[10px] font-semibold uppercase tracking-wider text-[#f5c518]">
          Resumo pré-reunião
        </div>
        <button
          onClick={onToggleEdit}
          className="flex items-center gap-1 rounded p-1 text-[10px] text-[#f5c518]/80 hover:bg-[#f5c518]/10 hover:text-[#f5c518]"
          aria-label={editing ? "Concluir edição" : "Editar BANT"}
        >
          {editing ? (
            <>
              <Check size={11} />
              <span>Concluir</span>
            </>
          ) : (
            <>
              <Pencil size={10} />
              <span>Editar</span>
            </>
          )}
        </button>
      </div>

      {dataAgendamentoIso && (
        <div className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium text-[#f5c518]">
          <span className="flex items-center gap-1.5">
            <Calendar size={14} />
            {format(new Date(dataAgendamentoIso), "EEEE, d 'de' MMM 'às' HH:mm", { locale: ptBR })}
          </span>
          {local && (
            <span className="rounded bg-[#f5c518]/15 px-1.5 py-0.5 text-[11px]">
              {LOCAL_ICONS[local]} {LOCAL_LABELS[local]}
            </span>
          )}
        </div>
      )}

      {!editing && !hasAny && (
        <div className="text-xs text-zinc-500">
          Sem qualificação BANT preenchida. Clique em <strong>Editar</strong> pra preencher.
        </div>
      )}

      {!editing && hasAny && (
        <div className="flex flex-wrap gap-1.5">
          {estoque && <Chip>📦 {ESTOQUE_LABELS[estoque]}</Chip>}
          {historico && <Chip>📈 {HISTORICO_LABELS[historico]}</Chip>}
          {estrutura && <Chip>👥 {ESTRUTURA_LABELS[estrutura]}</Chip>}
          {bantBudget && <Chip>💰 {BANT_BUDGET_LABELS[bantBudget]}</Chip>}
          {bantAuthority && <Chip>🎯 {BANT_AUTHORITY_LABELS[bantAuthority]}</Chip>}
          {bantNeed && <Chip>🔥 {BANT_NEED_LABELS[bantNeed]}</Chip>}
          {bantTiming && <Chip>⏱ {BANT_TIMING_LABELS[bantTiming]}</Chip>}
        </div>
      )}

      {editing && (
        <div className="space-y-3">
          <PillRow
            label="📦 Estoque"
            value={estoque}
            options={Object.entries(ESTOQUE_LABELS).map(([v, l]) => ({ value: v as EstoqueNivel, label: l }))}
            onChange={onEstoque}
          />
          <PillRow
            label="📈 Histórico de tráfego"
            value={historico}
            options={Object.entries(HISTORICO_LABELS).map(([v, l]) => ({ value: v as HistoricoTrafego, label: l }))}
            onChange={onHistorico}
          />
          <PillRow
            label="👥 Estrutura comercial"
            value={estrutura}
            options={Object.entries(ESTRUTURA_LABELS).map(([v, l]) => ({ value: v as EstruturaComercial, label: l }))}
            onChange={onEstrutura}
          />
          <div className="mt-2 mb-1 text-[10px] font-semibold uppercase tracking-wider text-[#f5c518]/80">
            BANT
          </div>
          <PillRow
            label="💰 Budget"
            value={bantBudget}
            options={Object.entries(BANT_BUDGET_LABELS).map(([v, l]) => ({ value: v as BantBudget, label: l }))}
            onChange={onBantBudget}
          />
          <PillRow
            label="🎯 Authority"
            value={bantAuthority}
            options={Object.entries(BANT_AUTHORITY_LABELS).map(([v, l]) => ({ value: v as BantAuthority, label: l }))}
            onChange={onBantAuthority}
          />
          <PillRow
            label="🔥 Need"
            value={bantNeed}
            options={Object.entries(BANT_NEED_LABELS).map(([v, l]) => ({ value: v as BantNeed, label: l }))}
            onChange={onBantNeed}
          />
          <PillRow
            label="⏱ Timing"
            value={bantTiming}
            options={Object.entries(BANT_TIMING_LABELS).map(([v, l]) => ({ value: v as BantTiming, label: l }))}
            onChange={onBantTiming}
          />
          <p className="mt-1 text-[10px] text-zinc-500">
            Lembre de clicar em <strong>Salvar alterações</strong> no fim do painel.
          </p>
        </div>
      )}
    </div>
  );
}

function PillRow<T extends string>({
  label, value, options, onChange,
}: {
  label: string;
  value: T | null;
  options: { value: T; label: string }[];
  onChange: (v: T | null) => void;
}) {
  return (
    <div>
      <div className="mb-1 text-[11px] font-medium text-zinc-300">{label}</div>
      <div className="flex flex-wrap gap-1">
        {options.map((opt) => {
          const selected = opt.value === value;
          return (
            <button
              key={String(opt.value)}
              type="button"
              onClick={() => onChange(selected ? null : opt.value)}
              className={`rounded border px-2 py-1 text-[11px] transition-colors ${
                selected
                  ? "border-[#f5c518]/50 bg-[#f5c518]/15 text-[#f5c518]"
                  : "border-zinc-800 bg-zinc-900/70 text-zinc-400 hover:border-zinc-700"
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Chip({ children }: { children: React.ReactNode }) {
  return (
    <span className="rounded bg-zinc-900/70 px-2 py-1 text-[11px] text-zinc-200">
      {children}
    </span>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-zinc-500">{title}</h3>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-zinc-400">{label}</span>
      {children}
    </label>
  );
}

// Data de rastreio editável manualmente (reunião realizada / negócio ganho /
// entrada no funil). `allowClear=false` esconde o "Limpar" (ex.: created_at, que
// é obrigatório no banco).
function EditableDateRow({
  label, iso, accent, allowClear = true, onSave,
}: {
  label: string;
  iso: string | null;
  accent?: boolean;
  allowClear?: boolean;
  onSave: (iso: string | null) => Promise<void>;
}) {
  const init = (() => {
    if (!iso) return "";
    const s = splitIso(iso);
    return s.date && s.time ? `${s.date}T${s.time}` : "";
  })();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(init);
  const [saving, setSaving] = useState(false);

  async function save(value: string | null) {
    setSaving(true);
    try {
      await onSave(value);
      setEditing(false);
    } finally {
      setSaving(false);
    }
  }

  if (editing) {
    return (
      <div className="flex flex-col gap-1.5 rounded-md border border-zinc-800/70 bg-zinc-900/40 p-2">
        <span className="text-zinc-500">{label}</span>
        <input
          type="datetime-local"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          className="rounded border border-zinc-800 bg-[#0f1218] px-2 py-1 text-xs text-zinc-100 outline-none focus:border-[#f5c518] [color-scheme:dark]"
        />
        <div className="flex items-center gap-2">
          <button
            onClick={() => save(draft ? new Date(draft).toISOString() : null)}
            disabled={saving}
            className="rounded bg-[#f5c518] px-2.5 py-1 text-[11px] font-semibold text-zinc-950 hover:bg-[#ffd633] disabled:opacity-50"
          >
            {saving ? "…" : "Salvar"}
          </button>
          {allowClear && iso && (
            <button onClick={() => save(null)} disabled={saving} className="text-[11px] text-zinc-500 hover:text-rose-400">
              Limpar
            </button>
          )}
          <button onClick={() => { setDraft(init); setEditing(false); }} className="text-[11px] text-zinc-500 hover:text-zinc-300">
            Cancelar
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-center justify-between gap-2">
      <dt className="text-zinc-500">{label}</dt>
      <dd className="flex items-center gap-1.5">
        {iso ? (
          <span className={`flex items-center gap-1.5 font-medium ${accent ? "text-emerald-300" : "text-zinc-300"}`}>
            <Calendar size={11} className="text-zinc-500" />
            {format(new Date(iso), "d 'de' MMM yyyy 'às' HH:mm", { locale: ptBR })}
          </span>
        ) : (
          <span className="text-zinc-600">—</span>
        )}
        <button
          onClick={() => { setDraft(init); setEditing(true); }}
          className="text-zinc-600 hover:text-zinc-300"
          aria-label={`Editar ${label}`}
        >
          <Pencil size={10} />
        </button>
      </dd>
    </div>
  );
}

// CallRecordingPlayer + CallRecording foram extraídos pra @/components/lead/CallRecordingPlayer
// (reaproveitados no MeetingModal da Agenda).
