-- floow CRM — 061: Meta Conversions API (CAPI) server-side.
-- Manda eventos do funil pro Meta quando o lead AVANÇA:
--   • entra em "Qualificado" ou além (em_agendamento/agendando/reuniao_agendada/
--     no_show/follow_up/carteira/negocio_ganho) → QualifiedLead
--   • vira "Ganho" (negocio_ganho) → Purchase (value = valor)
-- Disparo por trigger + pg_net → rota /api/meta/capi (que envia pro Meta).
-- Fica DESLIGADO até existir 1 linha em meta_capi_config com enabled = true.
-- Rodar no SQL Editor. Idempotente.

create extension if not exists pg_net;

-- Colunas de marketing (usadas quando a LP existir; hoje ficam null e não atrapalham).
alter table leads add column if not exists fbc text;
alter table leads add column if not exists fbp text;
alter table leads add column if not exists client_ip_address text;
alter table leads add column if not exists client_user_agent text;

-- Config (linha única). Guarda a URL da rota + o segredo compartilhado. RLS sem
-- policy: só service_role e o trigger (SECURITY DEFINER) leem — o segredo não vaza.
create table if not exists meta_capi_config (
  id boolean primary key default true,
  endpoint_url text,
  secret text,
  enabled boolean not null default false,
  updated_at timestamptz not null default now(),
  constraint meta_capi_config_singleton check (id)
);
alter table meta_capi_config enable row level security;

-- Trigger: decide o(s) evento(s) e chama a rota via pg_net.
create or replace function notify_meta_capi()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_url text; v_secret text; v_enabled boolean;
  v_old text;
  v_new text := NEW.status::text;
  v_qualset text[] := array['em_agendamento','agendando','reuniao_agendada','no_show','follow_up','carteira','negocio_ganho'];
  l json;
  hdr jsonb;
begin
  -- BLINDAGEM: qualquer erro aqui é engolido — a CAPI NUNCA trava o salvamento do lead.
  begin
    select endpoint_url, secret, enabled into v_url, v_secret, v_enabled from meta_capi_config limit 1;
    if v_enabled is not true or v_url is null then
      return NEW;
    end if;

    if TG_OP = 'UPDATE' then
      if NEW.status is not distinct from OLD.status then
        return NEW; -- só interessa mudança de etapa
      end if;
      v_old := OLD.status::text;
    else
      v_old := null; -- INSERT
    end if;

    l := json_build_object(
      'id', NEW.id, 'nome', NEW.nome, 'telefone', NEW.telefone,
      'cidade', NEW.cidade, 'estado', NEW.estado,
      'fbc', NEW.fbc, 'fbp', NEW.fbp,
      'client_ip_address', NEW.client_ip_address, 'client_user_agent', NEW.client_user_agent
    );
    hdr := jsonb_build_object('Content-Type', 'application/json', 'x-capi-secret', v_secret);

    -- QualifiedLead: cruzou pra "Qualificado" ou além (event_id estável deduplica reentradas).
    if (v_old is null or not (v_old = any(v_qualset))) and (v_new = any(v_qualset)) then
      perform net.http_post(
        url := v_url,
        body := json_build_object('event_name','QualifiedLead','lead', l, 'currency','BRL','content_name', NEW.criativo_codigo_txt)::jsonb,
        headers := hdr
      );
    end if;

    -- Purchase: virou Ganho.
    if v_new = 'negocio_ganho' and (v_old is null or v_old <> 'negocio_ganho') then
      perform net.http_post(
        url := v_url,
        body := json_build_object('event_name','Purchase','lead', l, 'value', NEW.valor, 'currency','BRL','content_name', NEW.criativo_codigo_txt)::jsonb,
        headers := hdr
      );
    end if;
  exception when others then
    null; -- erro na CAPI é ignorado; o lead segue salvo normalmente
  end;

  return NEW;
end;
$$;

drop trigger if exists trg_meta_capi on leads;
create trigger trg_meta_capi after insert or update on leads
  for each row execute function notify_meta_capi();
