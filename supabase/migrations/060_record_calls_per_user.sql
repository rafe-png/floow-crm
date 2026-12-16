-- floow CRM — 060: controle de GRAVAÇÃO DE LIGAÇÃO por usuário (só o admin liga/desliga).
-- Default true: todo mundo grava, a menos que o admin desligue pra alguém.
-- A extensão lê essa flag; o SDR NÃO consegue alterar (RLS de escrita já é admin-only,
-- migração 016). Rodar no SQL Editor. Idempotente.

alter table team_members add column if not exists record_calls boolean not null default true;
