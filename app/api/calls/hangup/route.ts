/**
 * POST /api/calls/hangup  { callId }
 * Manda a API4COM ENCERRAR a ligação pelo call_id (POST /calls/{id}/hangup), usando
 * o token do usuário logado. Isso é o jeito autoritativo de desligar: só mandar o
 * BYE do SIP local (session.terminate no webphone) nem sempre derruba a chamada na
 * ponte da API4COM — o lead podia continuar na linha. Aqui garantimos o fim.
 *
 * Autentica por cookie (CRM) OU Bearer (extensão). CORS liberado. /api/calls já é
 * público no middleware.
 */
import { NextResponse, type NextRequest } from "next/server";
import { getAdminSupabase, getServerSupabase } from "@/lib/supabase/server";
import { hangupCall } from "@/lib/api4com/client";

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

  let callId: string | undefined;
  try { ({ callId } = (await req.json()) as { callId?: string }); }
  catch { return reply({ ok: false, error: "body inválido" }, 400); }
  if (!callId) return reply({ ok: false, error: "callId faltando" }, 400);

  const { data: member } = await admin
    .from("team_members").select("id").eq("email", email).eq("active", true).maybeSingle();
  if (!member) return reply({ ok: false, error: "usuário não encontrado" }, 403);

  const { data: cfg } = await admin
    .from("team_api4com").select("access_token").eq("team_member_id", member.id).maybeSingle();
  const token = (cfg?.access_token as string) || "";
  if (!token) return reply({ ok: false, error: "sem API4COM configurado" }, 400);

  const ok = await hangupCall(token, callId);
  return reply({ ok });
}
