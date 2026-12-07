CREATE TABLE public.rh_ferias_pdf_envios (
  mes date PRIMARY KEY,
  status text NOT NULL CHECK (status IN ('enviando','enviado','verificar')),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.rh_ferias_pdf_envios ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.rh_ferias_pdf_envios FROM anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON public.rh_ferias_pdf_envios TO service_role;

CREATE TABLE rh_internal.rh_ferias_pdf_cron_secret (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  secret text NOT NULL
);
INSERT INTO rh_internal.rh_ferias_pdf_cron_secret(secret)
VALUES (gen_random_uuid()::text || gen_random_uuid()::text);

CREATE VIEW public.rh_ferias_pdf_cron_auth AS
  SELECT secret FROM rh_internal.rh_ferias_pdf_cron_secret;
ALTER VIEW public.rh_ferias_pdf_cron_auth SET (security_barrier=true);
REVOKE ALL ON public.rh_ferias_pdf_cron_auth FROM public,anon,authenticated;
GRANT SELECT ON public.rh_ferias_pdf_cron_auth TO service_role;

-- Dia 1 às 08h de Brasília. Dias 2 e 3 cobrem falhas antes da reserva do envio.
SELECT cron.schedule('rh-ferias-monthly-report','0 11 1-3 * *',$job$
  SELECT net.http_post(
    url:='https://gcksbfstheavpfgcdndb.supabase.co/functions/v1/ferias-monthly-report',
    headers:=jsonb_build_object('Content-Type','application/json',
      'apikey','sb_publishable_UrTJ8_SyM3n800C4LZQWpw_5Ah8Ko98',
      'x-rh-cron-secret',(SELECT secret FROM rh_internal.rh_ferias_pdf_cron_secret WHERE id)),
    body:='{"source":"cron"}'::jsonb,
    timeout_milliseconds:=60000
  );
$job$);
