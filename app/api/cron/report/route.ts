import { NextResponse } from "next/server";
import { getAdminSupabase } from "@/lib/supabase/server";
import { sendTextZapi } from "@/lib/zapi";
import { buildComercialReport, type ReportMode } from "@/lib/reports/comercial";

export const runtime = "nodejs";
export const maxDuration = 120;

// Relatório comercial automático no grupo #Comercial | Floow Digital.
// Vercel Cron (horário em UTC; 21h BRT = 00h UTC do dia seguinte):
//   - Seg–Sex 21h00 BRT  →  "0 0 * * 2-6"   mode=hoje
//   - Sex 21h10 BRT      →  "10 0 * * 6"    mode=semana
// Envia pela instância Z-API do Rafe. Segurança: Bearer $CRON_SECRET (a Vercel Cron
// manda esse header) ou ?token=. Para testar manual: ?to=me (DM do Rafe) e ?dry=1 (só
// gera o texto, não envia).
const GROUP_ID = "120363424048729555-group"; // #Comercial | Floow Digital
const RAFE_PHONE = "5581987044224";

function authorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const auth = request.headers.get("authorization");
  if (auth === `Bearer ${secret}`) return true;
  return new URL(request.url).searchParams.get("token") === secret;
}

export async function GET(request: Request) {
  if (!authorized(request)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const url = new URL(request.url);
  const mode: ReportMode = url.searchParams.get("mode") === "semana" ? "semana" : "hoje";
  const to = url.searchParams.get("to") === "me" ? "me" : "group";
  const dry = url.searchParams.get("dry") === "1";

  const admin = getAdminSupabase();

  let report: Awaited<ReturnType<typeof buildComercialReport>>;
  try {
    report = await buildComercialReport(admin, { now: Date.now(), mode });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ ok: false, stage: "build", error: msg }, { status: 500 });
  }

  if (dry) {
    return NextResponse.json({ ok: true, dry: true, mode, to, meta: report.meta, text: report.text });
  }

  // Instância do Rafe (o relatório sai pelo número dele).
  const { data: members } = await admin.from("team_members").select("id,name").eq("name", "Rafe");
  const ids = (members || []).map((m) => m.id as string);
  let inst: { instanceId: string; token: string; clientToken: string | null } | null = null;
  if (ids.length) {
    const { data: zrows } = await admin
      .from("team_zapi")
      .select("instance_id,token,client_token,team_member_id")
      .in("team_member_id", ids);
    const z = (zrows || []).find((r) => r.instance_id && r.token);
    if (z) inst = { instanceId: z.instance_id as string, token: z.token as string, clientToken: (z.client_token as string) || null };
  }
  if (!inst) {
    return NextResponse.json({ ok: false, stage: "instance", error: "Sem instância Z-API do Rafe configurada." }, { status: 500 });
  }

  const target = to === "me" ? RAFE_PHONE : GROUP_ID;
  const sent = await sendTextZapi(inst, target, report.text);
  return NextResponse.json(
    { ok: sent.ok, mode, to, target, meta: report.meta, messageId: sent.messageId, error: sent.error },
    { status: sent.ok ? 200 : 502 },
  );
}
