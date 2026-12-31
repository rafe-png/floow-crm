// Testes do corpo enviado ao operacional e da assinatura da ponte. Sem rede de verdade.
// Rodar: node --test lib/operacional/cliente.test.mjs   (Node 24 lê o .ts direto)
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { registerHooks } from "node:module";

// O código do app importa "../types" sem extensão (padrão do Next); aqui completamos com .ts.
registerHooks({
  resolve(spec, ctx, next) {
    try { return next(spec, ctx); }
    catch (e) { if (spec.startsWith(".") && !/\.[a-z]+$/i.test(spec)) return next(spec + ".ts", ctx); throw e; }
  },
});
const { montarClienteOperacional, arroba, whatsappComPais, cnpjFormatado } = await import("./cliente.ts");
const { enviarClienteOperacional, enderecoOperacional, operacionalConfigurado } = await import("./ponte.ts");

const LEAD = {
  id: "11111111-1111-4111-8111-000000000001",
  nome: "Maria Decisora", empresa: "Use Marca", instagram: "@usemarca", segmento: "moda_feminina",
  telefone: "5562999990000", cidade: "Goiânia", estado: "GO", valor: 1397,
  observacoes: "Quer começar em janeiro", sdr_responsavel: "Mari", closer_responsavel: "Rafe",
  experiencia: "1_5anos", situacao: "com_sem_demanda", canal_vendas: "loja", estoque: "medio",
  historico: "ja_fez", estrutura: "1_vendedor", bant_budget: "tem_verba", bant_authority: "decisor",
  bant_need: "alta", bant_timing: "agora",
  created_at: "2026-12-01T17:20:00.000Z", data_agendamento: "2026-12-05T13:00:00.000Z", local: "online",
  ganho_em: "2026-12-30T14:00:00.000Z", fonte: "meta_ads", utm_campaign: "Campanha Black",
  criativo_codigo: null, criativo_codigo_txt: "V7V3",
};
const DADOS = { email: "contato@marca.com", telefone: "62999991111", valor: 1500, meses: 6, forma: "PIX", primeiroVenc: "2027-01-10", cpfCnpj: "11222333000181", obs: "Pagou sinal" };

test("corpo completo no formato combinado", () => {
  const m = montarClienteOperacional(LEAD, 223, DADOS);
  assert.equal(m.ok, true);
  assert.deepEqual(m.corpo, {
    leadId: LEAD.id, codigo: 223, decisor: "Maria Decisora", marca: "Use Marca", instagram: "usemarca",
    segmento: "moda_feminina", segmentoRotulo: "Moda feminina",
    cnpj: "11.222.333/0001-81",
    contato: { whatsapp: "5562999991111", email: "contato@marca.com" },
    cidade: "Goiânia", uf: "GO", obsCadastro: "Pagou sinal",
    contrato: { mensalidade: 1500, meses: 6, formaPagamento: "pix", primeiroVencimento: "2027-01-10", dataGanho: "2026-12-30" },
    venda: { closer: "Rafe", sdr: "Mari" },
    diagnostico: {
      canalVendas: "Loja", nivelEstoque: "Médio", historicoTrafego: "Já fez tráfego", estruturaComercial: "1 vendedor dedicado",
      experienciaSituacao: "1 a 5 anos · Com clientes, sem demanda", orcamento: "Tem verba definida", autoridade: "É o decisor",
      necessidade: "Alta", urgencia: "Quer começar já", obsComercial: "Quer começar em janeiro",
    },
    historico: {
      entradaLead: "2026-12-01T17:20:00.000Z", reuniaoData: "2026-12-05T13:00:00.000Z", reuniaoLocal: "Online",
      linkConversas: `https://crm.floowdigital.com/kanban?lead=${LEAD.id}`,
    },
    origem: { fonte: "anuncio", campanha: "Campanha Black", criativo: "V7V3" },
  });
});

test("nunca vão: endereço, razão social, CPF e texto das conversas", () => {
  const m = montarClienteOperacional(LEAD, 223, { ...DADOS, cpfCnpj: "123.456.789-09", razaoSocial: "Razão LTDA", cep: "74000000", rua: "Rua A", numero: "10", bairro: "Centro" });
  const texto = JSON.stringify(m.corpo);
  for (const proibido of ["12345678909", "123.456.789-09", "Razão LTDA", "74000000", "Rua A", "Centro", "cnpj", "cep", "rua"]) assert.ok(!texto.includes(proibido), proibido);
});

test("reenvio (sem os dados do formulário): vão só os dados do lead, sem campos vazios", () => {
  const m = montarClienteOperacional(LEAD, 223);
  assert.equal(m.ok, true);
  assert.deepEqual(m.corpo.contato, { whatsapp: "5562999990000" });
  assert.deepEqual(m.corpo.contrato, { mensalidade: 1397, dataGanho: "2026-12-30" });
  assert.equal("cnpj" in m.corpo, false); assert.equal("obsCadastro" in m.corpo, false);
});

test("lead mínimo: só os 7 obrigatórios + o que sempre existe; nada de null ou texto vazio", () => {
  const vazio = Object.fromEntries(Object.keys(LEAD).map((k) => [k, null]));
  const lead = { ...vazio, id: LEAD.id, nome: "Ana", empresa: "Marca X", instagram: "marcax", segmento: "pijamas", telefone: "", created_at: LEAD.created_at };
  const m = montarClienteOperacional(lead, 300, {}, new Date("2027-01-02T12:00:00Z"));
  assert.deepEqual(m.corpo, {
    leadId: LEAD.id, codigo: 300, decisor: "Ana", marca: "Marca X", instagram: "marcax", segmento: "pijamas", segmentoRotulo: "Pijamas",
    contrato: { dataGanho: "2027-01-02" },
    historico: { entradaLead: LEAD.created_at, linkConversas: `https://crm.floowdigital.com/kanban?lead=${LEAD.id}` },
  });
  assert.ok(!JSON.stringify(m.corpo).includes("null"));
});

