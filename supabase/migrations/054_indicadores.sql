-- floow CRM — 054: aba INDICADORES (metas de time + individuais). SQL Editor.
--
-- Guarda SÓ: KPIs alvo, meta do time (mensal), e share/rampa por pessoa/período.
-- Metas semanal/diária e individuais são DERIVADAS no app (não gravadas).

-- KPIs alvo (taxas de conversão / custo ideais). Editável só admin.
create table if not exists indicador_kpis (
  key   text primary key,
  alvo  numeric,
  updated_at timestamptz not null default now()
);

-- Meta do time por indicador (valor MENSAL). Semanal = ÷4, diária = ÷20.
create table if not exists indicador_metas (
  key    text primary key,
  mensal numeric,
  updated_at timestamptz not null default now()
);

-- Divisão da meta entre pessoas, POR PERÍODO (yyyy-MM). share 0–100, rampa 0–100.
create table if not exists indicador_shares (
  period      text not null,           -- 'yyyy-MM'
  member_name text not null,
  role        text not null,           -- 'SDR' | 'Closer'
  share       numeric not null default 50,
  rampa       numeric not null default 100,
  updated_at  timestamptz not null default now(),
  updated_by  text,
  primary key (period, member_name)
);

alter table indicador_kpis   enable row level security;
alter table indicador_metas  enable row level security;
alter table indicador_shares enable row level security;

-- Leitura: qualquer autenticado. Escrita: só admin.
do $$
declare t text;
begin
  foreach t in array array['indicador_kpis','indicador_metas','indicador_shares'] loop
    execute format('drop policy if exists "auth read %1$s" on %1$s', t);
    execute format('create policy "auth read %1$s" on %1$s for select using (auth.role() = ''authenticated'')', t);
    execute format('drop policy if exists "admin write %1$s" on %1$s', t);
    execute format('create policy "admin write %1$s" on %1$s for all using (app_is_admin()) with check (app_is_admin())', t);
  end loop;
end $$;

-- Seed dos KPIs alvo (do quadro/brief).
insert into indicador_kpis(key, alvo) values
  ('lead_qual', 15.0), ('qual_agend', 83.3), ('agend_realiz', 80.0),
  ('realiz_ganho', 50.0), ('lead_ganho', 5.0), ('lig_por_lead', 2.5),
  ('lig_por_agend', 20), ('atend_ligacoes', 14.0), ('cpl', 8.00),
  ('cpl_qual', 53.33), ('cpr_agend', 64.00), ('cpr_realiz', 80.00),
  ('cac', 160.00), ('ticket', 1447), ('roas', 9.0)
on conflict (key) do nothing;

-- Seed da meta do time (valores MENSAIS do quadro).
insert into indicador_metas(key, mensal) values
  ('leads', 800), ('ligacoes', 2000), ('qualificados', 120),
  ('agendadas', 100), ('realizadas', 80), ('vendas', 40),
  ('faturamento', 57880), ('investimento', 6400)
on conflict (key) do nothing;
