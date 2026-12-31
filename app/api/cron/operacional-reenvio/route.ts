import { NextResponse } from "next/server";
import { getAdminSupabase } from "@/lib/supabase/server";
import { enviarLeadAoOperacional, KIND_OPERACIONAL } from "@/lib/operacional/enviar";
import { operacionalConfigurado } from "@/lib/operacional/ponte";

export const runtime = "nodejs";
export const maxDuration = 120;
export const dynamic = "force-dynamic";

// Reenvio diário da ponte CRM → Operacional (Vercel Cron).
// Pega os leads cujo ÚLTIMO envio ao operacional falhou (anotação "operacional_envio" no
// histórico) e tenta de novo, mais as vendas ganhas depois da publicação da ponte que não têm
// nenhuma tentativa anotada. Ganho antigo, de antes da ponte, nunca é enviado por aqui. No reenvio vão só os dados que o CRM guarda (os do
// formulário do financeiro não ficam no CRM); o operacional completa o cliente sem apagar nada.
// Segurança: Bearer $CRON_SECRET (como a Vercel Cron envia) ou ?token=.
// Teste manual: ?dry=1 só lista · ?dias=N muda a janela (padrão 14).
// Momento em que a ponte foi publicada: ganho anterior a isto nunca é enviado por aqui.
const PONTE_NO_AR_DESDE = "2026-12-31T01:25:00.000Z";

function authorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  if (request.headers.get("authorization") === `Bearer ${secret}`) return true;
  return new URL(request.url).searchParams.get("token") === secret;
}

export async function GET(request: Request) {
  if (!authorized(request)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const url = new URL(request.url);
  const dry = url.searchParams.get("dry") === "1";
  const dias = Math.min(Math.max(parseInt(url.searchParams.get("dias") || "14", 10) || 14, 1), 60);
  if (!operacionalConfigurado()) {
    return NextResponse.json({ ok: false, error: "A ligação com o operacional ainda não foi configurada." }, { status: 503 });
  }

  const admin = getAdminSupabase();
  const desde = new Date(Date.now() - dias * 86_400_000).toISOString();
  const { data, error } = await admin
    .from("lead_events")
    .select("lead_id,created_at,payload")
    .eq("tipo", "note")
    .eq("payload->>kind", KIND_OPERACIONAL)
    .gte("created_at", desde)
    .order("created_at", { ascending: true })
    .limit(2000);
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });

  // Último resultado de cada lead (a lista vem do mais antigo para o mais novo).
  const ultimo = new Map<string, { ok: boolean; tentar: boolean }>();
  for (const e of data || []) {
    const p = (e.payload ?? {}) as { ok?: unknown; tentar_de_novo?: unknown };
    ultimo.set(e.lead_id as string, { ok: p.ok === true, tentar: p.tentar_de_novo !== false });
  }
  // Venda ganha DEPOIS de a ponte entrar no ar e sem nenhuma tentativa anotada (ex.: o segredo
  // ainda não estava valendo na hora do ganho): entra na fila como se tivesse falhado.
  const desdeGanho = desde > PONTE_NO_AR_DESDE ? desde : PONTE_NO_AR_DESDE;
  const { data: ganhos, error: erroGanhos } = await admin
    .from("leads")
    .select("id")
    .eq("status", "negocio_ganho")
    .gte("ganho_em", desdeGanho)
    .order("ganho_em", { ascending: true })
    .limit(500);
  if (erroGanhos) return NextResponse.json({ ok: false, error: erroGanhos.message }, { status: 500 });
  const nuncaTentados = (ganhos || []).map((l) => l.id as string).filter((id) => !ultimo.has(id));

  const pendentes = [...[...ultimo].filter(([, u]) => !u.ok && u.tentar).map(([id]) => id), ...nuncaTentados].slice(0, 25);
  const semSolucao = [...ultimo].filter(([, u]) => !u.ok && !u.tentar).map(([id]) => id);

  const reenviados: string[] = [];
  const aindaFalhando: { leadId: string; motivo: string }[] = [];
  if (!dry) {
    for (const leadId of pendentes) {
      const r = await enviarLeadAoOperacional(admin, leadId, { ator: "Reenvio diário" });
      if (r?.enviado) reenviados.push(leadId);
      else aindaFalhando.push({ leadId, motivo: r ? r.motivo : "ponte não configurada" });
    }
  }
  if (aindaFalhando.length) console.error("[operacional-reenvio] ainda falhando:", JSON.stringify(aindaFalhando));

  return NextResponse.json({ ok: aindaFalhando.length === 0, dry, dias, pendentes: pendentes.length, nuncaTentados: nuncaTentados.length, reenviados, aindaFalhando, semSolucao });
}
