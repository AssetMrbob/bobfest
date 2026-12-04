-- ==============================================================================
-- BOBFESS Phase 09D: Submission Performance, Scheduler Dry-Run Fix & Cron Reconciliation
-- Migration: 20261204000009_phase09d_scheduler_and_estimation.sql
-- ==============================================================================

-- 1. Performance Indexes for Fast Queue Estimation & Moderation Worker Polling
CREATE INDEX IF NOT EXISTS idx_submissions_status_created_at
  ON public.submissions (status, created_at)
  WHERE status IN ('approved', 'queued', 'pending');

CREATE INDEX IF NOT EXISTS idx_publication_slots_wib_date_status
  ON public.publication_slots (wib_date, status)
  WHERE status != 'cancelled';

CREATE INDEX IF NOT EXISTS idx_queue_jobs_moderation_poll
  ON public.queue_jobs (job_type, status, next_attempt_at, priority, scheduled_at)
  WHERE job_type = 'gemini_moderation' AND status IN ('pending', 'retry_pending');

-- 2. Update invoke_bobfess_worker to Explicitly Specify Execution Mode (dryRun: false)
-- Live publishing remains strictly gated by app_settings.master_automation_enabled = true.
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

  SELECT net.http_post(
    url := v_url,
    body := v_payload,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', v_auth_header
    )
  ) INTO v_request_id;

  RETURN jsonb_build_object(
    'success', true,
    'request_id', v_request_id,
    'trigger_source', p_trigger_source,
    'dispatched_at', now()
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.invoke_bobfess_worker(VARCHAR) TO service_role;
REVOKE ALL ON FUNCTION public.invoke_bobfess_worker(VARCHAR) FROM PUBLIC, anon, authenticated;

-- 3. Reconcile pg_cron Jobs Using Official cron.alter_job API (Kept Inactive)
DO $$
DECLARE
  v_job_id BIGINT;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    RAISE EXCEPTION 'Required extension pg_cron is not installed.';
  END IF;

  FOR v_job_id IN
    SELECT jobid
    FROM cron.job
    WHERE jobname IN (
      'bobfess_main_worker',
      'bobfess_storage_maintenance',
      'bobfess_token_maintenance'
    )
  LOOP
    PERFORM cron.alter_job(v_job_id, active => false);
  END LOOP;
END $$;

-- Ensure master_automation_enabled remains OFF
UPDATE public.app_settings
SET master_automation_enabled = false
WHERE id = 'global';
