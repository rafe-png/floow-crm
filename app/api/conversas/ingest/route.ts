/**
 * POST /api/conversas/ingest
 * Recebe mensagens RASPADAS da conversa aberta no WhatsApp Web (pela extensão) e
 * grava no histórico (lead_messages). É o único jeito de trazer o histórico ANTIGO
 * — o Z-API não expõe mensagens passadas no multi-dispositivo.
 *
 * Auth: Authorization: Bearer <access_token do Supabase> (identifica quem importou).
 * Body: { phone?: string, leadId?: string, messages: ScrapedMsg[] }
 *   ScrapedMsg = { id?, direction:'in'|'out', ts:string(ISO), body:string, senderName?, type? }
 */
import { NextResponse, type NextRequest } from "next/server";
import { getAdminSupabase } from "@/lib/supabase/server";
import { findLeadIdByPhone } from "@/lib/conversas";

export const runtime = "nodejs";

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type",
  "Access-Control-Max-Age": "86400",
};
function reply(body: unknown, status = 200) { return NextResponse.json(body, { status, headers: CORS }); }
export function OPTIONS() { return new NextResponse(null, { status: 204, headers: CORS }); }

type ScrapedMsg = { id?: string; direction?: string; ts?: string; body?: string; senderName?: string; type?: string };

// Chave difusa pra não duplicar o que o webhook já capturou (ids têm formatos diferentes).
function fuzzyKey(direction: string, ts: string, body: string): string {
  const minute = ts.slice(0, 16); // YYYY-MM-DDTHH:MM
  return `${direction}|${minute}|${(body || "").slice(0, 60)}`;
}

export async function POST(req: NextRequest) {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!token) return reply({ ok: false, error: "sem token" }, 401);

  const admin = getAdminSupabase();
  const { data: { user }, error: authErr } = await admin.auth.getUser(token);
  if (authErr || !user) return reply({ ok: false, error: "não autenticado" }, 401);

  let phone: string | undefined, leadId: string | undefined, messages: ScrapedMsg[] | undefined;
  try { ({ phone, leadId, messages } = (await req.json()) as { phone?: string; leadId?: string; messages?: ScrapedMsg[] }); }
  catch { return reply({ ok: false, error: "body inválido" }, 400); }
  if (!Array.isArray(messages) || messages.length === 0) return reply({ ok: false, error: "sem mensagens" }, 400);

  // Lead alvo.
  let lid = leadId ?? null;
  if (!lid && phone) { const f = await findLeadIdByPhone(admin, phone); lid = f?.id ?? null; }
  if (!lid) return reply({ ok: false, error: "lead não encontrado pra esse telefone" }, 404);

  // Quem importou (vira o autor das mensagens enviadas = "out", já que o WhatsApp Web é o número dele).
  const { data: member } = await admin.from("team_members").select("name").eq("email", user.email).eq("active", true).maybeSingle();
  const myName = (member?.name as string) ?? null;

  // Já existentes (pra dedup por id E por chave difusa).
  const { data: existing } = await admin.from("lead_messages").select("zapi_message_id, direction, ts, body").eq("lead_id", lid);
  const ids = new Set<string>();
  const fuzzy = new Set<string>();
  for (const e of (existing ?? []) as { zapi_message_id: string | null; direction: string; ts: string; body: string | null }[]) {
    if (e.zapi_message_id) ids.add(e.zapi_message_id);
    fuzzy.add(fuzzyKey(e.direction, e.ts, e.body || ""));
  }

  const rows: Record<string, unknown>[] = [];
  const seenNow = new Set<string>();
  for (const m of messages) {
    const direction = m.direction === "out" ? "out" : "in";
    const ts = m.ts && !isNaN(Date.parse(m.ts)) ? new Date(m.ts).toISOString() : null;
    const body = (m.body || "").trim();
    if (!ts || !body) continue;
    const zid = m.id ? `wa_${m.id}` : null;
    const fk = fuzzyKey(direction, ts, body);
    if ((zid && ids.has(zid)) || fuzzy.has(fk) || seenNow.has(fk)) continue;
    seenNow.add(fk);
    rows.push({
      lead_id: lid,
      zapi_message_id: zid,
      direction,
      type: m.type || "text",
      body,
      author_name: direction === "out" ? myName : null,
      sender_name: direction === "in" ? (m.senderName ?? null) : null,
      ts,
    });
  }

  if (rows.length === 0) return reply({ ok: true, inserted: 0, note: "nada novo (já estava tudo registrado)" });

  const { error } = await admin.from("lead_messages").insert(rows);
  if (error) return reply({ ok: false, error: error.message }, 500);
  return reply({ ok: true, inserted: rows.length });
}
