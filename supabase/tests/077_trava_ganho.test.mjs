// Teste da trava do ganho (migração 077) num Postgres descartável, em memória (PGlite). Nada de banco real.
// Rodar (o PGlite não é dependência do projeto; instale numa pasta temporária):
//   mkdir -p /tmp/pglite-077 && cd /tmp/pglite-077 && npm init -y && npm i @electric-sql/pglite
//   PGLITE_DIR=/tmp/pglite-077 node supabase/tests/077_trava_ganho.test.mjs
// O esquema abaixo é um recorte: leads e team_members só com as colunas que a trava usa, e auth.role()/auth.email()
// com a mesma definição do Supabase (leem o JWT de request.jwt.claims).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const aqui = dirname(fileURLToPath(import.meta.url));
const dirPglite = process.env.PGLITE_DIR;
if (!dirPglite) { console.log("PGLITE_DIR não definido: teste pulado (veja o cabeçalho)."); process.exit(0); }
const { PGlite } = await import(pathToFileURL(join(dirPglite, "node_modules/@electric-sql/pglite/dist/index.js")).href);
const db = new PGlite();

await db.exec(`
  create schema auth;
  create function auth.role() returns text language sql stable as $$
    select coalesce(nullif(current_setting('request.jwt.claim.role', true), ''),
      (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'))::text $$;
  create function auth.email() returns text language sql stable as $$
    select coalesce(nullif(current_setting('request.jwt.claim.email', true), ''),
      (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'email'))::text $$;
  create type lead_status as enum ('entrada','reuniao_agendada','follow_up','negocio_ganho','negocio_perdido');
  create table team_members (id serial primary key, name text, role text, email text, active boolean default true, is_admin boolean default false);
  create table leads (id serial primary key, nome text, status lead_status not null default 'entrada', valor numeric, ganho_em timestamptz);
  -- trigger BEFORE anterior (008): só carimba a data; roda antes da trava (ordem alfabética)
  create function leads_set_status_timestamps() returns trigger language plpgsql as $$
    begin if NEW.status = 'negocio_ganho' and NEW.ganho_em is null then NEW.ganho_em := now(); end if; return NEW; end $$;
  create trigger leads_set_status_timestamps_ins before insert on leads for each row execute function leads_set_status_timestamps();
  create trigger leads_set_status_timestamps_upd before update on leads for each row execute function leads_set_status_timestamps();
  insert into team_members (name, role, email, active, is_admin) values
    ('Rafe', 'Closer', 'Admin@Teste.invalid', true, true),
    ('Leo', 'Closer', 'closer@teste.invalid', true, false),
    ('Mari', 'SDR', 'sdr@teste.invalid', true, false),
    ('Chefe', 'SDR', 'adminsdr@teste.invalid', true, true),
    ('Ex', 'Closer', 'ex@teste.invalid', false, false);
`);
const sql077 = readFileSync(join(aqui, "../migrations/077_financeiro_vinculo.sql"), "utf8");
await db.exec(sql077);
await db.exec(sql077); // idempotente: roda duas vezes

const como = async (quem) => {
  const claims = quem === "servidor" ? JSON.stringify({ role: "service_role" })
    : quem === "editor" ? ""            // SQL Editor / conexão sem JWT (ou JWT já limpo: string vazia)
    : quem === "anon" ? JSON.stringify({ role: "anon" })
    : JSON.stringify({ role: "authenticated", email: quem });
  await db.query("select set_config('request.jwt.claims', $1, false)", [claims]);
};
const passa = (q, p) => db.query(q, p);
const barra = async (q, p, trecho) => {
  await assert.rejects(() => db.query(q, p), (e) => { assert.equal(e.code, "42501", e.message); assert.match(e.message, trecho); return true; });
};
const novo = async (status = "follow_up", extra = "") => {
  await como("servidor");
  return (await db.query(`insert into leads (nome, status) values ('L', $1) returning id`, [status])).rows[0].id;
};
const lead = async (id) => (await db.query("select * from leads where id = $1", [id])).rows[0];
const VINCULO = "financeiro_cliente_id = 'cus_1', financeiro_cliente_numero = 300, financeiro_cadastrado_em = now(), financeiro_cadastrado_por = 'closer@teste.invalid'";

const testes = [];
const teste = (n, f) => testes.push([n, f]);

