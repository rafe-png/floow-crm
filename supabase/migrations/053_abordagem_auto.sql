-- floow CRM — 053: automação de áudio de abordagem por turno. SQL Editor.
--
-- NÃO apaga nem mexe nas URLs dos áudios — só ADICIONA campos e detecta o turno
-- pelos nomes que já existem (Dia/Tarde/Noite). O admin pode ajustar depois.
alter table audio_snippets add column if not exists turno text;               -- 'dia' | 'tarde' | 'noite' | null
alter table audio_snippets add column if not exists abordagem boolean not null default false; -- usado pela automação

-- Detecta o turno + marca como abordagem pelos nomes atuais (palavra inteira, ignora "midia" etc).
update audio_snippets set turno='dia',   abordagem=true where turno is null and name ~* '\ydia\y';
update audio_snippets set turno='tarde', abordagem=true where turno is null and name ~* '\ytarde\y';
update audio_snippets set turno='noite', abordagem=true where turno is null and name ~* '\ynoite\y';

-- Config global do app (chave/valor). Ex: abordagem_auto = on|off. Leitura auth; escrita admin.
create table if not exists app_settings (
  key text primary key,
  value text,
  updated_at timestamptz not null default now()
);
alter table app_settings enable row level security;
drop policy if exists "auth read settings" on app_settings;
create policy "auth read settings" on app_settings for select using (auth.role() = 'authenticated');
drop policy if exists "admin write settings" on app_settings;
create policy "admin write settings" on app_settings for all using (app_is_admin()) with check (app_is_admin());
insert into app_settings(key, value) values ('abordagem_auto', 'off') on conflict (key) do nothing;
