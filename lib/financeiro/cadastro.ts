// Formulário de cadastro do cliente no financeiro (ao marcar ganho): tipos, valores iniciais e
// validação no navegador. Sem nada de servidor aqui: pode ser importado por componentes "use client".
// As regras espelham as do financeiro (functions/_cadastro.js); o servidor continua sendo a palavra final.

export type FormaPagamento = "UNDEFINED" | "BOLETO" | "PIX" | "CREDIT_CARD";

export const FORMAS_PAGAMENTO: { value: FormaPagamento; label: string }[] = [
  { value: "UNDEFINED", label: "Cliente escolhe (boleto, Pix ou cartão)" },
  { value: "BOLETO", label: "Boleto" },
  { value: "PIX", label: "Pix" },
  { value: "CREDIT_CARD", label: "Cartão" },
];

export const DESCRICAO_PADRAO =
  "Pagamento referente ao programa de aceleração digital realizado pela Floow Digital LTDA";

/** Campos do formulário, todos como texto (do jeito que estão nos inputs). */
export type CadastroForm = {
  marca: string;
  responsavel: string;
  cpfCnpj: string;
  email: string;
  telefone: string;
  valor: string;
  meses: string;
  forma: FormaPagamento;
  primeiroVenc: string;
  razaoSocial: string;
  cep: string;
  rua: string;
  numero: string;
  complemento: string;
  bairro: string;
  obs: string;
  // só admin
  juros: string;
  multa: string;
  descricao: string;
  sinalId: string;
};

export type CampoCadastro = keyof CadastroForm;
export type ErrosCadastro = Partial<Record<CampoCadastro, string>>;

/** Ordem em que os campos aparecem na tela (para focar o primeiro com erro). */
export const ORDEM_CAMPOS: CampoCadastro[] = [
  "marca", "responsavel", "cpfCnpj", "telefone", "email", "razaoSocial", "cep", "rua", "numero",
  "complemento", "bairro", "valor", "meses", "primeiroVenc", "forma", "juros", "multa", "descricao",
  "sinalId", "obs",
];
const CAMPOS_ADMIN: CampoCadastro[] = ["juros", "multa", "descricao", "sinalId"];

/** Sinal já pago que o admin pode ligar ao cliente (a lista vem de fora; opcional). */
export type SinalLivre = { id: string; rotulo: string };

export type CadastroOk = { ok: true; numero: number; link: string | null; retomado?: boolean };
export type CadastroErro = {
  ok: false;
  erro: string;
  codigo: string;
  campos?: Record<string, string>;
  numero?: number | null;
  link?: string | null;
};
export type CadastroResposta = CadastroOk | CadastroErro;

export type ConsultaDados = Partial<Record<
  "razaoSocial" | "fantasia" | "situacao" | "cep" | "rua" | "numero" | "complemento" | "bairro" | "cidade" | "uf",
  string | null
>>;

export const soDigitos = (v: string | null | undefined) => String(v ?? "").replace(/\D/g, "");

/** Telefone do lead sem o 55 do país: sobra DDD + número. */
export function telefoneSemPais(telefone: string | null | undefined): string {
  const d = soDigitos(telefone);
  return d.length >= 12 && d.startsWith("55") ? d.slice(2) : d;
}

/** Hoje em AAAA-MM-DD no fuso de São Paulo (o mesmo que o financeiro usa para validar). */
export function hojeSP(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
}

export function formInicial(
  lead: { empresa?: string | null; nome?: string | null; telefone?: string | null; valor?: number | null },
  valorInicial?: number | null,
): CadastroForm {
  const valor = valorInicial ?? lead.valor ?? null;
  return {
    marca: (lead.empresa ?? "").trim(),
    responsavel: (lead.nome ?? "").trim(),
    cpfCnpj: "",
    email: "",
    telefone: telefoneSemPais(lead.telefone),
    valor: valor != null && valor > 0 ? String(valor) : "",
    meses: "6",
    forma: "UNDEFINED",
    primeiroVenc: "",
    razaoSocial: "",
    cep: "",
    rua: "",
    numero: "",
    complemento: "",
    bairro: "",
    obs: "",
    juros: "2",
    multa: "5",
    descricao: DESCRICAO_PADRAO,
    sinalId: "",
  };
}

const numero = (v: string) => Number(String(v).replace(",", "."));

