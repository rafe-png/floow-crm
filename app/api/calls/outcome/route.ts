/**
 * POST /api/calls/outcome  { callId, leadId, outcome }
 * Registra o resultado MANUAL de uma ligação por telefone (API4COM), escolhido pelo
 * vendedor no popup do fim da ligação. Vira a FONTE DA VERDADE: marca `manual:true`
 * no evento, e o webhook /api/webhooks/api4com passa a NÃO sobrescrever esse outcome
 * (só anexa gravação/duração). Casa no mesmo lead_event pela call_id (cria se ainda
 * não existe, ou atualiza o que o webhook já criou).
 *
 * Autentica por cookie (CRM) OU Bearer (extensão). CORS liberado (chamada de
 * web.whatsapp.com). /api/calls já é público no middleware.
 */
import { NextResponse, type NextRequest } from "next/server";
import { getAdminSupabase, getServerSupabase } from "@/lib/supabase/server";

export const runtime = "nodejs";

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type",
  "Access-Control-Max-Age": "86400",
};
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: CORS });

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}

// Resultados válidos vindos do popup de telefone.
const ALLOWED = new Set(["atendeu", "nao_atendeu", "caixa_postal", "ocupado"]);
const ANSWERED = new Set(["atendeu", "caixa_postal"]); // linha conectou

export async function POST(req: NextRequest) {
  const admin = getAdminSupabase();

  // Identifica o usuário: Bearer (extensão) ou sessão por cookie (CRM).
  const bearer = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  let email: string | null = null;
  if (bearer) {
    const { data } = await admin.auth.getUser(bearer);
    email = data.user?.email ?? null;
  } else {
    const server = await getServerSupabase();
    const { data } = await server.auth.getUser();
    email = data.user?.email ?? null;
  }
  if (!email) return reply({ ok: false, error: "não autenticado" }, 401);

  let callId: string | undefined, leadId: string | undefined, outcome: string | undefined;
  try { ({ callId, leadId, outcome } = (await req.json()) as { callId?: string; leadId?: string; outcome?: string }); }
  catch { return reply({ ok: false, error: "body inválido" }, 400); }
  if (!leadId || !outcome || !ALLOWED.has(outcome)) return reply({ ok: false, error: "parâmetros inválidos" }, 400);

  const { data: member } = await admin
    .from("team_members").select("id, name").eq("email", email).eq("active", true).maybeSingle();
  const memberName = (member?.name as string) ?? null;

  // Evento existente dessa ligação (o webhook pode já ter criado). limit(1) evita
  // estourar se houver corrida entre webhook e popup.
  let existing: { id: string; payload: Record<string, unknown> } | undefined;
  if (callId) {
    const { data: rows } = await admin
      .from("lead_events").select("id, payload")
      .eq("tipo", "ligacao").eq("payload->>call_id", callId)
      .order("created_at", { ascending: true }).limit(1);
    existing = rows?.[0] as { id: string; payload: Record<string, unknown> } | undefined;
  }
  const prev = (existing?.payload ?? {}) as Record<string, unknown>;

  const payload: Record<string, unknown> = {
    ...prev,
    via: "api4com",
    outcome,
    manual: true,                 // trava: o webhook não sobrescreve mais o outcome
    answered: ANSWERED.has(outcome),
    by: memberName ?? prev.by ?? null,
    direction: prev.direction ?? "outbound",
  };
  if (callId) payload.call_id = callId;

  if (existing) {
    const { error } = await admin.from("lead_events").update({ payload }).eq("id", existing.id);
    if (error) return reply({ ok: false, error: error.message }, 500);
  } else {
    const { error } = await admin.from("lead_events").insert({
      lead_id: leadId, tipo: "ligacao", actor_email: email, actor_name: memberName, payload,
    });
    if (error) return reply({ ok: false, error: error.message }, 500);
  }

  // Reaquecimento: só atendimento de verdade conta como contato.
  if (outcome === "atendeu") {
    await admin.from("leads").update({ last_inbound_at: new Date().toISOString() }).eq("id", leadId);
  }

  return reply({ ok: true });
}
