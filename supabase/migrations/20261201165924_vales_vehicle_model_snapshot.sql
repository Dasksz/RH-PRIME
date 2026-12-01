begin;

alter table public.rh_vales
  add column modelo_veiculo text not null default '' check (length(modelo_veiculo) <= 120);

create or replace function rh_internal.sync_rh_vehicle_catalog()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.tipo <> 'multa' or nullif(trim(new.placa_veiculo), '') is null then
    if new.tipo <> 'multa' then new.modelo_veiculo := ''; end if;
    return new;
  end if;

  new.placa_veiculo := upper(regexp_replace(trim(new.placa_veiculo), '\s+', '', 'g'));
  new.modelo_veiculo := trim(coalesce(new.modelo_veiculo, ''));

  insert into public.rh_veiculos as existing (placa, modelo)
  values (new.placa_veiculo, new.modelo_veiculo)
  on conflict (placa) do update
    set modelo = case when excluded.modelo <> '' then excluded.modelo else existing.modelo end,
        updated_at = now();

  return new;
end;
$$;

revoke all on function rh_internal.sync_rh_vehicle_catalog() from public, anon, authenticated;
create trigger rh_vales_sync_vehicle_catalog
  before insert or update of placa_veiculo, modelo_veiculo on public.rh_vales
  for each row execute function rh_internal.sync_rh_vehicle_catalog();

commit;
