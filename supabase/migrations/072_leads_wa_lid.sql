-- floow CRM — 072: @lid do WhatsApp por lead (pra extensão casar contatos SALVOS).
-- Rodar no SQL Editor. Idempotente.
--
-- Quando você SALVA o contato de um cliente no WhatsApp, o WhatsApp Web passa a
-- usar o @lid (ID de privacidade) na conversa, em vez do telefone — e o nome salvo
-- some do cabeçalho. Aí a extensão perde o vínculo (não acha o telefone nem o nome).
-- Este campo guarda o @lid aprendido: a extensão grava ao "Vincular este contato",
-- e o match automático passa a reconhecer a conversa salva pelo @lid.

alter table leads add column if not exists wa_lid text;
create index if not exists leads_wa_lid on leads (wa_lid) where wa_lid is not null;
