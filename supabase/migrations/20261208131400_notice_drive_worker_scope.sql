
-- Backend privado para a implantação independente do Apps Script.
create table rh_internal.notice_drive_bootstrap (
  singleton boolean primary key check(singleton),
  token_hash text not null,
  expires_at timestamptz not null
);
alter table rh_internal.notice_drive_bootstrap enable row level security;
revoke all on rh_internal.notice_drive_bootstrap from public,anon,authenticated,service_role;

create function public.rh_take_notice_drive_bootstrap(p_token text) returns text
language plpgsql security definer set search_path='' as $$
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then return null; end if;
  delete from rh_internal.notice_drive_bootstrap where singleton and expires_at>clock_timestamp()
    and token_hash=encode(extensions.digest(p_token,'sha256'),'hex');
  if not found then return null; end if;
  return public.rh_get_notice_drive_event_key();
end $$;
revoke all on function public.rh_take_notice_drive_bootstrap(text) from public,anon,authenticated;
grant execute on function public.rh_take_notice_drive_bootstrap(text) to service_role;

create function public.rh_read_notice_drive_lease(p_id uuid,p_kind text,p_revision bigint) returns jsonb
language sql security definer set search_path='' as $$
 select jsonb_build_object('storage_path',s.source_path,'filename',s.filename,'nome',e.nome,'cpf',e.cpf,
   'linked_folder',l.folder_id,'template_pending',coalesce(l.template_pending,false),
   'active_folder_id',a.active_folder_id,'former_folder_id',a.former_folder_id)
 from rh_internal.scheduled_notice_drive_state s
 join public.funcionarios_epi e on e.id=s.employee_id
 left join public.rh_drive_links l on l.funcionario_id=e.id
 cross join public.rh_automation_settings a
 where a.id=true and s.employee_id=p_id and s.document_kind=p_kind
 and s.revision=p_revision and s.claimed_revision=p_revision and s.status='processing'
 and s.claimed_at>now()-interval '8 minutes'
 and (case s.document_kind when 'aviso_previo' then e.aviso_previo_path when 'rescisao' then e.rescisao_path end)=s.source_path
$$;
revoke all on function public.rh_read_notice_drive_lease(uuid,text,bigint) from public,anon,authenticated;
grant execute on function public.rh_read_notice_drive_lease(uuid,text,bigint) to service_role;
