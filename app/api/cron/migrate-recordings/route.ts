/**
 * GET /api/cron/migrate-recordings
 * Varre as gravações de ligação da API4COM que ainda só têm link externo e baixa
 * o arquivo pro nosso bucket privado `call-recordings` (aí a gravação passa a
 * morar no CRM, independente da API4COM). O webhook já tenta na hora; este cron
 * pega os que ainda não estavam prontos naquele momento.
 *
 * Segurança: a Vercel Cron envia "Authorization: Bearer $CRON_SECRET". Também
 * aceita ?token= pra rodar na mão. /api/cron já é público no middleware.
 */
import { NextResponse } from "next/server";
import { getAdminSupabase } from "@/lib/supabase/server";
import { migratePendingRecordings } from "@/lib/api4com/recordings";

export const runtime = "nodejs";
export const maxDuration = 300;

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
  const admin = getAdminSupabase();
  const result = await migratePendingRecordings(admin, { limit: 50 });
  return NextResponse.json({ ok: true, ...result });
}
