// Cliente server-side da Meta Marketing API (Graph API). Puxa o gasto diário de
// anúncios da conta configurada. Usado só em rotas server (nunca no client — o
// token é secreto). Credenciais via env:
//   META_ACCESS_TOKEN     — token de acesso (System User, longo/permanente) com ads_read
//   META_AD_ACCOUNT_ID    — id da conta de anúncios (só os números, com ou sem "act_")
//   META_API_VERSION      — opcional, default "v21.0"

const GRAPH = "https://graph.facebook.com";

export type DailyInsight = {
  day: string; // "YYYY-MM-DD"
  spend: number;
  leads: number;
  impressions: number;
  clicks: number;
};

export type MetaConfig = { token: string; accountId: string; version: string };

/** Lê e valida as credenciais do ambiente. Lança erro amigável se faltar algo. */
export function getMetaConfig(): MetaConfig {
  const token = process.env.META_ACCESS_TOKEN?.trim();
  const rawAccount = process.env.META_AD_ACCOUNT_ID?.trim();
  if (!token) throw new Error("META_ACCESS_TOKEN não configurado no ambiente.");
  if (!rawAccount) throw new Error("META_AD_ACCOUNT_ID não configurado no ambiente.");
  const accountId = rawAccount.startsWith("act_") ? rawAccount : `act_${rawAccount}`;
  const version = process.env.META_API_VERSION?.trim() || "v21.0";
  return { token, accountId, version };
}

// Tipos de "action" da Meta que contam como lead pra nós. Anúncios de clique-para-
// WhatsApp geram "messaging_conversation_started"; formulários geram "lead".
const LEAD_ACTION_TYPES = new Set([
  "lead",
  "onsite_conversion.lead_grouped",
  "onsite_conversion.messaging_conversation_started_7d",
  "onsite_conversion.total_messaging_connection",
  "messaging_conversation_started_7d",
]);

type RawRow = {
  date_start: string;
  spend?: string;
  impressions?: string;
  clicks?: string;
  actions?: { action_type: string; value: string }[];
  ad_name?: string;
  campaign_id?: string;
  campaign_name?: string;
  adset_id?: string;
  adset_name?: string;
  ad_id?: string;
};

/**
 * Extrai o código do criativo do NOME do anúncio na Meta. Convenção usada na conta:
 *   "add_video_08" → 8 · "add_video_AD_30" → 30 · "contratação" → null
 * Regra: pega o ÚLTIMO número do nome (1 a 3 dígitos). Sem número → não é criativo
 * rastreado (ex.: anúncio de contratação) e é ignorado.
 */
export function creativeCodeFromAdName(adName: string | undefined): number | null {
  if (!adName) return null;
  const nums = adName.match(/\d{1,3}/g);
  if (!nums || nums.length === 0) return null;
  const n = parseInt(nums[nums.length - 1], 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}

type InsightsResponse = {
  data?: RawRow[];
  paging?: { next?: string };
  error?: { message?: string };
};

function parseLeads(actions: RawRow["actions"]): number {
  if (!actions) return 0;
  let total = 0;
  for (const a of actions) {
    if (LEAD_ACTION_TYPES.has(a.action_type)) total += Number(a.value) || 0;
  }
  return total;
}

/**
 * Quebra o intervalo [since, until] (datas "YYYY-MM-DD") em janelas de no máximo
 * `maxDays` dias. A Meta REJEITA consultas no nível anúncio (level=ad) com
 * time_increment=1 em janelas longas — devolve `code 1 / subcode 99`
 * ("An unknown error occurred") porque a agregação dia-a-dia × anúncio fica grande
 * demais. Janelas de ~60 dias passam de boa, então puxamos em pedaços e juntamos.
 * Datas tratadas em UTC (são só YYYY-MM-DD, sem fuso).
 */
function dateChunks(since: string, until: string, maxDays = 60): { since: string; until: string }[] {
  const DAY = 86_400_000;
  const start = new Date(`${since}T00:00:00Z`).getTime();
  const end = new Date(`${until}T00:00:00Z`).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end) {
    return [{ since, until }];
  }
  const fmt = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  const chunks: { since: string; until: string }[] = [];
  let cur = start;
  while (cur <= end) {
    const chunkEnd = Math.min(cur + (maxDays - 1) * DAY, end);
    chunks.push({ since: fmt(cur), until: fmt(chunkEnd) });
    cur = chunkEnd + DAY;
  }
  return chunks;
}

