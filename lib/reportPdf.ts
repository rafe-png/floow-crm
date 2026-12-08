// Gera o relatório GERAL em HTML no MESMO visual do CRM (tema escuro, amarelo
// #f5c518, cards com barra lateral) e abre a impressão → "Salvar como PDF".
// `print-color-adjust: exact` força o navegador a imprimir os fundos escuros.

export type Accent = "yellow" | "emerald" | "rose" | "sky" | "neutral";
type Kpi = { label: string; value: string; hint?: string; accent?: Accent };
type FunnelRow = { label: string; count: number; pct: number; color: string };

type CriativoRow = { label: string; leads: number; qualificados: number; agendadas: number; ganhos: number; faturamento: string; conv: string };
type OrigemRow = { label: string; leads: number; qualificados: number; agendou: number; ganhou: number; conv: string; faturamento: string };
type SdrRow = { name: string; recebidos: number; qualificados: number; agendadas: number; agendVenda: string; realizadas: number; noShow: number; comparec: string };
type CloserRow = { name: string; realizadas: number; ganhos: number; perdidos: number; conversao: string; faturamento: string };
type OutcomeRow = { label: string; decididos: number; ganhos: number; winRate: number; ticket: string };
type OutcomeTableData = { title: string; labelCol: string; rows: OutcomeRow[] };
type DistRow = { label: string; count: number; pct: number };

export type ReportData = {
  periodoLabel: string;
  totalLeads: number;
  isAdmin: boolean;
  kpis: Kpi[];             // operação
  valores: Kpi[];          // pipeline / faturamento / ticket / leads reais
  financeiro?: Kpi[];      // só admin
  funil: FunnelRow[];
  criativos: CriativoRow[];
  origem: OrigemRow[];
  sdr: SdrRow[];
  closer: CloserRow[];
  icpKpis: Kpi[];
  segmentos: DistRow[];    // distribuição por segmento
  estados: DistRow[];      // distribuição por UF
  insightsKpis: Kpi[];
  insightsTables: OutcomeTableData[];
  motivosPerda: FunnelRow[];
  motivosDesq: FunnelRow[];
};

export type PdfLayout = "retrato" | "paisagem";

const ACCENT: Record<Accent, string> = {
  yellow: "#f5c518",
  emerald: "#34d399",
  rose: "#fb7185",
  sky: "#38bdf8",
  neutral: "#fafafa",
};

function esc(s: unknown): string {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}

function kpiGrid(kpis: Kpi[]): string {
  return `<div class="kpis">${kpis.map((k) => {
    const val = ACCENT[k.accent ?? "neutral"];
    const bar = k.accent && k.accent !== "neutral" ? ACCENT[k.accent] : "#3f3f46";
    return `
    <div class="kpi" style="border-left-color:${bar}">
      <div class="kpi-l">${esc(k.label)}</div>
      <div class="kpi-v" style="color:${val}">${esc(k.value)}</div>
      ${k.hint ? `<div class="kpi-h">${esc(k.hint)}</div>` : ""}
    </div>`;
  }).join("")}</div>`;
}

function barRows(rows: FunnelRow[]): string {
  return rows.map((r) => `
    <div class="bar-row">
      <div class="bar-lbl">${esc(r.label)}</div>
      <div class="bar-track"><div class="bar-fill" style="width:${Math.max(2, Math.min(100, r.pct))}%;background:${esc(r.color)}"></div></div>
      <div class="bar-val"><b>${r.count}</b> · ${r.pct.toFixed(0)}%</div>
    </div>`).join("");
}

function distRows(rows: DistRow[]): string {
  if (!rows.length) return `<p class="empty">Sem dados no período.</p>`;
  return rows.map((r) => `
    <div class="bar-row">
      <div class="bar-lbl">${esc(r.label)}</div>
      <div class="bar-track"><div class="bar-fill" style="width:${Math.max(2, Math.min(100, r.pct))}%;background:#38bdf8"></div></div>
      <div class="bar-val"><b>${r.count}</b> · ${r.pct.toFixed(0)}%</div>
    </div>`).join("");
}

