-- ==============================================================================
-- BOBFESS Final Automation Reliability Patch — Fix 1: Cron HTTP Timeout
-- Migration: 20261208000010_fix_cron_http_timeout.sql
--
-- Configures an explicit bounded timeout_milliseconds (30000 ms) on
-- net.http_post inside public.invoke_bobfess_worker so pg_net does not time out
-- at its 5000 ms default when the Vercel worker takes ~8-15s.
-- Preserves existing Vault credentials, auth, payload, and active pg_cron jobs.
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.invoke_bobfess_worker(
  p_trigger_source VARCHAR(50) DEFAULT 'cron'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
#variable_conflict use_column
DECLARE
  v_url TEXT;
  v_secret_val TEXT;
  v_auth_header TEXT;
  v_request_id BIGINT;
  v_payload JSONB;
BEGIN
  IF p_trigger_source NOT IN ('cron', 'storage_maintenance', 'token_maintenance') THEN
    RAISE EXCEPTION 'Invalid trigger_source: %. Allowed: cron, storage_maintenance, token_maintenance', p_trigger_source;
  END IF;

  -- Retrieve worker URL strictly from Supabase Vault (no caller URL override)
  SELECT decrypted_secret INTO v_url
  FROM vault.decrypted_secrets
  WHERE name = 'cron_worker_url'
  LIMIT 1;

  IF v_url IS NULL OR length(trim(v_url)) = 0 OR v_url !~ '^https://.*/api/cron/worker$' THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Invalid or missing cron_worker_url in Supabase Vault. Expected https://<domain>/api/cron/worker.'
    );
  END IF;

  -- Retrieve CRON_SECRET strictly from Supabase Vault
  SELECT decrypted_secret INTO v_secret_val
  FROM vault.decrypted_secrets
  WHERE name = 'cron_secret'
  LIMIT 1;

  IF v_secret_val IS NULL OR length(trim(v_secret_val)) < 32 THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'CRON_SECRET not found or insufficiently strong in Supabase Vault (cron_secret).'
    );
  END IF;

  v_auth_header := 'Bearer ' || v_secret_val;
  v_payload := jsonb_build_object(
    'triggerSource', p_trigger_source,
    'dryRun', false
  );

  -- Dispatch asynchronous HTTP POST with explicit bounded 30s timeout
  SELECT net.http_post(
    url := v_url,
    body := v_payload,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', v_auth_header
    ),
    timeout_milliseconds := 30000
  ) INTO v_request_id;

  RETURN jsonb_build_object(
    'success', true,
    'request_id', v_request_id,
    'trigger_source', p_trigger_source,
    'timeout_milliseconds', 30000,
    'dispatched_at', now()
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.invoke_bobfess_worker(VARCHAR) TO service_role;
REVOKE ALL ON FUNCTION public.invoke_bobfess_worker(VARCHAR) FROM PUBLIC, anon, authenticated;
