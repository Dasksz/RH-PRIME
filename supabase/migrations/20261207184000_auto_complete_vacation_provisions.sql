-- Uma provisão baixada mantém o vínculo, inclusive após o estorno do lançamento.
ALTER TABLE public.rh_ferias_provisoes
  DROP CONSTRAINT rh_ferias_provisoes_status_check,
  ADD COLUMN lancamento_baixa_id uuid REFERENCES public.rh_ferias_lancamentos(id) ON DELETE RESTRICT,
  ADD COLUMN motivo_baixa_pendente text,
  ADD CONSTRAINT rh_ferias_provisoes_status_check CHECK (status IN ('ativa','cancelada','baixada')),
  ADD CONSTRAINT rh_ferias_provisoes_baixa_consistente CHECK ((status='baixada')=(lancamento_baixa_id IS NOT NULL));

CREATE FUNCTION rh_internal.ferias_provisao_preservar_baixa()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF OLD.status='baixada' AND NEW IS DISTINCT FROM OLD THEN
    RAISE EXCEPTION 'A provisão já foi baixada. Corrija ou estorne o lançamento no histórico de férias.';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION rh_internal.ferias_provisao_preservar_baixa() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER ferias_provisao_preservar_baixa BEFORE UPDATE ON public.rh_ferias_provisoes
  FOR EACH ROW EXECUTE FUNCTION rh_internal.ferias_provisao_preservar_baixa();

CREATE FUNCTION rh_internal.ferias_baixar_provisoes()
RETURNS integer LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  hoje date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  candidato record;
  provisao public.rh_ferias_provisoes%ROWTYPE;
  periodo public.rh_ferias_periodos%ROWTYPE;
  lancamento public.rh_ferias_lancamentos%ROWTYPE;
  gozo integer;
  termino date;
  usado integer;
  abono_usado integer;
  motivo text;
  total integer:=0;
BEGIN
  FOR candidato IN
    SELECT id,funcionario_id,periodo_inicio,periodo_fim
    FROM public.rh_ferias_provisoes
    WHERE status='ativa' AND data_inicio+dias_provisionados-dias_abono-1<hoje
    ORDER BY funcionario_id,periodo_inicio,id
  LOOP
    BEGIN
      SELECT * INTO periodo FROM public.rh_ferias_periodos
      WHERE funcionario_id=candidato.funcionario_id AND inicio=candidato.periodo_inicio
      FOR UPDATE NOWAIT;
      SELECT * INTO provisao FROM public.rh_ferias_provisoes
      WHERE id=candidato.id AND status='ativa' FOR UPDATE NOWAIT;
      IF NOT FOUND OR provisao.periodo_inicio<>candidato.periodo_inicio
        OR provisao.periodo_fim<>candidato.periodo_fim THEN CONTINUE; END IF;
      IF NOT pg_try_advisory_xact_lock(hashtext(provisao.funcionario_id::text)) THEN CONTINUE; END IF;
      gozo:=provisao.dias_provisionados-provisao.dias_abono;
      termino:=provisao.data_inicio+gozo-1;
      IF termino>=hoje THEN CONTINUE; END IF;
      motivo:=NULL;

      IF periodo.id IS NULL OR periodo.fim<>provisao.periodo_fim THEN
        motivo:='Confira o período aquisitivo e o direito no cadastro.';
      ELSIF EXISTS (
        SELECT 1 FROM public.funcionarios_epi
        WHERE id=provisao.funcionario_id AND data_desligamento<termino
      ) THEN
        motivo:='Confira as datas em relação ao desligamento.';
      ELSE
        SELECT l.* INTO lancamento FROM public.rh_ferias_lancamentos l
        WHERE l.periodo_id=periodo.id AND l.inicio=provisao.data_inicio AND l.fim=termino
          AND l.dias_gozo=gozo AND l.dias_abono=provisao.dias_abono AND l.status<>'cancelado'
        ORDER BY l.created_at LIMIT 1 FOR UPDATE NOWAIT;
        IF lancamento.id IS NOT NULL THEN
          IF lancamento.status='programado' THEN
            UPDATE public.rh_ferias_lancamentos SET status='concluido',updated_at=now()
            WHERE id=lancamento.id;
          END IF;
        ELSE
          SELECT periodo.gozo_base+periodo.abono_base+coalesce(sum(dias_gozo+dias_abono),0),
                 periodo.abono_base+coalesce(sum(dias_abono),0)
          INTO usado,abono_usado FROM public.rh_ferias_lancamentos
          WHERE periodo_id=periodo.id AND status<>'cancelado';
          IF EXISTS (
            SELECT 1 FROM public.rh_ferias_lancamentos l
            JOIN public.rh_ferias_periodos p ON p.id=l.periodo_id
            WHERE p.funcionario_id=provisao.funcionario_id AND l.inicio<=termino AND l.fim>=provisao.data_inicio
              AND (l.status<>'cancelado' OR (l.periodo_id=periodo.id AND l.inicio=provisao.data_inicio AND l.fim=termino))
          ) THEN
            motivo:='Há outro lançamento ou estorno nas datas previstas.';
          ELSIF usado+provisao.dias_provisionados>periodo.direito OR abono_usado+provisao.dias_abono>periodo.direito/3 THEN
            motivo:='Confira o saldo de férias e o limite de abono.';
          ELSIF provisao.data_inicio<=periodo.fim OR gozo<5 OR gozo<periodo.direito-provisao.dias_abono OR EXISTS (
            SELECT 1 FROM public.rh_ferias_lancamentos
            WHERE periodo_id=periodo.id AND status<>'cancelado' AND dias_gozo>0
          ) THEN
            motivo:='Antecipação ou fracionamento sem programação correspondente. Confira o registro com o DP.';
          ELSE
            INSERT INTO public.rh_ferias_lancamentos
              (periodo_id,inicio,fim,dias_gozo,dias_abono,status,origem,observacao)
            VALUES
              (periodo.id,provisao.data_inicio,termino,gozo,provisao.dias_abono,
               'concluido','provisao_automatica','Baixa automática após o fim da provisão de férias.')
            RETURNING id INTO lancamento.id;
          END IF;
        END IF;
      END IF;

      IF motivo IS NOT NULL THEN
        UPDATE public.rh_ferias_provisoes SET motivo_baixa_pendente=motivo
        WHERE id=provisao.id AND motivo_baixa_pendente IS DISTINCT FROM motivo;
        CONTINUE;
      END IF;
      UPDATE public.rh_ferias_provisoes SET status='baixada',lancamento_baixa_id=lancamento.id,
        motivo_baixa_pendente=NULL,updated_at=now() WHERE id=provisao.id;
      UPDATE public.rh_ferias_periodos SET controlado=true,updated_at=now() WHERE id=periodo.id;
      PERFORM rh_internal.ferias_sync_legacy(periodo.id);
      total:=total+1;
    EXCEPTION WHEN lock_not_available OR deadlock_detected THEN
      CONTINUE;
    END;
  END LOOP;
  RETURN total;
END;
$$;

REVOKE ALL ON FUNCTION rh_internal.ferias_baixar_provisoes() FROM PUBLIC,anon,authenticated,service_role;

-- 00:05 em São Paulo. Faz a primeira baixa de provisões encerradas na publicação.
SELECT cron.schedule('rh-ferias-baixa-provisoes','5 3 * * *','SELECT rh_internal.ferias_baixar_provisoes()');
SELECT rh_internal.ferias_baixar_provisoes();
