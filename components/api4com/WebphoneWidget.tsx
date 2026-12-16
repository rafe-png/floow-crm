"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Loader2, Mic, MicOff, Phone, PhoneOff, Wifi, WifiOff } from "lucide-react";
import { webphoneManager, type WebphoneSnapshot } from "@/lib/api4com/webphone";
import { CALL_OUTCOME_PHONE } from "@/lib/types";

// Widget flutuante do webphone embutido. Montado no AppShell (não desmonta ao
// navegar — requisito da API4COM: recarregar/desmontar encerra a ligação).
// Mostra o status (online/offline) e, em ligação, o cronômetro + mudo + desligar.

function fmt(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, "0")}`;
}

export function WebphoneWidget() {
  const snap: WebphoneSnapshot = useSyncExternalStore(
    webphoneManager.subscribe,
    webphoneManager.getSnapshot,
    webphoneManager.getServerSnapshot,
  );

  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (snap.status !== "incall" || !snap.startedAt) return;
    const startedAt = snap.startedAt;
    const iv = setInterval(() => setElapsed(Date.now() - startedAt), 250);
    return () => clearInterval(iv);
  }, [snap.status, snap.startedAt]);

  const active = snap.status === "incall" || snap.status === "calling";

  // Em ligação (ou discando): card expandido com controles.
  if (active) {
    return (
      <div className="fixed bottom-4 right-4 z-[90] w-64 rounded-xl border border-zinc-700 bg-zinc-900/95 p-3 shadow-2xl backdrop-blur">
        <div className="flex items-center gap-2">
          <span className={`flex h-8 w-8 items-center justify-center rounded-full ${snap.status === "incall" ? "bg-emerald-500/15 text-emerald-400" : "bg-sky-500/15 text-sky-400"}`}>
            <Phone size={15} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="truncate text-xs font-medium text-zinc-100">{snap.label || "Ligação"}</div>
            <div className="text-[11px] text-zinc-400">
              {snap.status === "incall" ? `Em ligação · ${fmt(elapsed)}` : "Discando… atenda no fone"}
            </div>
          </div>
        </div>
        <div className="mt-2.5 flex items-center gap-2">
          <button
            onClick={() => webphoneManager.toggleMute()}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-md border px-2 py-1.5 text-[11px] ${snap.muted ? "border-amber-500/40 bg-amber-500/10 text-amber-300" : "border-zinc-700 bg-zinc-800/60 text-zinc-300 hover:bg-zinc-800"}`}
          >
            {snap.muted ? <MicOff size={13} /> : <Mic size={13} />}
            {snap.muted ? "Mudo" : "Mic"}
          </button>
          <button
            onClick={() => webphoneManager.hangup()}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-md bg-rose-600 px-2 py-1.5 text-[11px] font-semibold text-white hover:bg-rose-500"
          >
            <PhoneOff size={13} /> Desligar
          </button>
        </div>
      </div>
    );
  }

  // Ligação terminou → popup "Como foi a ligação?" (resultado manual = verdade).
  if (snap.pendingOutcome) {
    return (
      <div className="fixed bottom-4 right-4 z-[90] w-64 rounded-xl border border-zinc-700 bg-zinc-900/95 p-3 shadow-2xl backdrop-blur">
        <div className="mb-0.5 flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-zinc-100">Como foi a ligação?</span>
          <button
            onClick={() => webphoneManager.dismissOutcome()}
            className="text-[10px] text-zinc-500 hover:text-zinc-300"
            title="Pular (deixa o resultado automático)"
          >
            Pular
          </button>
        </div>
        {snap.pendingOutcome.label && (
          <div className="mb-2 truncate text-[11px] text-zinc-400">{snap.pendingOutcome.label}</div>
        )}
        <div className="grid grid-cols-2 gap-1.5">
          {CALL_OUTCOME_PHONE.map((o) => (
            <button
              key={o.value}
              onClick={() => webphoneManager.submitOutcome(o.value)}
              className="rounded-md border border-zinc-700 bg-zinc-800/60 px-2 py-1.5 text-[11px] text-zinc-200 hover:border-[#f5c518]/50 hover:bg-zinc-800"
            >
              {o.label}
            </button>
          ))}
        </div>
      </div>
    );
  }

  // Fora de ligação: chip compacto de status.
  const chip = (() => {
    switch (snap.status) {
      case "loading":
      case "connecting":
        return { icon: <Loader2 size={13} className="animate-spin" />, text: "Conectando telefone…", cls: "text-sky-300 border-sky-500/30", onClick: undefined };
      case "online":
        return { icon: <Wifi size={13} />, text: "Telefone online", cls: "text-emerald-400 border-emerald-500/30", onClick: undefined };
      case "error":
        return { icon: <WifiOff size={13} />, text: snap.error || "Telefone: erro", cls: "text-rose-400 border-rose-500/30", onClick: () => webphoneManager.ensureOnline() };
      case "offline":
        return { icon: <WifiOff size={13} />, text: "Ficar online", cls: "text-zinc-300 border-zinc-700", onClick: () => webphoneManager.ensureOnline() };
      default: // idle
        return { icon: <Phone size={13} />, text: "Ficar online", cls: "text-zinc-400 border-zinc-800", onClick: () => webphoneManager.ensureOnline() };
    }
  })();

  return (
    <div className="fixed bottom-4 right-4 z-[90]">
      <button
        type="button"
        onClick={chip.onClick}
        disabled={!chip.onClick}
        title={snap.error || "Webphone (API4COM)"}
        className={`flex items-center gap-1.5 rounded-full border bg-zinc-900/90 px-3 py-1.5 text-[11px] shadow-lg backdrop-blur disabled:cursor-default ${chip.cls} ${chip.onClick ? "hover:bg-zinc-800" : ""}`}
      >
        {chip.icon}
        <span className="max-w-[180px] truncate">{chip.text}</span>
      </button>
    </div>
  );
}
