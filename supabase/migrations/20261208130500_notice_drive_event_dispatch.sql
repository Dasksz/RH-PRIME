-- Disparo autenticado, inicialmente desabilitado, para avisos prévios e rescisões.
create table rh_internal.notice_drive_dispatch (
  singleton boolean primary key check (singleton),
  enabled boolean not null default false,
  endpoint text check (endpoint ~ '^https://script[.]google[.]com/macros/s/[A-Za-z0-9_-]+/exec$'),
  last_sent_at timestamptz,
  last_request_id bigint
);
alter table rh_internal.notice_drive_dispatch enable row level security;
revoke all on rh_internal.notice_drive_dispatch from public, anon, authenticated, service_role;
insert into rh_internal.notice_drive_dispatch(singleton) values(true);
alter table rh_internal.scheduled_notice_drive_state add column event_retry_count integer not null default 0;

select vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'),'rh_notice_drive_event_hmac_v1','Assinatura dos disparos de desligamento');

create function public.rh_get_notice_drive_event_key() returns text
language sql security definer set search_path='' as $$
  select decrypted_secret from vault.decrypted_secrets where name='rh_notice_drive_event_hmac_v1'
$$;
revoke all on function public.rh_get_notice_drive_event_key() from public, anon, authenticated;
grant execute on function public.rh_get_notice_drive_event_key() to service_role;

create function public.rh_defer_scheduled_notice_drive(p_id uuid,p_kind text,p_revision bigint)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  update rh_internal.scheduled_notice_drive_state
     set event_retry_count=event_retry_count+1, claimed_at=clock_timestamp()
   where employee_id=p_id and document_kind=p_kind and revision=p_revision
     and claimed_revision=p_revision and status='processing' and event_retry_count<3;
  return found;
end $$;
revoke all on function public.rh_defer_scheduled_notice_drive(uuid,text,bigint) from public, anon, authenticated;
grant execute on function public.rh_defer_scheduled_notice_drive(uuid,text,bigint) to service_role;

create function rh_internal.dispatch_notice_drive(p_mode text default 'run') returns bigint
language plpgsql security definer set search_path='' as $$
declare cfg rh_internal.notice_drive_dispatch%rowtype; k text; ts bigint; sig text; nonce text; rid bigint;
begin
  if p_mode is null or p_mode not in ('run','probe') then return null; end if;
  if not pg_try_advisory_xact_lock(20261208,158739) then return null; end if;
  select * into cfg from rh_internal.notice_drive_dispatch where singleton;
  if cfg.endpoint is null then return null; end if;
  if p_mode='run' then
    if not cfg.enabled or coalesce(cfg.last_sent_at > clock_timestamp()-interval '30 seconds',false) then return null; end if;
    if not exists(
      select 1 from rh_internal.scheduled_notice_drive_state s join public.funcionarios_epi e on e.id=s.employee_id
       where (s.status='pending' or (s.status='processing' and s.claimed_at < now()-interval '8 minutes'))
         and s.source_path=case s.document_kind when 'aviso_previo' then e.aviso_previo_path when 'rescisao' then e.rescisao_path end
    ) then return null; end if;
  end if;
  select decrypted_secret into k from vault.decrypted_secrets where name='rh_notice_drive_event_hmac_v1';
  if k is null or k !~ '^[0-9a-f]{64}$' then return null; end if;
  ts:=floor(extract(epoch from clock_timestamp()))::bigint;
  nonce:=encode(extensions.gen_random_bytes(16),'hex');
  sig:=encode(extensions.hmac('rh-notice-drive-v1:'||p_mode||':'||ts||':'||nonce,k,'sha256'),'hex');
  rid:=net.http_post(cfg.endpoint,jsonb_build_object('mode',p_mode,'ts',ts,'nonce',nonce,'sig',sig),timeout_milliseconds:=30000);
  if p_mode='run' then
    update rh_internal.notice_drive_dispatch set last_sent_at=clock_timestamp(),last_request_id=rid where singleton;
  end if;
  return rid;
end $$;
revoke all on function rh_internal.dispatch_notice_drive(text) from public,anon,authenticated,service_role;

create function rh_internal.notice_drive_after_enqueue() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.status='pending' then
    if tg_op='INSERT' then
      perform rh_internal.dispatch_notice_drive();
    elsif old.status is distinct from new.status or old.revision is distinct from new.revision then
      perform rh_internal.dispatch_notice_drive();
    end if;
  end if;
  return null;
exception when others then
  -- Uma falha no disparo não impede o registro; a fila fica disponível para a reconciliação.
  raise log 'Falha ao sinalizar arquivamento de desligamento: %', SQLSTATE;
  return null;
end $$;
revoke all on function rh_internal.notice_drive_after_enqueue() from public,anon,authenticated,service_role;

create function rh_internal.notice_drive_reset_retries() returns trigger
language plpgsql set search_path='' as $$
begin
  if (old.status is distinct from 'pending' and new.status='pending') 
    or old.source_path is distinct from new.source_path or old.filename is distinct from new.filename then
    new.event_retry_count:=0;
  end if;
  return new;
end $$;
revoke all on function rh_internal.notice_drive_reset_retries() from public,anon,authenticated,service_role;
create trigger notice_drive_reset_retries before update on rh_internal.scheduled_notice_drive_state
for each row execute function rh_internal.notice_drive_reset_retries();
create trigger notice_drive_after_enqueue after insert or update on rh_internal.scheduled_notice_drive_state
for each row when (new.status='pending') execute function rh_internal.notice_drive_after_enqueue();

select cron.schedule('rh-notice-drive-reconcile','17 * * * *',$job$select rh_internal.dispatch_notice_drive()$job$);
