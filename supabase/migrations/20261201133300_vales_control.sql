begin;

create table public.rh_vales (
  id uuid primary key default gen_random_uuid(),
  funcionario_id uuid not null constraint rh_vales_funcionario_id_fkey references public.funcionarios_epi(id),
  titulo text not null check (length(trim(titulo)) between 2 and 120),
  tipo text not null check (tipo in ('vale','multa','outro')),
  valor_total numeric(12,2) not null check (valor_total > 0),
  qtd_parcelas smallint not null check (qtd_parcelas between 1 and 120),
  primeira_competencia date not null check (extract(day from primeira_competencia) = 1),
  observacao text not null default '' check (length(observacao) <= 1000),
  anexo_path text,
  anexo_nome text,
  anexo_mime text,
  anexo_size integer,
  created_by uuid not null default auth.uid() references auth.users(id),
  updated_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint rh_vales_attachment_complete check (
    (anexo_path is null and anexo_nome is null and anexo_mime is null and anexo_size is null)
    or (anexo_path is not null and anexo_nome is not null and length(anexo_nome) between 1 and 255
        and anexo_mime in ('image/jpeg','image/png','image/webp') and anexo_size between 1 and 10485760)
  )
);

create table public.rh_vale_parcelas (
  id uuid primary key default gen_random_uuid(),
  vale_id uuid not null references public.rh_vales(id) on delete cascade,
  numero smallint not null check (numero between 1 and 120),
  competencia date not null check (extract(day from competencia) = 1),
  valor numeric(12,2) not null check (valor > 0),
  status text not null default 'pendente' check (status in ('pendente','descontado','cancelado')),
  descontado_em timestamptz,
  created_at timestamptz not null default now(),
  unique (vale_id, numero),
  constraint rh_vale_parcelas_paid_at check ((status = 'descontado') = (descontado_em is not null))
);
create index rh_vale_parcelas_competencia_idx on public.rh_vale_parcelas(competencia,status);
create index rh_vales_funcionario_idx on public.rh_vales(funcionario_id);

create table public.rh_vales_lembrete_config (
  id boolean primary key default true check (id),
  enabled boolean not null default false,
  recipient_profile_id uuid references public.profiles(id) on delete set null,
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);
insert into public.rh_vales_lembrete_config(id, recipient_profile_id)
select true, p.id from public.profiles p
where lower(p.email) = lower('danielcezar@primedistribuicaoba.com.br')
on conflict (id) do nothing;
insert into public.rh_vales_lembrete_config(id) values (true) on conflict (id) do nothing;

create table public.rh_vales_lembretes_enviados (
  id uuid primary key default gen_random_uuid(),
  competencia date not null check (extract(day from competencia) = 1),
  recipient_email text not null,
  status text not null check (status in ('enviado','falhou','sem_vales','desativado')),
  total numeric(12,2) not null default 0,
  quantidade integer not null default 0,
  erro text,
  attempted_at timestamptz not null default now(),
  sent_at timestamptz
);
create unique index rh_vales_lembrete_one_sent_per_month
  on public.rh_vales_lembretes_enviados(competencia) where status = 'enviado';

create table public.rh_vales_cron_secrets (
  id boolean primary key default true check (id),
  secret text not null
);
insert into public.rh_vales_cron_secrets(id,secret)
values (true, gen_random_uuid()::text || '-' || gen_random_uuid()::text)
on conflict (id) do nothing;

alter table public.rh_vales enable row level security;
alter table public.rh_vale_parcelas enable row level security;
alter table public.rh_vales_lembrete_config enable row level security;
alter table public.rh_vales_lembretes_enviados enable row level security;
alter table public.rh_vales_cron_secrets enable row level security;

grant select, insert, update, delete on public.rh_vales to authenticated;
grant select, insert, delete on public.rh_vale_parcelas to authenticated;
grant update(status,descontado_em) on public.rh_vale_parcelas to authenticated;
grant select, update on public.rh_vales_lembrete_config to authenticated;
grant select on public.rh_vales_lembretes_enviados to authenticated;
grant select, insert, update on public.rh_vales_lembretes_enviados to service_role;
revoke all on public.rh_vales_cron_secrets from public, anon, authenticated;
grant select on public.rh_vales_cron_secrets to service_role;

create policy rh_vales_admin_access on public.rh_vales for all to authenticated
  using (rh_internal.is_admin()) with check (rh_internal.is_admin());
