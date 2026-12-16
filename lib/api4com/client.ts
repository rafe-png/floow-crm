/**
 * Cliente da API4COM — usado APENAS server-side (API routes).
 * API de telefonia em nuvem (click-to-call): origina ligação telefônica (PSTN),
 * registra webhook de status e lê as credenciais SIP do webphone do usuário.
 *
 * Doc oficial: https://developers.api4com.com/
 * Base: https://api.api4com.com/api/v1
 * Auth: header `Authorization: <token>` — SEM o prefixo "Bearer". O token é por
 *       usuário (o "nunca expira" do portal) e NUNCA vai pro client.
 *
 * ⚠️ As chamadas abaixo seguem a doc, mas ainda não foram validadas contra uma
 *    conta real. Ao plugar o 1º token, confirmar formato de resposta/erros.
 */

const BASE = "https://api.api4com.com/api/v1";

function authHeaders(token: string): Record<string, string> {
  // Authorization recebe o token CRU (sem "Bearer"). Case-sensitive.
  return { Authorization: token, "Content-Type": "application/json" };
}

/**
 * Normaliza telefone BR pra E.164 (+55DDDNUMERO). O CRM guarda `telefone` como
 * dígitos (default DDI 55). Aceita também já no formato internacional.
 */
export function toE164(phone: string): string | null {
  let d = (phone || "").replace(/\D/g, "");
  if (!d) return null;
  // 10 (fixo: DDD+8) ou 11 (celular: DDD+9) dígitos → falta o DDI 55.
  if (d.length === 10 || d.length === 11) d = "55" + d;
  // Precisa ter pelo menos DDI(2)+DDD(2)+8 = 12 dígitos.
  if (d.length < 12) return null;
  return "+" + d;
}

/** Mapeia os códigos de erro documentados do POST /calls pra mensagem em pt-BR. */
function mapCallError(status: number, body: Record<string, unknown>): string {
  const apiMsg = typeof body?.message === "string" ? body.message : "";
  switch (status) {
    case 401: return "Token da API4COM inválido ou expirado.";
    case 402:
    case 403: return "Conta/plano da API4COM não permite ligar (verifique saldo/plano).";
    case 404: return "Ramal não encontrado (EXTENSION_NOT_FOUND).";
    case 422: return "Número de destino ou ramal em formato inválido.";
    case 424: return "Webphone do vendedor desconectado/offline — abra o webphone e fique online.";
    case 429: return "Muitas ligações em pouco tempo (limite 15/min). Tente em instantes.";
    case 503: return "API4COM indisponível no momento. Tente de novo em instantes.";
    default: return apiMsg || `API4COM respondeu ${status}.`;
  }
}

export type OriginateResult =
  | { ok: true; id: string }
  | { ok: false; status: number; error: string; maybePlaced?: boolean };

/**
 * Origina uma ligação (click-to-call com ponte): a API4COM toca PRIMEIRO o ramal
 * do vendedor (webphone), que atende automático, e SÓ ENTÃO disca pro `called`.
 * A resposta 200 só chega depois que a chamada é estabelecida (pode levar o tempo
 * de toque) → timeout alto (90s) e SEM retry automático (evita discagem dupla).
 */
export async function originateCall(opts: {
  token: string;
  extension: string;
  called: string;             // E.164, ex. +5581987654321
  metadata?: Record<string, string>;
}): Promise<OriginateResult> {
  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), 90_000);
  try {
    const res = await fetch(`${BASE}/calls/`, {
      method: "POST",
      headers: authHeaders(opts.token),
      body: JSON.stringify({
        extension: opts.extension,
        caller: opts.extension,          // normalmente o mesmo valor do ramal
        called: opts.called,
        metadata: opts.metadata ?? {},
      }),
      signal: controller.signal,
    });
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) return { ok: false, status: res.status, error: mapCallError(res.status, body) };
    const id = typeof body.id === "string" ? body.id : String(body.id ?? "");
    return { ok: true, id };
  } catch {
    // AbortError (timeout) ou rede: a chamada PODE ter sido originada → não reenviar.
    return { ok: false, status: 0, error: "Tempo esgotado ao originar a ligação. Confira na agenda/telefone antes de tentar de novo.", maybePlaced: true };
  } finally {
    clearTimeout(t);
  }
}

/** Desliga uma chamada em andamento. */
export async function hangupCall(token: string, callId: string): Promise<boolean> {
  try {
    const res = await fetch(`${BASE}/calls/${encodeURIComponent(callId)}/hangup`, {
      method: "POST",
      headers: authHeaders(token),
    });
    return res.ok;
  } catch {
    return false;
  }
}

type IntegrationRow = { id?: string; gateway?: string; metadata?: Record<string, unknown> };

function asRows(json: unknown): IntegrationRow[] {
  if (Array.isArray(json)) return json as IntegrationRow[];
  const data = (json as { data?: unknown })?.data;
  return Array.isArray(data) ? (data as IntegrationRow[]) : [];
}

/**
 * Registra (ou atualiza) o webhook de status desse usuário. Só chegam os eventos
 * cujo metadata.gateway casa com o `webhookConstraint` — por isso toda ligação
 * originada manda metadata.gateway = <gateway>. Idempotente: busca a integração
 * existente pra reenviar o `id` (sem id num gateway já criado → 422).
 */
export async function registerWebhook(opts: {
  token: string;
  webhookUrl: string;          // HTTPS obrigatório
  gateway?: string;
}): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const gateway = opts.gateway ?? "floow-crm";
  let existingId: string | undefined;
  try {
    const g = await fetch(`${BASE}/integrations`, { headers: authHeaders(opts.token) });
    if (g.ok) existingId = asRows(await g.json().catch(() => [])).find((r) => r.gateway === gateway)?.id;
  } catch { /* segue sem id (tenta criar) */ }

  const payload: Record<string, unknown> = {
    ...(existingId ? { id: existingId } : {}),
    gateway,
    webhook: true,
    webhookConstraint: { metadata: { gateway } },
    metadata: {
      webhookUrl: opts.webhookUrl,
      webhookVersion: "v1.8",
      webhookTypes: ["channel-answer", "channel-hangup"],
    },
  };
  try {
    const res = await fetch(`${BASE}/integrations`, {
      method: "PATCH",
      headers: authHeaders(opts.token),
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      const msg = typeof body.message === "string" ? body.message : `API4COM respondeu ${res.status}`;
      return { ok: false, status: res.status, error: msg };
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, status: 0, error: e instanceof Error ? e.message : "Falha ao registrar webhook." };
  }
}

export type SipConfig = { domain: string; username: string; password: string };

/**
 * Lê as credenciais SIP do webphone do usuário (gateway interno "sippulse"):
 * domain + ramal + senha. O webphone embutido conecta em wss://<domain>:6443 com
 * username=ramal / password=senha. Devolvido SÓ pro próprio dono (rota valida).
 */
export async function getSipConfig(token: string): Promise<SipConfig | null> {
  try {
    const res = await fetch(`${BASE}/integrations?filter[where][gateway]=sippulse`, {
      headers: authHeaders(token),
    });
    if (!res.ok) return null;
    const row = asRows(await res.json().catch(() => []))[0];
    const md = row?.metadata ?? {};
    const domain = typeof md.domain === "string" ? md.domain : "";
    const username = typeof md.username === "string" ? md.username : "";
    const password = typeof md.password === "string" ? md.password : "";
    if (!domain || !username) return null;
    return { domain, username, password };
  } catch {
    return null;
  }
}
