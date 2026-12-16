import { NextResponse } from "next/server";

export const runtime = "nodejs";

// DESATIVADO (a pedido do Rafe, 2026-11-12). Antes esta automação (Vercel Cron 1x/dia)
// movia leads parados na Entrada (status `qualificado`, SEM Instagram, há > N dias) —
// e pré-qualificados velhos — para "Reaquecimento"/`sem_resposta`.
//
// A partir de agora os leads FICAM NA ENTRADA: nada é movido automaticamente. O cron
// foi removido do `vercel.json` e este handler virou no-op, então mesmo se a rota for
// chamada (manualmente ou por um trigger antigo) nada acontece.
//
// Pra religar no futuro: recupere a versão anterior deste arquivo no git
// (lógica `moveToSemResposta` + guard por CRON_SECRET) e recoloque o cron
// `{ "path": "/api/cron/stale-leads", "schedule": "0 9 * * *" }` no vercel.json.
export async function GET() {
  return NextResponse.json({ ok: true, disabled: true, moved: 0 });
}
