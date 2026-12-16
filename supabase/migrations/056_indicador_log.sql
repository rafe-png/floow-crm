-- floow CRM — 056: histórico de alterações das metas/indicadores.
-- Registra quem mudou o quê (KPI alvo, meta do time, share/rampa), de → para.
create table if not exists indicador_log (
  id    uuid primary key default gen_random_uuid(),
  at    timestamptz not null default now(),
  quem  text,
  campo text not null,
  de    text,
  para  text
);
alter table indicador_log enable row level security;
drop policy if exists "auth read indicador_log" on indicador_log;
create policy "auth read indicador_log" on indicador_log for select using (auth.role() = 'authenticated');
drop policy if exists "admin write indicador_log" on indicador_log;
create policy "admin write indicador_log" on indicador_log for all using (app_is_admin()) with check (app_is_admin());
