begin;

create table public.rh_drive_archive_queue (
  id uuid primary key default gen_random_uuid(),
  funcionario_id uuid not null references public.funcionarios_epi(id),
  source_bucket text not null check (source_bucket in ('rh-vales','rh-ponto-comprovantes')),
  source_path text not null,
  filename text not null check (length(filename) between 1 and 240),
  mime text not null check (mime in ('application/pdf','image/jpeg','image/png','image/webp')),
  category text not null check (category in ('VALES E MULTAS','REGISTROS DE PONTO')),
  competence date,
  status text not null default 'queued' check (status in ('queued','processing','complete','failed')),
  drive_file_id text,
  drive_url text,
  attempts smallint not null default 0,
  next_attempt_at timestamptz not null default now(),
  last_error text,
  queued_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(source_bucket,source_path)
);
create index rh_drive_archive_queue_pending_idx
  on public.rh_drive_archive_queue(next_attempt_at,queued_at) where status='queued';
alter table public.rh_drive_archive_queue enable row level security;
revoke all on public.rh_drive_archive_queue from public,anon,authenticated;
grant select on public.rh_drive_archive_queue to authenticated;
grant select,insert,update on public.rh_drive_archive_queue to service_role;
create policy rh_drive_archive_queue_admin_read on public.rh_drive_archive_queue
  for select to authenticated using (rh_internal.is_admin());

create or replace function rh_internal.queue_vale_drive_file()
returns trigger language plpgsql security definer set search_path = '' as $$
declare employee_name text; competence text; label text; extension text;
begin
  select nome into employee_name from public.funcionarios_epi where id=new.funcionario_id;
  competence := case when new.primeira_competencia is null then to_char(coalesce(new.data_infracao,current_date),'MM/YYYY') else to_char(new.primeira_competencia,'MM/YYYY') end;
  if new.anexo_path is not null and (tg_op='INSERT' or new.anexo_path is distinct from old.anexo_path) then
    extension := lower(regexp_replace(new.anexo_nome,'^.*\.',''));
    label := case when new.tipo='multa' then 'MULTA' else upper(new.tipo) end;
    insert into public.rh_drive_archive_queue(funcionario_id,source_bucket,source_path,filename,mime,category,competence)
    values(new.funcionario_id,'rh-vales',new.anexo_path,
      left(regexp_replace(label||' - '||coalesce(employee_name,'COLABORADOR')||' - '||new.titulo||' - '||competence,'[^[:alnum:] ._-]','','g'),210)||'.'||extension,
      new.anexo_mime,'VALES E MULTAS',new.primeira_competencia)
    on conflict(source_bucket,source_path) do nothing;
  end if;
  if new.boleto_path is not null and (tg_op='INSERT' or new.boleto_path is distinct from old.boleto_path) then
    extension := lower(regexp_replace(new.boleto_nome,'^.*\.',''));
    insert into public.rh_drive_archive_queue(funcionario_id,source_bucket,source_path,filename,mime,category,competence)
    values(new.funcionario_id,'rh-vales',new.boleto_path,
      left(regexp_replace('BOLETO MULTA - '||coalesce(employee_name,'MOTORISTA')||' - '||coalesce(new.placa_veiculo,'SEM PLACA')||' - '||coalesce(new.numero_auto,new.codigo_infracao,'AUTO')||' - '||coalesce(new.data_infracao::text,'SEM DATA'),'[^[:alnum:] ._-]','','g'),210)||'.'||extension,
      new.boleto_mime,'VALES E MULTAS',new.primeira_competencia)
    on conflict(source_bucket,source_path) do nothing;
  end if;
  return new;
end;
$$;
revoke all on function rh_internal.queue_vale_drive_file() from public,anon,authenticated;
create trigger rh_vale_queue_drive_files after insert or update of anexo_path,boleto_path on public.rh_vales
  for each row execute function rh_internal.queue_vale_drive_file();

