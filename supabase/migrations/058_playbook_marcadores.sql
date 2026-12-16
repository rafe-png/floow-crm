-- floow CRM — 058: marcadores (categorias) gerenciáveis dos Playbooks/Documentos.
-- O admin cria/edita/exclui marcadores; cada documento fica dentro de um marcador
-- (link por NOME, via `playbooks.categoria`). Rodar no SQL Editor. Idempotente.

create table if not exists playbook_marcadores (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  ordem int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function set_pb_marc_updated_at() returns trigger as $$
begin new.updated_at := now(); return new; end;
$$ language plpgsql;
drop trigger if exists trg_pb_marc_updated_at on playbook_marcadores;
create trigger trg_pb_marc_updated_at before update on playbook_marcadores
  for each row execute function set_pb_marc_updated_at();

alter table playbook_marcadores enable row level security;
drop policy if exists "auth read pb_marc" on playbook_marcadores;
create policy "auth read pb_marc" on playbook_marcadores for select using (auth.role() = 'authenticated');
drop policy if exists "admin write pb_marc" on playbook_marcadores;
create policy "admin write pb_marc" on playbook_marcadores for all
  using (app_is_admin()) with check (app_is_admin());

alter table playbook_marcadores replica identity full;
do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'playbook_marcadores') then
    alter publication supabase_realtime add table playbook_marcadores;
  end if;
end $$;

-- Renomeia as categorias antigas dos documentos pros 4 marcadores novos.
update playbooks set categoria = 'FUNDAMENTOS' where tipo = 'documento' and categoria = 'Fundamentos';
update playbooks set categoria = 'OPERAÇÃO'    where tipo = 'documento' and categoria = 'Operação';
update playbooks set categoria = 'SDR'         where tipo = 'documento' and categoria = 'SDR (Pré-vendas)';
update playbooks set categoria = 'CLOSER'      where tipo = 'documento' and categoria = 'Closer (Vendas)';

-- Cria os 4 marcadores pedidos.
insert into playbook_marcadores(name, ordem) values
  ('FUNDAMENTOS', 1), ('OPERAÇÃO', 2), ('SDR', 3), ('CLOSER', 4)
on conflict (name) do nothing;

-- Garante que qualquer outra categoria já usada em documento também vire marcador.
insert into playbook_marcadores(name, ordem)
  select distinct categoria, 100 from playbooks
  where tipo = 'documento' and categoria is not null and trim(categoria) <> ''
on conflict (name) do nothing;