/**
 * Puxa insights diários (um registro por dia) da conta no intervalo [since, until]
 * (datas "YYYY-MM-DD", inclusivas). Segue paginação. Lança erro com a mensagem da
 * Meta se o token/conta estiverem errados.
 */
export async function fetchDailyInsights(since: string, until: string): Promise<DailyInsight[]> {
  const { token, accountId, version } = getMetaConfig();
  const params = new URLSearchParams({
    level: "account",
    time_increment: "1",
    fields: "spend,impressions,clicks,actions",
    time_range: JSON.stringify({ since, until }),
    limit: "500",
    access_token: token,
  });

  let url: string | null = `${GRAPH}/${version}/${accountId}/insights?${params.toString()}`;
  const out: DailyInsight[] = [];

  // Segue "paging.next" até acabar (cada página traz até `limit` dias).
  while (url) {
    const res: Response = await fetch(url, { cache: "no-store" });
    const json = (await res.json()) as InsightsResponse;
    if (!res.ok) {
      const msg = json?.error?.message || `Erro ${res.status} na Meta API`;
      throw new Error(msg);
    }
    for (const row of json.data ?? []) {
      out.push({
        day: row.date_start,
        spend: Number(row.spend) || 0,
        leads: parseLeads(row.actions),
        impressions: Number(row.impressions) || 0,
        clicks: Number(row.clicks) || 0,
      });
    }
    url = json.paging?.next ?? null;
  }

  return out;
}

export type DailyCreativeInsight = DailyInsight & { criativo_codigo: number };

/**
 * Igual ao fetchDailyInsights, mas no NÍVEL ANÚNCIO — e agrega por (dia, criativo),
 * lendo o código do nome do anúncio. Vários anúncios com o mesmo código (mesmo
 * criativo em campanhas/conjuntos diferentes) somam no mesmo criativo.
 * Anúncios sem número no nome são ignorados (não são criativos rastreados).
 */
export async function fetchDailyCreativeInsights(since: string, until: string): Promise<DailyCreativeInsight[]> {
  const { token, accountId, version } = getMetaConfig();
  // chave "dia|codigo" → acumulado
  const acc = new Map<string, DailyCreativeInsight>();

  // Puxa em janelas de ≤60 dias (a Meta derruba level=ad em janelas longas).
  for (const chunk of dateChunks(since, until)) {
    const params = new URLSearchParams({
      level: "ad",
      time_increment: "1",
      fields: "ad_name,spend,impressions,clicks,actions",
      time_range: JSON.stringify({ since: chunk.since, until: chunk.until }),
      limit: "500",
      access_token: token,
    });

    let url: string | null = `${GRAPH}/${version}/${accountId}/insights?${params.toString()}`;
    while (url) {
      const res: Response = await fetch(url, { cache: "no-store" });
      const json = (await res.json()) as InsightsResponse;
      if (!res.ok) {
        const msg = json?.error?.message || `Erro ${res.status} na Meta API`;
        throw new Error(msg);
      }
      for (const row of json.data ?? []) {
        const codigo = creativeCodeFromAdName(row.ad_name);
        if (codigo == null) continue; // anúncio sem código → fora do relatório de criativos
        const key = `${row.date_start}|${codigo}`;
        const cur = acc.get(key) ?? {
          day: row.date_start, criativo_codigo: codigo, spend: 0, leads: 0, impressions: 0, clicks: 0,
        };
        cur.spend += Number(row.spend) || 0;
        cur.leads += parseLeads(row.actions);
        cur.impressions += Number(row.impressions) || 0;
        cur.clicks += Number(row.clicks) || 0;
        acc.set(key, cur);
      }
      url = json.paging?.next ?? null;
    }
  }

  return Array.from(acc.values());
}

