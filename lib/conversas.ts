// Registro do histórico de conversa (lead_messages) — usado pelo webhook, pelo
// backfill (Z-API chat-messages) e pelo envio do chat do CRM. Tudo via service_role.

import type { SupabaseClient } from "@supabase/supabase-js";
import { mapZapiMessage, type ZapiMessage, type MappedMessage } from "./zapi";

type Admin = SupabaseClient;

// Normaliza telefone BR pra comparar formatos: só dígitos, sem 55, sem o 9 extra.
export function normPhoneBR(p: string): string {
  let d = (p || "").replace(/\D/g, "").replace(/^55/, "");
  if (d.length === 11 && d[2] === "9") d = d.slice(0, 2) + d.slice(3);
  return d;
}

// Formatos plausíveis que o `telefone` do lead pode ter sido salvo (pra busca direta).
function phoneCandidates(phoneRaw: string): string[] {
  const digits = (phoneRaw || "").replace(/\D/g, "");
  const noCc = digits.replace(/^55/, "");
  const set = new Set<string>([digits, noCc, "55" + noCc]);
  // variações do 9º dígito (DDD + 9XXXXXXXX ⇄ DDD + XXXXXXXX)
  if (noCc.length === 11 && noCc[2] === "9") {
    const no9 = noCc.slice(0, 2) + noCc.slice(3);
    set.add(no9); set.add("55" + no9);
  } else if (noCc.length === 10) {
    const with9 = noCc.slice(0, 2) + "9" + noCc.slice(2);
    set.add(with9); set.add("55" + with9);
  }
  return [...set].filter(Boolean);
}

// Acha o lead dono de um telefone (busca direta por candidatos; sem varrer tudo).
export async function findLeadIdByPhone(
  admin: Admin,
  phoneRaw: string,
): Promise<{ id: string; sdr_responsavel: string | null } | null> {
  const cands = phoneCandidates(phoneRaw);
  if (!cands.length) return null;
  const { data } = await admin
    .from("leads")
    .select("id, telefone, sdr_responsavel")
    .in("telefone", cands)
    .limit(5);
  const rows = (data ?? []) as { id: string; telefone: string | null; sdr_responsavel: string | null }[];
  if (!rows.length) {
    // Fallback: compara normalizado (caso o formato salvo não bata exato).
    const target = normPhoneBR(phoneRaw);
    const { data: d2 } = await admin
      .from("leads")
      .select("id, telefone, sdr_responsavel")
      .ilike("telefone", `%${target.slice(-8)}`)
      .limit(10);
    const rows2 = (d2 ?? []) as { id: string; telefone: string | null; sdr_responsavel: string | null }[];
    const hit = rows2.find((l) => l.telefone && normPhoneBR(l.telefone) === target);
    return hit ? { id: hit.id, sdr_responsavel: hit.sdr_responsavel } : null;
  }
  return { id: rows[0].id, sdr_responsavel: rows[0].sdr_responsavel };
}

// Qual membro (nome) é dono daquele número/instância da empresa — pra etiquetar o autor.
const memberNameCache = new Map<string, string | null>();
export async function memberNameForNumber(
  admin: Admin,
  instanceId: string | undefined | null,
  connectedPhone: string | undefined | null,
): Promise<string | null> {
  const cacheKey = (instanceId || "") + "|" + (connectedPhone || "");
  if (memberNameCache.has(cacheKey)) return memberNameCache.get(cacheKey) ?? null;
  let name: string | null = null;
  try {
    const { data } = await admin
      .from("team_zapi")
      .select("instance_id, whatsapp_number, team_members!inner(name)");
    type Row = { instance_id: string | null; whatsapp_number: string | null; team_members: { name: string } | { name: string }[] | null };
    const rows = (data ?? []) as unknown as Row[];
    const target = connectedPhone ? normPhoneBR(connectedPhone) : null;
    for (const row of rows) {
      const tm = Array.isArray(row.team_members) ? row.team_members[0] : row.team_members;
      const byInstance = instanceId && row.instance_id === instanceId;
      const byNumber = target && row.whatsapp_number && normPhoneBR(row.whatsapp_number) === target;
      if ((byInstance || byNumber) && tm?.name) { name = tm.name; break; }
    }
  } catch { /* tabela ausente → sem autor */ }
  memberNameCache.set(cacheKey, name);
  return name;
}

// Insere uma mensagem no histórico (com dedup pelo id do Z-API).
export async function insertLeadMessage(
  admin: Admin,
  leadId: string,
  m: MappedMessage,
  ctx: { instanceId?: string | null; connectedPhone?: string | null; authorName?: string | null },
): Promise<"inserted" | "duplicate" | "error"> {
  try {
    if (m.zapiMessageId) {
      const { data: exists } = await admin
        .from("lead_messages")
        .select("id")
        .eq("lead_id", leadId)
        .eq("zapi_message_id", m.zapiMessageId)
        .maybeSingle();
      if (exists) return "duplicate";
    }
    const { error } = await admin.from("lead_messages").insert({
      lead_id: leadId,
      zapi_message_id: m.zapiMessageId,
      instance_id: ctx.instanceId ?? null,
      connected_phone: ctx.connectedPhone ?? null,
      author_name: ctx.authorName ?? null,
      direction: m.fromMe ? "out" : "in",
      type: m.type,
      body: m.body,
      media_url: m.mediaUrl,
      media_mime: m.mediaMime,
      media_filename: m.mediaFilename,
      sender_name: m.senderName,
      ts: m.ts,
    });
    return error ? "error" : "inserted";
  } catch {
    return "error";
  }
}

// Registra uma mensagem vinda do WEBHOOK (defensivo — nunca lança). Se não vier o
// leadId (caso de mensagem enviada por nós), acha o lead pelo telefone do chat.
export async function logWebhookMessage(
  admin: Admin,
  body: ZapiMessage,
  leadId: string | null,
): Promise<void> {
  try {
    let lid = leadId;
    if (!lid) {
      const found = await findLeadIdByPhone(admin, body.phone || "");
      if (!found) return; // telefone não é lead → não registra (mantém limpo)
      lid = found.id;
    }
    const mapped = mapZapiMessage(body);
    const author = await memberNameForNumber(admin, body.instanceId, body.connectedPhone);
    await insertLeadMessage(admin, lid, mapped, {
      instanceId: body.instanceId,
      connectedPhone: body.connectedPhone,
      authorName: author,
    });
  } catch { /* nunca quebra o webhook */ }
}