function outcomeTable(t: OutcomeTableData): string {
  const rows = t.rows.filter((r) => r.decididos > 0);
  const body = rows.length ? `
    <table>
      <thead><tr><th>${esc(t.labelCol)}</th><th class="r">Decid.</th><th class="r">Ganhos</th><th>Conversão</th><th class="r">Ticket</th></tr></thead>
      <tbody>${rows.map((r) => `<tr>
        <td>${esc(r.label)}</td>
        <td class="r">${r.decididos}</td>
        <td class="r pos">${r.ganhos}</td>
        <td><div class="mini"><div class="mini-t"><div class="mini-f" style="width:${Math.max(r.ganhos > 0 ? 4 : 0, Math.min(100, r.winRate))}%"></div></div><b class="accent">${r.winRate.toFixed(0)}%</b></div></td>
        <td class="r">${r.ganhos > 0 ? esc(r.ticket) : "—"}</td>
      </tr>`).join("")}</tbody>
    </table>` : `<p class="empty">Sem negócios decididos.</p>`;
  return `<div class="card"><div class="card-h">${esc(t.title)}</div>${body}</div>`;
}

function section(title: string, inner: string): string {
  return `<section><h2>${esc(title)}</h2>${inner}</section>`;
}

export function buildReportHtml(d: ReportData, layout: PdfLayout): string {
  const geradoEm = new Date().toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
  const landscape = layout === "paisagem";

  const criativosTbl = d.criativos.length ? `
    <table>
      <thead><tr><th>Criativo</th><th class="r">Leads</th><th class="r">Qualif.</th><th class="r">Agendou</th><th class="r">Ganhos</th><th class="r">Faturamento</th><th class="r">Conversão</th></tr></thead>
      <tbody>${d.criativos.map((c) => `<tr><td><b class="accent">${esc(c.label)}</b></td><td class="r">${c.leads}</td><td class="r">${c.qualificados}</td><td class="r">${c.agendadas}</td><td class="r pos">${c.ganhos}</td><td class="r pos">${esc(c.faturamento)}</td><td class="r accent">${esc(c.conv)}</td></tr>`).join("")}</tbody>
    </table>` : `<p class="empty">Sem criativos com resultado no período.</p>`;

  const origemTbl = d.origem.length ? `
    <table>
      <thead><tr><th>Origem</th><th class="r">Leads</th><th class="r">Qualif.</th><th class="r">Agendou</th><th class="r">Ganhou</th><th class="r">Conversão</th><th class="r">Faturamento</th></tr></thead>
      <tbody>${d.origem.map((s) => `<tr><td>${esc(s.label)}</td><td class="r">${s.leads}</td><td class="r">${s.qualificados}</td><td class="r">${s.agendou}</td><td class="r pos">${s.ganhou}</td><td class="r accent">${esc(s.conv)}</td><td class="r pos">${esc(s.faturamento)}</td></tr>`).join("")}</tbody>
    </table>` : `<p class="empty">Sem dados de origem no período.</p>`;

  const sdrTbl = d.sdr.length ? `
    <table>
      <thead><tr><th>SDR</th><th class="r">Recebidos</th><th class="r">Qualif.</th><th class="r">Agendadas</th><th class="r">Viraram venda</th><th class="r">Reuniões</th><th class="r">No-show</th><th class="r">Comparec.</th></tr></thead>
      <tbody>${d.sdr.map((r) => `<tr><td><b>${esc(r.name)}</b></td><td class="r">${r.recebidos}</td><td class="r accent">${r.qualificados}</td><td class="r">${r.agendadas}</td><td class="r pos">${esc(r.agendVenda)}</td><td class="r pos">${r.realizadas}</td><td class="r warn">${r.noShow}</td><td class="r">${esc(r.comparec)}</td></tr>`).join("")}</tbody>
    </table>` : `<p class="empty">Sem atividade de SDR.</p>`;

  const closerTbl = d.closer.length ? `
    <table>
      <thead><tr><th>Closer</th><th class="r">Reuniões</th><th class="r">Ganhos</th><th class="r">Perdidos</th><th class="r">Conversão</th><th class="r">Faturamento</th></tr></thead>
      <tbody>${d.closer.map((r) => `<tr><td><b>${esc(r.name)}</b></td><td class="r">${r.realizadas}</td><td class="r pos">${r.ganhos}</td><td class="r neg">${r.perdidos}</td><td class="r accent">${esc(r.conversao)}</td><td class="r pos">${esc(r.faturamento)}</td></tr>`).join("")}</tbody>
    </table>` : `<p class="empty">Sem atividade de Closer.</p>`;

  const insightsBlocks = d.insightsTables.map(outcomeTable).join("");

  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<title>Relatório floow — ${esc(d.periodoLabel)}</title>
<style>
  @page { size: A4 ${landscape ? "landscape" : "portrait"}; margin: 0; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  html,body { margin:0; padding:0; background:#0a0a0a; }
  body { font: 11px/1.5 -apple-system, "Segoe UI", Roboto, Arial, sans-serif; color:#d4d4d8; padding:12mm 12mm 14mm; }
  .head { display:flex; align-items:flex-end; justify-content:space-between; border-bottom:2px solid #f5c518; padding-bottom:9px; margin-bottom:16px; }
  .brand { font-size:20px; font-weight:800; letter-spacing:-.02em; color:#fafafa; }
  .brand span { color:#f5c518; }
  .head .meta { text-align:right; font-size:10px; color:#71717a; }
  .period { display:inline-block; background:rgba(245,197,24,.1); color:#f5c518; border:1px solid rgba(245,197,24,.3); border-radius:6px; padding:2px 9px; font-weight:600; font-size:11px; margin-top:3px; }
  section { margin-bottom:16px; break-inside:avoid; }
  h2 { font-size:11px; text-transform:uppercase; letter-spacing:.05em; color:#a1a1aa; padding:0 0 5px 9px; margin:0 0 9px; border-left:3px solid #f5c518; border-bottom:1px solid #27272a; line-height:1.2; }
  .kpis { display:grid; grid-template-columns:repeat(${landscape ? 6 : 4}, 1fr); gap:8px; }
  .kpi { background:#0f0f12; border:1px solid #27272a; border-left:3px solid #3f3f46; border-radius:9px; padding:9px 11px; }
  .kpi-l { font-size:8px; font-weight:600; text-transform:uppercase; letter-spacing:.04em; color:#71717a; }
  .kpi-v { font-size:19px; font-weight:800; margin-top:3px; line-height:1; font-variant-numeric:tabular-nums; }
  .kpi-h { font-size:8px; color:#52525b; margin-top:3px; }
  .fin { background:rgba(52,211,153,.04); border:1px solid rgba(52,211,153,.25); border-radius:11px; padding:11px; }
  .fin-h { font-size:11px; font-weight:700; color:#6ee7b7; margin:0 0 9px; }
  .bar-row { display:flex; align-items:center; gap:8px; margin:5px 0; }
  .bar-lbl { width:${landscape ? 190 : 150}px; flex:none; font-size:10px; color:#d4d4d8; }
  .bar-track { flex:1; height:9px; background:#18181b; border-radius:5px; overflow:hidden; }
  .bar-fill { height:100%; border-radius:5px; }
  .bar-val { width:74px; flex:none; text-align:right; font-size:10px; color:#71717a; }
  .bar-val b { color:#e4e4e7; }
  .card { background:#0f0f12; border:1px solid #27272a; border-radius:11px; padding:0; overflow:hidden; break-inside:avoid; }
  .card-h { font-size:11px; font-weight:600; color:#e4e4e7; padding:9px 12px; border-bottom:1px solid #27272a; }
  .card table { padding:0 2px; }
  table { width:100%; border-collapse:collapse; font-size:10px; }
  th,td { padding:5px 8px; border-bottom:1px solid #18181b; text-align:left; }
  th { font-size:8px; font-weight:600; text-transform:uppercase; letter-spacing:.04em; color:#71717a; border-bottom:1px solid #27272a; }
  td { color:#d4d4d8; }
  td.r, th.r { text-align:right; font-variant-numeric:tabular-nums; }
  td.pos, b.pos { color:#34d399; font-weight:600; }
  td.neg { color:#fb7185; }
  td.warn { color:#fbbf24; }
  td.accent, b.accent { color:#f5c518; font-weight:600; }
  .mini { display:flex; align-items:center; gap:6px; }
  .mini-t { width:70px; height:6px; background:#18181b; border-radius:4px; overflow:hidden; }
  .mini-f { height:100%; background:#f5c518; border-radius:4px; }
  .grid2 { display:grid; grid-template-columns:1fr 1fr; gap:10px; }
  .grid2-cards { display:grid; grid-template-columns:1fr 1fr; gap:10px; }
  .cols { display:grid; grid-template-columns:1fr 1fr; gap:16px; }
  .empty { color:#52525b; font-size:10px; font-style:italic; padding:2px 4px; }
  .divider { display:flex; align-items:center; gap:8px; border-top:1px solid #27272a; padding-top:10px; margin:20px 0 12px; }
  .divider .ic { width:22px; height:22px; border-radius:6px; background:rgba(245,197,24,.12); color:#f5c518; font-size:13px; display:flex; align-items:center; justify-content:center; }
  .divider .t { font-size:13px; font-weight:700; color:#fafafa; }
  .foot { margin-top:12px; text-align:center; font-size:8px; color:#52525b; border-top:1px solid #18181b; padding-top:8px; }
</style></head>
<body>
  <div class="head">
    <div><div class="brand">floow<span> · Relatório</span></div><div class="period">${esc(d.periodoLabel)} · ${d.totalLeads} leads</div></div>
    <div class="meta">Gerado em ${esc(geradoEm)}<br>Floow Digital</div>
  </div>

  ${d.financeiro ? section("💰 Financeiro · só admin", `<div class="fin">${kpiGrid(d.financeiro)}</div>`) : ""}
  ${section("Visão geral", kpiGrid(d.kpis))}
  ${section("Valores & alcance", kpiGrid(d.valores))}
  ${section("Funil", `<div>${barRows(d.funil)}</div>`)}

  <div class="divider"><span class="ic">🎬</span><span class="t">Anúncios / Criativos</span></div>
  ${section("Criativos — o que traz resultado", criativosTbl)}
  ${section("Por origem", origemTbl)}

  <div class="divider"><span class="ic">👥</span><span class="t">Time comercial</span></div>
  ${section("Performance por SDR", sdrTbl)}
  ${section("Performance por Closer", closerTbl)}

  <div class="divider"><span class="ic">🎯</span><span class="t">ICP / Perfil do cliente</span></div>
  ${section("Perfil do cliente", kpiGrid(d.icpKpis))}
  <div class="cols">
    ${section("Distribuição por segmento", distRows(d.segmentos))}
    ${section("Distribuição por estado", distRows(d.estados))}
  </div>

  <div class="divider"><span class="ic">💡</span><span class="t">Insights</span></div>
  ${section("Conversão & ticket", kpiGrid(d.insightsKpis))}
  <div class="grid2-cards">${insightsBlocks}</div>
  ${(d.motivosPerda.length || d.motivosDesq.length) ? `<div class="cols" style="margin-top:12px">
    ${section("Motivos de perda", d.motivosPerda.length ? `<div>${barRows(d.motivosPerda)}</div>` : `<p class="empty">Nenhuma perda.</p>`)}
    ${section("Motivos de desqualificação", d.motivosDesq.length ? `<div>${barRows(d.motivosDesq)}</div>` : `<p class="empty">Nenhuma desqualificação.</p>`)}
  </div>` : ""}

  <div class="foot">floow CRM — relatório gerado automaticamente · confidencial</div>
</body></html>`;
}

// Abre a impressão do navegador num iframe oculto (evita bloqueio de pop-up).
export function openReportPrint(html: string) {
  const iframe = document.createElement("iframe");
  iframe.setAttribute("aria-hidden", "true");
  iframe.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;";
  document.body.appendChild(iframe);
  const doc = iframe.contentWindow?.document;
  if (!doc) { iframe.remove(); return; }
  doc.open(); doc.write(html); doc.close();
  const go = () => {
    try { iframe.contentWindow?.focus(); iframe.contentWindow?.print(); } catch { /* noop */ }
    setTimeout(() => iframe.remove(), 60_000); // remove depois do diálogo de impressão
  };
  // dá um tempo pro layout/fontes assentarem
  setTimeout(go, 350);
}
