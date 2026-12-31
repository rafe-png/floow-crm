// Ponte CRM → Operacional (FLOOW Gestão). Só servidor: NUNCA importar em componente de tela.
// Mesma assinatura da ponte do financeiro, com um segredo SÓ desta ponte:
//   x-ponte-ts = hora do pedido (ms) · x-ponte-assinatura = HMAC-SHA256(PONTE_OPERACIONAL_SEGREDO, ts + "." + corpo)
// Variáveis (Vercel, só no servidor):
//   PONTE_OPERACIONAL_SEGREDO   64 caracteres hexadecimais (o mesmo valor configurado no operacional)
//   OPERACIONAL_PONTE_URL       opcional; padrão = endereço de produção do Gestão
import { assinarPonte } from "../financeiro/ponte";

export const OPERACIONAL_URL_PADRAO = "https://agenda-floow-01.vercel.app";
const ROTA = "/api/crm/novo-cliente";
const TEMPO_MAX_MS = 12_000;

export type RespostaOperacional = { status: number; corpo: Record<string, unknown> };

export function operacionalConfigurado(): boolean {
  return (process.env.PONTE_OPERACIONAL_SEGREDO ?? "").length >= 32;
}

export function enderecoOperacional(): string {
  return (process.env.OPERACIONAL_PONTE_URL || OPERACIONAL_URL_PADRAO).replace(/\/+$/, "") + ROTA;
}

/** Envia o cliente. Nunca lança: falha de rede vira status 0. */
export async function enviarClienteOperacional(corpo: unknown, tempoMaxMs = TEMPO_MAX_MS): Promise<RespostaOperacional> {
  const segredo = process.env.PONTE_OPERACIONAL_SEGREDO ?? "";
  if (segredo.length < 32) return { status: 503, corpo: { erro: "A ligação com o operacional ainda não foi configurada.", codigo: "indisponivel" } };
  const texto = JSON.stringify(corpo);
  const ts = String(Date.now());
  try {
    const r = await fetch(enderecoOperacional(), {
      method: "POST",
      body: texto,
      headers: { "content-type": "application/json", "x-ponte-ts": ts, "x-ponte-assinatura": assinarPonte(segredo, ts, texto) },
      signal: AbortSignal.timeout(tempoMaxMs),
      cache: "no-store",
    });
    const dados = (await r.json().catch(() => null)) as Record<string, unknown> | null;
    return { status: r.status, corpo: dados && typeof dados === "object" ? dados : {} };
  } catch {
    return { status: 0, corpo: { erro: "O operacional não respondeu.", codigo: "indisponivel" } };
  }
}
