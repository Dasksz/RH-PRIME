BEGIN;
DO $$
DECLARE admin_id uuid; regular_id uuid; empty_id uuid:=gen_random_uuid(); file_id uuid:=gen_random_uuid();
 pending_id uuid:=gen_random_uuid(); folder_id uuid:=gen_random_uuid(); blocked boolean;
BEGIN
 SELECT id INTO STRICT admin_id FROM public.profiles WHERE status='admin' LIMIT 1;
 SELECT id INTO STRICT regular_id FROM public.profiles WHERE status='aprovado' LIMIT 1;
 INSERT INTO public.rh_trainings(id,nome,data_programada,status,data_realizacao,modalidade,carga_horaria,etapas)
 SELECT id,'[Teste transacional] não persistir','2026-12-07','concluido','2026-12-07','Online',1,'[{"data":"2026-12-07","horas":1}]'::jsonb
 FROM unnest(ARRAY[empty_id,pending_id,folder_id]) AS id;
 UPDATE public.rh_trainings SET drive_folder_id='fixture_only' WHERE id=folder_id;
 INSERT INTO public.rh_training_files(id,treinamento_id,nome,mime,tamanho,sha256,created_by)
 VALUES(file_id,pending_id,'fixture.txt','text/plain',1,repeat('a',64),admin_id);
 PERFORM set_config('request.jwt.claim.sub',regular_id::text,true);
 blocked:=false;
 BEGIN PERFORM public.rh_excluir_treinamento(empty_id,1);EXCEPTION WHEN OTHERS THEN blocked:=SQLERRM LIKE 'Somente administradores%';END;
 IF NOT blocked THEN RAISE EXCEPTION 'Non-admin exclusion not blocked';END IF;
 PERFORM set_config('request.jwt.claim.sub',admin_id::text,true);
 blocked:=false;
 BEGIN PERFORM public.rh_excluir_treinamento(pending_id,1);EXCEPTION WHEN OTHERS THEN blocked:=SQLERRM LIKE 'Não é possível excluir%';END;
 IF NOT blocked THEN RAISE EXCEPTION 'Pending attachment not blocked';END IF;
 blocked:=false;
 BEGIN PERFORM public.rh_excluir_treinamento(folder_id,1);EXCEPTION WHEN OTHERS THEN blocked:=SQLERRM LIKE 'Não é possível excluir%';END;
 IF NOT blocked THEN RAISE EXCEPTION 'Drive folder not blocked';END IF;
 blocked:=false;
 BEGIN PERFORM public.rh_excluir_treinamento(empty_id,2);EXCEPTION WHEN OTHERS THEN blocked:=SQLERRM LIKE 'O treinamento mudou%';END;
 IF NOT blocked THEN RAISE EXCEPTION 'Stale version not blocked';END IF;
 IF NOT public.rh_excluir_treinamento(empty_id,1) THEN RAISE EXCEPTION 'Empty training not excluded';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.rh_training_events WHERE treinamento_id=empty_id AND depois->>'excluido_em' IS NOT NULL) THEN RAISE EXCEPTION 'Audit record missing';END IF;
 blocked:=false;
 BEGIN INSERT INTO public.rh_training_files(id,treinamento_id,nome,mime,tamanho,sha256,created_by)
 VALUES(gen_random_uuid(),empty_id,'fixture.txt','text/plain',1,repeat('b',64),admin_id);
 EXCEPTION WHEN OTHERS THEN blocked:=SQLERRM LIKE 'Este treinamento já foi excluído%';END;
 IF NOT blocked THEN RAISE EXCEPTION 'Late attachment not blocked';END IF;
 EXECUTE 'SET LOCAL ROLE authenticated';
 IF EXISTS(SELECT 1 FROM public.rh_trainings WHERE id=empty_id) THEN RAISE EXCEPTION 'Excluded training leaked through RLS';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.rh_trainings WHERE id=pending_id) THEN RAISE EXCEPTION 'Training with attachment disappeared';END IF;
 EXECUTE 'RESET ROLE';
END $$;
ROLLBACK;
