"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Loader2, X } from "lucide-react";
import type { Lead } from "@/lib/types";
import {
  FORMAS_PAGAMENTO,
  dadosParaEnvio,
  errosDoServidor,
  formInicial,
  hojeSP,
  primeiroCampoComErro,
  soDigitos,
  validarCadastro,
  type CadastroForm,
  type CadastroResposta,
  type CampoCadastro,
  type ConsultaDados,
  type ErrosCadastro,
  type FormaPagamento,
  type SinalLivre,
} from "@/lib/financeiro/cadastro";
import { LinkPagamentoDialog } from "./LinkPagamentoDialog";

export type CadastroFinanceiroSucesso = { numero: number; link: string | null; retomado?: boolean };

type Props = {
  lead: Pick<Lead, "id" | "nome" | "empresa" | "telefone" | "valor">;
  /** Criativo já escolhido no passo anterior (vai junto e é gravado no lead com o ganho). */
  criativo?: string | null;
  /** Valor digitado no passo anterior; se faltar, usa o valor do lead. */
  valorInicial?: number | null;
  /** Admin vê também juros, multa, descrição das cobranças e sinal. */
  isAdmin: boolean;
  /** Sinais livres para o admin escolher. Sem a lista, o campo aceita o código do sinal. */
  sinais?: SinalLivre[];
  /** O financeiro cadastrou e o CRM marcou o ganho. `link` nulo = consultar no painel financeiro. */
  onSucesso: (r: CadastroFinanceiroSucesso) => void;
  onCancelar: () => void;
};

type Geral = { tipo: "tentar" | "aguardar" | "destaque" | "bloqueado"; msg: string };
type Pendente = { numero: number | null; link: string | null; mensagem: string };

const BLOQUEIAM = ["incompleto", "ja_vinculado", "ja_ganho"];
const TENTAR = ["desfeito", "indisponivel", "recusado"];
const AUTO: CampoCadastro[] = ["razaoSocial", "cep", "rua", "numero", "complemento", "bairro"];

const INPUT =
  "w-full rounded-md border bg-zinc-900 px-3 py-2 text-sm text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-[#f5c518]";

function Campo({ id, label, erro, dica, obrigatorio, children }: {
  id: string; label: string; erro?: string; dica?: string; obrigatorio?: boolean; children: ReactNode;
}) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-xs font-medium text-zinc-300">
        {label} {obrigatorio && <span className="text-emerald-400">*</span>}
      </label>
      {children}
      {erro ? (
        <p id={`${id}-erro`} role="alert" className="mt-1 text-xs text-rose-300">{erro}</p>
      ) : dica ? (
        <p className="mt-1 text-xs text-zinc-500">{dica}</p>
      ) : null}
    </div>
  );
}

const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dataBR = (d: string) => d.split("-").reverse().join("/");

/**
 * Cadastro do cliente no financeiro ao marcar ganho (POST /api/financeiro/cadastro).
 * Não fecha clicando fora nem com Esc: só pelo X ou "Cancelar cadastro", com confirmação se algo
 * foi alterado. Nenhum erro limpa o formulário. Monte só quando for abrir (não tem prop `open`).
 */
