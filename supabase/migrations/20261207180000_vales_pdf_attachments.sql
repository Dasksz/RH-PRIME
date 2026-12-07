ALTER TABLE public.rh_vales DROP CONSTRAINT rh_vales_attachment_complete;
ALTER TABLE public.rh_vales ADD CONSTRAINT rh_vales_attachment_complete CHECK (
  (anexo_path IS NULL AND anexo_nome IS NULL AND anexo_mime IS NULL AND anexo_size IS NULL)
  OR (anexo_path IS NOT NULL AND anexo_nome IS NOT NULL AND anexo_mime IS NOT NULL AND anexo_size IS NOT NULL
    AND anexo_mime IN ('application/pdf','image/jpeg','image/png','image/webp')
    AND anexo_size BETWEEN 1 AND 10485760)
);

ALTER POLICY rh_vales_files_upload ON storage.objects WITH CHECK (
  bucket_id='rh-vales' AND rh_internal.is_admin()
  AND name ~* '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(pdf|jpg|png|webp)$'
);

ALTER POLICY rh_vales_files_unlinked_read ON storage.objects USING (
  bucket_id='rh-vales' AND rh_internal.is_admin()
  AND name ~* '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(pdf|jpg|png|webp)$'
  AND NOT EXISTS (SELECT 1 FROM public.rh_vales v WHERE v.anexo_path=name)
);

DO $$
DECLARE
  attachment_guard text:=pg_get_functiondef('rh_internal.validate_rh_vales_attachment()'::regprocedure);
  save_vale text:=pg_get_functiondef('public.rh_save_vale(uuid,uuid,text,text,numeric,integer,date,text,text,text,text,integer)'::regprocedure);
  image_mimes constant text:=$mimes$'image/jpeg','image/png','image/webp'$mimes$;
BEGIN
  IF position('(jpg|png|webp)' IN attachment_guard)=0 OR position(image_mimes IN save_vale)=0 THEN
    RAISE EXCEPTION 'As funções de vales divergiram da versão esperada.';
  END IF;
  EXECUTE replace(replace(attachment_guard,'(jpg|png|webp)','(pdf|jpg|png|webp)'),
    'A foto ainda não foi confirmada no armazenamento','O comprovante ainda não foi confirmado no armazenamento');
  EXECUTE replace(save_vale,image_mimes,'''application/pdf'','||image_mimes);
END;
$$;
