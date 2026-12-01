begin;

alter table public.rh_vales
  add column placa_veiculo text,
  add column data_infracao date,
  add column numero_auto text,
  add column codigo_infracao text,
  add column status_multa text,
  add column boleto_path text,
  add column boleto_nome text,
  add column boleto_mime text,
  add column boleto_size integer;

alter table public.rh_vales alter column valor_total drop not null;
alter table public.rh_vales drop constraint rh_vales_valor_total_check;
alter table public.rh_vales add constraint rh_vales_valor_total_check check (valor_total is null or valor_total > 0);
alter table public.rh_vales alter column qtd_parcelas drop not null;
alter table public.rh_vales drop constraint rh_vales_qtd_parcelas_check;
alter table public.rh_vales add constraint rh_vales_qtd_parcelas_check check (qtd_parcelas between 0 and 120);
alter table public.rh_vales alter column primeira_competencia drop not null;
alter table public.rh_vales add constraint rh_vales_multa_status_valid check (
  status_multa is null or status_multa in ('aguardando_boleto','aguardando_desconto','em_desconto','concluida')
);
alter table public.rh_vales add constraint rh_vales_multa_identificacao check (
  tipo <> 'multa' or status_multa is null or (placa_veiculo is not null and data_infracao is not null and codigo_infracao is not null)
);
alter table public.rh_vales add constraint rh_vales_boleto_complete check (
  (boleto_path is null and boleto_nome is null and boleto_mime is null and boleto_size is null)
  or (boleto_path is not null and boleto_nome is not null and length(boleto_nome) between 1 and 255
      and boleto_mime in ('application/pdf','image/jpeg','image/png','image/webp') and boleto_size between 1 and 10485760)
);

update storage.buckets set allowed_mime_types=array['application/pdf','image/jpeg','image/png','image/webp']
where id='rh-vales';
create policy rh_vales_boleto_upload on storage.objects for insert to authenticated
  with check (bucket_id='rh-vales' and rh_internal.is_admin()
    and name ~* '^[0-9a-f-]{36}/boleto-[0-9a-f-]{36}\.(pdf|jpg|png|webp)$');
create policy rh_vales_boleto_read on storage.objects for select to authenticated
  using (bucket_id='rh-vales' and rh_internal.is_admin()
    and exists(select 1 from public.rh_vales v where v.boleto_path=name));
create policy rh_vales_boleto_unlinked_read on storage.objects for select to authenticated
  using (bucket_id='rh-vales' and rh_internal.is_admin()
    and name ~* '^[0-9a-f-]{36}/boleto-[0-9a-f-]{36}\.(pdf|jpg|png|webp)$'
    and not exists(select 1 from public.rh_vales v where v.boleto_path=name));
create policy rh_vales_boleto_delete on storage.objects for delete to authenticated
  using (bucket_id='rh-vales' and rh_internal.is_admin()
    and not exists(select 1 from public.rh_vales v where v.boleto_path=name));

create or replace function public.rh_save_vale_multa(
  p_id uuid, p_funcionario_id uuid, p_titulo text, p_tipo text,
  p_valor_total numeric, p_qtd_parcelas integer, p_primeira_competencia date,
  p_observacao text, p_anexo_path text, p_anexo_nome text, p_anexo_mime text, p_anexo_size integer,
  p_placa_veiculo text default null, p_data_infracao date default null,
  p_numero_auto text default null, p_codigo_infracao text default null,
  p_status_multa text default null, p_boleto_path text default null,
  p_boleto_nome text default null, p_boleto_mime text default null, p_boleto_size integer default null
) returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  v_id uuid := coalesce(p_id,gen_random_uuid());
  v_old public.rh_vales%rowtype;
  v_has_paid boolean;
  v_mime text;
  v_size bigint;
