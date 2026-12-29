"use client";

import { useCallback, useRef, useState } from "react";
import { CadastroFinanceiroDialog } from "@/components/lead/CadastroFinanceiroDialog";
import { CreativeCodeDialog } from "@/components/lead/CreativeCodeDialog";
import { LinkPagamentoDialog } from "@/components/lead/LinkPagamentoDialog";
import { useLeadsContext } from "@/lib/contexts/LeadsContext";
import { useTeamContext } from "@/lib/contexts/TeamContext";
import type { SinalLivre } from "@/lib/financeiro/cadastro";
import { isGanho, type Lead } from "@/lib/types";

/**
 * Único caminho do navegador para "Negócio ganho" (funil, agenda e conversas usam este hook):
 *   criativo + valor → cadastro do cliente no financeiro → link de pagamento → relê o lead.
 * Quem grava o ganho, o valor e o criativo é o servidor (/api/financeiro/cadastro); aqui nada
 * é gravado e não há atualização otimista: cancelar em qualquer passo deixa o card onde estava.
 * O link de pagamento vive só no estado desta tela.
 */
export function useFluxoGanho(opts: { onGanho?: (leadId: string) => void } = {}) {
  const { refreshLead } = useLeadsContext();
  const { isAdmin, isCloser } = useTeamContext();
  const [criativoDe, setCriativoDe] = useState<Lead | null>(null);
  const [cadastro, setCadastro] = useState<{ lead: Lead; criativo: string | null; valor: number } | null>(null);
  const [linkPg, setLinkPg] = useState<{ leadId: string; numero: number; link: string | null } | null>(null);
  const [sinais, setSinais] = useState<SinalLivre[] | undefined>(undefined);
  const pedindoSinais = useRef(false);

  // Lista de sinais livres para o admin (sem ela, o formulário aceita o código do sinal).
  const carregarSinais = useCallback(() => {
    if (pedindoSinais.current) return;
    pedindoSinais.current = true;
    fetch("/api/financeiro/sinais", { method: "POST" })
      .then((r) => r.json())
      .then((d: { ok?: boolean; sinais?: SinalLivre[] }) => { if (d?.ok && Array.isArray(d.sinais)) setSinais(d.sinais); })
      .catch(() => {})
      .finally(() => { pedindoSinais.current = false; });
  }, []);

  /** Abre o fluxo do ganho. Devolve false se não puder (sem função Closer, ou lead já em ganho). */
  const iniciar = useCallback((lead: Lead): boolean => {
    if (!isCloser || isGanho(lead)) return false;
    if (isAdmin) carregarSinais();
    setCriativoDe(lead);
    return true;
  }, [isCloser, isAdmin, carregarSinais]);

  const aberto = !!(criativoDe || cadastro || linkPg);

  const elementos = (
    <>
      {criativoDe && (
        <CreativeCodeDialog
          key={criativoDe.id}
          open
          leadName={criativoDe.empresa || criativoDe.nome || "este lead"}
          initialValor={criativoDe.valor ?? null}
          onCancel={() => setCriativoDe(null)}
          onConfirm={async (criativo, valor) => {
            setCadastro({ lead: criativoDe, criativo, valor });
            setCriativoDe(null);
          }}
        />
      )}
      {cadastro && (
        <CadastroFinanceiroDialog
          key={cadastro.lead.id}
          lead={cadastro.lead}
          criativo={cadastro.criativo}
          valorInicial={cadastro.valor}
          isAdmin={isAdmin}
          sinais={sinais}
          onSucesso={({ numero, link }) => {
            const leadId = cadastro.lead.id;
            setCadastro(null);
            setLinkPg({ leadId, numero, link });
            void refreshLead(leadId); // o servidor já marcou o ganho: traz o lead atualizado
          }}
          onCancelar={() => setCadastro(null)}
        />
      )}
      {linkPg && (
        <LinkPagamentoDialog
          numero={linkPg.numero}
          link={linkPg.link}
          onFechar={() => {
            const leadId = linkPg.leadId;
            setLinkPg(null);
            void refreshLead(leadId);
            opts.onGanho?.(leadId);
          }}
        />
      )}
    </>
  );

  return { iniciar, elementos, aberto, podeMarcarGanho: isCloser };
}
