-- floow CRM — 051: pastas (estilo Drive) na Biblioteca de Materiais. SQL Editor.
--
-- Pastas aninháveis (parent_id → ela mesma) + `materiais.folder_id` (em qual pasta
-- o material está; null = raiz). Leitura: autenticado. Escrita: admin (igual materiais).
create table if not exists materiais_folders (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  parent_id uuid references materiais_folders(id) on delete cascade,
  created_by text,
  created_at timestamptz not null default now()
);
create index if not exists materiais_folders_parent_idx on materiais_folders (parent_id);

alter table materiais add column if not exists folder_id uuid references materiais_folders(id) on delete set null;
create index if not exists materiais_folder_idx on materiais (folder_id);

alter table materiais_folders enable row level security;
drop policy if exists "auth read folders" on materiais_folders;
create policy "auth read folders" on materiais_folders for select using (auth.role() = 'authenticated');
drop policy if exists "admin write folders" on materiais_folders;
create policy "admin write folders" on materiais_folders for all
  using (app_is_admin()) with check (app_is_admin());

alter table materiais_folders replica identity full;
do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and tablename='materiais_folders') then
    alter publication supabase_realtime add table materiais_folders;
  end if;
end $$;
