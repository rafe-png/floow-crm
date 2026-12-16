"use client";

import { useEffect, useRef, useState } from "react";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { Loader2, Send } from "lucide-react";
import { WhatsAppIcon } from "@/components/icons/BrandIcons";
import { AudioPlayer } from "@/components/ui/AudioPlayer";
import { useLeadMessages, type LeadMessage } from "@/lib/hooks/useLeadMessages";
import { STATUS_LABELS, whatsappLink, WHATSAPP_TAB, type Lead } from "@/lib/types";

export function ChatPanel({ lead }: { lead: Lead }) {
  const { messages, loading, reload } = useLeadMessages(lead.id);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  // Rola pro fim quando chegam mensagens.
  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: "auto" }); }, [messages.length]);

  async function send() {
    const text = draft.trim();
    if (!text || sending) return;
    setSending(true); setErr(null);
    try {
      const res = await fetch("/api/conversas/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ leadId: lead.id, message: text }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) { setErr(json.error || "Falha ao enviar."); return; }
      setDraft("");
      reload();
    } catch {
      setErr("Erro de rede ao enviar.");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="flex h-full flex-col">
      {/* Cabeçalho da conversa */}
      <div className="flex items-center justify-between gap-2 border-b border-zinc-900 bg-zinc-950/60 px-4 py-3">
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold text-zinc-100">{lead.empresa || lead.nome}</div>
          <div className="truncate text-[11px] text-zinc-500">
            {lead.empresa ? lead.nome + " · " : ""}{STATUS_LABELS[lead.status]}
          </div>
        </div>
        <a
          href={whatsappLink(lead.telefone)}
          target={WHATSAPP_TAB}
          className="flex shrink-0 items-center gap-1.5 rounded-md border border-[#25D366]/30 px-2.5 py-1.5 text-xs font-medium text-[#25D366] hover:bg-[#25D366]/10"
          title="Abrir no WhatsApp"
        >
          <WhatsAppIcon size={14} /> WhatsApp
        </a>
      </div>

      {/* Timeline */}
      <div className="flex-1 space-y-2 overflow-y-auto px-4 py-4">
        {loading && messages.length === 0 ? (
          <p className="pt-8 text-center text-xs text-zinc-500">Carregando conversa…</p>
        ) : messages.length === 0 ? (
          <div className="mx-auto mt-10 max-w-xs rounded-xl border border-zinc-800/70 bg-zinc-900/30 px-4 py-5 text-center text-xs text-zinc-500">
            <p className="font-medium text-zinc-400">Conversa registrada a partir de agora</p>
            <p className="mt-1.5 text-[11px] leading-relaxed text-zinc-600">
              O WhatsApp não libera o histórico antigo pra API. As mensagens novas (que o lead mandar ou vocês enviarem) aparecem aqui em tempo real.
            </p>
          </div>
        ) : (
          messages.map((m, i) => <Bubble key={m.id} m={m} prev={messages[i - 1]} />)
        )}
        <div ref={bottomRef} />
      </div>

      {/* Composer */}
      <div className="border-t border-zinc-900 bg-zinc-950/60 px-3 py-3">
        {err && <p className="mb-1.5 px-1 text-[11px] text-rose-400">{err}</p>}
        <div className="flex items-end gap-2">
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
            rows={1}
            placeholder="Escreva uma mensagem… (Enter envia, Shift+Enter quebra linha)"
            className="max-h-32 min-h-[40px] flex-1 resize-y rounded-lg border border-zinc-800 bg-[#0f1218] px-3 py-2 text-sm text-zinc-100 outline-none focus:border-[#f5c518]"
          />
          <button
            onClick={send}
            disabled={sending || !draft.trim()}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#f5c518] text-zinc-950 hover:bg-[#ffd633] disabled:opacity-40"
            title="Enviar"
          >
            {sending ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
          </button>
        </div>
        <p className="mt-1 px-1 text-[10px] text-zinc-600">Enviado pelo seu número do WhatsApp (sua instância do Z-API).</p>
      </div>
    </div>
  );
}

function Bubble({ m, prev }: { m: LeadMessage; prev?: LeadMessage }) {
  const out = m.direction === "out";
  const label = out ? (m.author_name ? `via ${m.author_name}` : "você") : (m.sender_name || null);
  // Mostra o rótulo só quando muda de "lado"/autor em relação à anterior.
  const showLabel = !prev || prev.direction !== m.direction || (prev.author_name ?? "") !== (m.author_name ?? "");

  return (
    <div className={`flex ${out ? "justify-end" : "justify-start"}`}>
      <div className={`max-w-[78%] rounded-2xl px-3 py-2 text-sm ${out ? "bg-[#f5c518]/15 text-zinc-100" : "bg-zinc-800/80 text-zinc-100"}`}>
        {showLabel && label && (
          <div className={`mb-0.5 text-[10px] font-semibold ${out ? "text-[#f5c518]" : "text-sky-300"}`}>{label}</div>
        )}
        <MessageContent m={m} />
        <div className={`mt-1 text-right text-[9px] ${out ? "text-[#f5c518]/70" : "text-zinc-500"}`}>
          {format(new Date(m.ts), "d MMM · HH:mm", { locale: ptBR })}
        </div>
      </div>
    </div>
  );
}

function MessageContent({ m }: { m: LeadMessage }) {
  if (m.type === "image" && m.media_url) {
    return (
      <div>
        <a href={m.media_url} target="_blank" rel="noopener noreferrer">
          <img src={m.media_url} alt="imagem" className="max-h-64 rounded-lg" />
        </a>
        {m.body && <p className="mt-1 whitespace-pre-wrap">{m.body}</p>}
      </div>
    );
  }
  if (m.type === "audio" && m.media_url) {
    return <div className="min-w-[200px]"><AudioPlayer src={m.media_url} /></div>;
  }
  if (m.type === "video" && m.media_url) {
    return (
      <div>
        <video src={m.media_url} controls className="max-h-64 rounded-lg" />
        {m.body && <p className="mt-1 whitespace-pre-wrap">{m.body}</p>}
      </div>
    );
  }
  if (m.type === "document" && m.media_url) {
    return (
      <a href={m.media_url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 text-[#f5c518] underline">
        📄 {m.media_filename || "documento"}
      </a>
    );
  }
  if (m.type === "sticker" && m.media_url) {
    return <img src={m.media_url} alt="figurinha" className="h-24 w-24 object-contain" />;
  }
  if (m.body) return <p className="whitespace-pre-wrap break-words">{m.body}</p>;
  return <p className="italic text-zinc-500">[mensagem sem texto]</p>;
}
