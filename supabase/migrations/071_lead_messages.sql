-- floow CRM — 071: HISTÓRICO DE CONVERSA por lead (inbox dentro do CRM).
-- Rodar no SQL Editor. Idempotente.
--
-- Guarda TODA mensagem (entrada e saída) de um lead, de QUALQUER número da empresa
-- (cada SDR tem sua instância Z-API). O merge é por `lead_id` → a conversa fica
-- unificada mesmo quando 2 números falaram com o mesmo lead, com etiqueta de autor.
--
-- Fontes de escrita (ambas service_role, ignoram RLS):
--   • webhook do WhatsApp (tempo real: "Ao receber" + "Ao enviar" do Z-API)
--   • backfill via Z-API chat-messages (histórico ao abrir a conversa)
-- Dedup entre as duas fontes pelo id da mensagem do Z-API.

create table if not exists lead_messages (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references leads(id) on delete cascade,
  zapi_message_id text,            -- id da msg no Z-API/WhatsApp (dedup)
  instance_id text,                -- instância Z-API que falou (qual número da empresa)
  connected_phone text,            -- nosso número que falou
  author_name text,                -- team_members.name (quem enviou, quando sabemos)
  direction text not null,         -- 'in' (lead→nós) | 'out' (nós→lead)
  type text not null default 'text', -- text | image | audio | video | document | sticker | other
  body text,                       -- texto da msg / legenda da mídia
  media_url text,                  -- url da mídia (Z-API ou Storage)
  media_mime text,                 -- mime da mídia
  media_filename text,             -- nome do arquivo (documentos)
  sender_name text,                -- nome de quem mandou (inbound)
  ts timestamptz not null default now(), -- horário REAL da mensagem
  created_at timestamptz not null default now()
);

-- Dedup: a mesma mensagem (id do Z-API) não entra 2x (webhook × backfill).
create unique index if not exists lead_messages_zapi_uniq
  on lead_messages (lead_id, zapi_message_id) where zapi_message_id is not null;

create index if not exists lead_messages_lead_ts on lead_messages (lead_id, ts);

alter table lead_messages enable row level security;
-- Leitura: qualquer autenticado (igual leads). Filtro por responsável é no client.
drop policy if exists "auth read lead_messages" on lead_messages;
create policy "auth read lead_messages" on lead_messages
  for select using (auth.role() = 'authenticated');
-- Escrita: só service_role (webhook/backfill/envio). Nada de INSERT pelo client.

-- Realtime (a conversa atualiza sozinha).
alter table lead_messages replica identity full;
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and tablename = 'lead_messages'
  ) then
    alter publication supabase_realtime add table lead_messages;
  end if;
end $$;

-- ============================================================
-- Bucket pras mídias recebidas/enviadas (os links do Z-API expiram → copiamos pra cá).
-- ============================================================
insert into storage.buckets (id, name, public)
values ('lead-media', 'lead-media', true)
on conflict (id) do nothing;

drop policy if exists "public read lead-media bucket" on storage.objects;
create policy "public read lead-media bucket" on storage.objects
  for select using (bucket_id = 'lead-media');
