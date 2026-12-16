import { NextResponse } from "next/server";
import { getAdminSupabaseGuard } from "../guard";
import { registerWebhook } from "@/lib/api4com/client";

// Config API4COM (ligação por telefone) por usuário. Só admin. O token é SEGREDO e
// NUNCA vai pro client: o GET devolve só o ramal + flag "tem token"; o token fica no
// servidor. Ao salvar, registra (best-effort) o webhook de status desse usuário.

export async function GET() {
  const guard = await getAdminSupabaseGuard();
  if (!guard.ok) return guard.response;
  const { data, error } = await guard.admin
    .from("team_api4com")
    .select("team_member_id, extension, access_token, webhook_registered");
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  const rows = (data ?? []).map((r) => ({
    member_id: r.team_member_id as string,
    extension: (r.extension as string) ?? "",
    has_token: !!r.access_token,
    webhook_registered: !!r.webhook_registered,
  }));
  return NextResponse.json({ rows });
}

export async function POST(request: Request) {
  const guard = await getAdminSupabaseGuard();
  if (!guard.ok) return guard.response;
  const admin = guard.admin;

  let body: { member_id?: string; extension?: string; access_token?: string };
  try { body = await request.json(); } catch { return NextResponse.json({ error: "JSON inválido." }, { status: 400 }); }

  const memberId = body.member_id;
  if (!memberId) return NextResponse.json({ error: "member_id obrigatório." }, { status: 400 });

  // Mantém o token existente quando o admin não digita de novo (edita só o ramal).
  const { data: existing } = await admin
    .from("team_api4com").select("access_token, extension").eq("team_member_id", memberId).maybeSingle();

  const nz = (v: string | undefined, keep: string | null | undefined) => {
    const t = (v ?? "").trim();
    return t !== "" ? t : (keep ?? null);
  };

  const token = nz(body.access_token, existing?.access_token);
  const extension = nz(body.extension, existing?.extension);

  // Registra (best-effort) o webhook de status. Não falha o save se der erro —
  // o admin pode re-salvar depois. Precisa do env API4COM_WEBHOOK_SECRET.
  let webhookMsg = "token salvo (sem registrar webhook)";
  let webhookOk = false;
  if (token) {
    const secret = process.env.API4COM_WEBHOOK_SECRET;
    if (secret) {
      const origin = new URL(request.url).origin;
      const webhookUrl = `${origin}/api/webhooks/api4com?token=${encodeURIComponent(secret)}`;
      const r = await registerWebhook({ token, webhookUrl });
      webhookOk = r.ok;
      webhookMsg = r.ok ? "webhook registrado ✓" : `webhook falhou: ${r.error}`;
    } else {
      webhookMsg = "defina API4COM_WEBHOOK_SECRET pra registrar o webhook de status";
    }
  }

  const { error } = await admin.from("team_api4com").upsert({
    team_member_id: memberId,
    access_token: token,
    extension,
    webhook_registered: webhookOk,
    updated_at: new Date().toISOString(),
  }, { onConflict: "team_member_id" });
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ ok: true, webhook: webhookMsg });
}
