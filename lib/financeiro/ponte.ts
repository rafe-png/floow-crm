// Ponte CRM → Financeiro (lado do servidor do CRM). NUNCA importar em componente de tela.
// Cada pedido vai assinado com PONTE_CRM_SEGREDO (o mesmo valor configurado no financeiro):
//   x-ponte-ts = hora do pedido · x-ponte-assinatura = HMAC-SHA256(segredo, ts + "." + corpo)
// O CRM não conhece nenhuma chave do financeiro nem do Asaas.
import crypto from "crypto";

export type PonteResposta = { status: number; corpo: Record<string, unknown> };
export type ChamarPonte = (caminho: string, corpo: unknown, tempoMaxMs?: number) => Promise<PonteResposta>;

const TEMPO_MAX_MS = 50_000;

export function ponteConfigurada(): boolean {
  return !!process.env.FINANCEIRO_PONTE_URL && (process.env.PONTE_CRM_SEGREDO ?? "").length >= 32;
}

export function assinarPonte(segredo: string, ts: string, texto: string): string {
  return crypto.createHmac("sha256", segredo).update(`${ts}.${texto}`).digest("hex");
}

export const chamarPonte: ChamarPonte = async (caminho, corpo, tempoMaxMs = TEMPO_MAX_MS) => {
  const base = (process.env.FINANCEIRO_PONTE_URL ?? "").replace(/\/+$/, "");
  const segredo = process.env.PONTE_CRM_SEGREDO ?? "";
  if (!base || segredo.length < 32) {
    return { status: 503, corpo: { erro: "A ligação com o financeiro ainda não foi configurada.", codigo: "indisponivel" } };
  }
  const texto = JSON.stringify(corpo);
  const ts = String(Date.now());
  try {
    const r = await fetch(base + caminho, {
      method: "POST",
      body: texto,
      headers: { "content-type": "application/json", "x-ponte-ts": ts, "x-ponte-assinatura": assinarPonte(segredo, ts, texto) },
      signal: AbortSignal.timeout(tempoMaxMs),
      cache: "no-store",
    });
    const dados = (await r.json().catch(() => null)) as Record<string, unknown> | null;
    if (!dados || typeof dados !== "object") {
      return { status: 502, corpo: { erro: "O financeiro respondeu de um jeito inesperado. Tente de novo.", codigo: "indisponivel" } };
    }
    return { status: r.status, corpo: dados };
  } catch {
    return { status: 502, corpo: { erro: "O financeiro não respondeu. Tente de novo.", codigo: "indisponivel" } };
  }
};
