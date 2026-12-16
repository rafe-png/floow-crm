-- floow CRM — 063: temperatura / reaquecimento de leads.
-- `last_inbound_at` = última vez que o LEAD mandou mensagem (carimbado em tempo real
-- pelo webhook da Z-API). A temperatura do lead é medida por esse tempo (ou pela
-- entrada, se ele nunca respondeu). Quando um lead em "Reaquecimento" (sem_resposta)
-- responde, o webhook o traz de volta pra Entrada quente.
-- Rodar no SQL Editor. Idempotente.

alter table leads add column if not exists last_inbound_at timestamptz;

-- Backfill: usa a entrada como base inicial (temperatura já funciona de cara).
update leads set last_inbound_at = created_at where last_inbound_at is null;
