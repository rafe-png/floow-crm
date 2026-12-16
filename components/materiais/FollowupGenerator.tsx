"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Copy, Download, ImageUp, Loader2, RotateCcw, Upload, X } from "lucide-react";
import { useTeamContext } from "@/lib/contexts/TeamContext";
import { getSupabase } from "@/lib/supabase/client";
import { modelBgUrl, type FollowupModel, type NameSpec } from "./followupModels";

const SOLID_FONT = 'Impact, Haettenschweiler, "Arial Narrow Bold", "Franklin Gothic Heavy", "Arial Black", sans-serif';

// Gerador de imagem de follow-up: desenha a foto (se o modelo usa) + o nome do
// lead sobre a arte-base. Suporta nome sólido (Procura-se) e nome em nuvem (céu).
export function FollowupGenerator({ model, onClose }: { model: FollowupModel; onClose: () => void }) {
  const { isAdmin } = useTeamContext();
  const geo = model.geo;
  const W = geo.w, H = geo.h;
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const [bg, setBg] = useState<HTMLImageElement | null>(null);
  const [bgState, setBgState] = useState<"loading" | "ok" | "missing">("loading");
  const [bgVersion, setBgVersion] = useState(0);

  const [photo, setPhoto] = useState<HTMLImageElement | null>(null);
  const [nome, setNome] = useState(geo.defName ?? "");
  const [fx, setFx] = useState((geo.defFx ?? 50) / 100);
  const [fy, setFy] = useState((geo.defFy ?? 35) / 100);
  const [zoom, setZoom] = useState((geo.defZoom ?? 100) / 100);
  const [uploadingBg, setUploadingBg] = useState(false);

  useEffect(() => {
    setBgState("loading");
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => { setBg(img); setBgState("ok"); };
    img.onerror = () => { setBg(null); setBgState("missing"); };
    img.src = modelBgUrl(model.bgPath, bgVersion || model.bgVer);
  }, [model.bgPath, model.bgVer, bgVersion]);

  const render = useCallback(() => {
    const cv = canvasRef.current;
    if (!cv || !bg) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.clearRect(0, 0, W, H);
    ctx.drawImage(bg, 0, 0, W, H);

    // Foto (se o modelo tem moldura)
    if (geo.photo && photo) {
      const p = geo.photo;
      const rounded = (x: number, y: number, w: number, h: number, r: number) => {
        ctx.beginPath(); ctx.moveTo(x + r, y);
        ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
        ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
      };
      ctx.save();
      rounded(p.fx, p.fy, p.fw, p.fh, p.fr); ctx.clip();
      const e = Math.max(p.fw / photo.width, p.fh / photo.height) * zoom;
      const dw = photo.width * e, dh = photo.height * e;
      ctx.drawImage(photo, p.fx + (p.fw - dw) * fx, p.fy + (p.fh - dh) * fy, dw, dh);
      const g = ctx.createLinearGradient(p.fx, p.fy, p.fx + p.fw * 0.6, p.fy + p.fh);
      g.addColorStop(0, "rgba(255,255,255,.10)"); g.addColorStop(0.45, "rgba(255,255,255,.02)"); g.addColorStop(1, "rgba(0,0,0,.06)");
      ctx.fillStyle = g; ctx.fillRect(p.fx, p.fy, p.fw, p.fh);
      ctx.restore();
      ctx.save(); rounded(p.fx, p.fy, p.fw, p.fh, p.fr);
      ctx.strokeStyle = "rgba(0,0,0,.13)"; ctx.lineWidth = 2; ctx.stroke(); ctx.restore();
    }

    if (geo.name) drawName(ctx, geo.name, nome);
  }, [bg, photo, nome, fx, fy, zoom, geo, W, H]);

  useEffect(() => { render(); }, [render]);

  function pickPhoto(file: File | null) {
    if (!file) { setPhoto(null); return; }
    const img = new Image();
    img.onload = () => setPhoto(img);
    img.src = URL.createObjectURL(file);
  }
  function reset() { setFx((geo.defFx ?? 50) / 100); setFy((geo.defFy ?? 35) / 100); setZoom((geo.defZoom ?? 100) / 100); }

  // Arrastar/rolar pra enquadrar a foto (só modelos com foto).
  const drag = useRef({ on: false, x: 0, y: 0 });
  function onDown(e: React.PointerEvent) { if (!geo.photo || !photo) return; drag.current = { on: true, x: e.clientX, y: e.clientY }; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); }
  function onMove(e: React.PointerEvent) {
    if (!drag.current.on || !geo.photo || !photo) return;
    const cv = canvasRef.current; if (!cv) return;
    const scale = cv.clientWidth / W || 1;
    const dx = (e.clientX - drag.current.x) / scale, dy = (e.clientY - drag.current.y) / scale;
    drag.current.x = e.clientX; drag.current.y = e.clientY;
    const p = geo.photo;
    const e2 = Math.max(p.fw / photo.width, p.fh / photo.height) * zoom;
    const rangeX = Math.max(1, photo.width * e2 - p.fw), rangeY = Math.max(1, photo.height * e2 - p.fh);
    setFx((v) => Math.min(1, Math.max(0, v - dx / rangeX)));
    setFy((v) => Math.min(1, Math.max(0, v - dy / rangeY)));
  }
  function onUp() { drag.current.on = false; }
  function onWheel(e: React.WheelEvent) { if (!geo.photo || !photo) return; setZoom((z) => Math.min(2.6, Math.max(1, +(z - e.deltaY * 0.001).toFixed(3)))); }

  function download() {
    const cv = canvasRef.current; if (!cv) return;
    const a = document.createElement("a");
    a.href = cv.toDataURL("image/png"); a.download = `${model.id}-${(nome || "follow").trim().toLowerCase()}.png`; a.click();
  }
  async function copy() {
    const cv = canvasRef.current; if (!cv) return;
    try {
      const blob: Blob | null = await new Promise((res) => cv.toBlob((b) => res(b), "image/png"));
      if (blob) await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
    } catch { alert("Seu navegador não deixou copiar a imagem. Use “Baixar PNG”."); }
  }

  async function uploadBg(file: File | null) {
    if (!file) return;
    setUploadingBg(true);
    try {
      const up = await getSupabase().storage.from("materiais").upload(model.bgPath, file, { upsert: true, contentType: file.type || "image/png" });
      if (up.error) throw new Error(up.error.message);
      setBgVersion(Date.now());
    } catch (e) { alert("Falha ao enviar a arte: " + (e instanceof Error ? e.message : String(e))); }
    finally { setUploadingBg(false); }
  }

  const canRender = bgState === "ok";
  const usesPhoto = !!geo.photo;

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black/70 backdrop-blur-sm sm:p-4" onClick={onClose}>
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden border-zinc-800 bg-[#141517] sm:rounded-2xl sm:border" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-2.5">
          <div>
            <div className="text-sm font-semibold text-white">Gerador · {model.nome}</div>
            <div className="text-[11px] text-zinc-500">PNG · {W}×{H}</div>
          </div>
          <button onClick={onClose} className="rounded-md p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-white"><X size={18} /></button>
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto md:grid-cols-[340px_1fr]">
          <aside className="space-y-5 border-b border-zinc-800 p-4 md:border-b-0 md:border-r">
            {usesPhoto && (
              <div>
                <p className="mb-2 text-[10.5px] font-semibold uppercase tracking-[.15em] text-zinc-500">Foto</p>
                <label className="flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-zinc-700 bg-[#1B1D20] px-3 py-5 text-center hover:border-[#f5c518]/50">
                  <Upload size={20} className="text-zinc-500" />
                  <b className="text-xs text-zinc-200">{photo ? "Trocar foto" : "Foto da pessoa"}</b>
                  <small className="text-[10.5px] text-zinc-500">clique ou arraste</small>
                  <input type="file" accept="image/*" className="hidden" onChange={(e) => pickPhoto(e.target.files?.[0] ?? null)} />
                </label>
                {photo && <button onClick={() => setPhoto(null)} className="mt-1.5 text-[11px] text-zinc-500 underline hover:text-zinc-300">Remover foto</button>}
                <p className="mt-2 text-[10.5px] text-zinc-600">Arraste na arte para enquadrar. Role para aproximar.</p>
              </div>
            )}

            {geo.name && (
              <div>
                <p className="mb-2 text-[10.5px] font-semibold uppercase tracking-[.15em] text-zinc-500">Nome do lead</p>
                <input value={nome} maxLength={26} onChange={(e) => setNome(e.target.value)} placeholder="Nome"
                  className="w-full rounded-lg border border-zinc-700 bg-[#1B1D20] px-3 py-2 text-sm text-white outline-none focus:border-[#f5c518]/60" />
              </div>
            )}

            {usesPhoto && (
              <div>
                <p className="mb-2 text-[10.5px] font-semibold uppercase tracking-[.15em] text-zinc-500">Enquadramento</p>
                <Slider label="Vertical" min={0} max={100} value={Math.round(fy * 100)} onChange={(v) => setFy(v / 100)} suffix="%" />
                <Slider label="Horizontal" min={0} max={100} value={Math.round(fx * 100)} onChange={(v) => setFx(v / 100)} suffix="%" />
                <Slider label="Zoom" min={100} max={260} value={Math.round(zoom * 100)} onChange={(v) => setZoom(v / 100)} suffix="x" divide />
                <button onClick={reset} className="mt-1 flex items-center gap-1.5 text-[11px] text-zinc-500 underline hover:text-zinc-300"><RotateCcw size={11} /> Voltar ao padrão</button>
              </div>
            )}

            {isAdmin && (
              <div className="rounded-lg border border-zinc-800 bg-[#1B1D20] p-3">
                <p className="mb-2 text-[10.5px] font-semibold uppercase tracking-[.15em] text-zinc-500">Arte do modelo (admin)</p>
                <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-zinc-700 px-3 py-2.5 text-xs text-zinc-300 hover:border-[#f5c518]/50">
                  {uploadingBg ? <Loader2 size={14} className="animate-spin" /> : <ImageUp size={14} />}
                  {bgState === "missing" ? "Enviar arte-base" : "Trocar arte-base"}
                  <input type="file" accept="image/*" className="hidden" onChange={(e) => uploadBg(e.target.files?.[0] ?? null)} />
                </label>
                <p className="mt-1.5 text-[10px] text-zinc-600">A arte vale pro time todo.</p>
              </div>
            )}
          </aside>

          <main className="flex flex-col items-center justify-center gap-4 p-4 sm:p-8"
            style={{ background: "radial-gradient(circle at 1px 1px,#23262A 1px,transparent 0) 0 0/22px 22px,#141517" }}>
            <div className="relative w-[min(460px,100%)]" style={{ aspectRatio: `${W} / ${H}` }}>
              <canvas ref={canvasRef} width={W} height={H}
                onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerLeave={onUp} onWheel={onWheel}
                className="block h-full w-full touch-none rounded-sm shadow-2xl ring-1 ring-white/10"
                style={{ cursor: usesPhoto && photo ? "grab" : "default", background: "#1B1D20" }} />
              {!canRender && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 rounded-sm bg-[#1B1D20] p-6 text-center">
                  {bgState === "loading" ? (
                    <><Loader2 size={22} className="animate-spin text-zinc-500" /><p className="text-sm text-zinc-400">Carregando arte…</p></>
                  ) : (
                    <>
                      <ImageUp size={26} className="text-zinc-600" />
                      <p className="text-sm font-medium text-zinc-300">Falta a arte deste modelo</p>
                      <p className="max-w-[32ch] text-xs text-zinc-500">{isAdmin ? "Envie a arte no painel à esquerda." : "Peça pro admin subir a arte do modelo."}</p>
                    </>
                  )}
                </div>
              )}
            </div>
            <div className="flex w-[min(460px,100%)] items-center gap-2">
              <span className="flex-1 font-mono text-[10.5px] text-zinc-600">PNG · {W}×{H}</span>
              <button onClick={copy} disabled={!canRender} className="flex items-center gap-1.5 rounded-lg border border-zinc-700 px-3 py-2 text-sm text-zinc-300 hover:bg-zinc-800 disabled:opacity-40"><Copy size={14} /> Copiar</button>
              <button onClick={download} disabled={!canRender} className="flex items-center gap-1.5 rounded-lg bg-[#2E8AC4] px-4 py-2 text-sm font-semibold text-white hover:brightness-110 disabled:opacity-40"><Download size={15} /> Baixar PNG</button>
            </div>
          </main>
        </div>
      </div>
    </div>
  );
}