export type CampaignMeta = {
  campaign_id: string; name: string; effective_status: string;
  daily_budget: number | null; lifetime_budget: number | null;
};

type CampaignsResponse = {
  data?: { id: string; name?: string; effective_status?: string; daily_budget?: string; lifetime_budget?: string }[];
  paging?: { next?: string };
  error?: { message?: string };
};

// Meta devolve orçamento em CENTAVOS (string) na moeda da conta → converte p/ reais.
const centsToReais = (v: string | undefined): number | null => {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n / 100 : null;
};

/**
 * Status + nome + orçamento de cada campanha. Vem do endpoint /campaigns (os insights
 * de gasto NÃO trazem isso). Usado pros filtros (ativas) e coluna Orçamento do painel.
 */
export async function fetchCampaignMeta(): Promise<CampaignMeta[]> {
  const { token, accountId, version } = getMetaConfig();
  const params = new URLSearchParams({
    fields: "id,name,effective_status,daily_budget,lifetime_budget",
    limit: "500",
    access_token: token,
  });
  let url: string | null = `${GRAPH}/${version}/${accountId}/campaigns?${params.toString()}`;
  const out: CampaignMeta[] = [];
  while (url) {
    const res: Response = await fetch(url, { cache: "no-store" });
    const json = (await res.json()) as CampaignsResponse;
    if (!res.ok) throw new Error(json?.error?.message || `Erro ${res.status} na Meta API`);
    for (const c of json.data ?? []) {
      out.push({
        campaign_id: c.id, name: c.name || "", effective_status: c.effective_status || "UNKNOWN",
        daily_budget: centsToReais(c.daily_budget), lifetime_budget: centsToReais(c.lifetime_budget),
      });
    }
    url = json.paging?.next ?? null;
  }
  return out;
}

export type AdsetMeta = {
  adset_id: string; campaign_id: string; name: string; effective_status: string;
  daily_budget: number | null; lifetime_budget: number | null;
};

type AdsetsResponse = {
  data?: { id: string; campaign_id?: string; name?: string; effective_status?: string; daily_budget?: string; lifetime_budget?: string }[];
  paging?: { next?: string };
  error?: { message?: string };
};

/**
 * Status + orçamento de cada CONJUNTO (adset). Em contas ABO o orçamento mora aqui,
 * não na campanha. Endpoint /adsets. Usado na coluna Orçamento (nível conjunto).
 */
export async function fetchAdsetMeta(): Promise<AdsetMeta[]> {
  const { token, accountId, version } = getMetaConfig();
  const params = new URLSearchParams({
    fields: "id,campaign_id,name,effective_status,daily_budget,lifetime_budget",
    limit: "500",
    access_token: token,
  });
  let url: string | null = `${GRAPH}/${version}/${accountId}/adsets?${params.toString()}`;
  const out: AdsetMeta[] = [];
  while (url) {
    const res: Response = await fetch(url, { cache: "no-store" });
    const json = (await res.json()) as AdsetsResponse;
    if (!res.ok) throw new Error(json?.error?.message || `Erro ${res.status} na Meta API`);
    for (const a of json.data ?? []) {
      out.push({
        adset_id: a.id, campaign_id: a.campaign_id || "", name: a.name || "",
        effective_status: a.effective_status || "UNKNOWN",
        daily_budget: centsToReais(a.daily_budget), lifetime_budget: centsToReais(a.lifetime_budget),
      });
    }
    url = json.paging?.next ?? null;
  }
  return out;
}

export type AdMeta = { ad_id: string; adset_id: string; campaign_id: string; name: string; effective_status: string };