export function CadastroFinanceiroDialog({ lead, criativo = null, valorInicial = null, isAdmin, sinais, onSucesso, onCancelar }: Props) {
  const [inicial] = useState<CadastroForm>(() => formInicial(lead, valorInicial));
  const [form, setForm] = useState<CadastroForm>(inicial);
  const [erros, setErros] = useState<ErrosCadastro>({});
  const [geral, setGeral] = useState<Geral | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [aguardando, setAguardando] = useState(false);
  const [confirmarSaida, setConfirmarSaida] = useState(false);
  const [pendente, setPendente] = useState<Pendente | null>(null);
  const [verPendente, setVerPendente] = useState(false);
  const [cidade, setCidade] = useState("");
  const [consultando, setConsultando] = useState<"cnpj" | "cep" | null>(null);
  const [avisoConsulta, setAvisoConsulta] = useState<{ cnpj?: string; cep?: string }>({});

  const trava = useRef(false);                                   // impede envio em dobro
  const consultado = useRef<{ cnpj?: string; cep?: string }>({}); // última consulta de cada tipo
  const preenchido = useRef<Partial<Record<CampoCadastro, string>>>({}); // o que veio da consulta
  const espera = useRef<ReturnType<typeof setTimeout> | null>(null);

  const bloqueado = geral?.tipo === "bloqueado";
  const [hoje] = useState(hojeSP);

  // Esc não fecha esta tela nem o que estiver por baixo dela.
  useEffect(() => {
    const segurar = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); }
    };
    window.addEventListener("keydown", segurar, true);
    return () => {
      window.removeEventListener("keydown", segurar, true);
      if (espera.current) clearTimeout(espera.current);
    };
  }, []);

  function mudar<K extends CampoCadastro>(campo: K, valor: CadastroForm[K]) {
    setForm((f) => ({ ...f, [campo]: valor }));
    setErros((e) => {
      if (!e[campo]) return e;
      const resto = { ...e };
      delete resto[campo];
      return resto;
    });
  }

  function focar(campo: CampoCadastro | null) {
    if (!campo) return;
    setTimeout(() => {
      const el = document.getElementById(`fin-${campo}`);
      el?.scrollIntoView({ block: "center" });
      el?.focus();
    }, 50);
  }

  // Preenche pelo CNPJ ou pelo CEP: só campo vazio ou que a própria consulta tinha preenchido.
  async function consultar(tipo: "cnpj" | "cep", valor: string) {
    if (consultado.current[tipo] === valor) return;
    consultado.current[tipo] = valor;
    setConsultando(tipo);
    setAvisoConsulta((a) => ({ ...a, [tipo]: undefined }));
    try {
      const res = await fetch("/api/financeiro/consulta", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [tipo]: valor }),
      });
      const r = (await res.json().catch(() => null)) as { ok?: boolean; dados?: ConsultaDados } | null;
      if (!r?.ok || !r.dados) {
        setAvisoConsulta((a) => ({ ...a, [tipo]: "Não consegui buscar os dados. Preencha à mão." }));
        return;
      }
      const d = r.dados;
      const novos: Partial<Record<CampoCadastro, string>> = {};
      for (const c of AUTO) {
        const v = typeof d[c as keyof ConsultaDados] === "string" ? String(d[c as keyof ConsultaDados]).trim() : "";
        if (v) novos[c] = v;
      }
      const antes = preenchido.current;
      setForm((f) => {
        const prox = { ...f };
        for (const c of AUTO) {
          const v = novos[c];
          if (!v) continue;
          const atual = String(f[c]).trim();
          if (!atual || atual === antes[c]) (prox[c] as string) = v;
        }
        return prox;
      });
      preenchido.current = { ...antes, ...novos };
      setErros((e) => {
        const resto = { ...e };
        for (const c of AUTO) if (novos[c]) delete resto[c];
        return resto;
      });
      if (tipo === "cnpj" && novos.cep) consultado.current.cep = soDigitos(novos.cep);
      const cid = [d.cidade, d.uf].filter(Boolean).join(" / ");
      if (cid) setCidade(cid);
    } catch {
      setAvisoConsulta((a) => ({ ...a, [tipo]: "Não consegui buscar os dados. Preencha à mão." }));
    } finally {
      setConsultando(null);
    }
  }

  function tratarErro(r: Extract<CadastroResposta, { ok: false }>) {
    const msg = r.erro || "Não foi possível cadastrar. Tente de novo.";
    if (r.codigo === "vinculo_pendente") {
      setPendente({ numero: r.numero ?? null, link: r.link ?? pendente?.link ?? null, mensagem: msg });
      setVerPendente(true);
      setGeral({ tipo: "tentar", msg });
      return;
    }
    const { erros: porCampo, outros } = errosDoServidor(r.campos, isAdmin);
    const temCampos = Object.keys(porCampo).length > 0;
    if (temCampos) {
      setErros(porCampo);
      focar(primeiroCampoComErro(porCampo));
    }
    const texto = [msg, ...outros.filter((o) => o !== msg)].join(" ");
    if (BLOQUEIAM.includes(r.codigo)) setGeral({ tipo: "bloqueado", msg: texto });
    else if (r.codigo === "em_andamento") {
      setGeral({ tipo: "aguardar", msg: texto });
      setAguardando(true);
      if (espera.current) clearTimeout(espera.current);
      espera.current = setTimeout(() => setAguardando(false), 5000);
    } else if (TENTAR.includes(r.codigo) && !temCampos) setGeral({ tipo: "tentar", msg: texto });
    else if (r.codigo === "validacao" && temCampos && !outros.length) setGeral(null);
    else setGeral({ tipo: "destaque", msg: texto });
  }

  async function enviar() {
    if (trava.current || bloqueado || aguardando) return;
    const locais = validarCadastro(form, isAdmin);
    if (Object.keys(locais).length) {
      setErros(locais);
      focar(primeiroCampoComErro(locais));
      return;
    }
    trava.current = true;
    setEnviando(true);
    setErros({});
    let concluiu = false;
    try {
      const res = await fetch("/api/financeiro/cadastro", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ leadId: lead.id, ...(criativo ? { criativo } : {}), dados: dadosParaEnvio(form, isAdmin) }),
      });
      const r = (await res.json().catch(() => null)) as CadastroResposta | null;
      if (!r || typeof r.ok !== "boolean") {
        setGeral({ tipo: "tentar", msg: "O CRM respondeu de um jeito inesperado. Tente de novo: nada será criado em dobro." });
      } else if (r.ok) {
        concluiu = true;
        setGeral(null);
        setVerPendente(false);
        // Na retomada o servidor pode não devolver o link: vale o que já estava nesta tela.
        onSucesso({ numero: r.numero, link: r.link ?? pendente?.link ?? null, ...(r.retomado ? { retomado: true } : {}) });
      } else {
        tratarErro(r);
      }
    } catch {
      setGeral({ tipo: "tentar", msg: "Sem resposta do CRM. Confira a internet e tente de novo: nada será criado em dobro." });
    } finally {
      // Depois do sucesso a trava fica: quem abriu desmonta esta tela.
      if (!concluiu) trava.current = false;
      setEnviando(false);
    }
  }

  function pedirSaida() {
    if (enviando) return;
    const alterado = (Object.keys(form) as CampoCadastro[]).some((c) => form[c] !== inicial[c]);
    if (alterado || pendente) setConfirmarSaida(true);
    else onCancelar();
  }

  const inp = (campo: Exclude<CampoCadastro, "forma">) => ({
    id: `fin-${campo}`,
    value: form[campo],
    onChange: (e: { target: { value: string } }) => mudar(campo, e.target.value),
    "aria-invalid": !!erros[campo],
    "aria-describedby": erros[campo] ? `fin-${campo}-erro` : undefined,
    className: `${INPUT} ${erros[campo] ? "border-rose-500/70" : "border-zinc-800"}`,
  });

  const valorNum = Number(form.valor.replace(",", ".")), mesesNum = Number(form.meses);
  const resumo = valorNum > 0 && mesesNum >= 1 && mesesNum <= 24 && form.primeiroVenc
    ? `${mesesNum} ${mesesNum === 1 ? "mensalidade" : "mensalidades"} de ${brl(valorNum)}, a primeira em ${dataBR(form.primeiroVenc)}.`
    : null;

  const corGeral = geral?.tipo === "aguardar"
    ? "border-amber-500/50 bg-amber-500/10 text-amber-100"
    : "border-rose-500/50 bg-rose-500/10 text-rose-100";

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cadastro-financeiro-titulo"
    >
      <div className="relative flex max-h-[94vh] w-full max-w-2xl flex-col rounded-xl border border-zinc-800 bg-zinc-950 shadow-2xl">
        <header className="flex items-start justify-between gap-3 border-b border-zinc-800 px-5 py-3">
          <div>
            <h2 id="cadastro-financeiro-titulo" className="text-base font-semibold text-zinc-100">Cadastrar cliente no financeiro</h2>
            <p className="mt-0.5 text-xs text-zinc-500">
              {lead.empresa || lead.nome} · o lead só vira Negócio ganho depois que o financeiro confirmar o cadastro
            </p>
          </div>
          <button type="button" onClick={pedirSaida} disabled={enviando} className="text-zinc-500 hover:text-zinc-300 disabled:opacity-30" aria-label="Cancelar cadastro">
            <X size={18} />
          </button>
        </header>

        <form
          id="cadastro-financeiro-form"
          noValidate
          onSubmit={(e) => { e.preventDefault(); void enviar(); }}
          className="flex-1 space-y-3 overflow-y-auto px-5 py-4"
        >
          <Campo id="fin-marca" label="Marca" obrigatorio erro={erros.marca}>
            <input {...inp("marca")} placeholder="Ex.: Use Noum" autoFocus />
          </Campo>
          <Campo id="fin-responsavel" label="Responsável" obrigatorio erro={erros.responsavel}>
            <input {...inp("responsavel")} placeholder="Nome de quem responde pela marca" />
          </Campo>
          <div className="grid gap-3 sm:grid-cols-2">
            <Campo
              id="fin-cpfCnpj" label="CPF ou CNPJ" obrigatorio erro={erros.cpfCnpj}
              dica={consultando === "cnpj" ? "Buscando os dados do CNPJ…" : avisoConsulta.cnpj ?? "Com CNPJ, razão social e endereço são preenchidos sozinhos."}
            >
              <input
                {...inp("cpfCnpj")}
                inputMode="numeric"
                placeholder="Só números"
                onBlur={() => { const d = soDigitos(form.cpfCnpj); if (d.length === 14) void consultar("cnpj", d); }}
              />
            </Campo>
            <Campo id="fin-telefone" label="WhatsApp" obrigatorio erro={erros.telefone}>
              <input {...inp("telefone")} inputMode="tel" placeholder="DDD + número" />
            </Campo>
          </div>
          <Campo id="fin-email" label="E-mail" obrigatorio erro={erros.email}>
            <input {...inp("email")} type="email" placeholder="Para onde vão as cobranças" />
          </Campo>
          <Campo id="fin-razaoSocial" label="Nome completo (CNPJ: razão social · CPF: pessoa)" obrigatorio erro={erros.razaoSocial}>
            <input {...inp("razaoSocial")} maxLength={150} placeholder="Como deve sair na nota fiscal" />
          </Campo>
          <div className="grid gap-3 sm:grid-cols-2">
            <Campo id="fin-cep" label="CEP" obrigatorio erro={erros.cep} dica={consultando === "cep" ? "Buscando o endereço…" : avisoConsulta.cep}>
              <input
                {...inp("cep")}
                inputMode="numeric"
                placeholder="Só números"
                onBlur={() => { const d = soDigitos(form.cep); if (d.length === 8) void consultar("cep", d); }}
              />
            </Campo>
            <Campo id="fin-cidade" label="Cidade">
              <input id="fin-cidade" value={cidade} readOnly tabIndex={-1} placeholder="Vem do CEP" className={`${INPUT} border-zinc-800 text-zinc-400`} />
            </Campo>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Campo id="fin-rua" label="Rua" obrigatorio erro={erros.rua}>
              <input {...inp("rua")} maxLength={120} />
            </Campo>
            <Campo id="fin-numero" label="Número" obrigatorio erro={erros.numero}>
              <input {...inp("numero")} maxLength={20} placeholder="Ou S/N" />
            </Campo>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Campo id="fin-complemento" label="Complemento" erro={erros.complemento}>
              <input {...inp("complemento")} maxLength={120} />
            </Campo>
            <Campo id="fin-bairro" label="Bairro" obrigatorio erro={erros.bairro}>
              <input {...inp("bairro")} maxLength={120} />
            </Campo>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Campo id="fin-valor" label="Mensalidade (R$)" obrigatorio erro={erros.valor}>
              <input {...inp("valor")} type="number" step="0.01" min="1" />
            </Campo>
            <Campo id="fin-meses" label="Duração do contrato (meses)" obrigatorio erro={erros.meses}>
              <input {...inp("meses")} type="number" min="1" max="24" />
            </Campo>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Campo id="fin-primeiroVenc" label="Primeiro vencimento" obrigatorio erro={erros.primeiroVenc} dica="As outras vencem no mesmo dia, mês a mês.">
              <input {...inp("primeiroVenc")} type="date" min={hoje} />
            </Campo>
            <Campo id="fin-forma" label="Forma de pagamento" erro={erros.forma}>
              <select
                id="fin-forma"
                value={form.forma}
                onChange={(e) => mudar("forma", e.target.value as FormaPagamento)}
                className={`${INPUT} ${erros.forma ? "border-rose-500/70" : "border-zinc-800"}`}
              >
                {FORMAS_PAGAMENTO.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </Campo>
          </div>

          {isAdmin && (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <Campo id="fin-juros" label="Juros ao mês (%)" obrigatorio erro={erros.juros}>
                  <input {...inp("juros")} type="number" step="0.01" min="0" max="10" />
                </Campo>
                <Campo id="fin-multa" label="Multa por atraso (%)" obrigatorio erro={erros.multa}>
                  <input {...inp("multa")} type="number" step="0.01" min="0" max="20" />
                </Campo>
              </div>
              <Campo id="fin-descricao" label="Descrição das cobranças" erro={erros.descricao} dica="Aparece no boleto e na fatura do cliente. Altere só se precisar.">
                <textarea {...inp("descricao")} rows={2} maxLength={500} />
              </Campo>
              <Campo id="fin-sinalId" label="Sinal já pago" erro={erros.sinalId} dica={sinais ? "O sinal fica ligado ao cliente." : "Código do sinal no painel financeiro. Deixe vazio se não pagou sinal."}>
                {sinais ? (
                  <select {...inp("sinalId")}>
                    <option value="">Não pagou sinal</option>
                    {sinais.map((s) => <option key={s.id} value={s.id}>{s.rotulo}</option>)}
                  </select>
                ) : (
                  <input {...inp("sinalId")} placeholder="Não pagou sinal" />
                )}
              </Campo>
            </>
          )}

          <Campo id="fin-obs" label="Observação" erro={erros.obs}>
            <textarea {...inp("obs")} rows={2} maxLength={400} placeholder="Ex.: pagou sinal de R$ 300 em 20/11" />
          </Campo>

          {resumo && <p className="rounded-md border border-zinc-800 bg-zinc-900/60 px-3 py-2 text-xs text-zinc-300">{resumo}</p>}
        </form>

        {geral && (
          <div role="alert" className={`mx-5 mb-3 flex flex-wrap items-center gap-3 rounded-md border px-3 py-2.5 text-sm ${corGeral}`}>
            <p className="min-w-0 flex-1 font-medium">{geral.msg}</p>
            {pendente && !verPendente && (
              <button type="button" onClick={() => setVerPendente(true)} className="rounded-md border border-zinc-700 px-3 py-1.5 text-xs text-zinc-200 hover:border-zinc-500">
                Ver o link
              </button>
            )}
            {(geral.tipo === "tentar" || geral.tipo === "aguardar") && (
              <button
                type="button"
                onClick={() => void enviar()}
                disabled={enviando || aguardando}
                className="rounded-md bg-zinc-100 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-white disabled:opacity-50"
              >
                {aguardando ? "Aguarde…" : "Tentar de novo"}
              </button>
            )}
          </div>
        )}

        <footer className="flex items-center justify-between gap-2 border-t border-zinc-800 px-5 py-3">
          <button type="button" onClick={pedirSaida} disabled={enviando} className="rounded-md px-3 py-2 text-sm text-zinc-400 hover:text-zinc-200 disabled:opacity-40">
            Cancelar cadastro
          </button>
          <button
            type="submit"
            form="cadastro-financeiro-form"
            disabled={enviando || bloqueado || aguardando}
            className="rounded-md bg-emerald-500 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-400 disabled:opacity-50"
          >
            {enviando ? "Cadastrando…" : "Cadastrar e marcar ganho"}
          </button>
        </footer>

        {enviando && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 rounded-xl bg-zinc-950/85" role="status" aria-live="assertive">
            <Loader2 size={28} className="animate-spin text-[#f5c518]" />
            <p className="text-sm font-semibold text-zinc-100">Cadastrando…</p>
            <p className="text-xs text-zinc-400">Não feche esta tela. Pode levar alguns segundos.</p>
          </div>
        )}

        {confirmarSaida && (
          <div className="absolute inset-0 z-20 flex items-center justify-center rounded-xl bg-zinc-950/85 p-4" role="alertdialog" aria-modal="true" aria-labelledby="cadastro-financeiro-sair">
            <div className="w-full max-w-sm rounded-lg border border-zinc-700 bg-zinc-900 p-4 shadow-xl">
              <p id="cadastro-financeiro-sair" className="text-sm font-medium text-zinc-100">Cancelar o cadastro? Os dados preenchidos serão perdidos.</p>
              {pendente && (
                <p className="mt-2 text-xs text-amber-200">
                  O cliente{pendente.numero != null ? ` #${pendente.numero}` : ""} já foi criado no financeiro. Se sair agora, o lead não fica como Negócio ganho.
                </p>
              )}
              <div className="mt-4 flex justify-end gap-2">
                <button type="button" autoFocus onClick={() => setConfirmarSaida(false)} className="rounded-md bg-emerald-500 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-400">
                  Continuar preenchendo
                </button>
                <button type="button" onClick={onCancelar} className="rounded-md border border-rose-500/40 px-3 py-2 text-sm text-rose-200 hover:border-rose-500/70">
                  Cancelar cadastro
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {pendente && verPendente && (
        <LinkPagamentoDialog
          numero={pendente.numero}
          link={pendente.link}
          onFechar={() => setVerPendente(false)}
          pendente={{ mensagem: pendente.mensagem, tentando: enviando, onTentarDeNovo: () => void enviar() }}
        />
      )}
    </div>
  );
}
