"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Check, Copy, X } from "lucide-react";

export type LinkPagamentoPendente = {
  /** Aviso do servidor (cliente criado no financeiro, ganho ainda não marcado no CRM). */
  mensagem: string;
  tentando: boolean;
  onTentarDeNovo: () => void;
};

type Props = {
  /** Número do cliente no financeiro (#N). */
  numero: number | null;
  /** Link da primeira cobrança. `null` = retomada: o link só pode ser visto no painel financeiro. */
  link: string | null;
  onFechar: () => void;
  /** Modo pendente: o financeiro cadastrou, mas o CRM ainda não marcou o ganho. */
  pendente?: LinkPagamentoPendente;
};

/**
 * Tela final do cadastro no financeiro: número do cliente + link da primeira cobrança.
 * O link vive só no estado de quem abriu esta tela: nada de localStorage nem de banco.
 * Não fecha clicando fora nem com Esc; com link, o fechar só libera depois de "Copiar link".
 */
export function LinkPagamentoDialog({ numero, link, onFechar, pendente }: Props) {
  const [copiado, setCopiado] = useState(false);
  const [falhouCopia, setFalhouCopia] = useState(false);
  const campo = useRef<HTMLInputElement>(null);
  const podeFechar = !link || copiado;

  // Esc não fecha esta tela nem o que estiver por baixo dela.
  useEffect(() => {
    const segurar = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); }
    };
    window.addEventListener("keydown", segurar, true);
    return () => window.removeEventListener("keydown", segurar, true);
  }, []);

  async function copiar() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopiado(true);
      setFalhouCopia(false);
    } catch {
      // Sem permissão de área de transferência: seleciona o texto para copiar à mão.
      campo.current?.focus();
      campo.current?.select();
      setFalhouCopia(true);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="link-pagamento-titulo"
    >
      <div className="w-full max-w-md rounded-xl border border-zinc-800 bg-zinc-950 shadow-2xl">
        <header className="flex items-start justify-between gap-3 border-b border-zinc-800 px-5 py-3">
          <div>
            <h2 id="link-pagamento-titulo" className="text-base font-semibold text-zinc-100">
              {numero != null ? `Cliente #${numero} cadastrado` : "Cliente cadastrado"}
            </h2>
            <p className="mt-0.5 text-xs text-zinc-500">
              {pendente ? "Cadastrado no financeiro. Falta marcar o ganho no CRM." : "Cadastrado no financeiro e marcado como Negócio ganho."}
            </p>
          </div>
          <button
            type="button"
            onClick={onFechar}
            disabled={!podeFechar}
            title={podeFechar ? "Fechar" : "Copie o link antes de fechar"}
            aria-label="Fechar"
            className="text-zinc-500 hover:text-zinc-300 disabled:cursor-not-allowed disabled:opacity-30"
          >
            <X size={18} />
          </button>
        </header>

        <div className="space-y-4 px-5 py-4">
          {pendente && (
            <div role="alert" className="rounded-md border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-sm text-rose-200">
              {pendente.mensagem}
            </div>
          )}

          {link ? (
            <>
              <div>
                <label htmlFor="link-pagamento" className="mb-1.5 block text-sm font-medium text-zinc-200">
                  Link da primeira cobrança
                </label>
                <div className="flex gap-2">
                  <input
                    id="link-pagamento"
                    ref={campo}
                    readOnly
                    value={link}
                    onFocus={(e) => e.currentTarget.select()}
                    className="min-w-0 flex-1 rounded-md border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 outline-none focus:border-[#f5c518]"
                  />
                  <button
                    type="button"
                    onClick={copiar}
                    className="flex shrink-0 items-center gap-1.5 rounded-md bg-[#f5c518] px-3 py-2 text-sm font-semibold text-zinc-950 hover:brightness-110"
                  >
                    {copiado ? <Check size={15} /> : <Copy size={15} />}
                    {copiado ? "Copiado" : "Copiar link"}
                  </button>
                </div>
                {falhouCopia && (
                  <p className="mt-1.5 text-xs text-rose-300">
                    Não consegui copiar sozinho. O link está selecionado: copie com Ctrl/Cmd + C e clique em &quot;Já copiei&quot;.
                  </p>
                )}
              </div>
              <div className="flex gap-2 rounded-md border border-amber-500/50 bg-amber-500/10 px-3 py-2.5 text-sm text-amber-100">
                <AlertTriangle size={16} className="mt-0.5 shrink-0 text-amber-400" />
                <p>
                  <b>Copie agora.</b> Este link aparece só nesta tela. Depois de fechar, ele só pode ser consultado no painel financeiro.
                </p>
              </div>
            </>
          ) : (
            <p className="rounded-md border border-zinc-800 bg-zinc-900/60 px-3 py-2.5 text-sm text-zinc-300">
              Consulte o link no painel financeiro.
            </p>
          )}
        </div>

        <footer className="flex items-center justify-end gap-2 border-t border-zinc-800 px-5 py-3">
          {falhouCopia && !copiado && (
            <button
              type="button"
              onClick={() => setCopiado(true)}
              className="mr-auto rounded-md px-3 py-2 text-sm text-zinc-400 hover:text-zinc-200"
            >
              Já copiei
            </button>
          )}
          {pendente ? (
            <>
              <button
                type="button"
                onClick={onFechar}
                disabled={!podeFechar || pendente.tentando}
                title={podeFechar ? undefined : "Copie o link antes de voltar"}
                className="rounded-md px-4 py-2 text-sm text-zinc-400 hover:text-zinc-200 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Voltar ao formulário
              </button>
              <button
                type="button"
                onClick={pendente.onTentarDeNovo}
                disabled={pendente.tentando}
                className="rounded-md bg-emerald-500 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-400 disabled:opacity-50"
              >
                {pendente.tentando ? "Tentando…" : "Tentar de novo"}
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={onFechar}
              disabled={!podeFechar}
              title={podeFechar ? undefined : "Copie o link antes de fechar"}
              className="rounded-md bg-emerald-500 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {podeFechar ? "Fechar" : "Copie o link para fechar"}
            </button>
          )}
        </footer>
      </div>
    </div>
  );
}
