"use client";

import { useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Megaphone, Radio, RefreshCw, Video } from "lucide-react";
import { TopBar } from "@/components/layout/TopBar";
import { PeriodPicker } from "@/components/ui/PeriodPicker";
import { useLeadsContext } from "@/lib/contexts/LeadsContext";
import { usePeriodContext } from "@/lib/contexts/PeriodContext";
import { useMetaSpendContext } from "@/lib/contexts/MetaSpendContext";
import { useTeamContext } from "@/lib/contexts/TeamContext";
import { cac, custoPorLead, metaSpendInWindow } from "@/lib/finance";
import {
  buildCanalStats, buildCampaignTree, buildCreativeReport, buildCoreKpis,
  periodLabel, realAdLeadsInRange, resolveRange,
  type AdGroupStat, type AdNode, type CampaignNode,
} from "@/lib/reports";

export default function CampanhasPage() {
  const { isAdmin } = useTeamContext();
  if (!isAdmin) {
    return (
      <>
        <TopBar title="Campanhas" />
        <main className="flex flex-1 items-center justify-center p-8">
          <div className="max-w-sm rounded-xl border border-zinc-800 bg-zinc-950/60 p-6 text-center text-sm text-zinc-400">
            🔒 Campanhas disponível somente para o administrador.
          </div>
        </main>
      </>
    );
  }
  return <CampanhasInner />;
}

const fmtBRL = (n: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }).format(n || 0);
const fmtPct = (n: number) => `${(n || 0).toFixed(1)}%`;

