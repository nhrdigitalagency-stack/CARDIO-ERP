-- Pour la production Vercel de CARDIO ERP uniquement. Vérifier le domaine avant exécution.
-- Dans Vault, créer cardio_erp_cron avec la même valeur que CARDIO_CRON_SECRET sur Vercel.
begin;
create extension if not exists pg_cron;
create extension if not exists pg_net;

do $$
begin
  if not exists (
    select 1 from vault.decrypted_secrets
    where name = 'cardio_erp_cron' and length(decrypted_secret) >= 32
  ) then
    raise exception 'Configurer cardio_erp_cron dans Vault avant de programmer les rappels';
  end if;
end;
$$;

select cron.schedule(
  'cardio-erp-reminders', '*/5 * * * *',
  $job$
    select net.http_post(
      url := 'https://cardio-erp.vercel.app/api/system/scheduled-reminders',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'cardio_erp_cron')
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 55000
    );
  $job$
);
commit;

select jobname, schedule, active from cron.job where jobname = 'cardio-erp-reminders';
