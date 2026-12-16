"use client";

// Modal do gerador de proposta (imagem 9:16 pro WhatsApp). Abre na MESMA tela
// (popup), pré-preenchido com o lead. O closer marca os entregáveis conforme a
// reunião, cola a logo, define a validade, e Copia/Baixa o PNG. A validade vira
// tarefa de follow-up. Captura com html2canvas EM TAMANHO REAL (fora do
// transform:scale do preview) — é o scale que fazia o texto bugar.

import { useCallback, useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { WhatsAppIcon } from "@/components/icons/BrandIcons";
import { getSupabase } from "@/lib/supabase/client";
import { useTeamContext } from "@/lib/contexts/TeamContext";
import { whatsappLink, type Lead } from "@/lib/types";

const INCLUSOS = [
  "Definição de público, mercado e oferta",
  "Produção de 3 a 9 vídeos criativos",
  "Gestão de tráfego pago profissional",
  "Foto de perfil profissional e artes",
  "Treinamento de vendas + script de vendas",
  "Relatórios semanais de resultado",
  "Suporte diário com time humano",
  "Alinhamento estratégico mensal",
  "App Floow pra acompanhar todo o projeto",
];
const BONUS = [
  "Site/catálogo profissional + manutenção",
  "Sistema de gestão de estoque integrado",
  "Site de links 100% personalizado",
  "Reestruturação profissional do Instagram",
];

const pad = (n: number) => String(n).padStart(2, "0");
const toInput = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const ddmmStr = (v: string) => {
  if (!v) return "00/00";
  const [, m, d] = v.split("-");
  return `${d}/${m}`;
};
const brl = (n: number | string) => Number(n || 0).toLocaleString("pt-BR");

// CSS escopado em .prop-gen. REGRA DE MARGENS: o card é 1080x1920 fixo, conteúdo
// alinhado ao topo com margens fixas entre seções; o CTA final gruda logo abaixo
// do Investimento (sem borda solta), e a folga sobra como respiro no rodapé.
const CSS = `
  .prop-gen{ --bg:#0a0a0a; --surface:#141414; --surface-2:#1b1b1b; --line:#2a2a2a;
    --ink:#f5f5f4; --muted:#a1a1aa; --brand:#f5c518; --brand-hi:#ffd633; --brand-ink:#0a0a0a; --good:#34d399;
    color:var(--ink); font-family:"Manrope",system-ui,sans-serif; }
  .prop-gen *{box-sizing:border-box}
  .prop-gen .app{display:flex; gap:16px; align-items:stretch; height:100%; min-height:0; padding:14px}
  @media (max-width:860px){ .prop-gen .app{flex-direction:column; height:auto; overflow-y:auto} }
  .prop-gen .controls{flex:0 0 330px; width:330px; background:var(--surface); border:1px solid var(--line); border-radius:14px; padding:18px; overflow-y:auto; max-height:100%}
  @media (max-width:860px){ .prop-gen .controls{width:100%; flex-basis:auto; max-height:none} }
  .prop-gen .controls h1{font-family:"Sora",sans-serif; font-weight:800; font-size:18px; margin:0}
  .prop-gen .controls .hint{color:var(--muted); font-size:13px; margin:4px 0 16px}
  .prop-gen .field{margin-bottom:14px}
  .prop-gen .field > label{display:block; font-size:12px; font-weight:700; letter-spacing:.02em; text-transform:uppercase; color:var(--muted); margin-bottom:6px}
  .prop-gen .field input[type=text], .prop-gen .field input[type=date], .prop-gen .field input[type=number]{
    width:100%; background:var(--surface-2); border:1px solid var(--line); border-radius:10px; color:var(--ink); font:inherit; font-size:15px; padding:10px 12px}
  .prop-gen .field input:focus{outline:2px solid var(--brand); outline-offset:1px; border-color:transparent}
  .prop-gen .drop{background:var(--surface-2); border:1.5px dashed var(--line); border-radius:12px; padding:16px 14px; text-align:center; color:var(--muted); font-size:13px; line-height:1.5; cursor:pointer; outline:none; transition:border-color .12s, background .12s}
  .prop-gen .drop:focus, .prop-gen .drop.drag{border-color:var(--brand); background:#1f1d12}
  .prop-gen .drop.ok{border-style:solid; border-color:var(--good); background:#102018; color:var(--good)}
  .prop-gen .drop b{color:var(--ink)}
  .prop-gen .drop .pasteicon{display:block; font-size:22px; margin-bottom:4px}
  .prop-gen .drop .dropalt{margin-top:8px; font-size:12px; color:var(--muted)}
  .prop-gen .drop .pick{color:var(--brand); text-decoration:underline; cursor:pointer}
  .prop-gen .quick{display:flex; gap:6px; flex-wrap:wrap; margin-top:8px}
  .prop-gen .quick button{flex:1 1 auto; background:var(--surface-2); border:1px solid var(--line); color:var(--ink); font:inherit; font-size:12px; font-weight:600; padding:7px 8px; border-radius:8px; cursor:pointer}
  .prop-gen .quick button:hover{border-color:var(--brand); color:var(--brand)}
  .prop-gen .subhead{font-size:12px; font-weight:700; color:var(--muted); text-transform:uppercase; letter-spacing:.02em; margin:12px 0 6px}
  .prop-gen .checks{display:flex; flex-direction:column; gap:6px}
  .prop-gen .checks label{display:flex; align-items:flex-start; gap:9px; font-size:13px; font-weight:500; color:var(--ink); text-transform:none; letter-spacing:0; margin:0; cursor:pointer; line-height:1.3}
  .prop-gen .checks input{margin:1px 0 0; accent-color:var(--brand); width:16px; height:16px; flex:0 0 auto; cursor:pointer}
  .prop-gen .checksAll{display:flex; gap:10px; margin:8px 0 2px}
  .prop-gen .checksAll button{background:none; border:0; color:var(--brand); font:inherit; font-size:12px; font-weight:600; cursor:pointer; padding:0; text-decoration:underline}
  .prop-gen details.adv{margin:6px 0 14px; border-top:1px solid var(--line); padding-top:12px}
  .prop-gen details.adv summary{cursor:pointer; font-size:12px; font-weight:700; text-transform:uppercase; color:var(--muted); letter-spacing:.02em}
  .prop-gen .adv .row2{display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-top:10px}
  .prop-gen .primary{width:100%; background:var(--brand); color:var(--brand-ink); font-family:"Sora",sans-serif; font-weight:700; font-size:16px; border:0; border-radius:12px; padding:13px; cursor:pointer; margin-top:4px}
  .prop-gen .primary:hover{background:var(--brand-hi)}
  .prop-gen .primary:disabled, .prop-gen .ghost:disabled{opacity:.6; cursor:wait}
  .prop-gen .btnrow{display:flex; gap:10px; margin-top:4px}
  .prop-gen .btn2{width:auto; flex:1; margin-top:0}
  .prop-gen .ghost{background:var(--surface-2); color:var(--ink); border:1px solid var(--line); font-family:"Sora",sans-serif; font-weight:700; font-size:16px; border-radius:12px; padding:13px; cursor:pointer}
  .prop-gen .ghost:hover{border-color:var(--brand); color:var(--brand)}
  .prop-gen .out{margin-top:14px}
  .prop-gen .out img{width:100%; border-radius:12px; border:1px solid var(--line); display:block}
  .prop-gen .out .savehint{font-size:12px; color:var(--muted); margin:8px 0 0; line-height:1.4}
  .prop-gen .out .savehint.ok{color:var(--good); font-weight:700}
  .prop-gen .wa{display:flex; align-items:center; justify-content:center; gap:9px; width:100%; margin-top:12px; background:#25D366; color:#0a0a0a; font-family:"Sora",sans-serif; font-weight:700; font-size:16px; border:0; border-radius:12px; padding:13px; cursor:pointer; text-decoration:none}
  .prop-gen .wa:hover{background:#1fb855}
  .prop-gen .note{font-size:12px; color:var(--muted); margin-top:14px; line-height:1.5; border-top:1px solid var(--line); padding-top:12px}
  .prop-gen .stageWrap{flex:1 1 auto; display:flex; align-items:center; justify-content:center; min-width:0; min-height:0; overflow:hidden}
  @media (max-width:860px){ .prop-gen .stageWrap{align-items:flex-start} }
  .prop-gen .frame{position:relative; overflow:hidden}
  .prop-gen .stage{width:1080px; transform-origin:top left}
  .prop-gen .card{width:1080px; height:1920px; background:
      radial-gradient(1200px 780px at 82% -6%, rgba(245,197,24,.12), transparent 60%), var(--bg);
    color:var(--ink); font-family:"Manrope",sans-serif; padding:74px 72px; display:flex; flex-direction:column; position:relative; overflow:hidden}
  .prop-gen .card .edge{position:absolute; left:0; top:0; bottom:0; width:12px; background:linear-gradient(var(--brand),#b8920f)}
  .prop-gen .client{display:flex; align-items:center; gap:30px}
  .prop-gen .avatar{width:150px; height:150px; border-radius:50%; flex:0 0 150px; background:#1b1b1b center/cover no-repeat;
    border:4px solid var(--brand); display:flex; align-items:center; justify-content:center; font-family:"Sora",sans-serif; font-weight:800; font-size:62px; color:var(--brand)}
  .prop-gen .who .para{font-size:26px; color:var(--muted); font-weight:600; letter-spacing:.02em}
  .prop-gen .who .marca{font-family:"Sora",sans-serif; font-weight:800; font-size:58px; line-height:1.03; margin:4px 0 6px}
  .prop-gen .who .meta{font-size:25px; color:var(--muted)} .prop-gen .who .meta b{color:var(--brand)}
  .prop-gen .title{margin-top:40px}
  .prop-gen .title h2{font-family:"Sora",sans-serif; font-weight:800; font-size:40px; line-height:1.1; margin:0; white-space:nowrap}
  .prop-gen .title h2 .y{color:var(--brand)}
  .prop-gen .sec-h{font-family:"Sora",sans-serif; font-weight:700; font-size:22px; letter-spacing:.14em; text-transform:uppercase; color:var(--muted); margin:34px 0 20px}
  .prop-gen .incl{display:flex; flex-direction:column; gap:17px}
  .prop-gen .incl .it{display:flex; align-items:center; gap:18px; font-size:36px; font-weight:500; line-height:1.15}
  .prop-gen .chk{flex:0 0 42px; width:42px; height:42px}
  .prop-gen .chk circle{fill:rgba(52,211,153,.16)} .prop-gen .chk path{stroke:var(--good); stroke-width:2.4; fill:none; stroke-linecap:round; stroke-linejoin:round}
  .prop-gen .bonus{margin-top:34px; background:linear-gradient(180deg,#171310,#131210); border:2px solid #3a2f12; border-radius:26px; padding:32px 38px}
  .prop-gen .bonus .bh{display:flex; align-items:center; gap:14px; font-family:"Sora",sans-serif; font-weight:700; font-size:28px; margin-bottom:20px}
  .prop-gen .bonus .bh .tag{background:var(--brand); color:var(--brand-ink); font-size:19px; font-weight:800; padding:6px 14px; border-radius:999px}
  .prop-gen .bgrid{display:flex; flex-direction:column; gap:16px}
  .prop-gen .bgrid .b{display:flex; align-items:center; gap:16px; font-size:31px; font-weight:600; line-height:1.15}
  .prop-gen .gift{flex:0 0 38px; width:38px; height:38px} .prop-gen .gift path{fill:var(--brand)}
  .prop-gen .valid{margin-top:24px; font-size:26px; color:var(--muted)} .prop-gen .valid b{color:var(--ink)}
  .prop-gen .invest{margin-top:34px}
  .prop-gen .plan{display:flex; justify-content:space-between; align-items:center; padding:28px 34px; border-radius:20px; border:2px solid var(--line); margin-bottom:16px; background:#121212}
  .prop-gen .plan.best{border-color:var(--brand); background:linear-gradient(90deg,#1e1908,#141108)}
  .prop-gen .plan .pl{font-size:36px; font-weight:700; font-family:"Sora",sans-serif}
  .prop-gen .plan .pl small{display:block; font-family:"Manrope"; font-weight:600; font-size:23px; color:var(--muted); margin-top:4px}
  .prop-gen .plan .pr{font-family:"Sora",sans-serif; font-weight:800; font-size:48px}
  .prop-gen .plan.best .pr{color:var(--brand)}
  .prop-gen .badge{background:var(--brand); color:var(--brand-ink); font-size:19px; font-weight:800; padding:5px 13px; border-radius:999px; margin-left:16px; vertical-align:middle}
  .prop-gen .cta{margin-top:30px; display:flex; flex-direction:column; align-items:center; text-align:center}
  .prop-gen .cta .big{font-family:"Sora",sans-serif; font-weight:800; font-size:44px; line-height:1.1; white-space:nowrap}
  .prop-gen .cta .big .heart{color:var(--brand)}
  .prop-gen .cta .sign{margin-top:10px; font-size:24px; color:var(--muted)} .prop-gen .cta .sign b{color:var(--ink)}
`;

function Chk() {
  return (
    <svg className="chk" viewBox="0 0 24 24">
      <circle cx="12" cy="12" r="11" />
      <path d="M7 12.5l3.2 3.2L17 8.5" />
    </svg>
  );
}
function Gift() {
  return (
    <svg className="gift" viewBox="0 0 24 24">
      <path d="M20 7h-2.2a2.8 2.8 0 0 0-2.3-4.4A2.7 2.7 0 0 0 12 4a2.7 2.7 0 0 0-3.5-1.4A2.8 2.8 0 0 0 6.2 7H4a1 1 0 0 0-1 1v3a1 1 0 0 0 1 1v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8a1 1 0 0 0 1-1V8a1 1 0 0 0-1-1zm-5.2-2.3a.9.9 0 1 1 .3 1.8H13V5.6a.9.9 0 0 1 1.8-.9zM9.9 4.7a.9.9 0 0 1 1.1.9v1.2H9.9a.9.9 0 1 1 0-1.8zM11 20H6v-8h5zm0-10H5V9h6zm7 10h-5v-8h5zm1-10h-6V9h6z" />
    </svg>
  );
}

export function PropostaModal({ lead, onClose }: { lead: Lead; onClose: () => void }) {
  const { currentMember } = useTeamContext();

  const [marca, setMarca] = useState(lead.empresa || lead.nome || "");
  const [handle, setHandle] = useState((lead.instagram || "").replace(/^@/, ""));
  const [logo, setLogo] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const [validade, setValidade] = useState("");
  const [vTri, setVTri] = useState("1597");
  const [vSem, setVSem] = useState("1397");
  const [inclSel, setInclSel] = useState<boolean[]>(INCLUSOS.map(() => true));
  const [bonusSel, setBonusSel] = useState<boolean[]>(BONUS.map(() => true));
  const [criarFollowup, setCriarFollowup] = useState(true);
  const [hojeStr, setHojeStr] = useState("");
  const [out, setOut] = useState<{ url: string; msg: string; ok?: boolean } | null>(null);
  const [busy, setBusy] = useState<"" | "copiar" | "baixar">("");

  const stageRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const followupDone = useRef(false);

  const readLogo = (file: File) => {
    if (!file.type.startsWith("image/")) return;
    const r = new FileReader();
    r.onload = () => setLogo(String(r.result));
    r.readAsDataURL(file);
  };

  // hoje + validade padrão (+2 dias). Em effect de propósito: ler a data no client
  // (não no render/SSR) evita hydration mismatch quando servidor (UTC) e navegador
  // (BRT) estão em dias diferentes.
  useEffect(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    const v = new Date(d);
    v.setDate(v.getDate() + 2);
    /* eslint-disable react-hooks/set-state-in-effect -- init de data client-only (ver acima) */
    setHojeStr(`${pad(d.getDate())}/${pad(d.getMonth() + 1)}`);
    setValidade(toInput(v));
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  // fontes Sora/Manrope
  useEffect(() => {
    if (document.getElementById("prop-fonts")) return;
    const l = document.createElement("link");
    l.id = "prop-fonts";
    l.rel = "stylesheet";
    l.href =
      "https://fonts.googleapis.com/css2?family=Sora:wght@500;600;700;800&family=Manrope:wght@400;500;600;700&display=swap";
    document.head.appendChild(l);
  }, []);

  // fecha no ESC
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // escala do preview: cabe pela LARGURA e pela ALTURA disponíveis no modal
  useEffect(() => {
    const fit = () => {
      const wrap = wrapRef.current;
      const frame = frameRef.current;
      const stage = stageRef.current;
      if (!wrap || !frame || !stage) return;
      const availW = wrap.clientWidth - 8;
      const availH = wrap.clientHeight - 8;
      const k = Math.max(0.08, Math.min(availW / 1080, availH / 1920));
      stage.style.transform = `scale(${k})`;
      frame.style.width = `${1080 * k}px`;
      frame.style.height = `${1920 * k}px`;
    };
    fit();
    const ro = new ResizeObserver(fit);
    if (wrapRef.current) ro.observe(wrapRef.current);
    window.addEventListener("resize", fit);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", fit);
    };
  }, []);

  // colar imagem em qualquer lugar (fallback do campo)
  useEffect(() => {
    const onWinPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const it of items) {
        if (it.type.startsWith("image/")) {
          const f = it.getAsFile();
          if (f) readLogo(f);
          break;
        }
      }
    };
    window.addEventListener("paste", onWinPaste);
    return () => window.removeEventListener("paste", onWinPaste);
  }, []);

  const setFromDate = (d: Date) => setValidade(toInput(d));
  const addDays = (n: number) => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() + n);
    setFromDate(d);
  };
  const sexta = () => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    const diff = (5 - d.getDay() + 7) % 7 || 7;
    d.setDate(d.getDate() + diff);
    setFromDate(d);
  };

  const toggleIncl = (i: number) => setInclSel((s) => s.map((v, j) => (j === i ? !v : v)));
  const toggleBonus = (i: number) => setBonusSel((s) => s.map((v, j) => (j === i ? !v : v)));
  const allOn = () => {
    setInclSel(INCLUSOS.map(() => true));
    setBonusSel(BONUS.map(() => true));
  };
  const allOff = () => {
    setInclSel(INCLUSOS.map(() => false));
    setBonusSel(BONUS.map(() => false));
  };

  const fileName = () => {
    const n = (marca || "cliente")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    return `proposta-${n || "cliente"}.png`;
  };

  const gerarCanvas = useCallback(async () => {
    const html2canvas = (await import("html2canvas")).default;
    if (document.fonts?.ready) await document.fonts.ready;
    const stage = stageRef.current!;
    const card = cardRef.current!;
    const prev = {
      t: stage.style.transform,
      p: stage.style.position,
      l: stage.style.left,
      top: stage.style.top,
    };
    stage.style.transform = "none";
    stage.style.position = "fixed";
    stage.style.left = "-20000px";
    stage.style.top = "0";
    try {
      return await html2canvas(card, {
        width: 1080,
        height: 1920,
        windowWidth: 1080,
        windowHeight: 1920,
        scale: 1,
        backgroundColor: "#0a0a0a",
        useCORS: true,
        logging: false,
        scrollX: 0,
        scrollY: 0,
      });
    } finally {
      stage.style.transform = prev.t;
      stage.style.position = prev.p;
      stage.style.left = prev.l;
      stage.style.top = prev.top;
    }
  }, []);

  const validadeIso = () => {
    if (!validade) return null;
    const [y, m, d] = validade.split("-").map(Number);
    return new Date(y, m - 1, d, 10, 0, 0, 0).toISOString();
  };

  const ensureFollowup = useCallback(async () => {
    if (!criarFollowup || followupDone.current) return;
    const iso = validadeIso();
    if (!iso) return;
    try {
      await getSupabase()
        .from("tasks")
        .insert({
          lead_id: lead.id,
          titulo: `Follow-up da proposta — ${marca || lead.nome}`,
          descricao: `Proposta enviada, válida até ${ddmmStr(validade)}. Cobrar a decisão.`,
          due_at: iso,
          assignee: lead.closer_responsavel || currentMember?.name || null,
          notify: true,
          tipo: "follow_up",
          recorrente: false,
          created_by: currentMember?.name || null,
        });
      followupDone.current = true;
    } catch {
      /* follow-up é bônus; não bloqueia a geração */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [criarFollowup, lead, validade, marca, currentMember]);

  const copiar = async () => {
    setBusy("copiar");
    try {
      if (!(navigator.clipboard && "ClipboardItem" in window))
        throw new Error("navegador não suporta copiar imagem — use Baixar PNG");
      let cap: HTMLCanvasElement | null = null;
      const item = new ClipboardItem({
        "image/png": (async () => {
          cap = await gerarCanvas();
          return await new Promise<Blob>((res) => cap!.toBlob((b) => res(b!), "image/png"));
        })(),
      });
      await navigator.clipboard.write([item]);
      if (cap)
        setOut({
          url: (cap as HTMLCanvasElement).toDataURL("image/png"),
          msg: "✅ Copiado! Abra o WhatsApp do lead e cole (Ctrl / Cmd + V).",
          ok: true,
        });
      await ensureFollowup();
    } catch (err) {
      setOut({ url: out?.url || "", msg: `Não deu pra copiar: ${msgOf(err)}. Use o Baixar PNG.` });
    } finally {
      setBusy("");
    }
  };

  const baixar = async () => {
    setBusy("baixar");
    try {
      const canvas = await gerarCanvas();
      const url = canvas.toDataURL("image/png");
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName();
      document.body.appendChild(a);
      a.click();
      a.remove();
      setOut({ url, msg: "✅ Baixado! (se não salvou, botão direito na imagem → Salvar)", ok: true });
      await ensureFollowup();
    } catch (err) {
      setOut({ url: out?.url || "", msg: `Erro ao gerar: ${msgOf(err)}` });
    } finally {
      setBusy("");
    }
  };

  const anyIncl = inclSel.some(Boolean);
  const anyBonus = bonusSel.some(Boolean);

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/85 p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="prop-gen flex max-h-[96vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950 shadow-2xl">
        <style dangerouslySetInnerHTML={{ __html: CSS }} />
        <header className="flex items-center justify-between border-b border-zinc-800 px-4 py-2.5">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#f5c518]/15 text-sm">
              📄
            </span>
            <div>
              <h2 className="text-sm font-semibold text-zinc-100">Montar proposta</h2>
              <p className="text-[11px] text-zinc-500">{lead.empresa || lead.nome}</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
            aria-label="Fechar"
          >
            <X size={18} />
          </button>
        </header>

        <div className="app">
          <aside className="controls">
            <h1>Montar proposta</h1>
            <p className="hint">Monte conforme a reunião e copie o PNG pro WhatsApp.</p>

            <div className="field">
              <label htmlFor="pm-marca">Nome da marca</label>
              <input
                id="pm-marca"
                type="text"
                autoComplete="off"
                value={marca}
                onChange={(e) => setMarca(e.target.value)}
                placeholder="Ex.: Zurak Jeans"
              />
            </div>

            <div className="field">
              <label htmlFor="pm-handle">@ do Instagram</label>
              <input
                id="pm-handle"
                type="text"
                autoComplete="off"
                value={handle}
                onChange={(e) => setHandle(e.target.value)}
                placeholder="zurakjeans"
              />
            </div>

            <div className="field">
              <label>Logo do cliente</label>
              <div
                className={`drop${logo ? " ok" : ""}${drag ? " drag" : ""}`}
                tabIndex={0}
                onClick={(e) => e.currentTarget.focus()}
                onPaste={(e) => {
                  const items = e.clipboardData?.items;
                  if (!items) return;
                  for (const it of items) {
                    if (it.type.startsWith("image/")) {
                      const f = it.getAsFile();
                      if (f) readLogo(f);
                      e.preventDefault();
                      break;
                    }
                  }
                }}
                onDragEnter={(e) => {
                  e.preventDefault();
                  setDrag(true);
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDrag(true);
                }}
                onDragLeave={(e) => {
                  e.preventDefault();
                  setDrag(false);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  setDrag(false);
                  const f = e.dataTransfer.files?.[0];
                  if (f) readLogo(f);
                }}
              >
                {logo ? (
                  <>
                    <span className="pasteicon">✅</span>
                    <b>Logo adicionada!</b>
                    <div className="dropalt">
                      clique e cole outra ·{" "}
                      <span
                        className="pick"
                        onClick={(e) => {
                          e.stopPropagation();
                          fileRef.current?.click();
                        }}
                      >
                        trocar arquivo
                      </span>
                    </div>
                  </>
                ) : (
                  <>
                    <span className="pasteicon">📋</span>
                    <b>Clique aqui e cole</b> (Ctrl / Cmd + V)
                    <br />a logo copiada do Instagram
                    <div className="dropalt">
                      ou arraste ·{" "}
                      <span
                        className="pick"
                        onClick={(e) => {
                          e.stopPropagation();
                          fileRef.current?.click();
                        }}
                      >
                        escolher arquivo
                      </span>
                    </div>
                  </>
                )}
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) readLogo(f);
                  }}
                />
              </div>
            </div>

            <div className="field">
              <label>Entregáveis na proposta</label>
              <div className="checksAll">
                <button type="button" onClick={allOn}>
                  marcar todos
                </button>
                <button type="button" onClick={allOff}>
                  desmarcar todos
                </button>
              </div>
              <div className="checks">
                {INCLUSOS.map((t, i) => (
                  <label key={i}>
                    <input type="checkbox" checked={inclSel[i]} onChange={() => toggleIncl(i)} />
                    <span>{t}</span>
                  </label>
                ))}
              </div>
              <div className="subhead">Bônus</div>
              <div className="checks">
                {BONUS.map((t, i) => (
                  <label key={i}>
                    <input type="checkbox" checked={bonusSel[i]} onChange={() => toggleBonus(i)} />
                    <span>{t}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="field">
              <label htmlFor="pm-validade">Válida até</label>
              <input
                id="pm-validade"
                type="date"
                value={validade}
                onChange={(e) => setValidade(e.target.value)}
              />
              <div className="quick">
                <button type="button" onClick={() => addDays(2)}>
                  +2 dias
                </button>
                <button type="button" onClick={() => addDays(3)}>
                  +3 dias
                </button>
                <button type="button" onClick={sexta}>
                  Sexta
                </button>
                <button type="button" onClick={() => addDays(7)}>
                  +7 dias
                </button>
              </div>
            </div>

            <div className="field">
              <div className="checks">
                <label>
                  <input
                    type="checkbox"
                    checked={criarFollowup}
                    onChange={(e) => setCriarFollowup(e.target.checked)}
                  />
                  <span>Criar tarefa de follow-up na validade</span>
                </label>
              </div>
            </div>

            <details className="adv">
              <summary>Valores (avançado)</summary>
              <div className="row2">
                <div className="field" style={{ margin: 0 }}>
                  <label>Trimestral</label>
                  <input type="number" value={vTri} onChange={(e) => setVTri(e.target.value)} />
                </div>
                <div className="field" style={{ margin: 0 }}>
                  <label>Semestral</label>
                  <input type="number" value={vSem} onChange={(e) => setVSem(e.target.value)} />
                </div>
              </div>
            </details>

            <div className="btnrow">
              <button className="primary btn2" onClick={copiar} disabled={!!busy}>
                {busy === "copiar" ? "Gerando…" : "📋 Copiar PNG"}
              </button>
              <button className="ghost btn2" onClick={baixar} disabled={!!busy}>
                {busy === "baixar" ? "Gerando…" : "⬇️ Baixar PNG"}
              </button>
            </div>

            {out && (
              <div className="out">
                {/* eslint-disable-next-line @next/next/no-img-element -- preview é data URL gerado no client */}
                {out.url && <img src={out.url} alt="Proposta gerada" />}
                <p className={`savehint${out.ok ? " ok" : ""}`}>{out.msg}</p>
                {/* Botão do WhatsApp do lead — só aparece depois de copiar/baixar o PNG. */}
                {out.ok && lead.telefone && (
                  <a
                    className="wa"
                    href={whatsappLink(lead.telefone)}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <WhatsAppIcon size={18} /> Abrir WhatsApp do lead
                  </a>
                )}
              </div>
            )}

            <p className="note">
              <b>Copiar PNG</b> copia a imagem — abra o WhatsApp do lead e cole (Ctrl/Cmd + V).{" "}
              <b>Baixar PNG</b> salva o arquivo. A validade vira tarefa de follow-up automática.
            </p>
          </aside>

          <main className="stageWrap" ref={wrapRef}>
            <div className="frame" ref={frameRef}>
              <div className="stage" ref={stageRef}>
                <div className="card" ref={cardRef}>
                  <div className="edge" />

                  <div className="client">
                    <div
                      className="avatar"
                      style={logo ? { backgroundImage: `url(${logo})` } : undefined}
                    >
                      {logo ? "" : (marca[0] || "M").toUpperCase()}
                    </div>
                    <div className="who">
                      <div className="para">PROPOSTA PREPARADA PARA</div>
                      <div className="marca">{marca || "[Marca]"}</div>
                      <div className="meta">
                        <span>{handle ? `@${handle}` : "@instagram"}</span> &nbsp;·&nbsp; Emitida em{" "}
                        <b>{hojeStr || "00/00"}</b>
                      </div>
                    </div>
                  </div>

                  <div className="title">
                    <h2>
                      Programa de <span className="y">Aceleração</span> para Confecções
                    </h2>
                  </div>

                  {anyIncl && <div className="sec-h">O que está incluso</div>}
                  {anyIncl && (
                    <div className="incl">
                      {INCLUSOS.map((t, i) =>
                        inclSel[i] ? (
                          <div className="it" key={i}>
                            <Chk />
                            <span>{t}</span>
                          </div>
                        ) : null,
                      )}
                    </div>
                  )}

                  {anyBonus && (
                    <div className="bonus">
                      <div className="bh">
                        <span className="tag">BÔNUS</span> Exclusivos, sem custo adicional
                      </div>
                      <div className="bgrid">
                        {BONUS.map((t, i) =>
                          bonusSel[i] ? (
                            <div className="b" key={i}>
                              <Gift />
                              <span>{t}</span>
                            </div>
                          ) : null,
                        )}
                      </div>
                      <div className="valid">
                        Proposta e bônus válidos até <b>{ddmmStr(validade)}</b>
                      </div>
                    </div>
                  )}

                  <div className="invest">
                    <div className="sec-h" style={{ margin: "0 0 18px" }}>
                      Investimento
                    </div>
                    <div className="plan best">
                      <div className="pl">
                        Trimestral <small>3x de R$ {brl(vTri)}</small>
                      </div>
                      <div className="pr">
                        R$ {brl(vTri)}
                        <span className="badge">INDICADO</span>
                      </div>
                    </div>
                    <div className="plan">
                      <div className="pl">
                        Semestral <small>6x de R$ {brl(vSem)}</small>
                      </div>
                      <div className="pr">R$ {brl(vSem)}</div>
                    </div>
                  </div>

                  <div className="cta">
                    <div className="big">
                      Bora iniciar seu projeto? <span className="heart">♥</span>
                    </div>
                    <div className="sign">
                      Floow Digital · <b>@floowdigital</b>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </main>
        </div>
      </div>
    </div>
  );
}

function msgOf(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}