teste("servidor (chave de serviço): marca ganho com vínculo, edita e até tira do ganho", async () => {
  const id = await novo();
  await passa(`update leads set status = 'negocio_ganho', valor = 1397, ${VINCULO} where id = $1`, [id]);
  const l = await lead(id);
  assert.equal(l.status, "negocio_ganho"); assert.equal(l.financeiro_cliente_id, "cus_1"); assert.ok(l.ganho_em);
  await passa("update leads set status = 'follow_up' where id = $1", [id]);
});
teste("SQL Editor (sem JWT, inclusive JWT vazio): passa como servidor", async () => {
  await como("editor");
  const id = (await passa("insert into leads (nome, status) values ('antigo', 'negocio_ganho') returning id")).rows[0].id;
  await passa("update leads set status = 'entrada' where id = $1", [id]);
});
teste("webhook/servidor insere lead comum; login e visitante também inserem lead que não é ganho", async () => {
  for (const q of ["servidor", "closer@teste.invalid", "sdr@teste.invalid", "anon"]) {
    await como(q);
    await passa("insert into leads (nome, status) values ('novo', 'entrada')");
    await passa("insert into leads (nome) values ('novo sem etapa')");
  }
});
teste("ninguém logado cria lead direto em ganho (Closer, admin, SDR, visitante)", async () => {
  for (const q of ["closer@teste.invalid", "admin@teste.invalid", "sdr@teste.invalid", "anon"]) {
    await como(q);
    await barra("insert into leads (nome, status) values ('x', 'negocio_ganho')", [], /cadastre o cliente no financeiro/);
  }
});
teste("login não marca ganho sem o vínculo, nem o Closer, nem o admin", async () => {
  const id = await novo();
  for (const q of ["closer@teste.invalid", "admin@teste.invalid", "sdr@teste.invalid", "adminsdr@teste.invalid"]) {
    await como(q);
    await barra("update leads set status = 'negocio_ganho' where id = $1", [id], /cadastre o cliente no financeiro/);
  }
  assert.equal((await lead(id)).status, "follow_up");
});
teste("login não grava o vínculo (nem junto com o ganho, nem sozinho, nem no insert)", async () => {
  const id = await novo();
  for (const q of ["closer@teste.invalid", "admin@teste.invalid"]) {
    await como(q);
    await barra(`update leads set status = 'negocio_ganho', ${VINCULO} where id = $1`, [id], /só é gravado pelo servidor/);
    await barra("update leads set financeiro_cliente_id = 'cus_x' where id = $1", [id], /só é gravado pelo servidor/);
    await barra("update leads set financeiro_cadastrado_por = 'eu' where id = $1", [id], /só é gravado pelo servidor/);
    await barra("insert into leads (nome, financeiro_cliente_numero) values ('x', 1)", [], /só é gravado pelo servidor/);
  }
  const l = await lead(id);
  assert.equal(l.status, "follow_up"); assert.equal(l.financeiro_cliente_id, null);
});
teste("lead com vínculo gravado pelo servidor e ainda fora do ganho: só login Closer ativo move para ganho", async () => {
  for (const [q, pode] of [["sdr@teste.invalid", false], ["adminsdr@teste.invalid", false], ["ex@teste.invalid", false], ["anon", false], ["closer@teste.invalid", true], ["ADMIN@teste.invalid", true]]) {
    const id = await novo();
    await passa(`update leads set ${VINCULO.replace("cus_1", "cus_b" + id)} where id = $1`, [id]);
    await como(q);
    if (pode) { await passa("update leads set status = 'negocio_ganho' where id = $1", [id]); assert.equal((await lead(id)).status, "negocio_ganho"); }
    else await barra("update leads set status = 'negocio_ganho' where id = $1", [id], /Só quem tem a função Closer/);
  }
});
teste("ganho é definitivo: nenhum login tira (Closer, admin, SDR), com ou sem vínculo", async () => {
  const comVinculo = await novo();
  await passa(`update leads set status = 'negocio_ganho', ${VINCULO.replace("cus_1", "cus_def")} where id = $1`, [comVinculo]);
  const antigo = await novo("negocio_ganho"); // ganho antigo, sem vínculo
  for (const id of [comVinculo, antigo]) for (const q of ["closer@teste.invalid", "admin@teste.invalid", "sdr@teste.invalid", "anon"]) {
    await como(q);
    for (const alvo of ["follow_up", "negocio_perdido", "entrada"]) await barra("update leads set status = $2 where id = $1", [id, alvo], /Ganho é definitivo/);
    assert.equal((await lead(id)).status, "negocio_ganho");
  }
});
teste("editar lead em ganho sem mudar a etapa continua funcionando (inclusive ganho antigo sem vínculo)", async () => {
  const antigo = await novo("negocio_ganho");
  const comVinculo = await novo();
  await passa(`update leads set status = 'negocio_ganho', ${VINCULO.replace("cus_1", "cus_ed")} where id = $1`, [comVinculo]);
  for (const id of [antigo, comVinculo]) for (const q of ["closer@teste.invalid", "sdr@teste.invalid"]) {
    await como(q);
    await passa("update leads set valor = 999, nome = 'editado' where id = $1", [id]);
    await passa("update leads set status = 'negocio_ganho', valor = 1000 where id = $1", [id]); // regrava a mesma etapa
    assert.equal(Number((await lead(id)).valor), 1000);
  }
});
teste("login muda etapas que não são ganho normalmente", async () => {
  const id = await novo("entrada");
  await como("sdr@teste.invalid");
  await passa("update leads set status = 'reuniao_agendada' where id = $1", [id]);
  await passa("update leads set status = 'negocio_perdido' where id = $1", [id]);
});
teste("rollback: tira a trava e mantém as colunas", async () => {
  const id = await novo();
  await como("editor");
  await db.exec(readFileSync(join(aqui, "../migrations/077_financeiro_vinculo_rollback.sql"), "utf8"));
  await como("sdr@teste.invalid");
  await passa("update leads set status = 'negocio_ganho' where id = $1", [id]);
  assert.equal((await lead(id)).financeiro_cliente_id, null);
  await como("editor");
  await db.exec(sql077); // e volta a aplicar
  await como("sdr@teste.invalid");
  await barra("update leads set status = 'follow_up' where id = $1", [id], /Ganho é definitivo/);
});

let falhas = 0;
for (const [nome, f] of testes) {
  try { await f(); console.log("ok   " + nome); }
  catch (e) { falhas++; console.log("FALHOU " + nome + "\n       " + String(e.message).split("\n").slice(0, 8).join("\n       ")); }
}
console.log(`\n${testes.length - falhas} de ${testes.length} testes passaram`);
process.exit(falhas ? 1 : 0);
