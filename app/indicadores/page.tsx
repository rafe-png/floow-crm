"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, Pencil, Target } from "lucide-react";
import { TopBar } from "@/components/layout/TopBar";
import { getSupabase } from "@/lib/supabase/client";
import { useTeamContext } from "@/lib/contexts/TeamContext";
import { useLeadsContext } from "@/lib/contexts/LeadsContext";
import { useMetaSpendContext } from "@/lib/contexts/MetaSpendContext";
import { metaSpendInWindow } from "@/lib/finance";
import { buildSdrInsights, buildCloserInsights } from "@/lib/reports";
import {
  type Periodo, PERIODO_LABELS, META_INFO, type MetaKey, KPI_INFO, type KpiKey,
  periodoWindow, metaNoPeriodo, proRata, projecao, semaforo, SEMAFORO_COR,
  fmtMeta,
} from "@/lib/indicadores";

type ShareRow = { member_name: string; role: string; share: number; rampa: number };

const nowPeriodKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};

export default function IndicadoresPage() {
  const { isAdmin, currentMember, members } = useTeamContext();
  const { leads } = useLeadsContext();
  const { days: metaDays } = useMetaSpendContext();

  const [now] = useState(() => new Date());
  const [periodo, setPeriodo] = useState<Periodo>("semanal");
  const [metas, setMetas] = useState<Record<string, number>>({});
  const [kpis, setKpis] = useState<Record<string, number>>({});
  const [shares, setShares] = useState<ShareRow[]>([]);
  const [log, setLog] = useState<{ at: string; quem: string | null; campo: string; de: string | null; para: string | null }[]>([]);
  const [showLog, setShowLog] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [editKpis, setEditKpis] = useState(false);
  const [editMetas, setEditMetas] = useState(false);

  const periodKey = nowPeriodKey();

  const sdrNames = useMemo(() => members.filter((m) => m.active && m.role === "SDR").map((m) => m.name), [members]);
  const closerNames = useMemo(() => members.filter((m) => m.active && m.role === "Closer").map((m) => m.name), [members]);

  // ---- Carrega config do banco ----
  const load = useCallback(async () => {
    const sb = getSupabase();
    const [k, m, s] = await Promise.all([
      sb.from("indicador_kpis").select("key,alvo"),
      sb.from("indicador_metas").select("key,mensal"),
      sb.from("indicador_shares").select("member_name,role,share,rampa").eq("period", periodKey),
    ]);
    setKpis(Object.fromEntries((k.data ?? []).map((r) => [r.key, Number(r.alvo)])));
    setMetas(Object.fromEntries((m.data ?? []).map((r) => [r.key, Number(r.mensal)])));
    setShares((s.data ?? []) as ShareRow[]);
    setLoaded(true);
  }, [periodKey]);
  useEffect(() => {
    let alive = true;
    (async () => {
      const sb = getSupabase();
      const [k, m, s, lg] = await Promise.all([
        sb.from("indicador_kpis").select("key,alvo"),
        sb.from("indicador_metas").select("key,mensal"),
        sb.from("indicador_shares").select("member_name,role,share,rampa").eq("period", periodKey),
        sb.from("indicador_log").select("at,quem,campo,de,para").order("at", { ascending: false }).limit(40),
      ]);
      if (!alive) return;
      setKpis(Object.fromEntries((k.data ?? []).map((r) => [r.key, Number(r.alvo)])));
      setMetas(Object.fromEntries((m.data ?? []).map((r) => [r.key, Number(r.mensal)])));
      setShares((s.data ?? []) as ShareRow[]);
      setLog((lg.data ?? []) as typeof log);
      setLoaded(true);
    })();
    return () => { alive = false; };
  }, [periodKey]);

  // Shares efetivos: usa o banco; se faltar, divide igual entre o papel.
  const shareFor = useCallback((names: string[]) => {
    const rows = names.map((name) => {
      const r = shares.find((x) => x.member_name === name);
      return { name, share: r ? Number(r.share) : 100 / Math.max(1, names.length), rampa: r ? Number(r.rampa) : 100 };
    });
    return rows;
  }, [shares]);
  const sdrShares = useMemo(() => shareFor(sdrNames), [shareFor, sdrNames]);
  const closerShares = useMemo(() => shareFor(closerNames), [shareFor, closerNames]);

  // ---- Realizado (período atual e histórico 60d) ----
  const w = useMemo(() => periodoWindow(periodo, now), [periodo, now]);
  const range = useMemo(() => ({ start: w.start, end: w.end }), [w]);
  const sdrIns = useMemo(() => buildSdrInsights(leads, range), [leads, range]);
  const closerIns = useMemo(() => buildCloserInsights(leads, range), [leads, range]);

  // Ligações (lead_events tipo=ligacao) — buscadas dos últimos 60 dias.
  const [calls, setCalls] = useState<{ actor: string | null; at: number }[]>([]);
  useEffect(() => {
    let alive = true;
    (async () => {
      const start = new Date(now.getTime() - 60 * 86400000).toISOString();
      const { data } = await getSupabase().from("lead_events").select("actor_name,created_at").eq("tipo", "ligacao").gte("created_at", start);
      if (!alive) return;
      setCalls((data ?? []).map((r) => ({ actor: r.actor_name as string | null, at: new Date(r.created_at as string).getTime() })));
    })();
    return () => { alive = false; };
  }, [now]);
  const ligTotal = useMemo(() => calls.filter((c) => c.at >= w.start.getTime() && c.at <= w.end.getTime()).length, [calls, w]);
  const ligDe = useCallback((name: string) => calls.filter((c) => c.actor === name && c.at >= w.start.getTime() && c.at <= w.end.getTime()).length, [calls, w]);

  const realizadoTime = useMemo(() => {
    const leadsR = sdrIns.reduce((a, s) => a + s.recebidos, 0);
    const qual = sdrIns.reduce((a, s) => a + s.qualificados, 0);
    const agend = sdrIns.reduce((a, s) => a + s.agendadas, 0);
    const realiz = sdrIns.reduce((a, s) => a + s.realizadas, 0);
    const vendas = closerIns.reduce((a, c) => a + c.ganhos, 0);
    const fat = closerIns.reduce((a, c) => a + c.faturamento, 0);
    const invest = metaSpendInWindow(metaDays, w.start, w.end);
    return { leads: leadsR, qualificados: qual, agendadas: agend, realizadas: realiz, vendas, faturamento: fat, investimento: invest, ligacoes: ligTotal as number | null };
  }, [sdrIns, closerIns, metaDays, w, ligTotal]);

  const realizadoDe = (name: string) => {
    const s = sdrIns.find((x) => x.name === name);
    const c = closerIns.find((x) => x.name === name);
    return {
      leads: s?.recebidos ?? 0, qualificados: s?.qualificados ?? 0, agendadas: s?.agendadas ?? 0, ligacoes: ligDe(name),
      realizadas: (s?.realizadas ?? 0) || (c?.realizadas ?? 0), vendas: c?.ganhos ?? 0, faturamento: c?.faturamento ?? 0,
    };
  };

  // Histórico 60 dias (realizado das taxas dos KPIs).
  const hist = useMemo(() => {
    const end = now;
    const start = new Date(end.getTime() - 60 * 86400000);
    const r = { start, end };
    const si = buildSdrInsights(leads, r);
    const ci = buildCloserInsights(leads, r);
    const leadsH = si.reduce((a, s) => a + s.recebidos, 0);
    const qual = si.reduce((a, s) => a + s.qualificados, 0);
    const agend = si.reduce((a, s) => a + s.agendadas, 0);
    const realiz = si.reduce((a, s) => a + s.realizadas, 0);
    const ganho = ci.reduce((a, c) => a + c.ganhos, 0);
    const fat = ci.reduce((a, c) => a + c.faturamento, 0);
    const spend = metaSpendInWindow(metaDays, start, end);
    const pct = (n: number, d: number) => (d > 0 ? (n / d) * 100 : null);
    return {
      lead_qual: pct(qual, leadsH), qual_agend: pct(agend, qual), agend_realiz: pct(realiz, agend),
      realiz_ganho: pct(ganho, realiz), lead_ganho: pct(ganho, leadsH),
      ticket: ganho > 0 ? fat / ganho : null, cpl: leadsH > 0 ? spend / leadsH : null,
      cac: ganho > 0 ? spend / ganho : null, roas: spend > 0 ? fat / spend : null,
    } as Record<string, number | null>;
  }, [leads, metaDays, now]);

  // Reuniões pendentes de baixa (data no passado, ainda agendada/em agendamento).
  const pendentesBaixa = useMemo(() => {
    const agora = now.getTime();
    return leads.filter((l) => l.data_agendamento && new Date(l.data_agendamento).getTime() < agora &&
      (l.status === "reuniao_agendada" || l.status === "agendando")).length;
  }, [leads, now]);

  // Últimas 2 semanas COMPLETAS (pra badge "atenção há 2 semanas").
  const past2 = useMemo(() => {
    const sow = (d: Date) => { const x = new Date(d); x.setHours(0, 0, 0, 0); const day = (x.getDay() + 6) % 7; x.setDate(x.getDate() - day); return x; };
    const thisMon = sow(now);
    const wk = (offset: number) => {
      const start = new Date(thisMon); start.setDate(start.getDate() - 7 * offset);
      const end = new Date(start); end.setDate(end.getDate() + 7); end.setMilliseconds(-1);
      return { start, end };
    };
    const w1 = wk(1), w2 = wk(2);
    return { si1: buildSdrInsights(leads, w1), ci1: buildCloserInsights(leads, w1), si2: buildSdrInsights(leads, w2), ci2: buildCloserInsights(leads, w2) };
  }, [leads, now]);

  function alerta2sem(name: string, papel: string, share: number, rampa: number): boolean {
    const fator = (share / 100) * (rampa / 100);
    if (papel === "SDR") {
      const meta = ((metas.agendadas ?? 0) / 4) * fator;
      if (meta <= 0) return false;
      const r1 = past2.si1.find((x) => x.name === name)?.agendadas ?? 0;
      const r2 = past2.si2.find((x) => x.name === name)?.agendadas ?? 0;
      return r1 < 0.8 * meta && r2 < 0.8 * meta;
    }
    const meta = ((metas.vendas ?? 0) / 4) * fator;
    if (meta <= 0) return false;
    const r1 = past2.ci1.find((x) => x.name === name)?.ganhos ?? 0;
    const r2 = past2.ci2.find((x) => x.name === name)?.ganhos ?? 0;
    return r1 < 0.8 * meta && r2 < 0.8 * meta;
  }

  // Diagnóstico: aponta a PIOR etapa do funil da pessoa vs o KPI alvo.
  function diagnostico(name: string, papel: string): { texto: string; status: "good" | "warn" | "crit" } {
    const r = realizadoDe(name);
    const st: { label: string; rate: number; alvo: number; foco: string; isNum?: boolean }[] = [];
    if (papel === "SDR") {
      if (r.leads > 0) st.push({ label: "qualificação", rate: (r.qualificados / r.leads) * 100, alvo: kpis.lead_qual ?? 15, foco: "mira do anúncio / ICP" });
      if (r.qualificados > 0) st.push({ label: "agendamento", rate: (r.agendadas / r.qualificados) * 100, alvo: kpis.qual_agend ?? 83.3, foco: "abordagem / script da 1ª mensagem" });
      if (r.agendadas > 0) st.push({ label: "show rate", rate: (r.realizadas / r.agendadas) * 100, alvo: kpis.agend_realiz ?? 80, foco: "rotina de confirmação da reunião" });
      if (r.leads > 0) st.push({ label: "ligações por lead", rate: r.ligacoes / r.leads, alvo: kpis.lig_por_lead ?? 2.5, foco: "volume e horário das ligações", isNum: true });
    } else {
      if (r.realizadas > 0) st.push({ label: "conversão da reunião", rate: (r.vendas / r.realizadas) * 100, alvo: kpis.realiz_ganho ?? 50, foco: "fechamento / oferta" });
    }
    if (!st.length) return { texto: "Sem dados suficientes no período ainda.", status: "warn" };
    const worst = st.map((s) => ({ ...s, ratio: s.alvo > 0 ? s.rate / s.alvo : 1 })).sort((a, b) => a.ratio - b.ratio)[0];
    const f = (v: number, n?: boolean) => (n ? v.toFixed(1).replace(".", ",") : `${Math.round(v)}%`);
    if (worst.ratio >= 0.95) return { texto: "No ritmo em todas as etapas 👏", status: "good" };
    return { texto: `Gargalo em ${worst.label} (${f(worst.rate, worst.isNum)} vs ${f(worst.alvo, worst.isNum)} alvo). Foco: ${worst.foco}.`, status: worst.ratio >= 0.8 ? "warn" : "crit" };
  }

  // ---- Salvar (admin) + registrar no histórico ----
  const logChange = useCallback(async (campo: string, de: string, para: string) => {
    if (de === para) return;
    const row = { at: new Date().toISOString(), quem: currentMember?.name ?? null, campo, de, para };
    setLog((prev) => [row, ...prev].slice(0, 40));
    await getSupabase().from("indicador_log").insert({ quem: row.quem, campo, de, para });
  }, [currentMember]);

  async function saveKpi(key: string, v: number) {
    const label = KPI_INFO.find((k) => k.key === key)?.label ?? key;
    const old = kpis[key];
    setKpis((p) => ({ ...p, [key]: v }));
    await getSupabase().from("indicador_kpis").upsert({ key, alvo: v, updated_at: new Date().toISOString() });
    await logChange(`KPI · ${label}`, old != null ? String(old) : "—", String(v));
  }
  async function saveMeta(key: string, v: number) {
    const label = META_INFO.find((m) => m.key === key)?.label ?? key;
    const old = metas[key];
    setMetas((p) => ({ ...p, [key]: v }));
    await getSupabase().from("indicador_metas").upsert({ key, mensal: v, updated_at: new Date().toISOString() });
    await logChange(`Meta mensal · ${label}`, old != null ? String(old) : "—", String(v));
  }
  const saveShares = useCallback(async (rows: { name: string; role: string; share: number; rampa: number }[]) => {
    const payload = rows.map((r) => ({ period: periodKey, member_name: r.name, role: r.role, share: r.share, rampa: r.rampa, updated_at: new Date().toISOString(), updated_by: currentMember?.name ?? null }));
    await getSupabase().from("indicador_shares").upsert(payload);
    // Log de cada pessoa cujo share/rampa mudou.
    for (const r of rows) {
      const prev = shares.find((x) => x.member_name === r.name);
      await logChange(`Divisão · ${r.name} (${periodKey})`, prev ? `${Math.round(prev.share)}%/rampa ${Math.round(prev.rampa)}%` : "—", `${Math.round(r.share)}%/rampa ${Math.round(r.rampa)}%`);
    }
    await load();
  }, [periodKey, currentMember, load, shares, logChange]);

  if (!loaded) {
    return (<><TopBar title="Indicadores" /><main className="flex flex-1 items-center justify-center text-sm text-zinc-500">Carregando…</main></>);
  }

  return (
    <>
      <TopBar title="Indicadores" />
      <main className="flex-1 overflow-y-auto px-4 py-5 sm:px-6">
        <div className="mx-auto max-w-5xl space-y-6">

          {/* Alerta de reuniões pendentes de baixa */}
          {pendentesBaixa > 0 && (
            <div className="flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
              <AlertTriangle size={15} className="shrink-0 text-amber-400" />
              <span><b>{pendentesBaixa} reuniões aguardando baixa</b> (data no passado, ainda agendadas) — o show rate está subestimado.</span>
            </div>
          )}

          {/* BLOCO 1 — KPIs alvo */}
          <section className="rounded-xl border border-zinc-900 bg-zinc-950/60">
            <div className="flex items-center justify-between px-4 py-3">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-zinc-200"><Target size={15} className="text-[#f5c518]" /> KPIs alvo</h3>
              {isAdmin && (
                <button onClick={() => setEditKpis((v) => !v)} className="flex items-center gap-1 text-[11px] text-zinc-400 hover:text-zinc-200"><Pencil size={12} />{editKpis ? "Concluir" : "Editar"}</button>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[420px] text-xs">
                <thead><tr className="border-y border-zinc-900 text-left text-[10px] uppercase tracking-wider text-zinc-500">
                  <th className="px-4 py-2 font-medium">Indicador</th>
                  <th className="px-2 py-2 text-right font-medium">Alvo</th>
                  <th className="px-4 py-2 text-right font-medium">Histórico (60d)</th>
                </tr></thead>
                <tbody>
                  {KPI_INFO.map((k) => (
                    <tr key={k.key} className="border-t border-zinc-900/70">
                      <td className="px-4 py-2 text-zinc-300">{k.label}</td>
                      <td className="px-2 py-2 text-right">
                        {editKpis && isAdmin ? (
                          <input type="number" step="0.1" defaultValue={kpis[k.key] ?? ""} onBlur={(e) => saveKpi(k.key, Number(e.target.value))}
                            className="w-20 rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 text-right text-xs text-zinc-100 outline-none focus:border-[#f5c518]" />
                        ) : (
                          <span className="font-semibold tabular-nums text-[#f5c518]">{fmtKpi(kpis[k.key], k.unidade)}</span>
                        )}
                      </td>
                      <td className="px-4 py-2 text-right tabular-nums text-zinc-500">{hist[k.key as KpiKey] != null ? fmtKpi(hist[k.key as KpiKey] as number, k.unidade) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* BLOCO 2 — Seletor de período */}
          <div className="flex items-center gap-2">
            <div className="flex rounded-md border border-zinc-800 bg-zinc-900 p-0.5 text-xs">
              {(["mensal", "semanal", "diaria"] as Periodo[]).map((p) => (
                <button key={p} onClick={() => setPeriodo(p)} className={`rounded px-4 py-1.5 transition-colors ${periodo === p ? "bg-[#f5c518] font-semibold text-zinc-950" : "text-zinc-400 hover:text-zinc-200"}`}>{PERIODO_LABELS[p]}</button>
              ))}
            </div>
            <span className="text-[11px] text-zinc-500">{w.bizElapsed} de {w.bizTotal} dias úteis · pro-rata contra a meta cheia</span>
          </div>

          {/* BLOCO 3 — Meta do time */}
          <section>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-zinc-200">Meta do time · {PERIODO_LABELS[periodo]}</h3>
              {isAdmin && <button onClick={() => setEditMetas((v) => !v)} className="flex items-center gap-1 text-[11px] text-zinc-400 hover:text-zinc-200"><Pencil size={12} />{editMetas ? "Concluir" : "Editar meta mensal"}</button>}
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {META_INFO.map((mi) => {
                const mensal = metas[mi.key] ?? 0;
                const metaP = metaNoPeriodo(mensal, periodo);
                const real = (realizadoTime as Record<string, number | null>)[mi.key];
                return <MetaCard key={mi.key} mi={mi} mensal={mensal} metaP={metaP} real={real} w={w} periodo={periodo}
                  editing={editMetas && isAdmin} onSaveMensal={(v) => saveMeta(mi.key, v)} />;
              })}
            </div>
          </section>

          {/* BLOCO 4 — Divisão da meta (só admin) */}
          {isAdmin && (
            <DivisaoBlock key={`sdr-${JSON.stringify(sdrShares)}`} title="Divisão entre SDRs" rows={sdrShares} onSave={(rows) => saveShares(rows.map((r) => ({ ...r, role: "SDR" })))} />
          )}
          {isAdmin && closerShares.length > 0 && (
            <DivisaoBlock key={`cl-${JSON.stringify(closerShares)}`} title="Divisão entre Closers" rows={closerShares} onSave={(rows) => saveShares(rows.map((r) => ({ ...r, role: "Closer" })))} />
          )}

          {/* RANKING por atingimento (% da meta do número principal) */}
          {(() => {
            const linhas = [
              ...sdrShares.map((s) => ({ nome: s.name, papel: "SDR", real: realizadoDe(s.name).agendadas, meta: metaNoPeriodo((metas.agendadas ?? 0) * (s.share / 100) * (s.rampa / 100), periodo) })),
              ...closerShares.map((c) => ({ nome: c.name, papel: "Closer", real: realizadoDe(c.name).vendas, meta: metaNoPeriodo((metas.vendas ?? 0) * (c.share / 100) * (c.rampa / 100), periodo) })),
            ].map((r) => {
              const pr = proRata(r.meta, w);
              const pct = pr > 0 ? (r.real / pr) * 100 : (r.real > 0 ? 100 : 0);
              return { ...r, pr, pct };
            }).sort((a, b) => b.pct - a.pct);
            if (linhas.length === 0) return null;
            return (
              <section className="rounded-xl border border-zinc-900 bg-zinc-950/60 p-4">
                <div className="mb-3 flex items-baseline justify-between">
                  <h3 className="text-sm font-semibold text-zinc-200">🏆 Ranking por atingimento</h3>
                  <span className="text-[11px] text-zinc-500">% da meta pro-rata do número principal</span>
                </div>
                <div className="space-y-2">
                  {linhas.map((r, i) => {
                    const cor = SEMAFORO_COR[semaforo(r.real, r.pr)];
                    return (
                      <div key={r.nome} className="flex items-center gap-3">
                        <span className="w-4 shrink-0 text-center text-xs font-bold tabular-nums text-zinc-500">{i + 1}</span>
                        <span className="flex w-28 shrink-0 items-center gap-1.5 text-xs">
                          <span className={`h-2 w-2 rounded-full ${r.papel === "SDR" ? "bg-sky-400" : "bg-fuchsia-400"}`} />
                          <span className="truncate text-zinc-200">{r.nome}</span>
                        </span>
                        <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-zinc-900">
                          <div className={`h-full rounded-full ${cor.bar}`} style={{ width: `${Math.min(100, Math.max(2, r.pct))}%` }} />
                        </div>
                        <span className={`w-24 shrink-0 text-right text-xs tabular-nums ${cor.text}`}>
                          <b>{r.pct.toFixed(0)}%</b> <span className="text-zinc-600">{fmtMeta(r.real)}/{fmtMeta(r.pr)}</span>
                        </span>
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })()}

          {/* BLOCO 5 — Metas individuais */}
          <section>
            <h3 className="mb-2 text-sm font-semibold text-zinc-200">Metas individuais · {PERIODO_LABELS[periodo]}</h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {sdrShares.map((s) => (
                <PessoaCard key={s.name} nome={s.name} papel="SDR" destaque={currentMember?.name === s.name}
                  metaPrincipal={{ label: "Reuniões agendadas", metaMensal: (metas.agendadas ?? 0), real: realizadoDe(s.name).agendadas }}
                  linhas={[
                    { label: "Leads recebidos", metaMensal: metas.leads ?? 0, real: realizadoDe(s.name).leads },
                    { label: "Ligações", metaMensal: metas.ligacoes ?? 0, real: realizadoDe(s.name).ligacoes },
                    { label: "Leads qualificados", metaMensal: metas.qualificados ?? 0, real: realizadoDe(s.name).qualificados },
                    { label: "Reuniões realizadas", metaMensal: metas.realizadas ?? 0, real: realizadoDe(s.name).realizadas },
                  ]}
                  share={s.share} rampa={s.rampa} periodo={periodo} w={w} diag={diagnostico(s.name, "SDR")} alerta={alerta2sem(s.name, "SDR", s.share, s.rampa)} />
              ))}
              {closerShares.map((c) => (
                <PessoaCard key={c.name} nome={c.name} papel="Closer" destaque={currentMember?.name === c.name}
                  metaPrincipal={{ label: "Vendas", metaMensal: metas.vendas ?? 0, real: realizadoDe(c.name).vendas }}
                  linhas={[
                    { label: "Reuniões realizadas", metaMensal: metas.realizadas ?? 0, real: realizadoDe(c.name).realizadas },
                    { label: "Faturamento", metaMensal: metas.faturamento ?? 0, real: realizadoDe(c.name).faturamento, money: true },
                  ]}
                  share={c.share} rampa={c.rampa} periodo={periodo} w={w} diag={diagnostico(c.name, "Closer")} alerta={alerta2sem(c.name, "Closer", c.share, c.rampa)} />
              ))}
            </div>
          </section>

          {/* Histórico de alterações (só admin) */}
          {isAdmin && (
            <section className="rounded-xl border border-zinc-900 bg-zinc-950/60">
              <button onClick={() => setShowLog((v) => !v)} className="flex w-full items-center justify-between px-4 py-3 text-left">
                <h3 className="text-sm font-semibold text-zinc-200">🕓 Histórico de alterações</h3>
                <span className="text-[11px] text-zinc-500">{log.length} registro{log.length === 1 ? "" : "s"} · {showLog ? "ocultar" : "ver"}</span>
              </button>
              {showLog && (
                <div className="max-h-72 overflow-y-auto border-t border-zinc-900">
                  {log.length === 0 ? (
                    <p className="px-4 py-3 text-xs text-zinc-500">Nenhuma alteração registrada ainda.</p>
                  ) : (
                    log.map((e, i) => (
                      <div key={i} className="flex items-baseline justify-between gap-3 border-b border-zinc-900/60 px-4 py-2 text-xs">
                        <span className="min-w-0">
                          <span className="text-zinc-300">{e.campo}</span>
                          <span className="text-zinc-600"> · {e.de ?? "—"} → </span>
                          <b className="text-zinc-200">{e.para ?? "—"}</b>
                        </span>
                        <span className="shrink-0 text-right text-[10px] text-zinc-500">
                          {e.quem ?? "—"} · {new Date(e.at).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              )}
            </section>
          )}

          <p className="pb-4 text-center text-[10px] text-zinc-600">Indicadores · pro-rata, projeção, ritmo necessário, semáforo, ranking, diagnóstico e histórico.</p>
        </div>
      </main>
    </>
  );
}

// ---------- Card de meta do time ----------
function MetaCard({ mi, mensal, metaP, real, w, periodo, editing, onSaveMensal }: {
  mi: { key: MetaKey; label: string; dono: string; money?: boolean };
  mensal: number; metaP: number; real: number | null;
  w: { bizElapsed: number; bizTotal: number }; periodo: Periodo; editing: boolean; onSaveMensal: (v: number) => void;
}) {
  const pr = proRata(metaP, w);
  const temReal = real != null;
  const s = temReal ? semaforo(real, pr) : "amarelo";
  const cor = SEMAFORO_COR[s];
  const proj = temReal ? projecao(real, w) : 0;
  const pct = pr > 0 && temReal ? (real / pr) * 100 : 0;
  return (
    <div className={`rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-4`}>
      <div className="flex items-start justify-between">
        <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">{mi.label}</div>
        <span className="rounded bg-zinc-900 px-1.5 py-0.5 text-[9px] text-zinc-500">{mi.dono}</span>
      </div>
      <div className="mt-1.5 flex items-baseline gap-2">
        <span className={`text-[26px] font-bold leading-none tabular-nums ${temReal ? cor.text : "text-zinc-500"}`}>{temReal ? fmtMeta(real, mi.money) : "—"}</span>
        <span className="text-xs text-zinc-500">de {fmtMeta(pr, mi.money)} <span className="text-zinc-600">esperados</span></span>
      </div>
      <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-zinc-900">
        <div className={`h-full rounded-full ${cor.bar}`} style={{ width: `${Math.min(100, Math.max(temReal ? 2 : 0, pct))}%` }} />
      </div>
      <div className="mt-2 flex items-center justify-between text-[10px] text-zinc-500">
        <span>Meta {PERIODO_LABELS[periodo].toLowerCase()}: <b className="tabular-nums text-zinc-300">{fmtMeta(metaP, mi.money)}</b></span>
        {temReal && periodo !== "diaria" && <span>projeção: <b className="tabular-nums text-zinc-300">{fmtMeta(proj, mi.money)}</b></span>}
      </div>
      {temReal && periodo !== "diaria" && (() => {
        const restante = Math.max(0, metaP - real);
        const diasRest = w.bizTotal - w.bizElapsed;
        if (restante <= 0) return <div className="mt-1 text-[10px] font-medium text-emerald-400">✓ Meta batida</div>;
        if (diasRest <= 0) return null;
        return <div className="mt-1 text-[10px] text-zinc-500">Ritmo p/ bater: <b className="tabular-nums text-zinc-300">{fmtMeta(restante / diasRest, mi.money)}/dia</b> nos {diasRest} dias restantes</div>;
      })()}
      {editing && (
        <div className="mt-3 flex items-center gap-2 border-t border-zinc-900 pt-2">
          <span className="text-[10px] text-zinc-500">Meta mensal:</span>
          <input type="number" defaultValue={mensal} onBlur={(e) => onSaveMensal(Number(e.target.value))}
            className="w-28 rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 text-right text-xs text-zinc-100 outline-none focus:border-[#f5c518]" />
        </div>
      )}
    </div>
  );
}

// ---------- Bloco de divisão (sliders) ----------
// Recebe `key` do pai (muda quando o banco muda) pra remontar com os dados frescos
// — evita setState-in-effect pra sincronizar props.
function DivisaoBlock({ title, rows, onSave }: {
  title: string; rows: { name: string; share: number; rampa: number }[];
  onSave: (rows: { name: string; share: number; rampa: number }[]) => void;
}) {
  const [local, setLocal] = useState(rows);
  const soma = local.reduce((a, r) => a + r.share, 0);
  const somaOk = Math.abs(soma - 100) < 0.5;

  // Ao mover uma pessoa: redistribui o excedente proporcionalmente entre as outras.
  function setShare(idx: number, val: number) {
    const v = Math.max(0, Math.min(100, val));
    const outros = local.map((r, i) => (i === idx ? 0 : r.share));
    const somaOutros = outros.reduce((a, b) => a + b, 0);
    const resto = 100 - v;
    const next = local.map((r, i) => {
      if (i === idx) return { ...r, share: v };
      const nv = somaOutros > 0 ? (r.share / somaOutros) * resto : resto / Math.max(1, local.length - 1);
      return { ...r, share: Math.round(nv * 10) / 10 };
    });
    setLocal(next);
  }
  function setRampa(idx: number, val: number) {
    setLocal(local.map((r, i) => (i === idx ? { ...r, rampa: Math.max(0, Math.min(100, val)) } : r)));
  }

  return (
    <section className="rounded-xl border border-zinc-900 bg-zinc-950/60 p-4">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-sm font-semibold text-zinc-200">{title}</h3>
        <div className="flex items-center gap-2">
          <button onClick={() => setLocal(local.map((r) => ({ ...r, share: 100 / local.length })))} className="text-[11px] text-zinc-400 hover:text-zinc-200">Redefinir igual</button>
          <button onClick={() => onSave(local)} disabled={!somaOk} className="rounded-md bg-[#f5c518] px-3 py-1 text-[11px] font-semibold text-zinc-950 hover:bg-[#ffd633] disabled:opacity-40">Salvar</button>
        </div>
      </div>
      <div className="space-y-3">
        {local.map((r, i) => (
          <div key={r.name} className="grid grid-cols-[90px_1fr_auto] items-center gap-3">
            <span className="truncate text-xs font-medium text-zinc-200">{r.name}</span>
            <input type="range" min={0} max={100} step={1} value={r.share} onChange={(e) => setShare(i, Number(e.target.value))} className="accent-[#f5c518]" />
            <div className="flex items-center gap-1.5">
              <input type="number" min={0} max={100} value={Math.round(r.share)} onChange={(e) => setShare(i, Number(e.target.value))} className="w-14 rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 text-right text-xs text-[#f5c518] outline-none" />
              <span className="text-[10px] text-zinc-500">%</span>
              <span className="ml-2 text-[10px] text-zinc-500">rampa</span>
              <input type="number" min={0} max={100} value={Math.round(r.rampa)} onChange={(e) => setRampa(i, Number(e.target.value))} className="w-14 rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 text-right text-xs text-zinc-300 outline-none" />
            </div>
          </div>
        ))}
      </div>
      <div className={`mt-2 text-[11px] ${somaOk ? "text-zinc-500" : "text-rose-400"}`}>Soma: {soma.toFixed(0)}% {somaOk ? "" : "— deve somar 100% pra salvar"}</div>
    </section>
  );
}

// ---------- Card de pessoa ----------
function PessoaCard({ nome, papel, destaque, metaPrincipal, linhas, share, rampa, periodo, w, diag, alerta }: {
  nome: string; papel: string; destaque: boolean;
  metaPrincipal: { label: string; metaMensal: number; real: number | null };
  linhas: { label: string; metaMensal: number; real: number | null; money?: boolean }[];
  share: number; rampa: number; periodo: Periodo; w: { bizElapsed: number; bizTotal: number };
  diag?: { texto: string; status: "good" | "warn" | "crit" };
  alerta?: boolean;
}) {
  const fator = (share / 100) * (rampa / 100);
  const metaP = (mensal: number) => metaNoPeriodo(mensal * fator, periodo);

  const mpMeta = metaP(metaPrincipal.metaMensal);
  const mpPr = proRata(mpMeta, w);
  const mpReal = metaPrincipal.real ?? 0;
  const mpSem = SEMAFORO_COR[semaforo(mpReal, mpPr)];
  const mpPct = mpPr > 0 ? (mpReal / mpPr) * 100 : 0;

  return (
    <div className={`rounded-xl border p-4 ${destaque ? "border-[#f5c518]/40 bg-[#f5c518]/[0.04]" : "border-zinc-800/80 bg-zinc-950/60"}`}>
      <div className="mb-2 flex items-center justify-between">
        <span className="flex items-center gap-2">
          <span className={`h-2 w-2 rounded-full ${papel === "SDR" ? "bg-sky-400" : "bg-fuchsia-400"}`} />
          <span className="text-sm font-semibold text-zinc-100">{nome}</span>
          <span className="rounded bg-zinc-900 px-1.5 py-0.5 text-[9px] text-zinc-500">{papel} · {Math.round(share)}%{rampa < 100 ? ` · rampa ${Math.round(rampa)}%` : ""}</span>
          {alerta && <span className="rounded bg-rose-500/15 px-1.5 py-0.5 text-[9px] font-semibold text-rose-300" title="Abaixo da meta 2 semanas seguidas no número principal">⚠ atenção há 2 semanas</span>}
        </span>
        {destaque && <span className="text-[9px] font-semibold uppercase text-[#f5c518]">você</span>}
      </div>

      {/* Número principal */}
      <div className="rounded-lg border border-zinc-900 bg-black/30 p-3">
        <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">★ {metaPrincipal.label}</div>
        <div className="mt-1 flex items-baseline gap-2">
          <span className={`text-3xl font-bold tabular-nums ${mpSem.text}`}>{metaPrincipal.real != null ? fmtMeta(mpReal) : "—"}</span>
          <span className="text-xs text-zinc-500">de {fmtMeta(mpPr)} · meta {fmtMeta(mpMeta)}</span>
        </div>
        <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-zinc-900">
          <div className={`h-full rounded-full ${mpSem.bar}`} style={{ width: `${Math.min(100, Math.max(2, mpPct))}%` }} />
        </div>
        {periodo !== "diaria" && metaPrincipal.real != null && (() => {
          const restante = Math.max(0, mpMeta - mpReal);
          const diasRest = w.bizTotal - w.bizElapsed;
          if (restante <= 0) return <div className="mt-1.5 text-[10px] font-medium text-emerald-400">✓ Meta batida</div>;
          if (diasRest <= 0) return null;
          return <div className="mt-1.5 text-[10px] text-zinc-500">Faltam <b className="tabular-nums text-zinc-300">{fmtMeta(restante)}</b> · <b className="tabular-nums text-zinc-300">{fmtMeta(restante / diasRest)}/dia</b> nos {diasRest} dias restantes</div>;
        })()}
      </div>

      {/* Demais indicadores */}
      <div className="mt-3 space-y-1.5">
        {linhas.map((ln) => {
          const meta = metaP(ln.metaMensal);
          const pr = proRata(meta, w);
          const real = ln.real;
          const sem = real != null ? SEMAFORO_COR[semaforo(real, pr)] : null;
          return (
            <div key={ln.label} className="flex items-center justify-between gap-2 text-xs">
              <span className="text-zinc-400">{ln.label}</span>
              <span className="tabular-nums">
                <b className={sem ? sem.text : "text-zinc-500"}>{real != null ? fmtMeta(real, ln.money) : "—"}</b>
                <span className="text-zinc-600"> / {fmtMeta(pr, ln.money)} · meta {fmtMeta(meta, ln.money)}</span>
              </span>
            </div>
          );
        })}
      </div>

      {/* Diagnóstico automático — a pior etapa do funil */}
      {diag && (
        <div className={`mt-3 rounded-lg border-l-2 px-2.5 py-1.5 text-[11px] ${diag.status === "good" ? "border-emerald-500 bg-emerald-500/[0.06] text-emerald-200" : diag.status === "warn" ? "border-amber-500 bg-amber-500/[0.06] text-amber-200" : "border-rose-500 bg-rose-500/[0.06] text-rose-200"}`}>
          {diag.texto}
        </div>
      )}
    </div>
  );
}

function fmtKpi(v: number | undefined | null, unidade: "pct" | "num" | "money" | "x"): string {
  if (v == null || Number.isNaN(v)) return "—";
  if (unidade === "pct") return `${v.toFixed(1).replace(".", ",")}%`;
  if (unidade === "money") return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 2 }).format(v);
  if (unidade === "x") return `${v.toFixed(1).replace(".", ",")}x`;
  return v.toFixed(1).replace(".", ",");
}