function CampanhasInner() {
  const { leads } = useLeadsContext();
  const { period } = usePeriodContext();
  const { days: metaDays, campaignDays, campaignMeta, adsetMeta, adMeta, sync, syncing, lastSync } = useMetaSpendContext();

  const range = useMemo(() => resolveRange(period), [period]);
  const kpis = useMemo(() => buildCoreKpis(leads, range), [leads, range]);
  const canal = useMemo(() => buildCanalStats(leads, range), [leads, range]);
  const arvore = useMemo(() => buildCampaignTree(leads, range, campaignDays), [leads, range, campaignDays]);
  const statusById = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of campaignMeta) if (c.effective_status) m.set(c.campaign_id, c.effective_status);
    return m;
  }, [campaignMeta]);
  const budgetById = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of campaignMeta) {
      const b = c.daily_budget ?? c.lifetime_budget;
      if (b != null) m.set(c.campaign_id, b);
    }
    return m;
  }, [campaignMeta]);
  const statusByAdset = useMemo(() => {
    const m = new Map<string, string>();
    for (const a of adsetMeta) if (a.effective_status) m.set(a.adset_id, a.effective_status);
    return m;
  }, [adsetMeta]);
  const budgetByAdset = useMemo(() => {
    const m = new Map<string, number>();
    for (const a of adsetMeta) {
      const b = a.daily_budget ?? a.lifetime_budget;
      if (b != null) m.set(a.adset_id, b);
    }
    return m;
  }, [adsetMeta]);
  const statusByAd = useMemo(() => {
    const m = new Map<string, string>();
    for (const a of adMeta) if (a.effective_status) m.set(a.ad_id, a.effective_status);
    return m;
  }, [adMeta]);
  const criativos = useMemo(() => buildCreativeReport(leads, range), [leads, range]);

  const spend = useMemo(() => metaSpendInWindow(metaDays, range.start, range.end), [metaDays, range]);
  const realLeads = useMemo(() => realAdLeadsInRange(leads, range), [leads, range]);
  const qualificados = useMemo(() => canal.reduce((a, c) => a + c.qualificados, 0), [canal]);
  const roas = spend > 0 ? kpis.faturamentoGanho / spend : null;
  const cplReal = custoPorLead(spend, realLeads);
  const cacVal = cac(spend, kpis.ganhos);

  return (
    <>
      <TopBar title="Campanhas" />

      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-900 px-4 py-2.5 sm:px-6">
        <div>
          <PeriodPicker />
          <p className="mt-2 text-[11px] text-zinc-500">Tracking de anúncios · {periodLabel(period)}</p>
        </div>
      </div>

      <main className="flex-1 overflow-y-auto px-4 py-5 sm:px-6">
        <div className="mx-auto max-w-5xl space-y-6">
          {/* KPIs */}
          <section className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
            <Kpi label="Investido" value={fmtBRL(spend)} accent="yellow" />
            <Kpi label="Leads (ads)" value={realLeads.toString()} accent="sky" />
            <Kpi label="Qualificados" value={qualificados.toString()} accent="yellow" />
            <Kpi label="Vendas" value={kpis.ganhos.toString()} accent="emerald" />
            <Kpi label="Faturamento" value={fmtBRL(kpis.faturamentoGanho)} accent="emerald" />
            <Kpi label="ROAS" value={roas != null ? `${roas.toFixed(2)}x` : "—"} accent="sky" />
            <Kpi label="CAC" value={cacVal != null ? fmtBRL(cacVal) : "—"} hint={cplReal != null ? `CPL ${fmtBRL(cplReal)}` : undefined} />
          </section>

          <GroupTable icon={Radio} title="Por canal" subtitle="de onde vêm os leads" rows={canal} labelCol="Canal" />
          <CampaignTree campaigns={arvore} statusById={statusById} budgetById={budgetById} statusByAdset={statusByAdset} budgetByAdset={budgetByAdset} statusByAd={statusByAd} onSync={() => sync(90)} syncing={syncing} lastSync={lastSync} />

          {/* Criativos (gasto × resultado) */}
          <section>
            <div className="mb-2 flex items-center gap-2">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#f5c518]/10 text-[#f5c518]"><Video size={15} /></span>
              <div>
                <h3 className="text-sm font-semibold text-zinc-200">Por criativo</h3>
                <p className="text-[11px] text-zinc-500">gasto da Meta × resultado no CRM</p>
              </div>
            </div>
            {criativos.length === 0 ? (
              <p className="rounded-xl border border-zinc-900 bg-zinc-950/60 p-4 text-xs text-zinc-500">Nenhum criativo com resultado no período.</p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-zinc-900 bg-zinc-950/60">
                <table className="w-full min-w-[560px] text-xs">
                  <thead>
                    <tr className="border-b border-zinc-900 text-left text-[10px] uppercase tracking-wider text-zinc-500">
                      <th className="px-4 py-2.5 font-medium">Criativo</th>
                      <th className="px-2 py-2.5 text-right font-medium">Leads</th>
                      <th className="px-2 py-2.5 text-right font-medium">Qualif.</th>
                      <th className="px-2 py-2.5 text-right font-medium">Agendou</th>
                      <th className="px-2 py-2.5 text-right font-medium">Vendas</th>
                      <th className="px-2 py-2.5 text-right font-medium">Faturamento</th>
                      <th className="px-4 py-2.5 text-right font-medium">Conversão</th>
                    </tr>
                  </thead>
                  <tbody>
                    {criativos.map((c) => (
                      <tr key={c.codigo} className="border-t border-zinc-900/70">
                        <td className="px-4 py-2.5 font-semibold tabular-nums text-[#f5c518]">{c.label}</td>
                        <td className="px-2 py-2.5 text-right tabular-nums text-zinc-100">{c.leads}</td>
                        <td className="px-2 py-2.5 text-right tabular-nums text-[#f5c518]">{c.qualificados}</td>
                        <td className="px-2 py-2.5 text-right tabular-nums text-zinc-400">{c.agendadas}</td>
                        <td className="px-2 py-2.5 text-right tabular-nums text-emerald-300">{c.ganhos}</td>
                        <td className="px-2 py-2.5 text-right tabular-nums text-emerald-300">{fmtBRL(c.faturamento)}</td>
                        <td className="px-4 py-2.5 text-right font-semibold tabular-nums text-[#f5c518]">{fmtPct(c.convLead)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="border-t border-zinc-900 px-4 py-2.5 text-[10px] text-zinc-600">
                  Resultado por criativo (código na mensagem). O gasto geral da Meta está nos KPIs acima e no Financeiro — a Meta não atribui o custo ao anúncio exato de forma confiável.
                </p>
              </div>
            )}
          </section>
        </div>
      </main>
    </>
  );
}

function GroupTable({ icon: Icon, title, subtitle, rows, labelCol, empty }: { icon: typeof Radio; title: string; subtitle: string; rows: AdGroupStat[]; labelCol: string; empty?: string }) {
  return (
    <section>
      <div className="mb-2 flex items-center gap-2">
        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#f5c518]/10 text-[#f5c518]"><Icon size={15} /></span>
        <div>
          <h3 className="text-sm font-semibold text-zinc-200">{title}</h3>
          <p className="text-[11px] text-zinc-500">{subtitle}</p>
        </div>
      </div>
      {rows.length === 0 ? (
        <p className="rounded-xl border border-zinc-900 bg-zinc-950/60 p-4 text-xs text-zinc-500">{empty || "Sem dados no período."}</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-zinc-900 bg-zinc-950/60">
          <table className="w-full min-w-[560px] text-xs">
            <thead>
              <tr className="border-b border-zinc-900 text-left text-[10px] uppercase tracking-wider text-zinc-500">
                <th className="px-4 py-2.5 font-medium">{labelCol}</th>
                <th className="px-2 py-2.5 text-right font-medium">Leads</th>
                <th className="px-2 py-2.5 text-right font-medium">Qualif.</th>
                <th className="px-2 py-2.5 text-right font-medium">Agendou</th>
                <th className="px-2 py-2.5 text-right font-medium">Vendas</th>
                <th className="px-2 py-2.5 text-right font-medium">Faturamento</th>
                <th className="px-4 py-2.5 text-right font-medium">Conversão</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key} className="border-t border-zinc-900/70">
                  <td className="px-4 py-2.5 font-medium text-zinc-200">{r.label}</td>
                  <td className="px-2 py-2.5 text-right tabular-nums text-zinc-100">{r.leads}</td>
                  <td className="px-2 py-2.5 text-right tabular-nums text-[#f5c518]">{r.qualificados}</td>
                  <td className="px-2 py-2.5 text-right tabular-nums text-zinc-400">{r.agendados}</td>
                  <td className="px-2 py-2.5 text-right tabular-nums text-emerald-300">{r.ganhos}</td>
                  <td className="px-2 py-2.5 text-right tabular-nums text-emerald-300">{fmtBRL(r.faturamento)}</td>
                  <td className="px-4 py-2.5 text-right font-semibold tabular-nums text-[#f5c518]">{fmtPct(r.convLead)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

const roasColor = (r: number | null) => r == null ? "text-zinc-500" : r >= 1 ? "text-emerald-300" : "text-rose-300";

/** Bolinha de status (nível campanha). */
function StatusDot({ status }: { status?: string }) {
  if (!status) return <span className="text-zinc-700">—</span>;
  const active = status === "ACTIVE";
  const issues = status.includes("DISAPPROVED") || status.includes("ISSUES") || status.includes("REJECTED");
  const color = active ? "bg-emerald-400" : issues ? "bg-rose-400" : "bg-zinc-500";
  const label = active ? "Ativa" : issues ? "Restrição" : "Pausada";
  return (
    <span className="inline-flex items-center gap-1.5" title={status}>
      <span className={`h-2 w-2 shrink-0 rounded-full ${color}`} />
      <span className="text-[10px] text-zinc-400">{label}</span>
    </span>
  );
}

/** Uma linha de métricas da árvore (campanha/conjunto/anúncio). */
function NodeRow({ node, level, expandable, open, onToggle, status, budget }: {
  node: AdNode; level: 0 | 1 | 2; expandable: boolean; open?: boolean; onToggle?: () => void;
  status?: string; budget?: number | null;
}) {
  const pad = [12, 30, 48][level];
  const nameColor = level === 0 ? "text-zinc-100 font-semibold" : level === 1 ? "text-zinc-300" : "text-zinc-400";
  const bg = level === 0 ? "bg-zinc-950/40" : level === 1 ? "bg-zinc-950/20" : "";
  const temAlgo = node.spend > 0 || node.faturamento > 0;
  const lucro = temAlgo ? node.faturamento - node.spend : null;
  const lucroColor = lucro == null ? "text-zinc-500" : lucro > 0 ? "text-emerald-300" : lucro < 0 ? "text-rose-300" : "text-zinc-300";
  return (
    <tr className={`border-t border-zinc-900/70 ${bg} ${expandable ? "cursor-pointer hover:bg-zinc-900/40" : ""}`} onClick={expandable ? onToggle : undefined}>
      <td className="px-3 py-2.5"><StatusDot status={status} /></td>
      <td className={`py-2.5 pr-2 ${nameColor}`} style={{ paddingLeft: pad }}>
        <div className="flex items-center gap-1.5">
          {expandable
            ? (open ? <ChevronDown size={13} className="shrink-0 text-zinc-500" /> : <ChevronRight size={13} className="shrink-0 text-zinc-500" />)
            : <span className="inline-block w-[13px] shrink-0" />}
          <span className="max-w-[240px] truncate" title={node.name}>{node.name || "—"}</span>
        </div>
      </td>
      <td className="px-2 py-2.5 text-right tabular-nums text-zinc-400">{level <= 1 && budget != null ? fmtBRL(budget) : "—"}</td>
      <td className="px-2 py-2.5 text-right tabular-nums text-zinc-300">{node.spend > 0 ? fmtBRL(node.spend) : "—"}</td>
      <td className="px-2 py-2.5 text-right tabular-nums text-zinc-100">{node.leads}</td>
      <td className="px-2 py-2.5 text-right tabular-nums text-emerald-300">{node.ganhos}</td>
      <td className="px-2 py-2.5 text-right tabular-nums text-emerald-300">{node.faturamento > 0 ? fmtBRL(node.faturamento) : "—"}</td>
      <td className={`px-2 py-2.5 text-right tabular-nums ${lucroColor}`}>{lucro != null ? fmtBRL(lucro) : "—"}</td>
      <td className="px-2 py-2.5 text-right tabular-nums text-zinc-300">{node.cac != null ? fmtBRL(node.cac) : "—"}</td>
      <td className={`px-4 py-2.5 text-right font-semibold tabular-nums ${roasColor(node.roas)}`}>{node.roas != null ? `${node.roas.toFixed(2)}x` : "—"}</td>
    </tr>
  );
}

function CampaignTree({ campaigns, statusById, budgetById, statusByAdset, budgetByAdset, statusByAd, onSync, syncing, lastSync }: {
  campaigns: CampaignNode[]; statusById: Map<string, string>; budgetById: Map<string, number>;
  statusByAdset: Map<string, string>; budgetByAdset: Map<string, number>; statusByAd: Map<string, string>;
  onSync: () => void; syncing: boolean; lastSync: string | null;
}) {
  const [openC, setOpenC] = useState<Set<string>>(new Set());
  const [openA, setOpenA] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<"qualquer" | "ativo" | "pausado">("qualquer");
  const [onlyWithSpend, setOnlyWithSpend] = useState(false);
  const toggle = (set: Set<string>, id: string, fn: (s: Set<string>) => void) => {
    const n = new Set(set);
    if (n.has(id)) n.delete(id); else n.add(id);
    fn(n);
  };
  const temStatus = statusById.size > 0;

  const q = query.trim().toLowerCase();
  const filtered = campaigns.filter((c) => {
    if (q && !c.name.toLowerCase().includes(q)) return false;
    if (onlyWithSpend && c.spend <= 0) return false;
    if (status !== "qualquer") {
      const s = statusById.get(c.id);
      if (status === "ativo" && s !== "ACTIVE") return false;
      if (status === "pausado" && (s == null || s === "ACTIVE")) return false;
    }
    return true;
  });
  const temGasto = campaigns.some((c) => c.spend > 0);

  // Cascata do filtro de status pros conjuntos e anúncios (só filtra se houver dado).
  const childPass = (st?: string) => {
    if (status === "qualquer") return true;
    if (status === "ativo") return st === "ACTIVE";
    return st != null && st !== "ACTIVE";
  };
  const filterAdsets = status !== "qualquer" && statusByAdset.size > 0;
  const filterAds = status !== "qualquer" && statusByAd.size > 0;

  return (
    <section>
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#f5c518]/10 text-[#f5c518]"><Megaphone size={15} /></span>
          <div>
            <h3 className="text-sm font-semibold text-zinc-200">Campanhas</h3>
            <p className="text-[11px] text-zinc-500">clique p/ abrir conjuntos → anúncios · gasto Meta × funil do CRM</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onSync}
          disabled={syncing}
          title={lastSync ? `Última sync: ${new Date(lastSync).toLocaleString("pt-BR")}` : "Puxa gasto + status da Meta"}
          className="flex h-8 items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-xs font-medium text-zinc-300 hover:border-zinc-700 hover:text-zinc-100 disabled:opacity-50"
        >
          <RefreshCw size={13} className={syncing ? "animate-spin" : ""} />
          {syncing ? "Sincronizando…" : "Atualizar"}
        </button>
      </div>

      {/* Barra de filtros */}
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar campanha…"
          className="h-8 w-48 rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-xs text-zinc-200 placeholder:text-zinc-600 focus:border-[#f5c518]/50 focus:outline-none"
        />
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value as "qualquer" | "ativo" | "pausado")}
          disabled={!temStatus}
          title={!temStatus ? "Sincronize com a Meta pra ter o status (migração 067)" : undefined}
          className="h-8 rounded-lg border border-zinc-800 bg-zinc-950 px-2 text-xs text-zinc-300 focus:border-[#f5c518]/50 focus:outline-none disabled:opacity-40"
        >
          <option value="qualquer">Status: qualquer</option>
          <option value="ativo">Só ativas</option>
          <option value="pausado">Só pausadas</option>
        </select>
        <FilterChip active={onlyWithSpend} onClick={() => setOnlyWithSpend((v) => !v)}>Só com gasto</FilterChip>
        <span className="ml-auto text-[11px] text-zinc-600">{filtered.length} de {campaigns.length}</span>
      </div>

      {campaigns.length === 0 ? (
        <p className="rounded-xl border border-zinc-900 bg-zinc-950/60 p-4 text-xs text-zinc-500">
          Sem campanha ainda. Clique <b className="text-zinc-400">Atualizar</b> pra puxar da Meta; leads/ROAS preenchem quando os anúncios levarem <code className="text-zinc-400">campaign_id</code> na URL.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-zinc-900 bg-zinc-950/60">
          <table className="w-full min-w-[920px] text-xs">
            <thead>
              <tr className="border-b border-zinc-900 text-left text-[10px] uppercase tracking-wider text-zinc-500">
                <th className="px-3 py-2.5 font-medium">Status</th>
                <th className="py-2.5 pl-1 pr-2 font-medium">Campanha / Conjunto / Anúncio</th>
                <th className="px-2 py-2.5 text-right font-medium">Orçam.</th>
                <th className="px-2 py-2.5 text-right font-medium">Gastos</th>
                <th className="px-2 py-2.5 text-right font-medium">Leads</th>
                <th className="px-2 py-2.5 text-right font-medium">Vendas</th>
                <th className="px-2 py-2.5 text-right font-medium">Faturam.</th>
                <th className="px-2 py-2.5 text-right font-medium">Lucro</th>
                <th className="px-2 py-2.5 text-right font-medium">CPA</th>
                <th className="px-4 py-2.5 text-right font-medium">ROAS</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 && (
                <tr><td colSpan={10} className="px-4 py-5 text-center text-xs text-zinc-500">Nenhuma campanha com esses filtros.</td></tr>
              )}
              {filtered.map((c) => {
                const cOpen = openC.has(c.id);
                return (
                  <FragmentRows key={c.id}>
                    <NodeRow node={c} level={0} expandable={c.adsets.length > 0} open={cOpen} onToggle={() => toggle(openC, c.id, setOpenC)} status={statusById.get(c.id)} budget={budgetById.get(c.id)} />
                    {cOpen && c.adsets.filter((a) => !filterAdsets || childPass(statusByAdset.get(a.id))).map((a) => {
                      const aOpen = openA.has(a.id);
                      const ads = a.ads.filter((ad) => !filterAds || childPass(statusByAd.get(ad.id)));
                      return (
                        <FragmentRows key={a.id}>
                          <NodeRow node={a} level={1} expandable={ads.length > 0} open={aOpen} onToggle={() => toggle(openA, a.id, setOpenA)} status={statusByAdset.get(a.id)} budget={budgetByAdset.get(a.id)} />
                          {aOpen && ads.map((ad) => (
                            <NodeRow key={ad.id} node={ad} level={2} expandable={false} status={statusByAd.get(ad.id)} />
                          ))}
                        </FragmentRows>
                      );
                    })}
                  </FragmentRows>
                );
              })}
            </tbody>
          </table>
          {!temGasto && (
            <p className="border-t border-zinc-900 px-4 py-2.5 text-[10px] text-zinc-600">
              Gasto/CPA/ROAS aparecem depois de clicar <b className="text-zinc-500">Atualizar</b> (puxa da Meta).
            </p>
          )}
        </div>
      )}
    </section>
  );
}

// Agrupa linhas sem adicionar nó ao DOM (tbody só aceita <tr>).
function FragmentRows({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

function FilterChip({ active, onClick, disabled, title, children }: {
  active: boolean; onClick: () => void; disabled?: boolean; title?: string; children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={`h-8 rounded-lg border px-3 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
        active
          ? "border-[#f5c518]/50 bg-[#f5c518]/10 text-[#f5c518]"
          : "border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
      }`}
    >
      {children}
    </button>
  );
}

function Kpi({ label, value, hint, accent = "neutral" }: { label: string; value: string; hint?: string; accent?: "yellow" | "emerald" | "sky" | "neutral" }) {
  const a = {
    yellow: { text: "text-[#f5c518]", bar: "bg-[#f5c518]" },
    emerald: { text: "text-emerald-300", bar: "bg-emerald-400" },
    sky: { text: "text-sky-300", bar: "bg-sky-400" },
    neutral: { text: "text-zinc-100", bar: "bg-zinc-600" },
  }[accent];
  return (
    <div className="relative overflow-hidden rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-3.5">
      <span className={`absolute left-0 top-0 h-full w-1 ${a.bar} opacity-70`} />
      <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">{label}</div>
      <div className={`mt-1.5 text-xl font-bold leading-none tabular-nums ${a.text}`}>{value}</div>
      {hint && <div className="mt-1.5 text-[10px] text-zinc-600">{hint}</div>}
    </div>
  );
}
