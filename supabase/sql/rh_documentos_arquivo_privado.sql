alter table public.rh_delivery_documents
  add column if not exists archive_only boolean not null default false;

create or replace function rh_internal.delivery_archive_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and old.archive_only and not new.archive_only then
    raise exception 'O documento foi reservado para arquivamento';
  end if;
  if new.archive_only and (
    new.source <> 'upload'
    or new.status not in ('prepared', 'uploading', 'failed', 'cancelled')
    or new.approved_at is not null
    or new.drive_public_reader_at is not null
  ) then
    raise exception 'Documento reservado para arquivamento privado';
  end if;
  return new;
end;
$$;
revoke all on function rh_internal.delivery_archive_guard() from public, anon, authenticated;
drop trigger if exists delivery_archive_guard on public.rh_delivery_documents;
create trigger delivery_archive_guard
before insert or update on public.rh_delivery_documents
for each row execute function rh_internal.delivery_archive_guard();