create policy rh_vale_parcelas_admin_access on public.rh_vale_parcelas for all to authenticated
  using (rh_internal.is_admin()) with check (rh_internal.is_admin());
create policy rh_vales_config_admin_access on public.rh_vales_lembrete_config for all to authenticated
  using (rh_internal.is_admin()) with check (rh_internal.is_admin());
create policy rh_vales_mail_log_admin_read on public.rh_vales_lembretes_enviados for select to authenticated
  using (rh_internal.is_admin());

create or replace function rh_internal.rh_vales_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  if tg_table_name = 'rh_vales' then new.updated_by := auth.uid(); end if;
  if tg_table_name = 'rh_vales_lembrete_config' then new.updated_by := auth.uid(); end if;
  return new;
end;
$$;
revoke all on function rh_internal.rh_vales_updated_at() from public, anon, authenticated;
create trigger rh_vales_updated_at before update on public.rh_vales
  for each row execute function rh_internal.rh_vales_updated_at();

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('rh-vales','rh-vales',false,10485760,array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;
create policy rh_vales_files_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'rh-vales' and rh_internal.is_admin()
    and name ~* '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp)$');
create policy rh_vales_files_read on storage.objects for select to authenticated
  using (bucket_id = 'rh-vales' and rh_internal.is_admin()
    and exists (select 1 from public.rh_vales v where v.anexo_path = name));
create policy rh_vales_files_unlinked_read on storage.objects for select to authenticated
  using (bucket_id = 'rh-vales' and rh_internal.is_admin()
    and name ~* '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp)$'
    and not exists (select 1 from public.rh_vales v where v.anexo_path = name));
create policy rh_vales_files_delete on storage.objects for delete to authenticated
  using (bucket_id = 'rh-vales' and rh_internal.is_admin()
    and not exists (select 1 from public.rh_vales v where v.anexo_path = name));

create or replace function rh_internal.validate_rh_vales_attachment()
returns trigger language plpgsql security definer set search_path = '' as $$
declare meta jsonb;
begin
  if new.anexo_path is null then return new; end if;
  if tg_op = 'UPDATE' and new.anexo_path is not distinct from old.anexo_path
     and new.anexo_nome is not distinct from old.anexo_nome
     and new.anexo_mime is not distinct from old.anexo_mime
     and new.anexo_size is not distinct from old.anexo_size then return new; end if;
  if new.anexo_path !~* ('^' || new.id::text || '/[0-9a-f-]{36}\.(jpg|png|webp)$') then
    raise exception 'O anexo não corresponde ao vale informado';
  end if;
  select metadata into meta from storage.objects where bucket_id = 'rh-vales' and name = new.anexo_path;
  if meta is null or meta->>'mimetype' is distinct from new.anexo_mime
     or (meta->>'size')::bigint is distinct from new.anexo_size::bigint then
    raise exception 'A foto ainda não foi confirmada no armazenamento';
  end if;
  return new;
end;
$$;
revoke all on function rh_internal.validate_rh_vales_attachment() from public, anon, authenticated;
create trigger zz_rh_vales_validate_attachment before insert or update on public.rh_vales
  for each row execute function rh_internal.validate_rh_vales_attachment();

create or replace function public.rh_save_vale(
  p_id uuid,
  p_funcionario_id uuid,
  p_titulo text,
  p_tipo text,
  p_valor_total numeric,
  p_qtd_parcelas integer,
  p_primeira_competencia date,
  p_observacao text default '',
  p_anexo_path text default null,
  p_anexo_nome text default null,
  p_anexo_mime text default null,
  p_anexo_size integer default null
) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  v_id uuid := coalesce(p_id, gen_random_uuid());
  v_old public.rh_vales%rowtype;
  v_has_paid boolean := false;
  v_financial_changed boolean := true;
  v_cents bigint;
  v_base bigint;
  v_remainder integer;
  i integer;
