-- 075: ESTRELA de prioridade manual no lead.
-- O vendedor marca um lead com a estrela (no CRM ou na extensão) e ele passa a ser
-- ranqueado SEMPRE no TOPO da sua coluna/etapa no kanban (inclusive dentro das faixas
-- de temperatura da Entrada). É uma priorização manual, independente do score/BANT.
--
-- Boolean simples, default false. Não mexe em status (não dispara trigger de evento).
-- A política de UPDATE de `leads` já cobre esse campo (SDR edita o próprio lead / admin
-- edita tudo); como a estrela NÃO altera status, passa no `with check` da zona do Closer.

alter table public.leads
  add column if not exists prioridade boolean not null default false;

-- Índice parcial: só indexa os estrelados (poucos), acelera ordenação/filtro.
create index if not exists leads_prioridade_idx on public.leads (prioridade) where prioridade;

comment on column public.leads.prioridade is
  'Estrela de prioridade manual (migração 075): true = sobe pro topo da coluna no kanban (CRM + extensão).';
