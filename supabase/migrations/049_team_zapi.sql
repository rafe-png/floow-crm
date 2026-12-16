-- floow CRM — 049: integração WhatsApp/Z-API POR USUÁRIO (sai do env pro banco).
-- Rodar no SQL Editor. Idempotente.
--
-- Guarda, por membro do time: número WhatsApp conectado (roteamento dos leads do
-- anúncio) + credenciais do Z-API (envio de áudio pela extensão). São SEGREDOS:
-- a tabela tem RLS SEM policy de client → ninguém lê pela anon key. Só o
-- service_role (webhook, send-audio, rotas admin) acessa. Substitui os env
-- WHATSAPP_NUMBER_MAP e ZAPI_INSTANCES (que seguem como fallback no código).
create table if not exists team_zapi (
  team_member_id uuid primary key references team_members(id) on delete cascade,
  whatsapp_number text,   -- número conectado no Z-API (só dígitos; roteia leads pra esse membro)
  instance_id text,       -- Z-API instanceId
  token text,             -- Z-API token
  client_token text,      -- Z-API Client-Token (Account Security Token)
  updated_at timestamptz not null default now()
);

alter table team_zapi enable row level security;
-- Proposital: NENHUMA policy. Com RLS ativo e sem policy, o client (anon/authenticated)
-- não lê nem escreve. Apenas service_role (que ignora RLS) — usado nas rotas server.
