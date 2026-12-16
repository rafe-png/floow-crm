-- floow CRM — 073: nome do contato SALVO no WhatsApp por lead (match da extensão).
-- Rodar no SQL Editor. Idempotente.
--
-- Complementa a 072 (wa_lid). Em alguns contatos salvos, o WhatsApp Web não expõe
-- NEM o telefone NEM o @lid no DOM — só o NOME salvo no cabeçalho (ex.: "Sivaldo |
-- #141 | Injecal"). Este campo guarda esse nome exato: a extensão grava ao
-- "Vincular este contato", e o match automático reconhece a conversa pelo nome exato
-- (seguro — não é adivinhação por homônimo, é o nome que você mesmo vinculou).

alter table leads add column if not exists wa_contact_name text;
create index if not exists leads_wa_contact_name on leads (wa_contact_name) where wa_contact_name is not null;