create or replace function rh_internal.queue_ponto_drive_file()
returns trigger language plpgsql security definer set search_path = '' as $$
declare employee_id uuid; employee_name text; occurrence_date date; extension text;
begin
  select o.funcionario_id,e.nome,o.dia into employee_id,employee_name,occurrence_date
  from public.rh_ponto_ocorrencias o join public.funcionarios_epi e on e.id=o.funcionario_id
  where o.id=new.ocorrencia_id;
  if employee_id is null then return new; end if;
  extension := lower(regexp_replace(new.nome,'^.*\.',''));
  insert into public.rh_drive_archive_queue(funcionario_id,source_bucket,source_path,filename,mime,category)
  values(employee_id,'rh-ponto-comprovantes',new.path,
    left(regexp_replace('COMPROVANTE PONTO - '||employee_name||' - '||to_char(occurrence_date,'DD.MM.YYYY')||' - '||new.nome,'[^[:alnum:] ._-]','','g'),210)||'.'||extension,
    new.mime,'REGISTROS DE PONTO')
  on conflict(source_bucket,source_path) do nothing;
  return new;
end;
$$;
revoke all on function rh_internal.queue_ponto_drive_file() from public,anon,authenticated;
create trigger rh_ponto_anexo_queue_drive after insert on public.rh_ponto_anexos
  for each row execute function rh_internal.queue_ponto_drive_file();

insert into public.rh_drive_archive_queue(funcionario_id,source_bucket,source_path,filename,mime,category,competence)
select v.funcionario_id,'rh-vales',v.anexo_path,
  left(regexp_replace((case when v.tipo='multa' then 'MULTA' else upper(v.tipo) end)||' - '||coalesce(e.nome,'COLABORADOR')||' - '||v.titulo||' - '||to_char(coalesce(v.primeira_competencia,v.data_infracao,current_date),'MM/YYYY'),'[^[:alnum:] ._-]','','g'),210)||'.'||lower(regexp_replace(v.anexo_nome,'^.*\.','')),
  v.anexo_mime,'VALES E MULTAS',v.primeira_competencia
from public.rh_vales v join public.funcionarios_epi e on e.id=v.funcionario_id where v.anexo_path is not null
on conflict(source_bucket,source_path) do nothing;
insert into public.rh_drive_archive_queue(funcionario_id,source_bucket,source_path,filename,mime,category,competence)
select v.funcionario_id,'rh-vales',v.boleto_path,
  left(regexp_replace('BOLETO MULTA - '||coalesce(e.nome,'MOTORISTA')||' - '||coalesce(v.placa_veiculo,'SEM PLACA')||' - '||coalesce(v.numero_auto,v.codigo_infracao,'AUTO')||' - '||coalesce(v.data_infracao::text,'SEM DATA'),'[^[:alnum:] ._-]','','g'),210)||'.'||lower(regexp_replace(v.boleto_nome,'^.*\.','')),
  v.boleto_mime,'VALES E MULTAS',v.primeira_competencia
from public.rh_vales v join public.funcionarios_epi e on e.id=v.funcionario_id where v.boleto_path is not null
on conflict(source_bucket,source_path) do nothing;
insert into public.rh_drive_archive_queue(funcionario_id,source_bucket,source_path,filename,mime,category)
select o.funcionario_id,'rh-ponto-comprovantes',a.path,
  left(regexp_replace('COMPROVANTE PONTO - '||e.nome||' - '||to_char(o.dia,'DD.MM.YYYY')||' - '||a.nome,'[^[:alnum:] ._-]','','g'),210)||'.'||lower(regexp_replace(a.nome,'^.*\.','')),
  a.mime,'REGISTROS DE PONTO'
from public.rh_ponto_anexos a join public.rh_ponto_ocorrencias o on o.id=a.ocorrencia_id join public.funcionarios_epi e on e.id=o.funcionario_id
on conflict(source_bucket,source_path) do nothing;

commit;
