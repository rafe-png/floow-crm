/**
 * POST /api/conversas/send   { leadId, message }
 * Envia uma mensagem de TEXTO pro lead PELA instância Z-API do usuário logado
 * (cada um fala pelo próprio número) e registra no histórico (lead_messages).
 *
 * Auth: sessão do CRM (qualquer usuário logado que tenha instância configurada).
 */
import { NextResponse } from "next/server";
import { getServerSupabase, getAdminSupabase } from "@/lib/supabase/server";
import { sendTextZapi } from "@/lib/zapi";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const supabase = await getServerSupabase();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });

  let leadId: string | undefined;
  let message: string | undefined;
  try { ({ leadId, message } = (await req.json()) as { leadId?: string; message?: string }); } catch { /* */ }
  const text = (message || "").trim();
  if (!leadId || !text) return NextResponse.json({ error: "leadId e message obrigatórios." }, { status: 400 });

  const admin = getAdminSupabase();

  // Quem sou eu + minha instância Z-API.
  const { data: member } = await admin
    .from("team_members")
    .select("id, name")
    .eq("email", user.email)
    .eq("active", true)
    .maybeSingle();
  if (!member) return NextResponse.json({ error: "Seu usuário não está no time." }, { status: 403 });

  const { data: z } = await admin
    .from("team_zapi")
    .select("instance_id, token, client_token")
    .eq("team_member_id", member.id)
    .maybeSingle();
  if (!z?.instance_id || !z?.token) {
    return NextResponse.json({ error: `Sem instância do Z-API configurada pra "${member.name}". Configure em Configurações → Usuários.` }, { status: 400 });
  }
  const inst = { instanceId: z.instance_id as string, token: z.token as string, clientToken: (z.client_token as string) || null };

  // Telefone do lead.
  const { data: lead } = await admin.from("leads").select("id, telefone").eq("id", leadId).maybeSingle();
  const digits = (lead?.telefone as string | null)?.replace(/\D/g, "") || "";
  if (!lead || !digits) return NextResponse.json({ error: "Lead sem telefone." }, { status: 400 });

  // Envia pelo Z-API.
  const sent = await sendTextZapi(inst, digits, text);
  if (!sent.ok) {
    return NextResponse.json({ ok: false, error: sent.error || `Z-API respondeu ${sent.status}` }, { status: 502 });
  }

  // Registra no histórico (otimista). O webhook "Ao enviar" faz upsert sem duplicar
  // (mesmo zapi_message_id). Se o Z-API não devolveu id, entra sem id mesmo.
  await admin.from("lead_messages").insert({
    lead_id: lead.id,
    zapi_message_id: sent.messageId,
    instance_id: inst.instanceId,
    connected_phone: null,
    author_name: member.name,
    direction: "out",
    type: "text",
    body: text,
    ts: new Date().toISOString(),
  });

  return NextResponse.json({ ok: true, messageId: sent.messageId });
}
