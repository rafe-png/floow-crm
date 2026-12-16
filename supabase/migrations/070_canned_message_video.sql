-- floow CRM — 070: VÍDEO (mp4) nas "Mensagens prontas".
-- Rodar no SQL Editor. Idempotente.
--
-- Uma mensagem pronta pode agora ter um VÍDEO anexado (video_url). Na extensão:
--   • com vídeo  → o botão ENVIA o vídeo pro lead (Z-API send-video), usando o
--                  texto (content) como legenda se houver.
--   • sem vídeo  → segue COPIANDO o texto (comportamento atual).
-- Por isso `content` deixa de ser obrigatório (vídeo-only é válido).

alter table canned_messages add column if not exists video_url text; -- null = sem vídeo
alter table canned_messages alter column content drop not null;      -- vídeo-only pode não ter texto

-- ============================================================
-- Bucket de storage pros vídeos (público pra o Z-API baixar por URL — igual áudios).
-- ⚠️ Mantenha os vídeos curtos/leves (limite do WhatsApp ~16MB).
-- ============================================================
insert into storage.buckets (id, name, public)
values ('canned-videos', 'canned-videos', true)
on conflict (id) do nothing;

-- Leitura pública (o Z-API baixa o vídeo por URL).
drop policy if exists "public read canned-videos bucket" on storage.objects;
create policy "public read canned-videos bucket" on storage.objects
  for select using (bucket_id = 'canned-videos');

-- Upload/gerência pela tela do CRM (admin logado = authenticated).
drop policy if exists "auth write canned-videos bucket" on storage.objects;
create policy "auth write canned-videos bucket" on storage.objects
  for insert to authenticated with check (bucket_id = 'canned-videos');

drop policy if exists "auth update canned-videos bucket" on storage.objects;
create policy "auth update canned-videos bucket" on storage.objects
  for update to authenticated using (bucket_id = 'canned-videos');

drop policy if exists "auth delete canned-videos bucket" on storage.objects;
create policy "auth delete canned-videos bucket" on storage.objects
  for delete to authenticated using (bucket_id = 'canned-videos');
