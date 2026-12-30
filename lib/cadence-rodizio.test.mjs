// Testes do rodízio da cadência. Rodar: node --test lib/cadence-rodizio.test.mjs
// (Node 22.18+ / 24 lê o .ts direto, sem build.)
import { test } from "node:test";
import assert from "node:assert/strict";
import { distribuirRodizio } from "./cadence-rodizio.ts";

const conta = (as) => as.reduce((m, a) => ({ ...m, [a.sdr]: (m[a.sdr] ?? 0) + 1 }), {});
const leads = (n, dono = () => null) =>
  Array.from({ length: n }, (_, i) => ({ id: `l${i}`, sdr_responsavel: dono(i) }));

test("nenhum SDR marcado → não atribui nada", () => {
  assert.deepEqual(distribuirRodizio(leads(10), []), []);
  assert.deepEqual(distribuirRodizio(leads(10), ["", "  "]), []);
});

test("1 marcado → todos os leads vão pra ele, inclusive os que já eram dele", () => {
  const as = distribuirRodizio(leads(7, (i) => (i % 2 ? "Mari" : "Leo")), ["Mari"]);
  assert.equal(as.length, 7);
  assert.deepEqual(conta(as), { Mari: 7 });
});

test("só os marcados recebem (quem ficou de fora não entra)", () => {
  const as = distribuirRodizio(leads(183, (i) => ["Rafe", "Mari", "Larissa", "Leo"][i % 4]), [
    "Mari",
    "Leo",
  ]);
  assert.equal(as.length, 183);
  assert.deepEqual(Object.keys(conta(as)).sort(), ["Leo", "Mari"]);
});

test("leads sem dono: divisão equilibrada (diferença máxima de 1)", () => {
  const c = conta(distribuirRodizio(leads(183), ["Rafe", "Mari", "Larissa"]));
  assert.deepEqual(c, { Rafe: 61, Mari: 61, Larissa: 61 });
  const c2 = conta(distribuirRodizio(leads(10), ["Rafe", "Mari", "Larissa"]));
  assert.equal(Math.max(...Object.values(c2)) - Math.min(...Object.values(c2)), 1);
});

test("donos misturados entre os marcados: segue equilibrado e ninguém recebe o próprio lead", () => {
  const nomes = ["Rafe", "Mari", "Larissa", "Leo"];
  const ls = leads(183, (i) => nomes[i % 4]);
  const as = distribuirRodizio(ls, nomes);
  const v = Object.values(conta(as));
  assert.ok(Math.max(...v) - Math.min(...v) <= 1, JSON.stringify(conta(as)));
  for (const [i, a] of as.entries()) assert.notEqual(a.sdr, ls[i].sdr_responsavel);
});

test("todos os leads são de um dos 2 marcados → vão todos pro outro (não devolve ao dono)", () => {
  const as = distribuirRodizio(leads(20, () => "Mari"), ["Mari", "Leo"]);
  assert.deepEqual(conta(as), { Leo: 20 });
});

test("nome repetido na lista de marcados não ganha cota dobrada", () => {
  const c = conta(distribuirRodizio(leads(10), ["Mari", "Mari", "Leo"]));
  assert.deepEqual(c, { Mari: 5, Leo: 5 });
});

test("mantém a ordem e um resultado por lead", () => {
  const ls = leads(5);
  assert.deepEqual(
    distribuirRodizio(ls, ["A", "B"]).map((a) => a.leadId),
    ls.map((l) => l.id),
  );
});
