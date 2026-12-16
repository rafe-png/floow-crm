-- floow CRM — 062: "Mensagens prontas" (texto) da extensão.
-- Igual aos áudios, mas em TEXTO: na extensão aparece o TÍTULO; ao clicar, COPIA a
-- mensagem (não envia). Gerenciadas em Automações → Mensagens prontas (só admin).
-- Rodar no SQL Editor. Idempotente.

create table if not exists canned_messages (
  id uuid primary key default gen_random_uuid(),
  title text not null,              -- título do botão na extensão
  content text not null,            -- a mensagem que vai pra área de transferência
  owner text,                       -- null = todos; senão team_members.name
  ordem int not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function set_canned_msg_updated_at() returns trigger as $$
begin new.updated_at := now(); return new; end;
$$ language plpgsql;
drop trigger if exists trg_canned_msg_updated_at on canned_messages;
create trigger trg_canned_msg_updated_at before update on canned_messages
  for each row execute function set_canned_msg_updated_at();

alter table canned_messages enable row level security;
drop policy if exists "auth read canned" on canned_messages;
create policy "auth read canned" on canned_messages for select using (auth.role() = 'authenticated');
drop policy if exists "admin write canned" on canned_messages;
create policy "admin write canned" on canned_messages for all
  using (app_is_admin()) with check (app_is_admin());

alter table canned_messages replica identity full;
do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'canned_messages') then
    alter publication supabase_realtime add table canned_messages;
  end if;
end $$;