begin
  if not rh_internal.is_admin() then raise exception 'Acesso restrito ao administrador'; end if;
  if p_funcionario_id is null or nullif(trim(p_titulo),'') is null or length(trim(p_titulo)) > 120
     or p_tipo not in ('vale','multa','outro') or p_valor_total is null or p_valor_total <= 0
     or p_qtd_parcelas not between 1 and 120 or p_primeira_competencia is null then
    raise exception 'Confira colaborador, descrição, tipo, valor, parcelas e competência';
  end if;
  if length(coalesce(p_observacao,'')) > 1000 then raise exception 'A observação pode ter até 1.000 caracteres'; end if;
  if p_primeira_competencia <> date_trunc('month',p_primeira_competencia)::date then
    raise exception 'A competência deve ser informada pelo mês';
  end if;
  if p_anexo_path is null and (p_anexo_nome is not null or p_anexo_mime is not null or p_anexo_size is not null)
     or p_anexo_path is not null and (p_anexo_nome is null or p_anexo_mime not in ('image/jpeg','image/png','image/webp') or p_anexo_size not between 1 and 10485760) then
    raise exception 'Os dados da foto estão incompletos';
  end if;

  select * into v_old from public.rh_vales where id = v_id for update;
  if found then
    select exists(select 1 from public.rh_vale_parcelas where vale_id = v_id and status = 'descontado') into v_has_paid;
    v_financial_changed := (v_old.funcionario_id, v_old.tipo, v_old.valor_total, v_old.qtd_parcelas, v_old.primeira_competencia)
      is distinct from (p_funcionario_id, p_tipo, p_valor_total, p_qtd_parcelas::smallint, p_primeira_competencia);
    if v_has_paid and v_financial_changed then
      raise exception 'Este vale já tem parcela descontada. Para preservar o histórico, não é possível mudar colaborador, valor, número de parcelas ou competência inicial.';
    end if;
    update public.rh_vales set funcionario_id=p_funcionario_id, titulo=trim(p_titulo), tipo=p_tipo,
      valor_total=p_valor_total, qtd_parcelas=p_qtd_parcelas, primeira_competencia=p_primeira_competencia,
      observacao=coalesce(p_observacao,''), anexo_path=p_anexo_path, anexo_nome=p_anexo_nome,
      anexo_mime=p_anexo_mime, anexo_size=p_anexo_size where id=v_id;
  else
    insert into public.rh_vales(id,funcionario_id,titulo,tipo,valor_total,qtd_parcelas,primeira_competencia,observacao,
      anexo_path,anexo_nome,anexo_mime,anexo_size) values (v_id,p_funcionario_id,trim(p_titulo),p_tipo,p_valor_total,
      p_qtd_parcelas,p_primeira_competencia,coalesce(p_observacao,''),p_anexo_path,p_anexo_nome,p_anexo_mime,p_anexo_size);
  end if;

  if not v_has_paid then
    delete from public.rh_vale_parcelas where vale_id = v_id;
    v_cents := round(p_valor_total * 100)::bigint;
    v_base := v_cents / p_qtd_parcelas;
    v_remainder := (v_cents % p_qtd_parcelas)::integer;
    for i in 1..p_qtd_parcelas loop
      insert into public.rh_vale_parcelas(vale_id,numero,competencia,valor)
      values (v_id,i,(p_primeira_competencia + ((i-1) || ' months')::interval)::date,
        (v_base + case when i <= v_remainder then 1 else 0 end)::numeric / 100);
    end loop;
  end if;
  return v_id;
end;
$$;
revoke all on function public.rh_save_vale(uuid,uuid,text,text,numeric,integer,date,text,text,text,text,integer) from public, anon;
grant execute on function public.rh_save_vale(uuid,uuid,text,text,numeric,integer,date,text,text,text,text,integer) to authenticated;

create or replace function public.rh_vales_touch_config()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if not rh_internal.is_admin() then raise exception 'Acesso restrito ao administrador'; end if;
  new.updated_by := auth.uid();
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function public.rh_vales_touch_config() from public, anon, authenticated;
create trigger rh_vales_config_guard before update on public.rh_vales_lembrete_config
  for each row execute function public.rh_vales_touch_config();

-- O job roda às 17h de São Paulo; a Edge Function só envia no último dia útil.
do $$
declare v_job bigint;
begin
  for v_job in select jobid from cron.job where jobname = 'rh-vales-monthly-reminder' loop
    perform cron.unschedule(v_job);
  end loop;
  perform cron.schedule('rh-vales-monthly-reminder','0 20 * * *',$job$
    select net.http_post(
      url := 'https://gcksbfstheavpfgcdndb.supabase.co/functions/v1/vales-monthly-reminder',
      headers := jsonb_build_object(
        'Content-Type','application/json',
        'apikey','sb_publishable_UrTJ8_SyM3n800C4LZQWpw_5Ah8Ko98',
        'x-rh-cron-secret',(select secret from public.rh_vales_cron_secrets where id)
      ),
      body := jsonb_build_object('source','cron')
    );
  $job$);
end;
$$;

commit;


