"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { WhatsAppIcon } from "@/components/icons/BrandIcons";
import { msgConfirmacao } from "@/lib/messages";

// Popup BLOQUEANTE ao agendar a reunião: manda a confirmação no WhatsApp.
// Não dá pra sair sem marcar "feito". Só então segue pro popup de tarefa.
export function WhatsAppConfirmDialog({
  nome, dataIso, onDone,
}: {
  nome: string;
  dataIso: string | null;
  onDone: () => void;
}) {
  const msg = msgConfirmacao(nome, dataIso);
  const [copied, setCopied] = useState(false);
  const [done, setDone] = useState(false);

  async function copy() {
    try { await navigator.clipboard.writeText(msg); setCopied(true); setTimeout(() => setCopied(false), 1600); }
    catch { /* clipboard bloqueado — o texto está visível pra copiar na mão */ }
  }

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
      <div className="flex w-full max-w-lg flex-col rounded-xl border border-zinc-800 bg-zinc-950 shadow-2xl">
        <header className="flex items-center gap-2 border-b border-zinc-800 px-5 py-3">
          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#25D366]/15 text-[#25D366]"><WhatsAppIcon size={15} /></span>
          <div>
            <h2 className="text-base font-semibold text-zinc-100">Confirmação no WhatsApp</h2>
            <p className="text-[11px] text-zinc-500">Mande a confirmação pro cliente antes de seguir.</p>
          </div>
        </header>

        <div className="space-y-3 px-5 py-4">
          <div className="whitespace-pre-wrap rounded-lg border border-zinc-800 bg-[#0f1218] p-3 text-sm leading-relaxed text-zinc-200">
            {msg}
          </div>
          <button
            onClick={copy}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#25D366]/40 bg-[#25D366]/10 px-4 py-2.5 text-sm font-semibold text-[#25D366] hover:bg-[#25D366]/20"
          >
            {copied ? <Check size={16} /> : <Copy size={16} />} {copied ? "Copiado!" : "Copiar mensagem"}
          </button>

          <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-zinc-800 bg-zinc-900/60 px-3 py-2.5 text-sm text-zinc-200">
            <input type="checkbox" checked={done} onChange={(e) => setDone(e.target.checked)} className="h-4 w-4 accent-[#f5c518]" />
            Já enviei a confirmação pro cliente <span className="font-semibold text-[#f5c518]">(feito)</span>
          </label>
        </div>

        <footer className="flex items-center justify-end border-t border-zinc-800 px-5 py-3">
          <button
            onClick={onDone}
            disabled={!done}
            className="rounded-md bg-[#f5c518] px-5 py-2 text-sm font-semibold text-zinc-950 hover:bg-[#ffd633] disabled:cursor-not-allowed disabled:opacity-40"
          >
            Continuar
          </button>
        </footer>
      </div>
    </div>
  );
}
