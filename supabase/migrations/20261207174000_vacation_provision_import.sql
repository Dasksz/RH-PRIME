-- The batch uses the existing authorized mutation and commits all rows together.
CREATE OR REPLACE FUNCTION public.rh_vacation_provision_import(p_rows jsonb)
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO ''
AS $$
DECLARE
  item jsonb;
  applied integer:=0;
BEGIN
  IF jsonb_typeof(p_rows) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Selecione a planilha de provisões.';
  END IF;
  IF jsonb_array_length(p_rows) NOT BETWEEN 1 AND 10000 THEN
    RAISE EXCEPTION 'Informe de 1 a 10.000 alterações.';
  END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(p_rows)
    ORDER BY value->>'funcionario_id',value->>'periodo_inicio'
  LOOP
    IF NOT (item ? 'expected_updated_at') OR NOT (item ? 'linha') THEN
      RAISE EXCEPTION 'A linha não contém a referência da versão original.';
    END IF;
    BEGIN
      PERFORM public.rh_vacation_provision_mutate('salvar',item);
    EXCEPTION WHEN raise_exception THEN
      RAISE EXCEPTION 'Linha % · %', item->>'linha', SQLERRM;
    END;
    applied:=applied+1;
  END LOOP;
  RETURN applied;
END;
$$;
REVOKE ALL ON FUNCTION public.rh_vacation_provision_import(jsonb) FROM public,anon;
GRANT EXECUTE ON FUNCTION public.rh_vacation_provision_import(jsonb) TO authenticated;
