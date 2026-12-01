begin;

create table public.rh_veiculos (
  id uuid primary key default gen_random_uuid(),
  placa text not null unique check (placa = upper(trim(placa)) and length(trim(placa)) between 1 and 30),
  modelo text not null default '' check (length(modelo) <= 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.rh_veiculos enable row level security;
revoke all on public.rh_veiculos from public, anon;
grant select, insert, update, delete on public.rh_veiculos to authenticated;

create policy rh_veiculos_admin_access on public.rh_veiculos
  for all to authenticated
  using ((select rh_internal.is_admin()))
  with check ((select rh_internal.is_admin()));

insert into public.rh_veiculos(placa)
select distinct upper(regexp_replace(trim(placa_veiculo), '\s+', '', 'g'))
from public.rh_vales
where tipo = 'multa' and nullif(trim(placa_veiculo), '') is not null
on conflict (placa) do nothing;

commit;
