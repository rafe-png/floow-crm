-- floow CRM — 052: excluir lead vira EXCLUSIVO DO ADMIN. Rodar no SQL Editor.
--
-- Antes: admin OU dono (app_owns_lead) podia deletar. Um SDR/Closer conseguia
-- apagar o próprio lead (via API), e o delete é permanente (FK cascade apaga o
-- histórico junto). Agora só o admin deleta — no banco, não só na tela.
drop policy if exists "rls delete leads" on leads;
create policy "rls delete leads" on leads for delete
  using (app_is_admin());
