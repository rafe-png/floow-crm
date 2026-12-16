/**
 * POST /api/calls/originate  { leadId, phone? }
 * Origina uma ligação telefônica (PSTN) via API4COM pro lead, usando o token+ramal
 * do usuário logado. É click-to-call com ponte: a API4COM toca o webphone do
 * vendedor primeiro (precisa estar ONLINE) e só então disca pro lead.
 *
 * O status/gravação chega depois pelo webhook /api/webhooks/api4com (via metadata).
 *
 * Autentica por cookie (CRM) OU Bearer token (extensão). Exige API4COM configurado.
 */
import { NextResponse, type NextRequest } from "next/server";
import { randomUUID } from "node:crypto";
import { getAdminSupabase, getServerSupabase } from "@/lib/supabase/server";
import { originateCall, toE164 } from "@/lib/api4com/client";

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

  let leadId: string | undefined;
  let phone: string | undefined;
  try { ({ leadId, phone } = (await req.json()) as { leadId?: string; phone?: string }); }
  catch { return reply({ ok: false, error: "body inválido" }, 400); }
  if (!leadId) return reply({ ok: false, error: "leadId faltando" }, 400);

  // Quem é o vendedor (pra pegar o token/ramal da API4COM dele).
  const { data: member } = await admin
    .from("team_members").select("id, name").eq("email", email).eq("active", true).maybeSingle();
  if (!member) return reply({ ok: false, error: "usuário não encontrado no time" }, 403);

  const { data: cfg } = await admin
    .from("team_api4com").select("access_token, extension").eq("team_member_id", member.id).maybeSingle();
  const token = (cfg?.access_token as string) || "";
  const extension = (cfg?.extension as string) || "";
  if (!token || !extension) {
    return reply({ ok: false, error: `Sem API4COM configurado pra "${member.name}". Peça ao admin em Configurações → Usuários.` }, 400);
  }

  // Telefone autoritativo do banco (fallback no que veio do client).
  const { data: lead } = await admin
    .from("leads").select("id, telefone").eq("id", leadId).maybeSingle();
  const called = toE164((lead?.telefone as string) || phone || "");
  if (!called) return reply({ ok: false, error: "telefone do lead inválido" }, 400);

  // ID de correlação NOSSO (não o id da API4COM). Vai no metadata — que volta VERBATIM
  // em TODO webhook dessa ligação (channel-answer E channel-hangup) — e é o MESMO id que
  // devolvemos pro cliente abaixo. Assim o webhook e o popup manual (que usa o id devolvido)
  // casam no MESMO lead_event → acaba a duplicata (o id do originate ≠ id do webhook).
  const correlationId = randomUUID();

  const r = await originateCall({
    token,
    extension,
    called,
    // metadata volta VERBATIM em todo webhook dessa ligação → amarra lead + vendedor + call.
    metadata: { gateway: "floow-crm", leadId, memberId: member.id as string, memberName: (member.name as string) ?? "", correlationId },
  });
  if (!r.ok) {
    // Deixa um rastro no histórico quando a ligação NEM saiu (ex. webphone offline
    // → HTTP 424), pra não "sumir". Só nos erros definitivos — no timeout (maybePlaced)
    // a chamada pode ter saído e o webhook vai registrar, então não duplicamos.
    if (!r.maybePlaced) {
      await admin.from("lead_events").insert({
        lead_id: leadId,
        tipo: "ligacao",
        actor_email: email,
        actor_name: (member.name as string) ?? null,
        payload: { via: "api4com", outcome: "falhou", by: (member.name as string) ?? null, error: r.error, direction: "outbound" },
      });
    }
    return reply({ ok: false, error: r.error, maybePlaced: r.maybePlaced ?? false }, r.status === 0 ? 504 : r.status);
  }
  // Devolve o NOSSO correlationId como `id` — é o que o cliente guarda e manda depois
  // pro /api/calls/outcome. O id da API4COM (r.id) vai junto só pra referência/log.
  return reply({ ok: true, id: correlationId, providerCallId: r.id });
}
