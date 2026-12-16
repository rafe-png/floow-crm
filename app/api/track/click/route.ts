/**
 * POST /api/track/click
 * Recebe o contexto do anúncio da LP (antes do lead ir pro WhatsApp) e guarda em
 * `ad_clicks` por click_id. Depois o webhook do WhatsApp casa o click_id (que vem
 * na 1ª mensagem) e cola campanha/adset/anúncio/UTM/fbc/fbp no lead.
 * Público + CORS (chamado do site da LP). Server-to-server grava com service_role.
 */
import { NextResponse, type NextRequest } from "next/server";
import { getAdminSupabase } from "@/lib/supabase/server";

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Max-Age": "86400",
};
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: CORS });

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}

const s = (v: unknown, max = 300): string | null => {
  if (v == null) return null;
  const t = String(v).trim();
  return t ? t.slice(0, max) : null;
};

export async function POST(req: NextRequest) {
  let b: Record<string, unknown>;
  try { b = await req.json(); } catch { return reply({ ok: false, error: "json inválido" }, 400); }

  const clickId = s(b.click_id, 64);
  if (!clickId || !/^ck_[A-Za-z0-9]+$/.test(clickId)) return reply({ ok: false, error: "click_id inválido" }, 400);

  // IP real (atrás do proxy da Vercel).
  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || null;

  const row = {
    click_id: clickId,
    cod: s(b.cod, 32),
    canal: s(b.canal, 24),
    utm_source: s(b.utm_source), utm_medium: s(b.utm_medium), utm_campaign: s(b.utm_campaign),
    utm_content: s(b.utm_content), utm_term: s(b.utm_term),
    campaign_id: s(b.campaign_id, 64), adset_id: s(b.adset_id, 64), ad_id: s(b.ad_id, 64),
    fbc: s(b.fbc, 255), fbp: s(b.fbp, 255), fbclid: s(b.fbclid, 255),
    client_ip_address: ip, client_user_agent: s(req.headers.get("user-agent"), 400),
    referrer: s(b.referrer, 400),
  };

  const admin = getAdminSupabase();
  const { error } = await admin.from("ad_clicks").upsert(row, { onConflict: "click_id" });
  if (error) { console.error("[track/click]", error.message); return reply({ ok: false, error: error.message }, 500); }
  return reply({ ok: true });
}
