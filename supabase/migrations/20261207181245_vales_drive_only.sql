-- New attachments use Google Drive. Legacy paths continue to work until migrated.
-- Only Apps Script receives authorization to create verified Drive receipts.
CREATE TABLE public.rh_vales_drive_receipts (
  path text PRIMARY KEY CHECK(path ~ '^drive/[0-9a-f]{64}$'),
  vale_id uuid NOT NULL,
  funcionario_id uuid NOT NULL REFERENCES public.funcionarios_epi(id),
  kind text NOT NULL CHECK(kind IN ('anexo','boleto')),
  file_name text NOT NULL CHECK(length(trim(file_name)) BETWEEN 1 AND 255),
  mime text NOT NULL CHECK(mime IN ('application/pdf','image/jpeg','image/png','image/webp')),
  size integer NOT NULL CHECK(size BETWEEN 1 AND 10485760),
  sha256 text NOT NULL CHECK(sha256 ~ '^[0-9a-f]{64}$'),
  drive_file_id text NOT NULL UNIQUE CHECK(drive_file_id ~ '^[A-Za-z0-9_-]{10,200}$'),
  drive_folder_id text NOT NULL CHECK(drive_folder_id ~ '^[A-Za-z0-9_-]{10,200}$'),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.rh_vales_drive_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.rh_vales_drive_receipts FROM PUBLIC, anon, authenticated;
GRANT SELECT,INSERT ON public.rh_vales_drive_receipts TO service_role;

-- Validate against the final state because the existing multa RPC updates financial fields
-- and boleto metadata in separate statements within the same transaction.
CREATE FUNCTION rh_internal.validate_vales_drive_receipts() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE item public.rh_vales;
BEGIN
 SELECT * INTO item FROM public.rh_vales WHERE id=NEW.id;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF item.anexo_path LIKE 'drive/%' AND NOT EXISTS(
  SELECT 1 FROM public.rh_vales_drive_receipts r WHERE r.path=item.anexo_path
   AND r.vale_id=item.id AND r.funcionario_id=item.funcionario_id AND r.kind='anexo'
   AND r.file_name=item.anexo_nome AND r.mime=item.anexo_mime AND r.size=item.anexo_size
 ) THEN RAISE EXCEPTION 'O comprovante não está confirmado na pasta deste colaborador.'; END IF;
 IF item.boleto_path LIKE 'drive/%' AND NOT EXISTS(
  SELECT 1 FROM public.rh_vales_drive_receipts r WHERE r.path=item.boleto_path
   AND r.vale_id=item.id AND r.funcionario_id=item.funcionario_id AND r.kind='boleto'
   AND r.file_name=item.boleto_nome AND r.mime=item.boleto_mime AND r.size=item.boleto_size
 ) THEN RAISE EXCEPTION 'O boleto não está confirmado na pasta deste colaborador.'; END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION rh_internal.validate_vales_drive_receipts() FROM PUBLIC,anon,authenticated;
CREATE CONSTRAINT TRIGGER rh_vales_confirm_drive_receipts AFTER INSERT OR UPDATE ON public.rh_vales
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION rh_internal.validate_vales_drive_receipts();

CREATE FUNCTION rh_internal.vale_drive_open_id(p_vale_id uuid,p_kind text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE file_id text;
BEGIN
 IF auth.uid() IS NULL OR NOT rh_internal.is_admin() THEN RAISE EXCEPTION 'Acesso restrito ao administrador.'; END IF;
 IF p_kind IS NULL OR p_kind NOT IN ('anexo','boleto') THEN RAISE EXCEPTION 'Tipo de comprovante inválido.'; END IF;
 SELECT r.drive_file_id INTO file_id
 FROM public.rh_vales v JOIN public.rh_vales_drive_receipts r
   ON r.path=CASE WHEN p_kind='boleto' THEN v.boleto_path ELSE v.anexo_path END
   AND r.vale_id=v.id AND r.funcionario_id=v.funcionario_id AND r.kind=p_kind
 WHERE v.id=p_vale_id;
 IF file_id IS NULL THEN RAISE EXCEPTION 'Comprovante não encontrado no Drive.'; END IF;
 RETURN file_id;
END $$;
REVOKE ALL ON FUNCTION rh_internal.vale_drive_open_id(uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION rh_internal.vale_drive_open_id(uuid,text) TO authenticated;
CREATE FUNCTION public.rh_vale_drive_open_id(p_vale_id uuid,p_kind text) RETURNS text
LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT rh_internal.vale_drive_open_id(p_vale_id,p_kind)
$$;
REVOKE ALL ON FUNCTION public.rh_vale_drive_open_id(uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.rh_vale_drive_open_id(uuid,text) TO authenticated;

CREATE OR REPLACE FUNCTION rh_internal.validate_rh_vales_attachment()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare meta jsonb;
begin
  if new.anexo_path is null or new.anexo_path like 'drive/%' then return new; end if;
  if tg_op = 'UPDATE' and new.anexo_path is not distinct from old.anexo_path
     and new.anexo_nome is not distinct from old.anexo_nome
     and new.anexo_mime is not distinct from old.anexo_mime
     and new.anexo_size is not distinct from old.anexo_size then return new; end if;
  if new.anexo_path !~* ('^' || new.id::text || '/[0-9a-f-]{36}\.(pdf|jpg|png|webp)$') then
    raise exception 'O anexo não corresponde ao vale informado';
  end if;
  select metadata into meta from storage.objects where bucket_id = 'rh-vales' and name = new.anexo_path;
  if meta is null or meta->>'mimetype' is distinct from new.anexo_mime
     or (meta->>'size')::bigint is distinct from new.anexo_size::bigint then
    raise exception 'O comprovante ainda não foi confirmado no armazenamento';
  end if;
  return new;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.rh_save_vale_multa(p_id uuid, p_funcionario_id uuid, p_titulo text, p_tipo text, p_valor_total numeric, p_qtd_parcelas integer, p_primeira_competencia date, p_observacao text, p_anexo_path text, p_anexo_nome text, p_anexo_mime text, p_anexo_size integer, p_placa_veiculo text DEFAULT NULL::text, p_data_infracao date DEFAULT NULL::date, p_numero_auto text DEFAULT NULL::text, p_codigo_infracao text DEFAULT NULL::text, p_status_multa text DEFAULT NULL::text, p_boleto_path text DEFAULT NULL::text, p_boleto_nome text DEFAULT NULL::text, p_boleto_mime text DEFAULT NULL::text, p_boleto_size integer DEFAULT NULL::integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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

  if p_boleto_path is not null and p_boleto_path not like 'drive/%' then
    if p_boleto_path !~* ('^'||v_id::text||'/boleto-[0-9a-f-]{36}\.(pdf|jpg|png|webp)$') then raise exception 'O boleto não corresponde à multa'; end if;
    select metadata->>'mimetype',(metadata->>'size')::bigint into v_mime,v_size from storage.objects where bucket_id='rh-vales' and name=p_boleto_path;
    if v_mime is distinct from p_boleto_mime or v_size is distinct from p_boleto_size::bigint then raise exception 'O boleto ainda não foi confirmado no armazenamento'; end if;
  elsif p_boleto_path is null and (p_boleto_nome is not null or p_boleto_mime is not null or p_boleto_size is not null) then raise exception 'Os dados do boleto estão incompletos';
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
$function$
;

CREATE OR REPLACE FUNCTION rh_internal.queue_vale_drive_file()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare employee_name text; competence text; label text; extension text;
begin
  select nome into employee_name from public.funcionarios_epi where id=new.funcionario_id;
  competence := case when new.primeira_competencia is null then to_char(coalesce(new.data_infracao,current_date),'MM/YYYY') else to_char(new.primeira_competencia,'MM/YYYY') end;
  if new.anexo_path is not null and new.anexo_path not like 'drive/%' and (tg_op='INSERT' or new.anexo_path is distinct from old.anexo_path) then
    extension := lower(regexp_replace(new.anexo_nome,'^.*\.',''));
    label := case when new.tipo='multa' then 'MULTA' else upper(new.tipo) end;
    insert into public.rh_drive_archive_queue(funcionario_id,source_bucket,source_path,filename,mime,category,competence)
    values(new.funcionario_id,'rh-vales',new.anexo_path,
      left(regexp_replace(label||' - '||coalesce(employee_name,'COLABORADOR')||' - '||new.titulo||' - '||competence,'[^[:alnum:] ._-]','','g'),210)||'.'||extension,
      new.anexo_mime,'VALES E MULTAS',new.primeira_competencia)
    on conflict(source_bucket,source_path) do nothing;
  end if;
  if new.boleto_path is not null and new.boleto_path not like 'drive/%' and (tg_op='INSERT' or new.boleto_path is distinct from old.boleto_path) then
    extension := lower(regexp_replace(new.boleto_nome,'^.*\.',''));
    insert into public.rh_drive_archive_queue(funcionario_id,source_bucket,source_path,filename,mime,category,competence)
    values(new.funcionario_id,'rh-vales',new.boleto_path,
      left(regexp_replace('BOLETO MULTA - '||coalesce(employee_name,'MOTORISTA')||' - '||coalesce(new.placa_veiculo,'SEM PLACA')||' - '||coalesce(new.numero_auto,new.codigo_infracao,'AUTO')||' - '||coalesce(new.data_infracao::text,'SEM DATA'),'[^[:alnum:] ._-]','','g'),210)||'.'||extension,
      new.boleto_mime,'VALES E MULTAS',new.primeira_competencia)
    on conflict(source_bucket,source_path) do nothing;
  end if;
  return new;
end;
$function$
;
