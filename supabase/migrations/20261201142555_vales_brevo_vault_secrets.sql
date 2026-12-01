begin;

create or replace view public.rh_vales_email_secrets as
select
  (select decrypted_secret from vault.decrypted_secrets where name = 'rh_vales_brevo_api_key' limit 1) as brevo_api_key,
  (select decrypted_secret from vault.decrypted_secrets where name = 'rh_vales_brevo_sender_email' limit 1) as brevo_sender_email;

revoke all on public.rh_vales_email_secrets from public, anon, authenticated;
grant select on public.rh_vales_email_secrets to service_role;

commit;
