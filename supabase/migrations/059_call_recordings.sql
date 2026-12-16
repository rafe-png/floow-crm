-- floow CRM — 059: bucket de GRAVAÇÕES DE LIGAÇÃO (privado).
-- A extensão sobe o áudio da ligação (voz do lead + SDR) aqui; o CRM toca via
-- URL assinada (signed URL). Privado de propósito — conversa de cliente é sensível.
-- Rodar no SQL Editor. Idempotente.

insert into storage.buckets (id, name, public)
values ('call-recordings', 'call-recordings', false)
on conflict (id) do nothing;

-- Autenticado sobe (upload) gravação.
drop policy if exists "auth upload call-recordings" on storage.objects;
create policy "auth upload call-recordings" on storage.objects for insert to authenticated
  with check (bucket_id = 'call-recordings');

-- Autenticado lê (necessário pra gerar a URL assinada e tocar no CRM).
drop policy if exists "auth read call-recordings" on storage.objects;
create policy "auth read call-recordings" on storage.objects for select to authenticated
  using (bucket_id = 'call-recordings');

-- Só admin apaga gravação.
drop policy if exists "admin delete call-recordings" on storage.objects;
create policy "admin delete call-recordings" on storage.objects for delete to authenticated
  using (bucket_id = 'call-recordings' and app_is_admin());
