import { NextResponse } from "next/server";
import { format } from "date-fns";
import { fetchAdMeta, fetchAdsetMeta, fetchCampaignMeta, fetchDailyCampaignInsights, fetchDailyCreativeInsights, fetchDailyInsights } from "@/lib/meta/insights";
import { getAdminSupabase, getServerSupabase } from "@/lib/supabase/server";
import { isAdminEmail } from "@/lib/types";

export const runtime = "nodejs";
// Puxar da Meta em janelas grandes (365 dias) é feito em pedaços de 60 dias
// (a Meta derruba level=ad em janelas longas) — várias chamadas em sequência,
// então damos folga de tempo pra rota não ser cortada no meio.
export const maxDuration = 300;

// Sincroniza o gasto diário de anúncios da Meta pro banco (tabela
// meta_ad_spend_daily). Faz UPSERT por dia — rodar de novo é seguro.
//
// Chamado de dois jeitos:
//  - Vercel Cron 1x/dia: "Authorization: Bearer $CRON_SECRET" (ou ?token=).
//  - Botão "Sincronizar" no Financeiro: sessão de admin logado.
//
// ?days=N controla a janela (default 90). Ex.: /api/meta/sync?days=365 no primeiro
// carregamento pra trazer o histórico.
async function authorized(request: Request): Promise<boolean> {
  const secret = process.env.CRON_SECRET;
  if (secret) {
    const auth = request.headers.get("authorization");
    if (auth === `Bearer ${secret}`) return true;
    if (new URL(request.url).searchParams.get("token") === secret) return true;
  }
  // Sessão de admin logado (botão no app).
  try {
    const supabase = await getServerSupabase();
    const { data: { user } } = await supabase.auth.getUser();
    if (user && isAdminEmail(user.email)) return true;
  } catch {
    /* sem sessão */
  }
  return false;
}

