-- Remove from the operational list while retaining the audit history.
ALTER TABLE public.rh_trainings ADD COLUMN excluido_em timestamptz, ADD COLUMN excluido_por uuid;
ALTER POLICY trainings_read ON public.rh_trainings
 USING (excluido_em IS NULL AND EXISTS(SELECT 1 FROM public.profiles WHERE id=(SELECT auth.uid()) AND status IN ('admin','aprovado')));

CREATE FUNCTION rh_internal.guard_excluded_training() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF OLD.excluido_em IS NOT NULL THEN
  RAISE EXCEPTION 'Este treinamento já foi excluído.';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION rh_internal.guard_excluded_training() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER prevent_update_excluded_training BEFORE UPDATE ON public.rh_trainings
 FOR EACH ROW EXECUTE FUNCTION rh_internal.guard_excluded_training();

CREATE FUNCTION rh_internal.guard_training_file_on_insert() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE deleted_at timestamptz;
BEGIN
 SELECT excluido_em INTO deleted_at FROM public.rh_trainings WHERE id=NEW.treinamento_id FOR UPDATE;
 IF NOT FOUND OR deleted_at IS NOT NULL THEN
  RAISE EXCEPTION 'Este treinamento já foi excluído.';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION rh_internal.guard_training_file_on_insert() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER prevent_attachments_for_excluded_training BEFORE INSERT ON public.rh_training_files
 FOR EACH ROW EXECUTE FUNCTION rh_internal.guard_training_file_on_insert();

CREATE FUNCTION rh_internal.training_exclude(p_id uuid,p_versao integer) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE old_row public.rh_trainings; new_row public.rh_trainings;
BEGIN
 IF auth.uid() IS NULL OR NOT rh_internal.is_admin() THEN
  RAISE EXCEPTION 'Somente administradores podem excluir treinamentos.';
 END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(73411929);
 SELECT * INTO old_row FROM public.rh_trainings WHERE id=p_id FOR UPDATE;
 IF NOT FOUND OR old_row.excluido_em IS NOT NULL OR old_row.versao IS DISTINCT FROM p_versao THEN
  RAISE EXCEPTION 'O treinamento mudou. Atualize a página antes de excluir.';
 END IF;
 IF old_row.drive_folder_id IS NOT NULL OR EXISTS(SELECT 1 FROM public.rh_training_files WHERE treinamento_id=p_id) THEN
  RAISE EXCEPTION 'Não é possível excluir: há comprovante ou tentativa de envio registrada.';
 END IF;
 UPDATE public.rh_trainings SET excluido_em=pg_catalog.now(),excluido_por=auth.uid(),
  versao=versao+1,updated_at=pg_catalog.now() WHERE id=p_id RETURNING * INTO new_row;
 INSERT INTO public.rh_training_events(treinamento_id,antes,depois,created_by)
 VALUES(p_id,to_jsonb(old_row),to_jsonb(new_row),auth.uid());
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION rh_internal.training_exclude(uuid,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION rh_internal.training_exclude(uuid,integer) TO authenticated;

CREATE FUNCTION public.rh_excluir_treinamento(p_id uuid,p_versao integer) RETURNS boolean
LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT rh_internal.training_exclude(p_id,p_versao)
$$;
REVOKE ALL ON FUNCTION public.rh_excluir_treinamento(uuid,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.rh_excluir_treinamento(uuid,integer) TO authenticated;
