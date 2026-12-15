// Gerador do relatório comercial (formato do grupo #comercial).
// Deriva tudo de `leads` + `lead_events`. Enviado pelo cron /api/cron/report.
import type { SupabaseClient } from "@supabase/supabase-js";

export type ReportMode = "hoje" | "semana";

type LeadRow = {
  id: string;
  telefone: string | null;
  sdr_responsavel: string | null;
  closer_responsavel: string | null;
  agendado_por: string | null;
  created_at: string | null;
  agendado_em: string | null;
  reuniao_realizada_em: string | null;
  ganho_em: string | null;
  perdido_em: string | null;
};
type EventRow = {
  lead_id: string;
  tipo: string | null;
  to_status: string | null;
  payload: Record<string, unknown> | null;
  actor_name: string | null;
  created_at: string;
};
type Stats = {
  leads: number; lig: number; preq: number; qualif: number; reunioes: number;
  resp: number[]; respAvg: number | null;
  realiz: number; ganhos: number; perdidos: number; followup: number;
};
type Person = Stats & { n: string };

const DIAS = ["Domingo", "Segunda-feira", "Terça-feira", "Quarta-feira", "Quinta-feira", "Sexta-feira", "Sábado"];
const MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
const SDR_ROLE = ["Larissa", "Mari", "Leo", "Rafe"];
const CLOSER_ROLE = ["Leo", "Rafe"];
const FEM = new Set(["Larissa", "Mari", "Mariana", "Celine"]);

const isLid = (t: string | null) => (t || "").includes("@lid");
const d2 = (n: number) => String(n).padStart(2, "0");
const pl = (n: number, s: string, p: string) => (n === 1 ? s : p);
const por = (n: string) => (FEM.has(n) ? "pela" : "pelo");
const joinBr = (arr: string[]) => (arr.length > 1 ? arr.slice(0, -1).join(", ") + " e " + arr.slice(-1) : arr[0] || "");
function fmtDur(ms: number | null): string {
  if (ms == null) return "—";
  const min = Math.round(ms / 60000);
  if (min < 60) return `${min}min`;
  const h = Math.floor(min / 60), m = min % 60;
  return m ? `${h}h ${m}min` : `${h}h`;
}

