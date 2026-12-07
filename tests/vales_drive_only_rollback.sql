BEGIN;
DO $$
DECLARE a uuid; u uuid; e uuid; e2 uuid; v uuid:=gen_random_uuid(); c uuid:=gen_random_uuid();
 anexo text:='drive/'||repeat('a',64); boleto text:='drive/'||repeat('b',64); blocked boolean; fixtureFile text:='test_file_'||replace(gen_random_uuid()::text,'-',''); fixtureBoleto text:='test_boleto_'||replace(gen_random_uuid()::text,'-','');
BEGIN
 SELECT id INTO STRICT a FROM public.profiles WHERE status='admin' LIMIT 1;
 SELECT id INTO STRICT u FROM public.profiles WHERE status='aprovado' LIMIT 1;
 SELECT id INTO STRICT e FROM public.funcionarios_epi ORDER BY id LIMIT 1;
 SELECT id INTO STRICT e2 FROM public.funcionarios_epi WHERE id<>e ORDER BY id LIMIT 1;
 IF has_table_privilege('authenticated','public.rh_vales_drive_receipts','INSERT') OR has_function_privilege('anon','public.rh_vale_drive_open_id(uuid,text)','EXECUTE') THEN
   RAISE EXCEPTION 'Vales receipts exposed';
 END IF;
 INSERT INTO public.rh_vales_drive_receipts(path,vale_id,funcionario_id,kind,file_name,mime,size,sha256,drive_file_id,drive_folder_id,created_by)
 VALUES(anexo,v,e,'anexo','fixture.pdf','application/pdf',1024,repeat('1',64),fixtureFile,'fake_folder_only_for_rollback',a),
       (boleto,v,e,'boleto','boleto.pdf','application/pdf',1024,repeat('2',64),fixtureBoleto,'fake_folder_only_for_rollback',a);
 PERFORM set_config('request.jwt.claim.sub',a::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 PERFORM public.rh_save_vale_multa(v,e,'Teste temporário', 'multa',null,0,null,'',anexo,'fixture.pdf','application/pdf',1024,
  'ABC1D23','2026-11-20',replace(v::text,'-',''),'500-2/0','aguardando_boleto',null,null,null,null);
 IF public.rh_vale_drive_open_id(v,'anexo') <> fixtureFile THEN RAISE EXCEPTION 'open did not resolve receipt'; END IF;
 PERFORM public.rh_save_vale_multa(v,e,'Teste temporário', 'multa',10,1,'2026-12-01','',anexo,'fixture.pdf','application/pdf',1024,
  'ABC1D23','2026-11-20',replace(v::text,'-',''),'500-2/0','aguardando_desconto',boleto,'boleto.pdf','application/pdf',1024);
 SET CONSTRAINTS public.rh_vales_confirm_drive_receipts IMMEDIATE;
 IF public.rh_vale_drive_open_id(v,'boleto') <> fixtureBoleto THEN RAISE EXCEPTION 'boleto did not resolve receipt'; END IF;
 blocked:=false;
 BEGIN
  UPDATE public.rh_vales SET funcionario_id=e2 WHERE id=v;
 EXCEPTION WHEN OTHERS THEN blocked:=SQLERRM LIKE 'O comprovante não está confirmado%'; END;
 IF NOT blocked THEN RAISE EXCEPTION 'foreign employee swap accepted'; END IF;
 blocked:=false;
 BEGIN
  UPDATE public.rh_vales SET anexo_size=2048 WHERE id=v;
 EXCEPTION WHEN OTHERS THEN blocked:=SQLERRM LIKE 'O comprovante não está confirmado%'; END;
 IF NOT blocked THEN RAISE EXCEPTION 'forged attachment size accepted'; END IF;
 blocked:=false;
 BEGIN
  UPDATE public.rh_vales SET anexo_path=boleto,anexo_nome='boleto.pdf' WHERE id=v;
 EXCEPTION WHEN OTHERS THEN blocked:=SQLERRM LIKE 'O comprovante não está confirmado%'; END;
 IF NOT blocked THEN RAISE EXCEPTION 'attachment kind swap accepted'; END IF;
 blocked:=false;
 BEGIN
  PERFORM public.rh_save_vale(c,e,'Teste de vínculo errado','vale',10,1,'2026-12-01','',anexo,'fixture.pdf','application/pdf',1024);
 EXCEPTION WHEN OTHERS THEN blocked:=SQLERRM LIKE 'O comprovante não está confirmado%'; END;
 IF NOT blocked THEN RAISE EXCEPTION 'other vale accepted receipt'; END IF;
 PERFORM set_config('request.jwt.claim.sub',u::text,true);
 blocked:=false;
 BEGIN PERFORM public.rh_vale_drive_open_id(v,'anexo');
 EXCEPTION WHEN OTHERS THEN blocked:=SQLERRM LIKE 'Acesso restrito%'; END;
 IF NOT blocked THEN RAISE EXCEPTION 'non-admin could open link'; END IF;
 EXECUTE 'RESET ROLE';
 IF EXISTS(SELECT 1 FROM public.rh_drive_archive_queue WHERE source_path IN(anexo,boleto)) THEN
   RAISE EXCEPTION 'direct Drive receipt accidentally queued';
 END IF;
END $$;
ROLLBACK;