type AdsResponse = {
  data?: { id: string; adset_id?: string; campaign_id?: string; name?: string; effective_status?: string }[];
  paging?: { next?: string };
  error?: { message?: string };
};

/** Status de cada ANÚNCIO (pro filtro "só ativas" cascatear até o nível anúncio). */
export async function fetchAdMeta(): Promise<AdMeta[]> {
  const { token, accountId, version } = getMetaConfig();
  const params = new URLSearchParams({
    fields: "id,adset_id,campaign_id,name,effective_status",
    limit: "500",
    access_token: token,
  });
  let url: string | null = `${GRAPH}/${version}/${accountId}/ads?${params.toString()}`;
  const out: AdMeta[] = [];
  while (url) {
    const res: Response = await fetch(url, { cache: "no-store" });
    const json = (await res.json()) as AdsResponse;
    if (!res.ok) throw new Error(json?.error?.message || `Erro ${res.status} na Meta API`);
    for (const a of json.data ?? []) {
      out.push({
        ad_id: a.id, adset_id: a.adset_id || "", campaign_id: a.campaign_id || "",
        name: a.name || "", effective_status: a.effective_status || "UNKNOWN",
      });
    }
    url = json.paging?.next ?? null;
  }
  return out;
}

export type DailyCampaignInsight = {
  day: string;
  campaign_id: string;
  campaign_name: string;
  adset_id: string;
  adset_name: string;
  ad_id: string;
  ad_name: string;
  spend: number;
  leads: number;
  impressions: number;
  clicks: number;
};

/**
 * Insights no NÍVEL ANÚNCIO trazendo também nome+id de campanha e conjunto. Uma
 * linha por (dia, anúncio). Base do painel Campanhas (campanha → conjunto → anúncio)
 * cruzado com o funil do CRM. A Meta já devolve os campos do pai (campaign/adset)
 * em cada linha de anúncio, então 1 chamada traz a hierarquia inteira.
 */
export async function fetchDailyCampaignInsights(since: string, until: string): Promise<DailyCampaignInsight[]> {
  const { token, accountId, version } = getMetaConfig();
  // chave "dia|ad_id" → acumulado (defensivo; a Meta já devolve 1 linha/dia/anúncio)
  const acc = new Map<string, DailyCampaignInsight>();

  // Puxa em janelas de ≤60 dias (a Meta derruba level=ad em janelas longas).
  for (const chunk of dateChunks(since, until)) {
    const params = new URLSearchParams({
      level: "ad",
      time_increment: "1",
      fields: "campaign_id,campaign_name,adset_id,adset_name,ad_id,ad_name,spend,impressions,clicks,actions",
      time_range: JSON.stringify({ since: chunk.since, until: chunk.until }),
      limit: "500",
      access_token: token,
    });

    let url: string | null = `${GRAPH}/${version}/${accountId}/insights?${params.toString()}`;
    while (url) {
      const res: Response = await fetch(url, { cache: "no-store" });
      const json = (await res.json()) as InsightsResponse;
      if (!res.ok) {
        const msg = json?.error?.message || `Erro ${res.status} na Meta API`;
        throw new Error(msg);
      }
      for (const row of json.data ?? []) {
        const adId = row.ad_id || "";
        if (!adId) continue;
        const key = `${row.date_start}|${adId}`;
        const cur = acc.get(key) ?? {
          day: row.date_start,
          campaign_id: row.campaign_id || "",
          campaign_name: row.campaign_name || "",
          adset_id: row.adset_id || "",
          adset_name: row.adset_name || "",
          ad_id: adId,
          ad_name: row.ad_name || "",
          spend: 0, leads: 0, impressions: 0, clicks: 0,
        };
        cur.spend += Number(row.spend) || 0;
        cur.leads += parseLeads(row.actions);
        cur.impressions += Number(row.impressions) || 0;
        cur.clicks += Number(row.clicks) || 0;
        acc.set(key, cur);
      }
      url = json.paging?.next ?? null;
    }
  }

  return Array.from(acc.values());
}
