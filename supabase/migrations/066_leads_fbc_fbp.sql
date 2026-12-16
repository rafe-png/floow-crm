-- floow CRM — 066: colunas de MATCH do Meta (CAPI) na tabela leads.
-- Rodar no SQL Editor. Idempotente.
--
-- A 064 adicionou utm/campaign/canal/fbclid, mas o webhook também cola no lead o
-- contexto completo da ponte de clique: fbc, fbp e ip/user-agent do visitante.
-- Sem estas colunas o INSERT do lead do WhatsApp FALHA (coluna inexistente) — o
-- clique é marcado como usado mas o lead não é criado.
--
-- fbc/fbp = cookies do Pixel (os sinais mais fortes de correspondência no CAPI).
-- client_ip_address/client_user_agent = reforço de match server-side.

alter table leads add column if not exists fbc text;
alter table leads add column if not exists fbp text;
alter table leads add column if not exists client_ip_address text;
alter table leads add column if not exists client_user_agent text;
