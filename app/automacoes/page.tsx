"use client";

import { useState } from "react";
import { AudioLines, MessageSquareText, Repeat, Zap, Sparkles, Send } from "lucide-react";
import { TopBar } from "@/components/layout/TopBar";
import { AudiosManager } from "@/components/automacoes/AudiosManager";
import { AbordagemPanel } from "@/components/automacoes/AbordagemPanel";
import { CannedMessagesManager } from "@/components/automacoes/CannedMessagesManager";

type TabKey = "audios" | "abordagens" | "mensagens" | "cadencias" | "gatilhos";

const TABS: { key: TabKey; label: string; icon: typeof Zap; soon: boolean; ideia: string }[] = [
  { key: "audios", label: "Áudios", icon: AudioLines, soon: false, ideia: "" },
  { key: "abordagens", label: "Abordagens", icon: Send, soon: false, ideia: "" },
  {
    key: "mensagens", label: "Mensagens prontas", icon: MessageSquareText, soon: false,
    ideia: "Respostas e abordagens padronizadas que a extensão insere no WhatsApp com 1 clique — igual os áudios, mas em texto. Cada uma pode ter variação e ser por pessoa (SDR/Closer).",
  },
  {
    key: "cadencias", label: "Cadências de follow-up", icon: Repeat, soon: true,
    ideia: "Sequências automáticas de follow-up (D+1, D+3, D+5…). Ao entrar numa cadência, o CRM cria as tarefas sozinho na agenda — ninguém esquece de recontatar.",
  },
  {
    key: "gatilhos", label: "Gatilhos", icon: Zap, soon: true,
    ideia: "Regras do tipo \"quando o lead entra na etapa X, dispara Y\": manda uma mensagem, cria uma tarefa, avisa o Closer. A automação do funil ponta a ponta.",
  },
];

export default function AutomacoesPage() {
  const [tab, setTab] = useState<TabKey>("audios");
  const active = TABS.find((t) => t.key === tab)!;

  return (
    <>
      <TopBar title="Automações" />

      {/* Guias */}
      <div className="flex items-center gap-1 overflow-x-auto border-b border-zinc-900 bg-zinc-950/40 px-3">
        {TABS.map((t) => {
          const Icon = t.icon;
          const on = t.key === tab;
          return (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={`flex shrink-0 items-center gap-2 border-b-2 px-3.5 py-2.5 text-sm transition-colors ${
                on ? "border-[#f5c518] text-[#f5c518]" : "border-transparent text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <Icon size={15} strokeWidth={on ? 2.5 : 2} />
              {t.label}
              {t.soon && <span className="rounded-full bg-zinc-800 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-zinc-400">em breve</span>}
            </button>
          );
        })}
      </div>

      <main className="flex-1 overflow-y-auto px-4 py-6 sm:px-6">
        {tab === "audios" ? (
          <AudiosManager />
        ) : tab === "abordagens" ? (
          <AbordagemPanel />
        ) : tab === "mensagens" ? (
          <CannedMessagesManager />
        ) : (
          <div className="mx-auto max-w-2xl">
            <div className="rounded-xl border border-dashed border-white/15 bg-white/[0.02] p-8 text-center">
              <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-[#f5c518]/10 text-[#f5c518]">
                <active.icon size={24} />
              </div>
              <h2 className="mb-1 flex items-center justify-center gap-2 text-lg font-semibold text-white">
                {active.label}
                <span className="rounded-full bg-zinc-800 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-zinc-400">em breve</span>
              </h2>
              <p className="mx-auto max-w-md text-sm leading-relaxed text-neutral-400">{active.ideia}</p>
              <p className="mt-4 flex items-center justify-center gap-1.5 text-xs text-neutral-600">
                <Sparkles size={13} /> Base montada — a função interna a gente liga depois.
              </p>
            </div>
          </div>
        )}
      </main>
    </>
  );
}
