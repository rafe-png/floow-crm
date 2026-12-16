"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useLeadsContext } from "@/lib/contexts/LeadsContext";
import { useTeamContext } from "@/lib/contexts/TeamContext";
import type { Lead } from "@/lib/types";

// Avisa o SDR quando um lead passa a ser dele (admin reatribuiu o sdr_responsavel).
// Detecta pela mudança que chega via realtime do useLeads (contexto), comparando
// o dono anterior de cada lead com o atual. Mostra popup na tela + notificação do
// navegador. Só pra reatribuições de leads que JÁ existiam (não pra leads novos).

const STORAGE_KEY = "floow:notified-transfers";

function loadNotified(): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? new Set(JSON.parse(raw) as string[]) : new Set();
  } catch {
    return new Set();
  }
}
function saveNotified(s: Set<string>) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify([...s].slice(-300))); } catch { /* ok */ }
}
function ensurePermission() {
  if (typeof Notification === "undefined") return;
  if (Notification.permission === "default") { try { Notification.requestPermission(); } catch { /* ok */ } }
}

type Toast = { key: string; lead: Lead };

export function LeadTransferNotifier() {
  const { leads } = useLeadsContext();
  const { currentMember } = useTeamContext();
  const myName = currentMember?.name ?? null;

  const [toasts, setToasts] = useState<Toast[]>([]);
  const prevSdr = useRef<Map<string, string | null>>(new Map());
  const initialized = useRef(false);

  useEffect(() => { ensurePermission(); }, []);

  useEffect(() => {
    if (!myName) return;

    // Primeira carga (ou troca de usuário): fotografa o estado atual SEM notificar.
    if (!initialized.current) {
      const snap = new Map<string, string | null>();
      for (const l of leads) snap.set(l.id, l.sdr_responsavel);
      prevSdr.current = snap;
      initialized.current = true;
      return;
    }

    const notified = loadNotified();
    const fresh: Toast[] = [];
    for (const l of leads) {
      const had = prevSdr.current.has(l.id);
      const prev = prevSdr.current.get(l.id) ?? null;
      const nowMine = l.sdr_responsavel === myName;
      const wasMine = prev === myName;
      // Virou meu, não era, e o lead já existia antes (reatribuição — não lead novo).
      if (had && nowMine && !wasMine) {
        const key = `${l.id}:${myName}`;
        if (!notified.has(key)) {
          notified.add(key);
          fresh.push({ key, lead: l });
          if (typeof Notification !== "undefined" && Notification.permission === "granted") {
            try {
              const n = new Notification("📥 Lead transferido pra você", { body: l.empresa || l.nome, tag: key });
              n.onclick = () => { window.focus(); window.location.href = `/conversas?lead=${l.id}`; n.close(); };
            } catch { /* ok */ }
          }
        }
      }
      prevSdr.current.set(l.id, l.sdr_responsavel);
    }

    if (fresh.length) {
      saveNotified(notified);
      setToasts((t) => [...t, ...fresh]);
      for (const f of fresh) {
        setTimeout(() => setToasts((t) => t.filter((x) => x.key !== f.key)), 10_000);
      }
    }
  }, [leads, myName]);

  function dismiss(key: string) { setToasts((t) => t.filter((x) => x.key !== key)); }

  if (!toasts.length) return null;
  return (
    <div className="fixed bottom-4 right-4 z-[90] flex max-w-[calc(100vw-2rem)] flex-col gap-2">
      {toasts.map((t) => (
        <div key={t.key} className="floow-transfer-toast w-72 rounded-xl border border-[#f5c518]/40 bg-zinc-950 p-3 shadow-2xl">
          <div className="flex items-start gap-2">
            <span className="text-lg leading-none">📥</span>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold text-[#f5c518]">Lead transferido pra você</div>
              <div className="mt-0.5 truncate text-sm text-zinc-100">{t.lead.empresa || t.lead.nome}</div>
              {t.lead.empresa && t.lead.nome && (
                <div className="truncate text-[11px] text-zinc-500">{t.lead.nome}</div>
              )}
              <div className="mt-2 flex items-center gap-2">
                <Link
                  href={`/conversas?lead=${t.lead.id}`}
                  onClick={() => dismiss(t.key)}
                  className="rounded-md bg-[#f5c518] px-2.5 py-1 text-xs font-semibold text-zinc-950 hover:bg-[#ffd633]"
                >
                  Ver lead
                </Link>
                <button onClick={() => dismiss(t.key)} className="text-xs text-zinc-500 hover:text-zinc-300">Dispensar</button>
              </div>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