export async function GET(request: Request) {
  if (!(await authorized(request))) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const daysParam = parseInt(new URL(request.url).searchParams.get("days") || "90", 10);
  const days = Number.isFinite(daysParam) ? Math.min(Math.max(daysParam, 1), 730) : 90;

  const until = new Date();
  const since = new Date(until.getTime() - (days - 1) * 86_400_000);

  try {
    const rows = await fetchDailyInsights(format(since, "yyyy-MM-dd"), format(until, "yyyy-MM-dd"));

    const admin = getAdminSupabase();
    const nowIso = new Date().toISOString();
    const payload = rows.map((r) => ({
      day: r.day,
      spend: r.spend,
      leads: r.leads,
      impressions: r.impressions,
      clicks: r.clicks,
      updated_at: nowIso,
    }));

    if (payload.length > 0) {
      const { error } = await admin.from("meta_ad_spend_daily").upsert(payload, { onConflict: "day" });
      if (error) {
        console.error("[meta sync] erro ao gravar:", error.message);
        return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
      }
    }

    // Gasto POR CRIATIVO (nível anúncio, código lido do nome do anúncio).
    const creativeRows = await fetchDailyCreativeInsights(
      format(since, "yyyy-MM-dd"),
      format(until, "yyyy-MM-dd"),
    );
    const creativePayload = creativeRows.map((r) => ({
      day: r.day,
      criativo_codigo: r.criativo_codigo,
      spend: r.spend,
      leads: r.leads,
      impressions: r.impressions,
      clicks: r.clicks,
      updated_at: nowIso,
    }));
    if (creativePayload.length > 0) {
      const { error } = await admin
        .from("meta_creative_spend_daily")
        .upsert(creativePayload, { onConflict: "day,criativo_codigo" });
      if (error) {
        console.error("[meta sync] erro ao gravar criativos:", error.message);
        return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
      }
    }

    // Gasto POR CAMPANHA / CONJUNTO / ANÚNCIO (nível anúncio, com nome+id do pai).
    // Base do painel Campanhas. Se a tabela ainda não existe (migração 065 não
    // rodou), não derruba a sync do resto — só registra o aviso.
    let syncedCampaigns = 0;
    try {
      const campaignRows = await fetchDailyCampaignInsights(
        format(since, "yyyy-MM-dd"),
        format(until, "yyyy-MM-dd"),
      );
      const campaignPayload = campaignRows.map((r) => ({
        day: r.day,
        campaign_id: r.campaign_id,
        campaign_name: r.campaign_name,
        adset_id: r.adset_id,
        adset_name: r.adset_name,
        ad_id: r.ad_id,
        ad_name: r.ad_name,
        spend: r.spend,
        leads: r.leads,
        impressions: r.impressions,
        clicks: r.clicks,
        updated_at: nowIso,
      }));
      if (campaignPayload.length > 0) {
        const { error } = await admin
          .from("meta_campaign_spend_daily")
          .upsert(campaignPayload, { onConflict: "day,ad_id" });
        if (error) console.error("[meta sync] erro ao gravar campanhas:", error.message);
        else syncedCampaigns = campaignPayload.length;
      }
    } catch (e) {
      console.error("[meta sync] campanhas falhou (migração 065?):", e instanceof Error ? e.message : e);
    }

    // Status + orçamento das campanhas (pro filtro "ativas" e coluna Orçamento). Migração 067.
    let syncedStatuses = 0;
    try {
      const metas = await fetchCampaignMeta();
      const metaPayload = metas.map((s) => ({
        campaign_id: s.campaign_id, name: s.name, effective_status: s.effective_status,
        daily_budget: s.daily_budget, lifetime_budget: s.lifetime_budget, updated_at: nowIso,
      }));
      if (metaPayload.length > 0) {
        const { error } = await admin.from("meta_campaigns").upsert(metaPayload, { onConflict: "campaign_id" });
        if (error) console.error("[meta sync] erro ao gravar status:", error.message);
        else syncedStatuses = metaPayload.length;
      }
    } catch (e) {
      console.error("[meta sync] status falhou (migração 067?):", e instanceof Error ? e.message : e);
    }

    // Status + orçamento dos conjuntos (ABO: orçamento mora aqui). Migração 068.
    let syncedAdsets = 0;
    try {
      const adsets = await fetchAdsetMeta();
      const adsetPayload = adsets.map((a) => ({
        adset_id: a.adset_id, campaign_id: a.campaign_id, name: a.name, effective_status: a.effective_status,
        daily_budget: a.daily_budget, lifetime_budget: a.lifetime_budget, updated_at: nowIso,
      }));
      if (adsetPayload.length > 0) {
        const { error } = await admin.from("meta_adsets").upsert(adsetPayload, { onConflict: "adset_id" });
        if (error) console.error("[meta sync] erro ao gravar adsets:", error.message);
        else syncedAdsets = adsetPayload.length;
      }
    } catch (e) {
      console.error("[meta sync] adsets falhou (migração 068?):", e instanceof Error ? e.message : e);
    }

    // Status dos anúncios (pro filtro "só ativas" cascatear até o anúncio). Migração 069.
    let syncedAds = 0;
    try {
      const ads = await fetchAdMeta();
      const adMetaPayload = ads.map((a) => ({
        ad_id: a.ad_id, adset_id: a.adset_id, campaign_id: a.campaign_id,
        name: a.name, effective_status: a.effective_status, updated_at: nowIso,
      }));
      if (adMetaPayload.length > 0) {
        const { error } = await admin.from("meta_ads").upsert(adMetaPayload, { onConflict: "ad_id" });
        if (error) console.error("[meta sync] erro ao gravar ads:", error.message);
        else syncedAds = adMetaPayload.length;
      }
    } catch (e) {
      console.error("[meta sync] ads falhou (migração 069?):", e instanceof Error ? e.message : e);
    }

    const totalSpend = rows.reduce((s, r) => s + r.spend, 0);
    return NextResponse.json({
      ok: true, days, synced: payload.length, syncedCreatives: creativePayload.length, syncedCampaigns, syncedStatuses, syncedAdsets, syncedAds, totalSpend,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Erro ao sincronizar com a Meta.";
    console.error("[meta sync] erro:", message);
    return NextResponse.json({ ok: false, error: message }, { status: 502 });
  }
}
