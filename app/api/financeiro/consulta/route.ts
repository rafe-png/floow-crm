/**
 * POST /api/financeiro/consulta  { cnpj } ou { cep }
 * Consulta pública de CNPJ (Receita) e CEP para preencher o cadastro do cliente, feita pelo
 * financeiro através da ponte. CPF nunca é consultado. Mesma checagem de /api/financeiro/cadastro:
 * login válido (cookie ou Bearer) com função Closer ativa.
 */
import { type NextRequest, NextResponse } from "next/server";
import { chamarPonte } from "@/lib/financeiro/ponte";
import { CORS, falha, repassarErroDaPonte, responder, sessaoCloser } from "@/lib/financeiro/sessao";

export const maxDuration = 30;
export const dynamic = "force-dynamic";

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}

export async function POST(req: NextRequest) {
  const s = await sessaoCloser(req);
  if (!s.ok) return s.resposta;

  let corpo: { cnpj?: unknown; cep?: unknown };
  try { corpo = (await req.json()) as { cnpj?: unknown; cep?: unknown }; }
  catch { return falha("Pedido inválido.", "invalido", 400); }
  const cnpj = String(corpo?.cnpj ?? "").replace(/\D/g, "");
  const cep = String(corpo?.cep ?? "").replace(/\D/g, "");
  const pedido = cnpj.length === 14 ? { cnpj } : cep.length === 8 ? { cep } : null;
  if (!pedido) return falha("Informe um CNPJ (14 números) ou um CEP (8 números).", "invalido", 400, { campos: { [cnpj ? "cpfCnpj" : "cep"]: "Número incompleto." } });

  const r = await chamarPonte("/api/crm/consulta", { email: s.quem.email, ...pedido }, 20_000);
  if (r.status !== 200 || typeof r.corpo.erro === "string") return repassarErroDaPonte(r.status === 200 ? 502 : r.status, r.corpo);
  return responder({ ok: true, tipo: "cnpj" in pedido ? "cnpj" : "cep", dados: r.corpo });
}
