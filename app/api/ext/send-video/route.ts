/**
 * POST /api/ext/send-video
 * Usada pela EXTENSÃO: envia o VÍDEO de uma "mensagem pronta" (canned_messages)
 * pro número do lead, pela instância do Z-API do SDR logado. O texto (content)
 * vai como legenda, se houver.
 *
 * Auth: Authorization: Bearer <access_token do Supabase> (identifica o SDR).
 * Body: { messageId: string, phone: string (só dígitos, com 55) }
 *
 * Config da instância vem do banco (team_zapi por membro) com fallback no env
 * ZAPI_INSTANCES — exatamente como /api/ext/send-audio.
 */
import { NextResponse, type NextRequest } from "next/server";
import { getAdminSupabase } from "@/lib/supabase/server";

export const runtime = "nodejs";

// A extensão chama daqui de web.whatsapp.com (origem diferente) → precisa de CORS.
const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type",
  "Access-Control-Max-Age": "86400",
};

function reply(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: CORS });
}

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}

type Instance = { instanceId: string; token: string; clientToken?: string };

function instanceForSdr(name: string | null): Instance | null {
  const raw = process.env.ZAPI_INSTANCES;
  if (!raw || !name) return null;
  try {
    const map = JSON.parse(raw) as Record<string, Instance>;
    return map[name] ?? null;
  } catch {
    return null;
  }
}

async function instanceForSdrDB(
  admin: ReturnType<typeof getAdminSupabase>,
  memberId: string | undefined,
): Promise<Instance | null> {
  if (!memberId) return null;
  try {
    const { data } = await admin
      .from("team_zapi")
      .select("instance_id, token, client_token")
      .eq("team_member_id", memberId)
      .maybeSingle();
    if (data?.instance_id && data?.token) {
      return { instanceId: data.instance_id as string, token: data.token as string, clientToken: (data.client_token as string) || undefined };
    }
  } catch { /* tabela ausente → fallback env */ }
  return null;
}

export async function POST(req: NextRequest) {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!token) return reply({ ok: false, error: "sem token" }, 401);

  const admin = getAdminSupabase();
  const { data: { user }, error: authErr } = await admin.auth.getUser(token);
  if (authErr || !user) return reply({ ok: false, error: "não autenticado" }, 401);

  let messageId: string | undefined;
  let phone: string | undefined;
  try {
    ({ messageId, phone } = (await req.json()) as { messageId?: string; phone?: string });
  } catch {
    return reply({ ok: false, error: "body inválido" }, 400);
  }
  const digits = (phone || "").replace(/\D/g, "");
  if (!messageId || !digits) {
    return reply({ ok: false, error: "messageId e phone são obrigatórios" }, 400);
  }

  // Quem é o SDR (pra saber por qual número/instância enviar).
  const { data: member } = await admin
    .from("team_members")
    .select("id, name")
    .eq("email", user.email)
    .maybeSingle();
  const sdrName = (member?.name as string) ?? null;
  const inst = (await instanceForSdrDB(admin, member?.id as string | undefined)) ?? instanceForSdr(sdrName);
  if (!inst) {
    return reply(
      { ok: false, error: `Sem instância do Z-API configurada pra "${sdrName ?? "usuário"}".` },
      400,
    );
  }

  // Mensagem pronta + vídeo.
  const { data: msg } = await admin
    .from("canned_messages")
    .select("title, content, video_url, active, owner")
    .eq("id", messageId)
    .maybeSingle();
  if (!msg || msg.active === false || !msg.video_url) {
    return reply({ ok: false, error: "mensagem não encontrada ou sem vídeo" }, 404);
  }
  // Mensagem com dono só pode ser enviada por esse dono (null = todos).
  if (msg.owner && msg.owner !== sdrName) {
    return reply({ ok: false, error: "essa mensagem não é sua" }, 403);
  }

  // Envia pelo Z-API (send-video; legenda opcional = content).
  const url = `https://api.z-api.io/instances/${inst.instanceId}/token/${inst.token}/send-video`;
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (inst.clientToken) headers["Client-Token"] = inst.clientToken;
  const payload: Record<string, unknown> = { phone: digits, video: msg.video_url };
  if (msg.content && String(msg.content).trim()) payload.caption = String(msg.content).trim();
  try {
    const res = await fetch(url, { method: "POST", headers, body: JSON.stringify(payload) });
    const zapi = await res.json().catch(() => ({}));
    if (!res.ok) {
      const errMsg = (zapi as { error?: string; message?: string })?.error
        || (zapi as { message?: string })?.message
        || `Z-API respondeu ${res.status}`;
      console.error("[send-video] Z-API erro:", errMsg);
      return reply({ ok: false, error: errMsg }, 502);
    }
    return reply({ ok: true, sentFrom: sdrName });
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : "Falha ao enviar vídeo.";
    return reply({ ok: false, error: errMsg }, 502);
  }
}