test("faltando campo obrigatório: não monta e diz o que falta", () => {
  assert.deepEqual(montarClienteOperacional({ ...LEAD, instagram: "-", empresa: " " }, 223, DADOS), { ok: false, faltando: ["marca", "instagram"] });
  assert.deepEqual(montarClienteOperacional(LEAD, null, DADOS), { ok: false, faltando: ["codigo"] });
  assert.deepEqual(montarClienteOperacional({ ...LEAD, segmento: null }, 223, DADOS), { ok: false, faltando: ["segmento", "segmentoRotulo"] });
});

test("forma de pagamento, fonte e data do ganho", () => {
  const forma = (f) => montarClienteOperacional(LEAD, 1, { ...DADOS, forma: f }).corpo.contrato.formaPagamento;
  assert.deepEqual([forma("PIX"), forma("BOLETO"), forma("CREDIT_CARD"), forma("UNDEFINED")], ["pix", "boleto", "cartao", undefined]);
  const fonte = (f) => montarClienteOperacional({ ...LEAD, fonte: f }, 1, DADOS).corpo.origem.fonte;
  assert.deepEqual([fonte("meta_ads"), fonte("indicacao"), fonte("outbound"), fonte("instagram"), fonte("outro")], ["anuncio", "indicacao", "prospeccao", undefined, undefined]);
  // ganho às 01h UTC do dia 31 ainda é dia 30 em São Paulo
  assert.equal(montarClienteOperacional({ ...LEAD, ganho_em: "2026-12-31T01:00:00Z" }, 1, DADOS).corpo.contrato.dataGanho, "2026-12-30");
  // criativo só numérico
  assert.equal(montarClienteOperacional({ ...LEAD, criativo_codigo_txt: null, criativo_codigo: 8 }, 1, DADOS).corpo.origem.criativo, "8");
});

test("auxiliares: arroba, WhatsApp com 55 e CNPJ", () => {
  assert.deepEqual(["@marca", "https://www.instagram.com/marca/", "instagram.com/marca?igsh=1", " marca ", "-", "", null].map(arroba), ["marca", "marca", "marca", "marca", null, null, null]);
  assert.deepEqual(["62999990000", "(62) 99999-0000", "5562999990000", "556233330000", "6233330000", "99990000", ""].map(whatsappComPais),
    ["5562999990000", "5562999990000", "5562999990000", "556233330000", "556233330000", null, null]);
  assert.deepEqual(["11.222.333/0001-81", "11222333000181", "12345678909", ""].map(cnpjFormatado), ["11.222.333/0001-81", "11.222.333/0001-81", null, null]);
});

test("ponte: sem segredo não chama ninguém; com segredo assina ts + '.' + corpo e vai para o endereço do Gestão", async () => {
  const antes = { fetch: globalThis.fetch, seg: process.env.PONTE_OPERACIONAL_SEGREDO, url: process.env.OPERACIONAL_PONTE_URL };
  const chamadas = [];
  globalThis.fetch = async (url, opc) => { chamadas.push({ url: String(url), opc }); return new Response(JSON.stringify({ ok: true, jaExistia: false }), { status: 200 }); };
  try {
    delete process.env.PONTE_OPERACIONAL_SEGREDO; delete process.env.OPERACIONAL_PONTE_URL;
    assert.equal(operacionalConfigurado(), false);
    assert.equal((await enviarClienteOperacional({ a: 1 })).status, 503);
    assert.equal(chamadas.length, 0);

    const segredo = "a".repeat(64);
    process.env.PONTE_OPERACIONAL_SEGREDO = segredo;
    assert.equal(enderecoOperacional(), "https://agenda-floow-01.vercel.app/api/crm/novo-cliente");
    const corpo = montarClienteOperacional(LEAD, 223, DADOS).corpo;
    const r = await enviarClienteOperacional(corpo);
    assert.deepEqual(r, { status: 200, corpo: { ok: true, jaExistia: false } });
    const { url, opc } = chamadas[0];
    assert.equal(url, "https://agenda-floow-01.vercel.app/api/crm/novo-cliente");
    assert.equal(opc.method, "POST");
    assert.equal(opc.body, JSON.stringify(corpo));
    assert.match(opc.headers["x-ponte-ts"], /^\d{13}$/);
    assert.equal(opc.headers["x-ponte-assinatura"], crypto.createHmac("sha256", segredo).update(`${opc.headers["x-ponte-ts"]}.${opc.body}`).digest("hex"));

    globalThis.fetch = async () => { throw new Error("rede caiu"); };
    assert.equal((await enviarClienteOperacional(corpo)).status, 0);   // nunca lança
  } finally {
    globalThis.fetch = antes.fetch;
    if (antes.seg === undefined) delete process.env.PONTE_OPERACIONAL_SEGREDO; else process.env.PONTE_OPERACIONAL_SEGREDO = antes.seg;
    if (antes.url === undefined) delete process.env.OPERACIONAL_PONTE_URL; else process.env.OPERACIONAL_PONTE_URL = antes.url;
  }
});
