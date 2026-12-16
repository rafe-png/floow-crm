import { NextResponse } from "next/server";
import { getAdminSupabaseGuard } from "../guard";

// Config WhatsApp/Z-API por usuário. Só admin. Os segredos NUNCA vão pro client:
// o GET devolve só o número + flag "tem credenciais"; os tokens ficam no servidor.

export async function GET() {
  const guard = await getAdminSupabaseGuard();
  if (!guard.ok) return guard.response;
  const { data, error } = await guard.admin
    .from("team_zapi")
    .select("team_member_id, whatsapp_number, instance_id, token, client_token");
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  const rows = (data ?? []).map((r) => ({
    member_id: r.team_member_id as string,
    whatsapp_number: (r.whatsapp_number as string) ?? "",
    has_creds: !!(r.instance_id && r.token),
  }));
  return NextResponse.json({ rows });
}

export async function POST(request: Request) {
  const guard = await getAdminSupabaseGuard();
  if (!guard.ok) return guard.response;
  const admin = guard.admin;

  let body: { member_id?: string; whatsapp_number?: string; instance_id?: string; token?: string; client_token?: string };
  try { body = await request.json(); } catch { return NextResponse.json({ error: "JSON inválido." }, { status: 400 }); }

  const memberId = body.member_id;
  if (!memberId) return NextResponse.json({ error: "member_id obrigatório." }, { status: 400 });

  const digits = (body.whatsapp_number ?? "").replace(/\D/g, "");

  // Mantém os tokens existentes quando o admin não digita de novo (edita só o número).
  const { data: existing } = await admin
    .from("team_zapi").select("instance_id, token, client_token").eq("team_member_id", memberId).maybeSingle();

  const nz = (v: string | undefined, keep: string | null | undefined) => {
    const t = (v ?? "").trim();
    return t !== "" ? t : (keep ?? null);
  };

  const patch = {
    team_member_id: memberId,
    whatsapp_number: digits || null,
    instance_id: nz(body.instance_id, existing?.instance_id),
    token: nz(body.token, existing?.token),
    client_token: nz(body.client_token, existing?.client_token),
    updated_at: new Date().toISOString(),
  };

  const { error } = await admin.from("team_zapi").upsert(patch, { onConflict: "team_member_id" });
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ ok: true });
}
