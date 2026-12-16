-- floow CRM — 055: tarefa recorrente (follow-up que se recria até encerrar).
-- Ao concluir uma tarefa `recorrente`, o app recria a mesma pro dia seguinte no
-- mesmo horário (a menos que o usuário escolha "feito e encerrar").
alter table tasks add column if not exists recorrente boolean not null default false;
