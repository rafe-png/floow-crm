-- floow CRM — 068: status + orçamento dos CONJUNTOS (adsets) da Meta.
-- Rodar no SQL Editor. Idempotente.
--
-- Em contas ABO o orçamento fica no conjunto, não na campanha (067). Esta tabela
-- guarda status + orçamento (já em reais) de cada conjunto, preenchida por
-- /api/meta/sync (fetchAdsetMeta, endpoint /adsets). Usada na coluna Orçamento e nas
-- bolinhas de status no nível conjunto do painel Campanhas.

create table if not exists meta_adsets (
  adset_id text primary key,
  campaign_id text,
  name text,
  effective_status text,
  daily_budget numeric,
  lifetime_budget numeric,
  updated_at timestamptz not null default now()
);

create index if not exists meta_adsets_campaign_idx on meta_adsets (campaign_id);

alter table meta_adsets replica identity full;
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and tablename = 'meta_adsets'
  ) then
    alter publication supabase_realtime add table meta_adsets;
  end if;
end $$;

alter table meta_adsets enable row level security;
drop policy if exists "auth read meta adsets" on meta_adsets;
create policy "auth read meta adsets" on meta_adsets
  for select using (auth.role() = 'authenticated');
