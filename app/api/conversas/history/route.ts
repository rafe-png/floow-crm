/**
 * POST /api/conversas/history   { leadId }
 * Puxa o histórico de conversa de um lead via Z-API chat-messages, de TODAS as
 * instâncias (pra pegar o caso "2 números falaram com o mesmo lead") e grava em
 * lead_messages (dedup pelo id do Z-API). O chat lê de lead_messages via realtime.
 *
 * Auth: sessão do CRM (qualquer usuário logado).
 */
import { NextResponse } from "next/server";
import { getServerSupabase, getAdminSupabase } from "@/lib/supabase/server";
import { fetchChatMessages, mapZapiMessage } from "@/lib/zapi";
import { insertLeadMessage } from "@/lib/conversas";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const supabase = await getServerSupabase();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });

  let leadId: string | undefined;
  try { ({ leadId } = (await req.json()) as { leadId?: string }); } catch { /* */ }
  if (!leadId) return NextResponse.json({ error: "leadId obrigatório." }, { status: 400 });

  const admin = getAdminSupabase();

  const { data: lead } = await admin.from("leads").select("id, telefone").eq("id", leadId).maybeSingle();
  const phone = (lead?.telefone as string | null)?.replace(/\D/g, "") || "";
  if (!lead || !phone) return NextResponse.json({ error: "Lead sem telefone." }, { status: 400 });

  // Todas as instâncias configuradas (instância → membro dono, pra etiquetar o autor).
  const { data: zrows } = await admin
    .from("team_zapi")
    .select("instance_id, token, client_token, team_members!inner(name)");
  type ZRow = { instance_id: string | null; token: string | null; client_token: string | null; team_members: { name: string } | { name: string }[] | null };
  const instances = ((zrows ?? []) as unknown as ZRow[])
    .filter((r) => r.instance_id && r.token)
    .map((r) => ({
      instanceId: r.instance_id as string,
      token: r.token as string,
      clientToken: r.client_token,
      member: (Array.isArray(r.team_members) ? r.team_members[0]?.name : r.team_members?.name) ?? null,
    }));

  let inserted = 0, scanned = 0;
  for (const inst of instances) {
    const { ok, messages } = await fetchChatMessages(inst, phone, 80);
    if (!ok || !messages.length) continue;
    for (const raw of messages) {
      scanned++;
      const m = mapZapiMessage(raw);
      const res = await insertLeadMessage(admin, lead.id, m, {
        instanceId: inst.instanceId,
        connectedPhone: null,
        authorName: inst.member, // de qual linha da empresa veio esse chat
      });
      if (res === "inserted") inserted++;
    }
  }

  return NextResponse.json({ ok: true, inserted, scanned, instances: instances.length });
}
