-- floow CRM — 069: status dos ANÚNCIOS da Meta (pro filtro "só ativas" cascatear).
-- Rodar no SQL Editor. Idempotente.
--
-- Guarda o status atual de cada anúncio, preenchido por /api/meta/sync (fetchAdMeta,
-- endpoint /ads). Usado no painel Campanhas pra, ao filtrar "só ativas", mostrar só
-- os anúncios ativos dentro dos conjuntos ativos das campanhas ativas.

create table if not exists meta_ads (
  ad_id text primary key,
  adset_id text,
  campaign_id text,
  name text,
  effective_status text,
  updated_at timestamptz not null default now()
);

create index if not exists meta_ads_adset_idx on meta_ads (adset_id);

alter table meta_ads replica identity full;
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and tablename = 'meta_ads'
  ) then
    alter publication supabase_realtime add table meta_ads;
  end if;
end $$;

alter table meta_ads enable row level security;
drop policy if exists "auth read meta ads" on meta_ads;
create policy "auth read meta ads" on meta_ads
  for select using (auth.role() = 'authenticated');
