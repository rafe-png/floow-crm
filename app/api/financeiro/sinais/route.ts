/**
 * GET ou POST /api/financeiro/sinais
 * Sinais de cliente já pagos e ainda sem cliente ligado, para o admin escolher no cadastro do
 * cliente. Vem do financeiro pela ponte (que ainda confere a permissão "Clientes" de quem pede).
 * Mesma checagem de /api/financeiro/consulta (login válido com função Closer ativa) e, além
 * disso, só para admin: o campo de sinal só existe no formulário do admin.
 */
import { type NextRequest, NextResponse } from "next/server";
import { chamarPonte } from "@/lib/financeiro/ponte";
import { CORS, falha, repassarErroDaPonte, responder, sessaoCloser } from "@/lib/financeiro/sessao";

export const maxDuration = 30;
export const dynamic = "force-dynamic";

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}

const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dataBR = (d: string) => (/^\d{4}-\d{2}-\d{2}/.test(d) ? d.slice(0, 10).split("-").reverse().join("/") : d);

async function listar(req: NextRequest) {
  const s = await sessaoCloser(req);
  if (!s.ok) return s.resposta;
  if (!s.quem.isAdmin) return falha("Só o admin escolhe o sinal.", "sem_permissao", 403);

  const r = await chamarPonte("/api/crm/sinais", { email: s.quem.email }, 20_000);
  if (r.status !== 200 || typeof r.corpo.erro === "string" || !Array.isArray(r.corpo.sinais)) {
    return repassarErroDaPonte(r.status === 200 ? 502 : r.status, r.corpo);
  }
  const sinais = (r.corpo.sinais as unknown[]).flatMap((x) => {
    if (!x || typeof x !== "object") return [];
    const o = x as Record<string, unknown>;
    const id = o.id == null ? "" : String(o.id);
    if (!id) return [];
    const valor = Number(o.valor);
    const partes = [
      typeof o.quem === "string" && o.quem.trim() ? o.quem.trim() : "Sinal",
      typeof o.data === "string" && o.data ? dataBR(o.data) : "",
      Number.isFinite(valor) && valor > 0 ? brl(valor) : "",
    ].filter(Boolean);
    return [{ id, rotulo: partes.join(" · ") }];
  });
  return responder({ ok: true, sinais });
}

export const GET = listar;
export const POST = listar;
