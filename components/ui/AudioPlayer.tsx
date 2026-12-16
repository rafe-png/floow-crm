"use client";

import { useEffect, useRef, useState } from "react";
import { Play, Pause } from "lucide-react";

// Velocidades no ciclo do botão (clica pra avançar pra próxima).
const SPEEDS = [1, 1.25, 1.5, 2];

function fmt(s: number): string {
  if (!Number.isFinite(s) || s < 0) s = 0;
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${String(sec).padStart(2, "0")}`;
}

/**
 * Player de áudio com SEEK (arrastar/pular) e controle de VELOCIDADE.
 *
 * Por que não usar só `<audio controls>`: as gravações de ligação vêm do
 * MediaRecorder em WebM/Opus, que frequentemente NÃO traz a duração no
 * container. Sem isso, o player nativo não sabe o tamanho total → a barra
 * fica "presa" e você não consegue adiantar; só dá pra ouvir do começo ao fim.
 *
 * Correção: no load, se a duração vier Infinity/NaN, forçamos o browser a
 * indexar o arquivo inteiro (seek pra um tempo enorme e volta pra 0) — isso
 * habilita o seek de verdade. E usamos `durationMs` (quando vem do banco)
 * como duração conhecida pra barra já funcionar de cara.
 */
export function AudioPlayer({
  src,
  durationMs,
  autoPlay,
  className = "",
}: {
  src: string;
  durationMs?: number | null;
  autoPlay?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLAudioElement>(null);
  const fixedRef = useRef(false);   // já tentou corrigir a duração
  const fixingRef = useRef(false);  // está no meio da correção (ignora timeupdate)
  const [playing, setPlaying] = useState(false);
  const [cur, setCur] = useState(0);
  const [dur, setDur] = useState(durationMs ? durationMs / 1000 : 0);
  const [speedIdx, setSpeedIdx] = useState(0);

  useEffect(() => {
    const a = ref.current;
    if (!a) return;

    function fixDuration() {
      const el = ref.current;
      if (!el || fixedRef.current) return;
      fixedRef.current = true;
      if (el.duration === Infinity || Number.isNaN(el.duration)) {
        fixingRef.current = true;
        const onUpdate = () => {
          const el2 = ref.current;
          if (!el2) return;
          el2.removeEventListener("timeupdate", onUpdate);
          try { el2.currentTime = 0; } catch {}
          fixingRef.current = false;
          if (Number.isFinite(el2.duration) && el2.duration > 0) setDur(el2.duration);
        };
        el.addEventListener("timeupdate", onUpdate);
        try { el.currentTime = 1e101; } catch {}
      } else if (Number.isFinite(el.duration) && el.duration > 0) {
        setDur(el.duration);
      }
    }

    const onMeta = () => fixDuration();
    const onTime = () => { if (!fixingRef.current && ref.current) setCur(ref.current.currentTime); };
    const onPlay = () => setPlaying(true);
    const onPause = () => setPlaying(false);
    const onEnd = () => setPlaying(false);

    a.addEventListener("loadedmetadata", onMeta);
    a.addEventListener("timeupdate", onTime);
    a.addEventListener("play", onPlay);
    a.addEventListener("pause", onPause);
    a.addEventListener("ended", onEnd);
    // metadata já em cache → roda FORA do corpo do efeito (regra React 19)
    if (a.readyState >= 1) queueMicrotask(fixDuration);

    return () => {
      a.removeEventListener("loadedmetadata", onMeta);
      a.removeEventListener("timeupdate", onTime);
      a.removeEventListener("play", onPlay);
      a.removeEventListener("pause", onPause);
      a.removeEventListener("ended", onEnd);
    };
  }, [src]);

  const total = dur || (durationMs ? durationMs / 1000 : 0);
  const pct = total > 0 ? Math.min(100, (cur / total) * 100) : 0;

  function toggle() {
    const a = ref.current;
    if (!a) return;
    if (a.paused) a.play().catch(() => {}); else a.pause();
  }

  function seekToClientX(clientX: number, el: HTMLElement) {
    const a = ref.current;
    if (!a || total <= 0) return;
    const rect = el.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    const t = ratio * total;
    try { a.currentTime = t; setCur(t); } catch {}
  }

  function cycleSpeed() {
    const next = (speedIdx + 1) % SPEEDS.length;
    setSpeedIdx(next);
    if (ref.current) ref.current.playbackRate = SPEEDS[next];
  }

  return (
    <div className={`flex items-center gap-2 ${className}`}>
      <audio ref={ref} src={src} autoPlay={autoPlay} preload="metadata" className="hidden" />

      <button
        type="button"
        onClick={toggle}
        onPointerDown={(e) => e.stopPropagation()}
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#f5c518] text-black transition hover:bg-[#ffd633]"
        title={playing ? "Pausar" : "Tocar"}
      >
        {playing ? <Pause size={14} /> : <Play size={14} className="ml-0.5" />}
      </button>

      {/* barra de progresso clicável (seek) */}
      <div
        className="group relative h-1.5 flex-1 cursor-pointer rounded-full bg-zinc-800"
        onClick={(e) => seekToClientX(e.clientX, e.currentTarget)}
        onPointerDown={(e) => e.stopPropagation()}
        title="Clique pra adiantar"
      >
        <div className="absolute inset-y-0 left-0 rounded-full bg-[#f5c518]" style={{ width: `${pct}%` }} />
        <div
          className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#f5c518] opacity-0 shadow transition group-hover:opacity-100"
          style={{ left: `${pct}%` }}
        />
      </div>

      <span className="shrink-0 tabular-nums text-[10px] text-zinc-500">{fmt(cur)} / {fmt(total)}</span>

      <button
        type="button"
        onClick={cycleSpeed}
        onPointerDown={(e) => e.stopPropagation()}
        className="shrink-0 rounded-md border border-zinc-700 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-zinc-300 transition hover:border-[#f5c518] hover:text-[#f5c518]"
        title="Velocidade de reprodução"
      >
        {SPEEDS[speedIdx]}×
      </button>
    </div>
  );
}
