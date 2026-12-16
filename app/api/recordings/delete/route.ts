/**
 * POST /api/recordings/delete  { eventId }
 * Exclui a GRAVAÇÃO de uma ligação (só ADMIN). Apaga o arquivo do bucket privado
 * `call-recordings` E remove a referência `recording` do payload do lead_event —
 * então some do card do lead, do Backlog e da extensão ao mesmo tempo (fonte única).
 * O registro da ligação (resultado) PERMANECE; só o áudio é removido.
 *
 * Autentica por cookie (CRM) OU por Bearer token (extensão). Exige admin.
 */
import { NextResponse, type NextRequest } from "next/server";
import { getAdminSupabase, getServerSupabase } from "@/lib/supabase/server";
import { isAdminEmail } from "@/lib/types";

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
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  let email: string | null = null;
  if (token) {
    const { data } = await admin.auth.getUser(token);
    email = data.user?.email ?? null;
  } else {
    const server = await getServerSupabase();
    const { data } = await server.auth.getUser();
    email = data.user?.email ?? null;
  }
  if (!email) return reply({ ok: false, error: "não autenticado" }, 401);
  if (!isAdminEmail(email)) return reply({ ok: false, error: "sem permissão" }, 403);

  let eventId: string | undefined;
  try { ({ eventId } = (await req.json()) as { eventId?: string }); }
  catch { return reply({ ok: false, error: "body inválido" }, 400); }
  if (!eventId) return reply({ ok: false, error: "eventId faltando" }, 400);

  const { data: ev, error: evErr } = await admin.from("lead_events").select("id, payload").eq("id", eventId).single();
  if (evErr || !ev) return reply({ ok: false, error: "evento não encontrado" }, 404);

  const payload = (ev.payload ?? {}) as Record<string, unknown>;
  const rec = payload.recording as { path?: string } | undefined;

  // Apaga o arquivo do Storage (se houver caminho).
  if (rec?.path) {
    const { error: rmErr } = await admin.storage.from("call-recordings").remove([rec.path]);
    if (rmErr) return reply({ ok: false, error: "falha ao apagar o áudio: " + rmErr.message }, 500);
  }

  // Remove a referência da gravação, mantendo o resto do registro da ligação.
  const { recording: _drop, ...rest } = payload;
  void _drop;
  const { error: upErr } = await admin.from("lead_events").update({ payload: rest }).eq("id", eventId);
  if (upErr) return reply({ ok: false, error: upErr.message }, 500);

  return reply({ ok: true });
}
