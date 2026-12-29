-- floow CRM — 077: vínculo com o painel financeiro + trava do "Negócio ganho".
-- Rodar no SQL Editor. Idempotente (pode rodar mais de uma vez).
--
-- Regras (valem em QUALQUER caminho: funil, agenda, conversas, criar lead, extensão, API):
--   a) As colunas financeiro_* só são gravadas pelo servidor (chave de serviço). Sessão de
--      usuário (app, extensão, API com login) nunca grava: na prática, só a rota
--      /api/financeiro/cadastro consegue marcar ganho, e só depois do financeiro confirmar.
--   b) O lead só ENTRA em "negocio_ganho" (insert, ou update vindo de outra etapa) com o
--      cliente já cadastrado no financeiro (financeiro_cliente_id) E se quem grava for o
--      servidor ou um login com a função Closer ativa em team_members (nem o admin, se não
--      for Closer).
--   c) GANHO É DEFINITIVO: nenhum login tira um lead de "negocio_ganho", nem o admin.
--      Só o servidor (chave de serviço) ou o dono do banco no SQL Editor conseguem.
--   d) Editar um lead que já está em ganho (inclusive os ganhos antigos, sem vínculo)
--      continua funcionando normalmente enquanto a etapa não muda.
--
-- "Servidor" = chave de serviço (auth.role() = 'service_role') ou sessão sem JWT nenhum
-- (SQL Editor, dono do banco). Login de usuário é 'authenticated'; visitante é 'anon'.
--
-- Ordem dos triggers BEFORE em leads (alfabética): leads_set_status_timestamps_* (008/037,
-- só carimbam datas) rodam antes deste; se este barrar, a gravação inteira é desfeita.
-- Os AFTER (lead_*_event 001/031, trg_meta_capi 061) só rodam se este deixar passar.
--
-- ATENÇÃO: a partir do momento em que este arquivo roda, o time só marca ganho pela tela
-- nova do CRM. Publique o CRM novo ANTES (ou junto). Para desfazer: 077_financeiro_vinculo_rollback.sql.

alter table leads add column if not exists financeiro_cliente_id text;
alter table leads add column if not exists financeiro_cliente_numero int;
alter table leads add column if not exists financeiro_cadastrado_em timestamptz;
alter table leads add column if not exists financeiro_cadastrado_por text;   -- e-mail do Closer que cadastrou

-- Um cliente do financeiro pertence a um lead só.
create unique index if not exists leads_financeiro_cliente_id_key
  on leads (financeiro_cliente_id) where financeiro_cliente_id is not null;

create or replace function guard_lead_ganho() returns trigger
  language plpgsql security definer set search_path = public as $$
declare
  v_servidor  boolean := coalesce(auth.role(), 'service_role') = 'service_role';
  v_era_ganho boolean := TG_OP = 'UPDATE' and OLD.status::text = 'negocio_ganho';
  v_e_ganho   boolean := NEW.status::text = 'negocio_ganho';
begin
  if v_servidor then
    return NEW;
  end if;

  -- (a) vínculo com o financeiro: só o servidor grava
  if TG_OP = 'INSERT' then
    if NEW.financeiro_cliente_id is not null or NEW.financeiro_cliente_numero is not null
       or NEW.financeiro_cadastrado_em is not null or NEW.financeiro_cadastrado_por is not null then
      raise exception 'O vínculo com o financeiro só é gravado pelo servidor.' using errcode = '42501';
    end if;
  elsif NEW.financeiro_cliente_id is distinct from OLD.financeiro_cliente_id
     or NEW.financeiro_cliente_numero is distinct from OLD.financeiro_cliente_numero
     or NEW.financeiro_cadastrado_em is distinct from OLD.financeiro_cadastrado_em
     or NEW.financeiro_cadastrado_por is distinct from OLD.financeiro_cadastrado_por then
    raise exception 'O vínculo com o financeiro só é gravado pelo servidor.' using errcode = '42501';
  end if;

  -- (c) ganho é definitivo
  if v_era_ganho and not v_e_ganho then
    raise exception 'Ganho é definitivo: o lead não sai de "Negócio ganho".' using errcode = '42501';
  end if;

  -- (b) entrar em ganho: cliente cadastrado no financeiro, por login com a função Closer
  if v_e_ganho and not v_era_ganho then
    if NEW.financeiro_cliente_id is null then
      raise exception 'Para marcar ganho, cadastre o cliente no financeiro pelo CRM.' using errcode = '42501';
    end if;
    if not exists (
      select 1 from team_members
      where active and role::text = 'Closer'
        and lower(email) = lower(coalesce(auth.email(), ''))
    ) then
      raise exception 'Só quem tem a função Closer pode marcar ganho.' using errcode = '42501';
    end if;
  end if;

  -- (d) qualquer outra edição (inclusive em lead já ganho, sem mudar a etapa) passa.
  return NEW;
end;
$$;

drop trigger if exists trg_guard_lead_ganho on leads;
create trigger trg_guard_lead_ganho before insert or update on leads
  for each row execute function guard_lead_ganho();

notify pgrst, 'reload schema';
