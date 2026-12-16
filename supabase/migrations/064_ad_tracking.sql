-- floow CRM — 064: rastreio de anúncios ponta a ponta (LP → WhatsApp → CRM).
-- A LP gera um click_id, manda o contexto do anúncio pro endpoint /api/track/click
-- (guardado em ad_clicks) e coloca o click_id na 1ª mensagem do WhatsApp. O webhook
-- lê o click_id e cola campanha/adset/anúncio/UTM/fbc/fbp no lead.
-- Rodar no SQL Editor. Idempotente.

-- Colunas de rastreio no lead (fbc/fbp/ip/ua já vieram na 061).
alter table leads add column if not exists utm_source text;
alter table leads add column if not exists utm_medium text;
alter table leads add column if not exists utm_campaign text;
alter table leads add column if not exists utm_content text;
alter table leads add column if not exists utm_term text;
alter table leads add column if not exists ad_id text;
alter table leads add column if not exists adset_id text;
alter table leads add column if not exists campaign_id text;
alter table leads add column if not exists canal text;        -- ig | fb | outro
alter table leads add column if not exists fbclid text;

-- Ponte de clique: contexto do anúncio guardado por click_id até o lead chegar.
create table if not exists ad_clicks (
  click_id text primary key,
  cod text,
  canal text,
  utm_source text, utm_medium text, utm_campaign text, utm_content text, utm_term text,
  campaign_id text, adset_id text, ad_id text,
  fbc text, fbp text, fbclid text,
  client_ip_address text, client_user_agent text, referrer text,
  used boolean not null default false,
  created_at timestamptz not null default now()
);
alter table ad_clicks enable row level security;
-- Sem policy: só o service_role (endpoint /api/track/click + webhook) lê/escreve.

create index if not exists ad_clicks_created_idx on ad_clicks (created_at desc);