// Paginador robusto: retry por página; NUNCA trunca calado — se falhar de vez, explode.
async function fetchAll<T>(
  make: (a: number, b: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
  label: string,
): Promise<T[]> {
  const rows: T[] = [];
  for (let f = 0; ; f += 1000) {
    let data: T[] | null = null;
    let lastErr: { message: string } | null = null;
    for (let att = 0; att < 4; att++) {
      const res = await make(f, f + 999);
      if (res.error) { lastErr = res.error; await new Promise((r) => setTimeout(r, 400 * (att + 1))); continue; }
      data = res.data; lastErr = null; break;
    }
    if (lastErr) throw new Error(`fetchAll(${label}) falhou no offset ${f}: ${lastErr.message}`);
    if (!data || data.length === 0) break;
    rows.push(...data);
    if (data.length < 1000) break;
  }
  return rows;
}

export async function buildComercialReport(
  admin: SupabaseClient,
  opts: { now?: number; mode?: ReportMode } = {},
): Promise<{ text: string; meta: { from: string; to: string; leads: number; ganhos: number } }> {
  const now = opts.now ?? Date.now();
  const mode: ReportMode = opts.mode === "semana" ? "semana" : "hoje";

  // Janela em BRT (UTC-3).
  const brt = new Date(now - 3 * 3600000);
  const y = brt.getUTCFullYear(), mo = brt.getUTCMonth(), d = brt.getUTCDate();
  const end = Date.UTC(y, mo, d, 3, 0, 0) + 86400000; // 00:00 BRT de amanhã
  const dias = mode === "semana" ? 7 : 1;
  const start = end - dias * 86400000;
  const from = new Date(start).toISOString(), to = new Date(end).toISOString();
  const inP = (ts: string | null) => !!ts && new Date(ts).getTime() >= start && new Date(ts).getTime() < end;

  const leadsArr = await fetchAll<LeadRow>(
    (a, b) => admin.from("leads").select("id,telefone,sdr_responsavel,closer_responsavel,agendado_por,created_at,agendado_em,reuniao_realizada_em,ganho_em,perdido_em").range(a, b),
    "leads",
  );
  const L: Record<string, LeadRow> = {};
  for (const l of leadsArr) L[l.id] = l;

  const evs = await fetchAll<EventRow>(
    (a, b) => admin.from("lead_events").select("lead_id,tipo,to_status,payload,actor_name,created_at").gte("created_at", from).lt("created_at", to).range(a, b),
    "lead_events",
  );

  // Primeira ligação por lead (tempo de resposta = entrada no CRM → 1ª ligação).
  const firstLig: Record<string, number> = {};
  for (const e of evs) {
    if (e.tipo === "ligacao") {
      const t = new Date(e.created_at).getTime();
      if (!(e.lead_id in firstLig) || t < firstLig[e.lead_id]) firstLig[e.lead_id] = t;
    }
  }

  const S: Record<string, Stats> = {};
  const g = (name: string | null): Stats => {
    const n = name || "(sem)";
    return (S[n] = S[n] || { leads: 0, lig: 0, preq: 0, qualif: 0, reunioes: 0, resp: [], respAvg: null, realiz: 0, ganhos: 0, perdidos: 0, followup: 0 });
  };

  let totalLeads = 0;
  for (const id in L) {
    const l = L[id];
    if (inP(l.created_at) && !isLid(l.telefone)) {
      totalLeads++;
      g(l.sdr_responsavel).leads++;
      const base = new Date(l.created_at as string).getTime();
      const fc = firstLig[id];
      if (fc && fc >= base) g(l.sdr_responsavel).resp.push(fc - base);
    }
  }
  for (const e of evs) {
    const lead = L[e.lead_id];
    const sdr = lead?.sdr_responsavel ?? null;
    if (e.tipo === "ligacao") {
      const by = (e.payload && typeof e.payload.by === "string" ? e.payload.by : null) ?? e.actor_name;
      g(by).lig++;
    }
    if (e.tipo === "status_change") {
      if (e.to_status === "pre_qualificado") g(sdr).preq++;
      if (e.to_status === "agendando" || e.to_status === "em_agendamento") g(sdr).qualif++;
      if (e.to_status === "follow_up") g(lead?.closer_responsavel ?? null).followup++;
    }
  }
  for (const id in L) {
    const l = L[id];
    if (inP(l.agendado_em)) g(l.agendado_por || l.sdr_responsavel).reunioes++;
    if (inP(l.reuniao_realizada_em)) g(l.closer_responsavel).realiz++;
    if (inP(l.ganho_em)) g(l.closer_responsavel).ganhos++;
    if (inP(l.perdido_em)) g(l.closer_responsavel).perdidos++;
  }
  for (const n in S) {
    const r = S[n].resp;
    S[n].respAvg = r.length ? r.reduce((a, b) => a + b, 0) / r.length : null;
  }

  const T = { leads: totalLeads, lig: 0, preq: 0, qualif: 0, reunioes: 0, realiz: 0, followup: 0, ganhos: 0, perdidos: 0 };
  const respAll: number[] = [];
  for (const n in S) {
    T.lig += S[n].lig; T.preq += S[n].preq; T.qualif += S[n].qualif; T.reunioes += S[n].reunioes;
    T.realiz += S[n].realiz; T.followup += S[n].followup; T.ganhos += S[n].ganhos; T.perdidos += S[n].perdidos;
    respAll.push(...S[n].resp);
  }
  const respGeral = respAll.length ? respAll.reduce((a, b) => a + b, 0) / respAll.length : null;

  const sole = (arr: Person[], k: keyof Stats): string | null => {
    const vals = arr.map((x) => x[k] as number);
    const mx = Math.max(...vals, 0);
    if (mx <= 0) return null;
    const w = arr.filter((x) => (x[k] as number) === mx);
    return w.length === 1 ? w[0].n : null;
  };

  const sdrs: Person[] = SDR_ROLE.map((n) => ({ n, ...g(n) }));
  const LD = {
    leads: sole(sdrs, "leads"), lig: sole(sdrs, "lig"), qualif: sole(sdrs, "qualif"),
    preq: sole(sdrs, "preq"), reunioes: sole(sdrs, "reunioes"),
  };
  let fastest: string | null = null;
  {
    const wr = sdrs.filter((s) => s.respAvg != null);
    if (wr.length) {
      const mn = Math.min(...wr.map((s) => s.respAvg as number));
      const w = wr.filter((s) => s.respAvg === mn);
      if (w.length === 1) fastest = w[0].n;
    }
  }
  const upper1 = (x: string) => x[0].toUpperCase() + x.slice(1);
  const badgeStr = (b: string[]) => "🥇 " + (b.length > 1 ? b.slice(0, -1).join(", ") + " e " + b.slice(-1) : b[0]);
  function sdrBadge(s: Person): string {
    const b: string[] = [];
    if (LD.leads === s.n) b.push("mais leads");
    if (LD.lig === s.n) b.push("mais ligações");
    if (LD.qualif === s.n) b.push("mais qualificados");
    if (LD.preq === s.n) b.push("mais pré-qualificados");
    if (LD.reunioes === s.n) b.push("mais reuniões");
    if (fastest === s.n) b.push("resposta mais rápida");
    if (!b.length) return "";
    return badgeStr(b.map((x, i) => (i === 0 ? upper1(x) : x)));
  }
  function sdrWarn(s: Person): string {
    const w: string[] = [];
    if (s.respAvg != null && s.respAvg > 2 * 3600000) w.push("Atenção ao tempo de resposta");
    const semReuniao = s.qualif - s.reunioes;
    if (semReuniao > 0) w.push(`${semReuniao} ${pl(semReuniao, "qualificado", "qualificados")} ainda sem reunião agendada`);
    return w.length ? "⚠️ " + w.join(" | ") : "";
  }

  const closers: Person[] = CLOSER_ROLE.map((n) => ({ n, ...g(n) }));
  function closerBadge(c: Person): string {
    const b: string[] = [];
    if (sole(closers, "ganhos") === c.n) b.push("mais vendas");
    if (sole(closers, "realiz") === c.n) b.push("mais reuniões realizadas");
    if (c.realiz > 0 && c.ganhos === c.realiz) b.push("100% de conversão");
    else {
      const wr = closers.filter((x) => x.realiz > 0 && x.ganhos > 0);
      if (wr.length) {
        const best = Math.max(...wr.map((x) => x.ganhos / x.realiz));
        const w = wr.filter((x) => x.ganhos / x.realiz === best);
        if (w.length === 1 && w[0].n === c.n) b.push("melhor conversão");
      }
    }
    if (!b.length) return "";
    return badgeStr(b.map((x, i) => (i === 0 ? upper1(x) : x)));
  }

  const out: string[] = [];
  out.push(T.ganhos > 0
    ? `✅ ${T.ganhos} ${pl(T.ganhos, "NEGÓCIO GANHO", "NEGÓCIOS GANHOS")} NO PERÍODO ✅`
    : `📊 ${mode === "semana" ? "RESUMO DA SEMANA" : "RESUMO DO DIA"} — ${T.ganhos} vendas`);
  if (mode === "semana") {
    const ini = new Date(start + 12 * 3600000);
    out.push(`📆 Últimos 7 dias | ${MESES[mo]}`);
    out.push(`🗓️ ${d2(ini.getUTCDate())}/${d2(ini.getUTCMonth() + 1)} a ${d2(d)}/${d2(mo + 1)}/${y}`);
  } else {
    const dow = new Date(Date.UTC(y, mo, d, 12)).getUTCDay();
    out.push(`📆 Semana ${Math.ceil(d / 7)} | ${MESES[mo]}`);
    out.push(`🗓️ ${DIAS[dow]}, ${d2(d)}/${d2(mo + 1)}/${y}`);
  }
  out.push("\n_\n");

  out.push("🔥 DESTAQUES DO PERÍODO\n");
  const agPor = sdrs.filter((s) => s.reunioes > 0).sort((a, b) => b.reunioes - a.reunioes);
  if (T.reunioes > 0) out.push(`📅 ${T.reunioes} ${pl(T.reunioes, "reunião agendada", "reuniões agendadas")}, ${joinBr(agPor.map((s) => `${s.reunioes} ${por(s.n)} ${s.n}`))}`);
  const ganhPor = closers.filter((c) => c.ganhos > 0).sort((a, b) => b.ganhos - a.ganhos);
  if (T.ganhos > 0) out.push(`✅ ${T.ganhos} ${pl(T.ganhos, "negócio ganho", "negócios ganhos")}, ${joinBr(ganhPor.map((c) => `${c.ganhos} ${por(c.n)} ${c.n}`))}`);
  const topCaller = [...sdrs, ...closers].sort((a, b) => b.lig - a.lig)[0];
  if (T.lig > 0) out.push(`📞 ${T.lig} ligações feitas pelo time${topCaller && topCaller.lig > 0 ? `, ${topCaller.lig} delas ${por(topCaller.n)} ${topCaller.n}` : ""}`);
  const lento = sdrs.filter((s) => s.respAvg != null && (s.respAvg as number) > 2 * 3600000).sort((a, b) => (b.respAvg as number) - (a.respAvg as number))[0];
  if (lento) out.push(`⚠️ Ponto de atenção: tempo de resposta ${FEM.has(lento.n) ? "da" : "do"} ${lento.n} em ${fmtDur(lento.respAvg)}`);
  out.push("\n_\n");

  out.push("📊 FUNIL GERAL\n");
  out.push(`📥 Leads recebidos: ${T.leads}`);
  out.push(`⏱️ Tempo médio de resposta: ${fmtDur(respGeral)}`);
  out.push(`📞 Ligações: ${T.lig}`);
  out.push(`🔎 Pré-qualificados: ${T.preq}`);
  out.push(`🎯 Qualificados em agendamento: ${T.qualif}`);
  out.push(`📅 Reuniões agendadas: ${T.reunioes}`);
  out.push(`🤝 Reuniões realizadas: ${T.realiz}`);
  out.push(`🔄 Em follow-up: ${T.followup}`);
  out.push(`✅ Ganhos: ${T.ganhos}`);
  out.push(`❌ Perdidos: ${T.perdidos}`);
  out.push("\n_\n");

  out.push("🎧 SDRs\n");
  sdrs.sort((a, b) => b.leads - a.leads || b.qualif - a.qualif || b.reunioes - a.reunioes);
  for (const s of sdrs) {
    const tag = [sdrBadge(s), sdrWarn(s)].filter(Boolean).join(" | ");
    out.push(`${s.n}${tag ? " · " + tag : ""}`);
    out.push(`📥 ${s.leads} ${pl(s.leads, "lead", "leads")} | 📞 ${s.lig} ${pl(s.lig, "ligação", "ligações")} | ⏱️ ${fmtDur(s.respAvg)}`);
    out.push(`🔎 ${s.preq} pré-qualif. | 🎯 ${s.qualif} qualif. | 📅 ${s.reunioes} ${pl(s.reunioes, "reunião", "reuniões")}\n`);
  }
  out.push("_\n");

  out.push("💼 CLOSERS\n");
  closers.sort((a, b) => b.ganhos - a.ganhos || b.realiz - a.realiz);
  for (const c of closers) {
    const badge = closerBadge(c);
    out.push(`${c.n}${badge ? " · " + badge : ""}`);
    out.push(`🤝 ${c.realiz} ${pl(c.realiz, "realizada", "realizadas")} | ✅ ${c.ganhos} ${pl(c.ganhos, "ganho", "ganhos")} | ❌ ${c.perdidos} ${pl(c.perdidos, "perdido", "perdidos")} | 🔄 ${c.followup} follow-up\n`);
  }

  return { text: out.join("\n").trim(), meta: { from, to, leads: T.leads, ganhos: T.ganhos } };
}
