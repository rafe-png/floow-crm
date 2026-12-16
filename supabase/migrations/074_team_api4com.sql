-- floow CRM — 074: integração API4COM (ligação por TELEFONE/PSTN) POR USUÁRIO.
-- Rodar no SQL Editor. Idempotente.
--
-- Guarda, por membro do time, as credenciais da API4COM pra originar ligação
-- telefônica (click-to-call) e registrar o webhook de status. É SEGREDO: mesma
-- trava da team_zapi — RLS SEM policy de client (ninguém lê pela anon key). Só o
-- service_role (rotas server: originar chamada, webhook, config admin) acessa.
--
-- Fluxo: o admin cola, por vendedor, o TOKEN de acesso da API4COM (o "nunca expira"
-- do portal → vai no header Authorization, SEM "Bearer") + o RAMAL (extension) do
-- usuário. A rota de originar usa esses dois pra POST /calls; o webphone embutido usa
-- o token pra buscar as credenciais SIP (domain/ramal/senha) na hora.
create table if not exists team_api4com (
  team_member_id uuid primary key references team_members(id) on delete cascade,
  access_token text,                        -- token de acesso da API4COM (Authorization, sem Bearer)
  extension text,                           -- ramal do usuário na API4COM (ex. "1012")
  webhook_registered boolean not null default false,  -- se o PATCH /integrations já foi feito p/ esse user
  updated_at timestamptz not null default now()
);

alter table team_api4com enable row level security;
-- Proposital: NENHUMA policy. Com RLS ativo e sem policy, o client (anon/authenticated)
-- não lê nem escreve. Apenas service_role (que ignora RLS) — usado nas rotas server.
