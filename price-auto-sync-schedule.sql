-- The trigger token is stored in Supabase Vault as yesmoa_worldmemory_cron_token.
-- The Edge Function worldmemory-price-sync must be deployed before running this.
select cron.schedule(
  'yesmoa-worldmemory-hourly',
  '7 * * * *',
  $job$
  select net.http_post(
    url := 'https://rkjifgvzmetzdnawehnt.supabase.co/functions/v1/worldmemory-price-sync',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-yesmoa-cron-token',
      (select decrypted_secret from vault.decrypted_secrets where name = 'yesmoa_worldmemory_cron_token')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
  $job$
);