begin
  if not rh_internal.is_admin() then raise exception 'Acesso restrito ao administrador'; end if;
  if p_tipo not in ('vale','multa','outro') then raise exception 'Tipo de lançamento inválido'; end if;
  if p_tipo='multa' then
    if p_funcionario_id is null or length(trim(coalesce(p_titulo,'')))<2 or length(trim(p_titulo))>120
       or nullif(trim(p_placa_veiculo),'') is null or p_data_infracao is null
       or nullif(trim(p_codigo_infracao),'') is null or p_status_multa not in ('aguardando_boleto','aguardando_desconto','em_desconto','concluida') then
      raise exception 'Informe motorista, motivo, placa, data, código e situação da infração';
    end if;
    if p_status_multa='aguardando_boleto' and p_boleto_path is not null then
      raise exception 'Uma multa com boleto anexado não pode permanecer aguardando boleto';
    end if;
    if p_status_multa<>'aguardando_boleto' and (p_valor_total is null or p_valor_total<=0 or p_qtd_parcelas not between 1 and 120 or p_primeira_competencia is null) then
      raise exception 'Ao receber o boleto, informe o valor, o parcelamento e a competência da folha';
    end if;
    if p_status_multa<>'aguardando_boleto' and p_boleto_path is null then raise exception 'Anexe o boleto da multa antes de programar o desconto em folha'; end if;
    if p_valor_total is null and p_status_multa<>'aguardando_boleto' then raise exception 'Informe o valor da multa'; end if;
  else
    if p_valor_total is null or p_valor_total<=0 or p_qtd_parcelas not between 1 and 120 or p_primeira_competencia is null then
      raise exception 'Informe valor, parcelamento e competência';
    end if;
  end if;
  if p_primeira_competencia is not null and p_primeira_competencia<>date_trunc('month',p_primeira_competencia)::date then raise exception 'A competência deve ser informada pelo mês'; end if;

  if p_boleto_path is not null then
    if p_boleto_path !~* ('^'||v_id::text||'/boleto-[0-9a-f-]{36}\.(pdf|jpg|png|webp)$') then raise exception 'O boleto não corresponde à multa'; end if;
    select metadata->>'mimetype',(metadata->>'size')::bigint into v_mime,v_size from storage.objects where bucket_id='rh-vales' and name=p_boleto_path;
    if v_mime is distinct from p_boleto_mime or v_size is distinct from p_boleto_size::bigint then raise exception 'O boleto ainda não foi confirmado no armazenamento'; end if;
  elsif p_boleto_nome is not null or p_boleto_mime is not null or p_boleto_size is not null then raise exception 'Os dados do boleto estão incompletos';
  end if;

  select * into v_old from public.rh_vales where id=v_id for update;
  if p_tipo='multa' and p_status_multa='aguardando_boleto' then
    if found then
      if exists(select 1 from public.rh_vale_parcelas where vale_id=v_id and status='descontado') then raise exception 'Não é possível voltar uma multa com parcelas descontadas para aguardando boleto'; end if;
      delete from public.rh_vale_parcelas where vale_id=v_id;
      update public.rh_vales set funcionario_id=p_funcionario_id,titulo=trim(p_titulo),tipo='multa',valor_total=null,qtd_parcelas=0,primeira_competencia=null,observacao=coalesce(p_observacao,''),anexo_path=p_anexo_path,anexo_nome=p_anexo_nome,anexo_mime=p_anexo_mime,anexo_size=p_anexo_size,placa_veiculo=upper(trim(p_placa_veiculo)),data_infracao=p_data_infracao,numero_auto=nullif(trim(p_numero_auto),''),codigo_infracao=trim(p_codigo_infracao),status_multa=p_status_multa,boleto_path=null,boleto_nome=null,boleto_mime=null,boleto_size=null where id=v_id;
    else
      insert into public.rh_vales(id,funcionario_id,titulo,tipo,valor_total,qtd_parcelas,primeira_competencia,observacao,anexo_path,anexo_nome,anexo_mime,anexo_size,placa_veiculo,data_infracao,numero_auto,codigo_infracao,status_multa)
      values(v_id,p_funcionario_id,trim(p_titulo),'multa',null,0,null,coalesce(p_observacao,''),p_anexo_path,p_anexo_nome,p_anexo_mime,p_anexo_size,upper(trim(p_placa_veiculo)),p_data_infracao,nullif(trim(p_numero_auto),''),trim(p_codigo_infracao),p_status_multa);
    end if;
  else
    perform public.rh_save_vale(v_id,p_funcionario_id,p_titulo,p_tipo,p_valor_total,p_qtd_parcelas,p_primeira_competencia,coalesce(p_observacao,''),p_anexo_path,p_anexo_nome,p_anexo_mime,p_anexo_size);
    update public.rh_vales set placa_veiculo=case when p_tipo='multa' then upper(trim(p_placa_veiculo)) else null end,
      data_infracao=case when p_tipo='multa' then p_data_infracao else null end,
      numero_auto=case when p_tipo='multa' then nullif(trim(p_numero_auto),'') else null end,
      codigo_infracao=case when p_tipo='multa' then nullif(trim(p_codigo_infracao),'') else null end,
      status_multa=case when p_tipo='multa' then p_status_multa else null end,
      boleto_path=case when p_tipo='multa' then p_boleto_path else null end,
      boleto_nome=case when p_tipo='multa' then p_boleto_nome else null end,
      boleto_mime=case when p_tipo='multa' then p_boleto_mime else null end,
      boleto_size=case when p_tipo='multa' then p_boleto_size else null end
      where id=v_id;
  end if;
  return v_id;
end;
$$;
revoke all on function public.rh_save_vale_multa(uuid,uuid,text,text,numeric,integer,date,text,text,text,text,integer,text,date,text,text,text,text,text,text,integer) from public,anon;
grant execute on function public.rh_save_vale_multa(uuid,uuid,text,text,numeric,integer,date,text,text,text,text,integer,text,date,text,text,text,text,text,text,integer) to authenticated;

commit;
