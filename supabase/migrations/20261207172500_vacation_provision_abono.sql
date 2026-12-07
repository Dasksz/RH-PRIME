-- Existing provisions keep their full gozo duration (zero planned abono).
ALTER TABLE public.rh_ferias_provisoes
  ADD COLUMN dias_abono integer NOT NULL DEFAULT 0,
  ADD CONSTRAINT rh_ferias_provisoes_abono_check CHECK(dias_abono BETWEEN 0 AND 10 AND dias_abono < dias_provisionados);

CREATE OR REPLACE FUNCTION rh_internal.rh_vacation_provision_mutate(p_action text, p_payload jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  provision public.rh_ferias_provisoes;
  employee public.funcionarios_epi;
  provision_id uuid;
  employee_id uuid;
  period_start date;
  period_end date;
  start_date date;
  days integer;
  abono integer;
  entitled integer;
  already_sold integer;
  admission date;
  obs text;
  today date:=(now() at time zone 'America/Sao_Paulo')::date;
BEGIN
  IF auth.uid() IS NULL OR NOT rh_internal.can_write() THEN RAISE EXCEPTION 'Acesso de edição necessário.'; END IF;

IF p_action='cancelar' THEN
    provision_id:=nullif(p_payload->>'id','')::uuid;
    IF provision_id IS NULL THEN RAISE EXCEPTION 'Selecione a provisão que será excluída.'; END IF;
    SELECT * INTO provision FROM public.rh_ferias_provisoes WHERE id=provision_id FOR UPDATE;
    IF provision.id IS NULL OR provision.status<>'ativa' OR NOT rh_internal.can_read_employee(provision.funcionario_id) THEN
      RAISE EXCEPTION 'Provisão ativa não encontrada ou fora da área autorizada.';
    END IF;
    obs:=trim(coalesce(p_payload->>'motivo',''));
    IF length(obs)<10 OR length(obs)>1800 THEN
      RAISE EXCEPTION 'Informe um motivo de 10 a 1.800 caracteres.';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtext(provision.funcionario_id::text));
    UPDATE public.rh_ferias_provisoes
    SET status='cancelada',
        observacao='Cancelada pelo RH em '||to_char((now() at time zone 'America/Sao_Paulo')::date,'DD/MM/YYYY')||'. Motivo: '||obs,
        updated_at=now()
    WHERE id=provision_id;
    RETURN provision_id;
  END IF;
  IF p_action<>'salvar' THEN RAISE EXCEPTION 'Ação de provisão inválida.'; END IF;


  provision_id:=nullif(p_payload->>'id','')::uuid;
  IF provision_id IS NOT NULL THEN
    SELECT * INTO provision FROM public.rh_ferias_provisoes WHERE id=provision_id FOR UPDATE;
    IF provision.id IS NULL OR NOT rh_internal.can_read_employee(provision.funcionario_id) THEN
      RAISE EXCEPTION 'Provisão fora da área autorizada.';
    END IF;
    IF p_payload ? 'expected_updated_at' AND (
      provision.updated_at IS DISTINCT FROM (p_payload->>'expected_updated_at')::timestamptz
      OR provision.status<>'ativa' OR provision.data_inicio<=today
    ) THEN RAISE EXCEPTION 'A provisão mudou desde a exportação ou já começou.'; END IF;
    employee_id:=provision.funcionario_id;
  ELSE
    employee_id:=nullif(p_payload->>'funcionario_id','')::uuid;
  END IF;

  SELECT * INTO employee FROM public.funcionarios_epi WHERE id=employee_id;
  IF employee.id IS NULL OR NOT rh_internal.can_read_employee(employee.id) THEN
    RAISE EXCEPTION 'Colaborador fora da área autorizada.';
  END IF;
  IF employee.data_desligamento IS NOT NULL AND employee.data_desligamento<today THEN
    RAISE EXCEPTION 'Não é possível criar provisão para colaborador desligado.';
  END IF;

  period_start:=(p_payload->>'periodo_inicio')::date;
  period_end:=(p_payload->>'periodo_fim')::date;
  start_date:=(p_payload->>'data_inicio')::date;
  IF p_payload ? 'expected_updated_at' THEN
    BEGIN
      admission:=CASE WHEN employee.admissao ~ '^\d{2}/\d{2}/\d{4}$'
        THEN to_date(employee.admissao,'DD/MM/YYYY')
        WHEN employee.admissao ~ '^\d{4}-\d{2}-\d{2}($|T)' THEN left(employee.admissao,10)::date
        ELSE NULL END;
    EXCEPTION WHEN datetime_field_overflow OR invalid_datetime_format THEN admission:=NULL;
    END;
  END IF;
  IF p_payload ? 'expected_updated_at' AND (start_date<today OR
    NOT EXISTS (
      SELECT 1 FROM public.rh_ferias_periodos p
      WHERE p.funcionario_id=employee.id AND p.inicio=period_start AND p.fim=period_end
      UNION ALL
      SELECT 1 FROM generate_series(0,99) AS n
      WHERE (admission + make_interval(years=>n))::date=period_start
        AND (admission + make_interval(years=>n+1))::date-1=period_end
    )
  ) THEN RAISE EXCEPTION 'Confira a data de início e o período aquisitivo.'; END IF;
  days:=(p_payload->>'dias_provisionados')::integer;
  abono:=coalesce((p_payload->>'dias_abono')::integer,provision.dias_abono,0);
  obs:=coalesce(p_payload->>'observacao','');
  IF period_end<period_start OR period_end>=(period_start+interval '1 year')::date THEN
    RAISE EXCEPTION 'Confira o período aquisitivo selecionado.';
  END IF;
  IF days NOT BETWEEN 1 AND 30 OR length(obs)>2000 THEN
    RAISE EXCEPTION 'Informe de 1 a 30 dias de provisão e uma observação de até 2.000 caracteres.';
  END IF;
  IF NOT rh_internal.vacation_start_allowed(start_date) THEN
    RAISE EXCEPTION 'A data de início deve ser de segunda a quarta-feira e não pode ser feriado nacional.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(employee.id::text));
  SELECT p.direito, coalesce(p.abono_base,0) + coalesce((
    SELECT sum(l.dias_abono) FROM public.rh_ferias_lancamentos l WHERE l.periodo_id=p.id AND l.status<>'cancelado'
  ),0) INTO entitled,already_sold FROM public.rh_ferias_periodos p
  WHERE p.funcionario_id=employee.id AND p.inicio=period_start;
  IF days IS NULL OR days>coalesce(entitled,30) OR abono<0 OR abono>=days
    OR abono>greatest(0,least(10,coalesce(entitled,30)/3-coalesce(already_sold,0))) THEN
    RAISE EXCEPTION 'Confira os dias de gozo e o limite de abono do período.';
  END IF;
  IF EXISTS(
    SELECT 1 FROM public.rh_ferias_provisoes p
    WHERE p.funcionario_id=employee.id AND p.periodo_inicio=period_start AND p.status='ativa'
      AND p.id IS DISTINCT FROM provision_id
  ) THEN RAISE EXCEPTION 'Já existe provisão para esse período aquisitivo. Edite a provisão existente.'; END IF;

  IF EXISTS(
    SELECT 1 FROM public.rh_ferias_provisoes p
    WHERE p.funcionario_id=employee.id AND p.status='ativa' AND p.id IS DISTINCT FROM provision_id
      AND p.data_inicio<start_date+(days-abono) AND p.data_inicio+(p.dias_provisionados-p.dias_abono)>start_date
  ) THEN RAISE EXCEPTION 'As datas se sobrepõem a outra provisão desse colaborador.'; END IF;

  IF EXISTS(
    SELECT 1 FROM public.rh_ferias_lancamentos l
    JOIN public.rh_ferias_periodos p ON p.id=l.periodo_id
    WHERE p.funcionario_id=employee.id AND l.status<>'cancelado'
      AND l.inicio<start_date+(days-abono) AND l.fim>=start_date
  ) THEN RAISE EXCEPTION 'As datas se sobrepõem a uma programação de férias já registrada.'; END IF;

  IF provision_id IS NULL THEN
    INSERT INTO public.rh_ferias_provisoes(funcionario_id,periodo_inicio,periodo_fim,data_inicio,dias_provisionados,dias_abono,observacao,created_by)
    VALUES(employee.id,period_start,period_end,start_date,days,abono,obs,auth.uid()) RETURNING id INTO provision_id;
  ELSE
    UPDATE public.rh_ferias_provisoes
    SET periodo_inicio=period_start,periodo_fim=period_end,data_inicio=start_date,dias_provisionados=days,dias_abono=abono,observacao=obs,updated_at=now()
    WHERE id=provision_id;
  END IF;
  RETURN provision_id;
END $function$;
