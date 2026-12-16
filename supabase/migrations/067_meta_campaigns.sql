-- floow CRM — 067: status + orçamento das campanhas da Meta (painel tipo UTMIFY).
-- Rodar no SQL Editor. Idempotente.
--
-- Os dados de GASTO (065) não trazem status nem orçamento da campanha. Esta tabela
-- guarda status (ACTIVE/PAUSED/…), nome e orçamento (diário/vitalício, já em reais),
-- preenchida por /api/meta/sync (fetchCampaignMeta, endpoint /campaigns). Usada no
-- painel Campanhas pros filtros (ativas) e colunas (orçamento).

create table if not exists meta_campaigns (
  campaign_id text primary key,
  name text,
  effective_status text,              -- ACTIVE, PAUSED, CAMPAIGN_PAUSED, ARCHIVED, …
  daily_budget numeric,               -- orçamento diário (R$) — null em campanha ABO (budget no conjunto)
  lifetime_budget numeric,            -- orçamento vitalício (R$) — null se não usa
  updated_at timestamptz not null default now()
);

-- Caso a tabela já exista de uma versão anterior (sem orçamento):
alter table meta_campaigns add column if not exists daily_budget numeric;
alter table meta_campaigns add column if not exists lifetime_budget numeric;

alter table meta_campaigns replica identity full;
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and tablename = 'meta_campaigns'
  ) then
    alter publication supabase_realtime add table meta_campaigns;
  end if;
end $$;

alter table meta_campaigns enable row level security;
drop policy if exists "auth read meta campaigns" on meta_campaigns;
create policy "auth read meta campaigns" on meta_campaigns
  for select using (auth.role() = 'authenticated');
