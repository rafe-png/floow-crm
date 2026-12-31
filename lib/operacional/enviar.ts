// Envio do cliente ganho ao operacional (FLOOW Gestão) e registro do resultado no histórico do lead.
// Só servidor. Regra de ouro: o operacional NUNCA segura a venda. Quem chama já gravou o ganho;
// daqui nada lança erro, e uma falha vira só uma anotação no lead (o reenvio diário tenta de novo).
import type { getAdminSupabase } from "@/lib/supabase/server";
import { montarClienteOperacional, type DadosDoCadastro, type LeadParaOperacional } from "./cliente";
import { enviarClienteOperacional, operacionalConfigurado } from "./ponte";

type Admin = ReturnType<typeof getAdminSupabase>;

/** Marca das anotações desta ponte em lead_events.payload.kind. */
export const KIND_OPERACIONAL = "operacional_envio";

export type ResultadoOperacional =
  | { enviado: true; jaExistia: boolean }
  | { enviado: false; motivo: string; tentarDeNovo: boolean };

const CAMPOS_LEAD =
  "id,nome,empresa,instagram,segmento,telefone,cidade,estado,valor,observacoes,sdr_responsavel,closer_responsavel," +
  "experiencia,situacao,canal_vendas,estoque,historico,estrutura,bant_budget,bant_authority,bant_need,bant_timing," +
  "created_at,data_agendamento,local,ganho_em,fonte,utm_campaign,criativo_codigo,criativo_codigo_txt," +
  "status,financeiro_cliente_numero";

async function anotar(admin: Admin, leadId: string, ator: string, r: ResultadoOperacional, codigo: number | null) {
  const note = r.enviado
    ? `Cliente${codigo ? ` #${codigo}` : ""} enviado ao operacional${r.jaExistia ? " (já existia lá: dados atualizados)" : ""}`
    : `Não foi possível enviar o cliente ao operacional: ${r.motivo}${r.tentarDeNovo ? " (o CRM tenta de novo sozinho)" : ""}`;
  try {
    await admin.from("lead_events").insert({
      lead_id: leadId,
      tipo: "note",
      actor_name: ator,
      payload: { kind: KIND_OPERACIONAL, ok: r.enviado, note, ...(r.enviado ? {} : { tentar_de_novo: r.tentarDeNovo }) },
    });
  } catch {
    // o histórico é só registro: não derruba nada
  }
}

/**
 * Envia o lead (já em Negócio ganho) ao operacional. `dados` = o que foi digitado no cadastro do
 * financeiro; no reenvio ele não existe mais e vão só os dados do lead (o operacional completa o
 * cliente que já existe, sem apagar o que a equipe editou).
 * Devolve null quando a ponte não está configurada (nada é tentado nem anotado).
 */
export async function enviarLeadAoOperacional(
  admin: Admin,
  leadId: string,
  opc: { dados?: DadosDoCadastro; ator?: string } = {},
): Promise<ResultadoOperacional | null> {
  if (!operacionalConfigurado()) return null;
  const ator = opc.ator || "Ponte operacional";
  let resultado: ResultadoOperacional;
  let codigo: number | null = null;
  try {
    const { data, error } = await admin.from("leads").select(CAMPOS_LEAD).eq("id", leadId).maybeSingle();
    const lead = data as unknown as (LeadParaOperacional & { status: string; financeiro_cliente_numero: number | null }) | null;
    if (error || !lead) resultado = { enviado: false, motivo: "não consegui ler o lead", tentarDeNovo: true };
    else if (lead.status !== "negocio_ganho") resultado = { enviado: false, motivo: "o lead não está em Negócio ganho", tentarDeNovo: false };
    else {
      codigo = lead.financeiro_cliente_numero ?? null;
      const m = montarClienteOperacional(lead, codigo, opc.dados ?? {});
      if (!m.ok) resultado = { enviado: false, motivo: `faltam dados no lead (${m.faltando.join(", ")})`, tentarDeNovo: false };
      else {
        const r = await enviarClienteOperacional(m.corpo);
        if (r.status >= 200 && r.status < 300 && r.corpo.ok !== false) resultado = { enviado: true, jaExistia: r.corpo.jaExistia === true };
        else {
          const erro = typeof r.corpo.erro === "string" && r.corpo.erro ? r.corpo.erro.slice(0, 300) : r.status ? `resposta ${r.status}` : "sem resposta";
          // 4xx de validação não melhora sozinho; rede, 401 (relógio/segredo) e 5xx podem melhorar.
          resultado = { enviado: false, motivo: erro, tentarDeNovo: !(r.status >= 400 && r.status < 500 && r.status !== 401 && r.status !== 408 && r.status !== 429) };
        }
      }
    }
  } catch (e) {
    resultado = { enviado: false, motivo: e instanceof Error ? e.message.slice(0, 300) : "erro inesperado", tentarDeNovo: true };
  }
  await anotar(admin, leadId, ator, resultado, codigo);
  return resultado;
}