// Desenha o nome sólido (preenchido) ajustando o tamanho à altura-alvo e à largura máx.
function drawName(ctx: CanvasRenderingContext2D, ns: NameSpec, raw: string) {
  let txt = (raw || "").trim();
  if (!txt) return;
  if (ns.upper) txt = txt.toUpperCase();
  const setF = (t: number) => (ctx.font = `${t}px ${SOLID_FONT}`);
  let t = 100; setF(t);
  let m = ctx.measureText(txt);
  const asc = m.actualBoundingBoxAscent || t * 0.72;
  t = (t * ns.capHeight) / asc; setF(t);
  m = ctx.measureText(txt);
  if (m.width > ns.maxWidth) { t *= ns.maxWidth / m.width; setF(t); }
  ctx.textAlign = ns.align; ctx.textBaseline = "alphabetic";
  ctx.fillStyle = ns.color;
  ctx.fillText(txt, ns.x, ns.baseline);
}

function Slider({ label, min, max, value, onChange, suffix, divide }: { label: string; min: number; max: number; value: number; onChange: (v: number) => void; suffix?: string; divide?: boolean }) {
  const out = divide ? (value / 100).toFixed(1) + (suffix || "") : value + (suffix || "");
  return (
    <div className="mb-3 flex items-center gap-3">
      <span className="w-16 shrink-0 text-[11px] text-zinc-400">{label}</span>
      <input type="range" min={min} max={max} value={value} onChange={(e) => onChange(Number(e.target.value))} className="min-w-0 flex-1 accent-[#2E8AC4]" />
      <output className="w-10 text-right font-mono text-[10.5px] text-zinc-500">{out}</output>
    </div>
  );
}
