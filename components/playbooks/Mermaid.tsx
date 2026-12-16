"use client";

import { useEffect, useRef, useState } from "react";
import { Maximize2, Minus, Plus } from "lucide-react";

// Renderiza diagramas Mermaid (mindmap = mapa mental · flowchart = organograma)
// no tema dark, com zoom/pan tipo Miro. Carrega o mermaid sob demanda (é pesado).
let _seq = 0;

export function Mermaid({ code }: { code: string }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [err, setErr] = useState<string | null>(null);
  const [scale, setScale] = useState(1);

  // Pan (arrastar) — offset em px.
  const panRef = useRef({ x: 0, y: 0, dragging: false, sx: 0, sy: 0 });
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const mermaid = (await import("mermaid")).default;
        mermaid.initialize({
          startOnLoad: false,
          theme: "dark",
          securityLevel: "loose",
          fontFamily: "ui-sans-serif, system-ui, sans-serif",
          themeVariables: {
            background: "#0a0a0a",
            primaryColor: "#18181b",
            primaryTextColor: "#fafafa",
            primaryBorderColor: "#f5c518",
            lineColor: "#71717a",
            fontSize: "15px",
          },
          mindmap: { padding: 14 },
          flowchart: { curve: "basis", padding: 16 },
        });
        const id = "floow-mmd-" + ++_seq;
        const { svg } = await mermaid.render(id, (code || "").trim() || "flowchart TD\n  vazio[Sem conteúdo ainda]");
        if (cancelled || !hostRef.current) return;
        hostRef.current.innerHTML = svg;
        // Dá dimensão explícita a partir do viewBox — sem isso o SVG colapsa a 0×0
        // dentro do container flex (some da tela). O zoom/pan cuida do resto.
        const el = hostRef.current.querySelector("svg");
        if (el) {
          const vb = el.getAttribute("viewBox");
          if (vb) {
            const parts = vb.split(/[\s,]+/).map(Number);
            const w = parts[2], h = parts[3];
            if (w > 0 && h > 0) { el.setAttribute("width", String(w)); el.setAttribute("height", String(h)); }
          }
          el.style.maxWidth = "none";
          el.style.height = "";
        }
        setErr(null);
      } catch (e) {
        if (!cancelled) setErr(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => { cancelled = true; };
  }, [code]);

  function reset() { setScale(1); panRef.current.x = 0; panRef.current.y = 0; apply(); }
  function apply() {
    const w = wrapRef.current; if (!w) return;
    w.style.transform = `translate(${panRef.current.x}px, ${panRef.current.y}px) scale(${scale})`;
  }
  useEffect(() => { apply(); }, [scale]);

  function onDown(e: React.PointerEvent) {
    panRef.current.dragging = true; panRef.current.sx = e.clientX - panRef.current.x; panRef.current.sy = e.clientY - panRef.current.y;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }
  function onMove(e: React.PointerEvent) {
    if (!panRef.current.dragging) return;
    panRef.current.x = e.clientX - panRef.current.sx; panRef.current.y = e.clientY - panRef.current.sy; apply();
  }
  function onUp() { panRef.current.dragging = false; }

  if (err) {
    return (
      <div className="rounded-lg border border-rose-500/30 bg-rose-500/5 p-4">
        <p className="mb-2 text-xs font-semibold text-rose-300">Não consegui desenhar o diagrama. Confira a sintaxe Mermaid:</p>
        <pre className="overflow-x-auto whitespace-pre-wrap text-xs text-rose-200/80">{err}</pre>
      </div>
    );
  }

  return (
    <div className="relative h-full min-h-[420px] overflow-hidden rounded-xl border border-zinc-800 bg-[#0c0c0e]">
      <div
        className="h-full w-full cursor-grab active:cursor-grabbing"
        onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerLeave={onUp}
        style={{ touchAction: "none" }}
      >
        <div ref={wrapRef} className="flex h-full w-full items-center justify-center p-6 will-change-transform" style={{ transformOrigin: "center center" }}>
          <div ref={hostRef} className="[&_svg]:overflow-visible" />
        </div>
      </div>
      {/* Controles de zoom */}
      <div className="absolute bottom-3 right-3 flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950/90 p-1 backdrop-blur">
        <button onClick={() => setScale((s) => Math.max(0.3, +(s - 0.2).toFixed(2)))} title="Menos zoom" className="rounded p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"><Minus size={15} /></button>
        <span className="w-10 text-center text-xs tabular-nums text-zinc-400">{Math.round(scale * 100)}%</span>
        <button onClick={() => setScale((s) => Math.min(3, +(s + 0.2).toFixed(2)))} title="Mais zoom" className="rounded p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"><Plus size={15} /></button>
        <button onClick={reset} title="Redefinir" className="rounded p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"><Maximize2 size={14} /></button>
      </div>
      <div className="pointer-events-none absolute left-3 top-3 rounded-md bg-zinc-950/70 px-2 py-1 text-[10px] text-zinc-500 backdrop-blur">arraste pra mover · zoom nos botões</div>
    </div>
  );
}
