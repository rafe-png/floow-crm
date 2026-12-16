"use client";

import { useState } from "react";
import { Check, Copy, MapPin } from "lucide-react";
import { WhatsAppIcon } from "@/components/icons/BrandIcons";
import { msgConfirmacao, msgLembrete, msgLocalizacao } from "@/lib/messages";
import { whatsappLink, WHATSAPP_TAB, type Lead } from "@/lib/types";

// Mensagens prontas da reunião (Confirmação + Lembrete) — aparece em qualquer
// lugar que mostre um lead JÁ agendado (painel, agenda, tarefa). Copia com 1 clique.
export function ReuniaoMensagens({ lead }: { lead: Pick<Lead, "nome" | "telefone" | "data_agendamento" | "local"> }) {
  const [copied, setCopied] = useState<"" | "conf" | "lemb">("");
  if (!lead.data_agendamento) return null;

  async function copy(which: "conf" | "lemb") {
    const txt = which === "conf"
      ? msgConfirmacao(lead.nome, lead.data_agendamento)
      : msgLembrete(lead.nome, lead.data_agendamento, lead.local ?? null);
    try { await navigator.clipboard.writeText(txt); setCopied(which); setTimeout(() => setCopied(""), 1500); }
    catch { /* clipboard bloqueado */ }
  }

  const btn = "flex items-center gap-1.5 rounded-md border border-[#25D366]/40 bg-[#25D366]/10 px-2.5 py-1.5 text-xs font-medium text-[#25D366] hover:bg-[#25D366]/20";
  return (
    <div className="rounded-lg border border-[#25D366]/25 bg-[#25D366]/5 p-2.5">
      <div className="mb-1.5 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-[#25D366]">
        <WhatsAppIcon size={12} /> Mensagens da reunião
      </div>
      <div className="flex flex-wrap gap-1.5">
        <button type="button" onClick={() => copy("conf")} className={btn}>
          {copied === "conf" ? <Check size={12} /> : <Copy size={12} />} {copied === "conf" ? "Copiado!" : "Confirmação"}
        </button>
        <button type="button" onClick={() => copy("lemb")} className={btn}>
          {copied === "lemb" ? <Check size={12} /> : <Copy size={12} />} {copied === "lemb" ? "Copiado!" : "Lembrete"}
        </button>
        {lead.local === "presencial" && (
          <a
            href={whatsappLink(lead.telefone, msgLocalizacao(lead.nome))}
            target={WHATSAPP_TAB}
            className={btn}
            title="Abrir o WhatsApp do lead com a localização do escritório"
          >
            <MapPin size={12} /> Localização
          </a>
        )}
      </div>
    </div>
  );
}