export function validarCadastro(f: CadastroForm, isAdmin: boolean): ErrosCadastro {
  const e: ErrosCadastro = {};
  const doc = soDigitos(f.cpfCnpj), fone = soDigitos(f.telefone), cep = soDigitos(f.cep);
  const email = f.email.trim();
  const valor = numero(f.valor), meses = Number(f.meses);

  if (f.marca.trim().length < 2) e.marca = "Informe o nome da marca.";
  if (!f.responsavel.trim()) e.responsavel = "Informe o nome do responsável.";
  if (doc.length !== 11 && doc.length !== 14) e.cpfCnpj = "CPF (11 números) ou CNPJ (14 números) inválido.";
  if (!fone) e.telefone = "Informe o WhatsApp.";
  else if (fone.length < 10 || fone.length > 11) e.telefone = "WhatsApp inválido: use DDD + número.";
  if (!email) e.email = "Informe o e-mail.";
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) e.email = "E-mail inválido.";
  if (!f.razaoSocial.trim()) e.razaoSocial = "Informe o nome completo (razão social ou nome da pessoa).";
  if (cep.length !== 8) e.cep = "CEP inválido: são 8 números.";
  if (!f.rua.trim()) e.rua = "Informe a rua.";
  if (!f.numero.trim()) e.numero = "Informe o número (ou S/N).";
  if (!f.bairro.trim()) e.bairro = "Informe o bairro.";
  if (!(valor > 0)) e.valor = "Informe o valor da mensalidade.";
  if (!Number.isInteger(meses) || meses < 1 || meses > 24) e.meses = "Duração do contrato: de 1 a 24 meses.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.primeiroVenc)) e.primeiroVenc = "Informe a data do primeiro vencimento.";
  else if (f.primeiroVenc < hojeSP()) e.primeiroVenc = "O primeiro vencimento não pode ser no passado.";

  if (isAdmin) {
    const juros = numero(f.juros), multa = numero(f.multa);
    if (f.juros.trim() === "" || !(juros >= 0 && juros <= 10)) e.juros = "Juros ao mês: de 0% a 10%.";
    if (f.multa.trim() === "" || !(multa >= 0 && multa <= 20)) e.multa = "Multa: de 0% a 20%.";
    if (f.descricao.trim().length > 500) e.descricao = "Descrição muito longa (máximo 500 caracteres).";
    if (f.sinalId.trim() && !/^[a-z0-9_-]+$/i.test(f.sinalId.trim())) e.sinalId = "Sinal inválido.";
  }
  return e;
}

/** Corpo `dados` de POST /api/financeiro/cadastro. Os campos de admin só vão para quem é admin. */
export function dadosParaEnvio(f: CadastroForm, isAdmin: boolean): Record<string, string | number> {
  const dados: Record<string, string | number> = {
    marca: f.marca.trim(),
    responsavel: f.responsavel.trim(),
    cpfCnpj: soDigitos(f.cpfCnpj),
    email: f.email.trim(),
    telefone: soDigitos(f.telefone),
    valor: Math.round(numero(f.valor) * 100) / 100,
    meses: Number(f.meses),
    forma: f.forma,
    primeiroVenc: f.primeiroVenc,
    razaoSocial: f.razaoSocial.trim(),
    cep: soDigitos(f.cep),
    rua: f.rua.trim(),
    numero: f.numero.trim(),
    complemento: f.complemento.trim(),
    bairro: f.bairro.trim(),
    obs: f.obs.trim(),
  };
  if (isAdmin) {
    dados.juros = numero(f.juros);
    dados.multa = numero(f.multa);
    dados.descricao = f.descricao.trim();
    if (f.sinalId.trim()) dados.sinalId = f.sinalId.trim();
  }
  return dados;
}

/** Separa os erros por campo do servidor entre os que a tela mostra e os que ela não tem. */
export function errosDoServidor(campos: Record<string, string> | undefined, isAdmin: boolean) {
  const erros: ErrosCadastro = {};
  const outros: string[] = [];
  for (const [campo, msg] of Object.entries(campos ?? {})) {
    const conhecido = (ORDEM_CAMPOS as string[]).includes(campo);
    const visivel = conhecido && (isAdmin || !CAMPOS_ADMIN.includes(campo as CampoCadastro));
    if (visivel) erros[campo as CampoCadastro] = msg;
    else outros.push(msg);
  }
  return { erros, outros };
}

export const primeiroCampoComErro = (erros: ErrosCadastro): CampoCadastro | null =>
  ORDEM_CAMPOS.find((c) => erros[c]) ?? null;
