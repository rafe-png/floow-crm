/**
 * POST /api/meta/capi
 * Recebe o disparo do TRIGGER do banco (pg_net) e envia o evento pro Meta CAPI.
 * Protegida por segredo compartilhado no header `x-capi-secret` (= CAPI_WEBHOOK_SECRET),
 * pra ninguém de fora forjar eventos. Server-to-server, sem CORS.
 *
 * Body: { event_name, lead:{id,nome,telefone,cidade,estado,fbc,fbp,client_ip_address,
 *         client_user_agent}, value?, currency?, content_name?, event_time? }
 */
import { NextResponse, type NextRequest } from "next/server";
import crypto from "crypto";
import { sendCapiEvent, type CapiLead } from "@/lib/meta/capi";

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

export async function POST(req: NextRequest) {
  const secret = process.env.CAPI_WEBHOOK_SECRET?.trim();
  if (!secret) return NextResponse.json({ ok: false, error: "CAPI_WEBHOOK_SECRET não configurado" }, { status: 503 });

  const sent = (req.headers.get("x-capi-secret") || "").trim();
  if (!sent || !safeEqual(sent, secret)) {
    return NextResponse.json({ ok: false, error: "não autorizado" }, { status: 401 });
  }

  let body: {
    event_name?: string;
    lead?: CapiLead;
    value?: number | null;
    currency?: string | null;
    content_name?: string | null;
    event_time?: number | null;
  };
  try { body = await req.json(); }
  catch { return NextResponse.json({ ok: false, error: "body inválido" }, { status: 400 }); }

  const { event_name, lead } = body;
  if (!event_name || !lead?.id) {
    // Sem evento mapeado (ex.: mudança de status que não interessa) → no-op tranquilo.
    return NextResponse.json({ ok: true, skipped: "sem evento" });
  }

  try {
    const r = await sendCapiEvent({
      event_name,
      lead,
      value: body.value ?? null,
      currency: body.currency ?? null,
      content_name: body.content_name ?? null,
      event_time: body.event_time ?? null,
    });
    if (!r.ok) console.error("[capi] Meta rejeitou:", JSON.stringify(r.result));
    // 200 mesmo em falha do Meta: pg_net não deve reenviar em loop; o erro fica no log.
    return NextResponse.json({ ok: r.ok, meta: r.result }, { status: 200 });
  } catch (e) {
    console.error("[capi] erro:", e);
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "erro" }, { status: 200 });
  }
}
