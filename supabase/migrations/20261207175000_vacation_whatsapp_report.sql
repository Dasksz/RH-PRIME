CREATE TABLE public.rh_ferias_pdf_envios (
  mes date PRIMARY KEY,
  status text NOT NULL CHECK (status IN ('enviando','enviado','verificar')),
  token text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.rh_ferias_pdf_envios ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.rh_ferias_pdf_envios FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON public.rh_ferias_pdf_envios TO service_role;

CREATE TABLE rh_internal.rh_ferias_pdf_runtime (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  webhook_url text NOT NULL CHECK (webhook_url LIKE 'https://%'),
  destino text NOT NULL CHECK (destino ~ '^55[0-9]{11}$')
);
CREATE TABLE rh_internal.rh_ferias_pdf_tokens (
  token text PRIMARY KEY,
  mes date NOT NULL,
  expires_at timestamptz NOT NULL
);
REVOKE ALL ON rh_internal.rh_ferias_pdf_runtime,rh_internal.rh_ferias_pdf_tokens FROM PUBLIC,anon,authenticated;

CREATE VIEW public.rh_ferias_pdf_dispatch WITH (security_barrier=true) AS
  SELECT t.token,t.mes,t.expires_at,r.destino FROM rh_internal.rh_ferias_pdf_tokens t
  CROSS JOIN rh_internal.rh_ferias_pdf_runtime r WHERE r.id;
REVOKE ALL ON public.rh_ferias_pdf_dispatch FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.rh_ferias_pdf_dispatch TO service_role;

CREATE FUNCTION rh_internal.rh_ferias_pdf_agendar(p_probe boolean DEFAULT false)
RETURNS bigint LANGUAGE plpgsql SET search_path='' AS $$
DECLARE
  v_url text;
  v_token text;
  v_mes date:=date_trunc('month',now() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
  SELECT webhook_url INTO v_url FROM rh_internal.rh_ferias_pdf_runtime WHERE id;
  IF v_url IS NULL OR (NOT p_probe AND EXISTS(SELECT 1 FROM public.rh_ferias_pdf_envios WHERE mes=v_mes)) THEN
    RETURN NULL;
  END IF;
  DELETE FROM rh_internal.rh_ferias_pdf_tokens WHERE expires_at<now();
  v_token:=encode(extensions.gen_random_bytes(32),'hex');
  INSERT INTO rh_internal.rh_ferias_pdf_tokens(token,mes,expires_at) VALUES(v_token,v_mes,now()+interval '15 minutes');
  RETURN net.http_post(
    url:=v_url, headers:='{"Content-Type":"application/json"}'::jsonb,
    body:=jsonb_build_object('token',v_token,'action',CASE WHEN p_probe THEN 'probe' ELSE 'claim' END),
    timeout_milliseconds:=15000
  );
END;
$$;
REVOKE ALL ON FUNCTION rh_internal.rh_ferias_pdf_agendar(boolean) FROM PUBLIC,anon,authenticated;

-- Begins on day 1 at 08:00 São Paulo. Days 2 and 3 recover failures before the file is claimed.
SELECT cron.schedule('rh-ferias-monthly-report','0 11 1-3 * *','SELECT rh_internal.rh_ferias_pdf_agendar()');
