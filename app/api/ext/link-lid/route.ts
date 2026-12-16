/**
 * POST /api/ext/link-lid   { leadId, waLid }
 * Usada pela EXTENSÃO: grava o @lid do WhatsApp (conversa de contato SALVO) no lead,
 * pra o match automático reconhecer a conversa salva. Via service_role porque leads
 * em etapa do Closer (ex.: negócio ganho) não podem ser atualizados por SDR pela RLS.
 *
 * Auth: Authorization: Bearer <access_token do Supabase> (qualquer membro do time).
 */
import { NextResponse, type NextRequest } from "next/server";
import { getAdminSupabase } from "@/lib/supabase/server";

export const runtime = "nodejs";

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type",
  "Access-Control-Max-Age": "86400",
};
function reply(body: unknown, status = 200) { return NextResponse.json(body, { status, headers: CORS }); }
export function OPTIONS() { return new NextResponse(null, { status: 204, headers: CORS }); }

export async function POST(req: NextRequest) {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!token) return reply({ ok: false, error: "sem token" }, 401);

  const admin = getAdminSupabase();
  const { data: { user }, error: authErr } = await admin.auth.getUser(token);
  if (authErr || !user) return reply({ ok: false, error: "não autenticado" }, 401);

  // Confere que é membro ativo do time (qualquer um pode vincular — é só um id de match).
  const { data: member } = await admin.from("team_members").select("id").eq("email", user.email).eq("active", true).maybeSingle();
  if (!member) return reply({ ok: false, error: "usuário fora do time" }, 403);

  let leadId: string | undefined, waLid: string | undefined, contactName: string | undefined;
  try { ({ leadId, waLid, contactName } = (await req.json()) as { leadId?: string; waLid?: string; contactName?: string }); }
  catch { return reply({ ok: false, error: "body inválido" }, 400); }
  const lid = (waLid || "").replace(/\D/g, "");
  const name = (contactName || "").trim();
  if (!leadId || (!lid && !name)) return reply({ ok: false, error: "leadId e (waLid ou contactName) são obrigatórios" }, 400);

  const patch: Record<string, unknown> = {};
  if (lid) patch.wa_lid = lid;
  if (name) patch.wa_contact_name = name;
  const { error } = await admin.from("leads").update(patch).eq("id", leadId);
  if (error) return reply({ ok: false, error: error.message }, 500);
  return reply({ ok: true });
}
