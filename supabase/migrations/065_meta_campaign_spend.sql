-- floow CRM — 065: gasto da Meta POR CAMPANHA / CONJUNTO / ANÚNCIO (nível anúncio).
-- Rodar no SQL Editor. Idempotente.
--
-- Até aqui tínhamos gasto por DIA (033, nível conta) e por CRIATIVO (038, código do
-- nome do anúncio). Esta tabela guarda o gasto diário por anúncio COM nome+id de
-- campanha e conjunto — base do painel "Campanhas" (campanha → conjunto → anúncio),
-- cruzado com o funil real do CRM (leads.campaign_id / utm_campaign) pra ROAS real.
--
-- Preenchida por /api/meta/sync (fetchDailyCampaignInsights, insights level=ad).
-- Chave: (day, ad_id) — 1 linha por anúncio por dia.

create table if not exists meta_campaign_spend_daily (
  day date not null,
  campaign_id text not null default '',
  campaign_name text,
  adset_id text not null default '',
  adset_name text,
  ad_id text not null,
  ad_name text,
  spend numeric not null default 0,
  leads int not null default 0,        -- conversas/leads atribuídos ao anúncio pela Meta
  impressions int not null default 0,
  clicks int not null default 0,
  updated_at timestamptz not null default now(),
  primary key (day, ad_id)
);

create index if not exists meta_campaign_spend_campaign_idx on meta_campaign_spend_daily (campaign_id);
create index if not exists meta_campaign_spend_day_idx on meta_campaign_spend_daily (day);

-- Realtime (a UI atualiza sozinha quando a sync grava).
alter table meta_campaign_spend_daily replica identity full;
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and tablename = 'meta_campaign_spend_daily'
  ) then
    alter publication supabase_realtime add table meta_campaign_spend_daily;
  end if;
end $$;

-- RLS: leitura pra autenticado; escrita só service_role (a rota /api/meta/sync).
alter table meta_campaign_spend_daily enable row level security;
drop policy if exists "auth read meta campaign spend" on meta_campaign_spend_daily;
create policy "auth read meta campaign spend" on meta_campaign_spend_daily
  for select using (auth.role() = 'authenticated');
