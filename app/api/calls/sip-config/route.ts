/**
 * GET /api/calls/sip-config
 * Devolve as credenciais SIP do webphone do usuário logado (domínio, ramal, senha),
 * buscadas na API4COM com o TOKEN que fica só no servidor. O webphone embutido no
 * navegador precisa dessas credenciais pra registrar no SIP (wss://domínio:6443).
 *
 * A senha SIP vai pro navegador — é inerente a um softphone no browser e só permite
 * usar aquele ramal (é a mesma coisa que o webphone oficial da API4COM faz). O TOKEN
 * (que faz chamadas/gestão) NUNCA vai pro client.
 *
 * Autentica por cookie (CRM) OU Bearer (extensão). Devolve só do PRÓPRIO usuário.
 */
import { NextResponse, type NextRequest } from "next/server";
import { getAdminSupabase, getServerSupabase } from "@/lib/supabase/server";
import { getSipConfig } from "@/lib/api4com/client";

export const runtime = "nodejs";

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type",
  "Access-Control-Max-Age": "86400",
};
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: CORS });

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}

export async function GET(req: NextRequest) {
  const admin = getAdminSupabase();

  const bearer = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  let email: string | null = null;
  if (bearer) {
    const { data } = await admin.auth.getUser(bearer);
    email = data.user?.email ?? null;
  } else {
    const server = await getServerSupabase();
    const { data } = await server.auth.getUser();
    email = data.user?.email ?? null;
  }
  if (!email) return reply({ ok: false, error: "não autenticado" }, 401);

  const { data: member } = await admin
    .from("team_members").select("id").eq("email", email).eq("active", true).maybeSingle();
  if (!member) return reply({ ok: false, error: "usuário não encontrado" }, 403);

  const { data: cfg } = await admin
    .from("team_api4com").select("access_token").eq("team_member_id", member.id).maybeSingle();
  const token = (cfg?.access_token as string) || "";
  if (!token) return reply({ ok: false, error: "sem API4COM configurado pra você" }, 400);

  const sip = await getSipConfig(token);
  if (!sip) return reply({ ok: false, error: "não consegui ler o ramal na API4COM" }, 502);

  // Servidores ICE (STUN/TURN) opcionais — a API4COM não publica nenhum, então o
  // webphone usa STUN público por padrão. Se/quando a API4COM fornecer um TURN relay,
  // basta setar a env API4COM_ICE_SERVERS com o JSON do array (ex.:
  // [{"urls":"turn:host:3478","username":"u","credential":"p"}]) — sem mexer no código.
  let iceServers: unknown;
  const rawIce = process.env.API4COM_ICE_SERVERS;
  if (rawIce) {
    try { const parsed = JSON.parse(rawIce); if (Array.isArray(parsed) && parsed.length) iceServers = parsed; }
    catch { /* env malformada → ignora, cai no STUN padrão do client */ }
  }

  // domain, username (ramal), password + a URL do WebSocket seguro (porta 6443).
  return reply({
    ok: true,
    domain: sip.domain,
    username: sip.username,
    password: sip.password,
    wss: `wss://${sip.domain}:6443`,
    ...(iceServers ? { iceServers } : {}),
  });
}
