begin;

alter table public.rh_vales_lembrete_config
  add column if not exists recipient_email text;

create or replace function public.rh_vales_touch_config()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if auth.uid() is not null and not rh_internal.is_admin() then
    raise exception 'Acesso restrito ao administrador';
  end if;
  new.updated_by := auth.uid();
  new.updated_at := now();
  return new;
end;
$$;

update public.rh_vales_lembrete_config c
set recipient_email = u.email
from auth.users u
where c.recipient_profile_id = u.id
  and c.recipient_email is distinct from u.email;

create or replace function rh_internal.sync_vales_recipient_email()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.email is distinct from old.email then
    update public.rh_vales_lembrete_config
      set recipient_email = new.email,
          updated_by = null,
          updated_at = now()
      where recipient_profile_id = new.id;
  end if;
  return new;
end;
$$;
revoke all on function rh_internal.sync_vales_recipient_email() from public, anon, authenticated;
create trigger rh_vales_recipient_email_sync
  after update of email on auth.users
  for each row when (new.email is distinct from old.email)
  execute function rh_internal.sync_vales_recipient_email();

commit;
