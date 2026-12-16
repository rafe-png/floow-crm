-- floow CRM — 048: tipo do playbook (3 guias: Documentos / Mapa mental / Organograma).
-- Rodar no SQL Editor. Idempotente.
--
-- 'documento'    -> conteúdo em Markdown (renderizado tipo Notion)
-- 'mapa_mental'  -> conteúdo em Mermaid (mindmap) — mapa mental do processo
-- 'organograma'  -> conteúdo em Mermaid (flowchart) — funil visual
alter table playbooks add column if not exists tipo text not null default 'documento';
