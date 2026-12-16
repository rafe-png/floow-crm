-- floow CRM — 050: SDR/Closer só edita lead QUE É DELE (dono). Rodar no SQL Editor.
--
-- Antes: o `using` da policy de UPDATE só checava `authenticated` — ou seja,
-- qualquer SDR logado conseguia alterar o card/infos de QUALQUER lead (inclusive
-- de outro SDR). Com 2+ SDRs (Mariana, Celine) isso vira problema.
--
-- Agora: só edita quem é DONO do lead (é o `sdr_responsavel` OU `closer_responsavel`)
-- — ou admin. O `with check` continua travando a ZONA do Closer pro SDR (status
-- resultante tem que ser etapa de SDR). Mantém a lista de 036 em sincronia com SDR_STAGES.
-- Rotas server (webhook, cron) usam service_role e ignoram RLS.
drop policy if exists "rls update leads" on leads;
create policy "rls update leads" on leads for update
  using (
    app_is_admin()
    or app_owns_lead(sdr_responsavel, closer_responsavel)
  )
  with check (
    app_is_admin()
    or app_is_closer()
    or status in (
      'qualificado',
      'pre_qualificado',
      'em_agendamento',
      'agendando',
      'carteira',
      'reuniao_agendada',
      'no_show',
      'desqualificado',
      'sem_resposta'
    )
  );
