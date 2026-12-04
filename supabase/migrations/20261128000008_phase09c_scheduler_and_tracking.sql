-- ==============================================================================
-- BOBFESS Phase 09C: Production Scheduler, 3 Daily Publication Slots & Anonymous Tracking
-- Migration: 20261128000008_phase09c_scheduler_and_tracking.sql
-- ==============================================================================

-- 1. Anonymous Fess Tracking Token Hash
-- Secure, high-entropy 32-byte tracking tokens are hashed with SHA-256 before storage.
ALTER TABLE public.submissions
  ADD COLUMN IF NOT EXISTS tracking_token_hash VARCHAR(64) NULL;

CREATE INDEX IF NOT EXISTS idx_submissions_tracking_token_hash
  ON public.submissions (tracking_token_hash)
  WHERE tracking_token_hash IS NOT NULL;

-- 2. Expand Publication Slots to 3 Daily Publications (12:00, 15:00, 19:00 WIB)
-- Drop existing constraint safely and re-create with 3 slots
ALTER TABLE public.publication_slots
  DROP CONSTRAINT IF EXISTS publication_slots_slot_time_check;

ALTER TABLE public.publication_slots
  ADD CONSTRAINT publication_slots_slot_time_check
  CHECK (slot_time IN ('12:00', '15:00', '19:00'));

-- 3. Update app_settings Defaults & Existing Configuration
ALTER TABLE public.app_settings
  ALTER COLUMN publish_times SET DEFAULT ARRAY['12:00', '15:00', '19:00'],
  ALTER COLUMN max_daily_feed_posts SET DEFAULT 3;

UPDATE public.app_settings
SET
  publish_times = ARRAY['12:00', '15:00', '19:00'],
  max_daily_feed_posts = 3
WHERE id = 'global';

-- 4. Reconcile Atomic Slot Reservation Function for 3 Daily Slots & 3 Daily Limit
CREATE OR REPLACE FUNCTION public.reserve_publication_slot_atomic(
  p_wib_date DATE,
  p_slot_time VARCHAR(10),
  p_batch_id UUID,
  p_submission_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
#variable_conflict use_column
DECLARE
  v_existing_slot RECORD;
  v_existing_sub RECORD;
  v_daily_count INT;
BEGIN
  -- Validate slot time
  IF p_slot_time NOT IN ('12:00', '15:00', '19:00') THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', format('Invalid publication slot time %s. Allowed slots: 12:00, 15:00, 19:00 WIB', p_slot_time)
    );
  END IF;

  -- 1. Check if the exact slot is already taken
  SELECT * INTO v_existing_slot
  FROM public.publication_slots
  WHERE wib_date = p_wib_date AND slot_time = p_slot_time AND status != 'cancelled';

  IF FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', format('Publication slot %s on %s is already reserved (Batch: %s)', p_slot_time, p_wib_date, v_existing_slot.batch_id)
    );
  END IF;

  -- 2. Check if submission already has an active slot
  SELECT * INTO v_existing_sub
  FROM public.publication_slots
  WHERE submission_id = p_submission_id AND status != 'cancelled';

  IF FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', format('Submission %s already has a reserved slot on %s %s', p_submission_id, v_existing_sub.wib_date, v_existing_sub.slot_time)
    );
  END IF;

  -- 3. Check daily limit (max 3 active slots per WIB calendar day)
  SELECT count(*) INTO v_daily_count
  FROM public.publication_slots
  WHERE wib_date = p_wib_date AND status != 'cancelled';

  IF v_daily_count >= 3 THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', format('Daily publication limit of 3 slots already reached for %s', p_wib_date)
    );
  END IF;

  -- 4. Insert slot reservation
  INSERT INTO public.publication_slots (
    wib_date,
    slot_time,
    batch_id,
    submission_id,
    status
  ) VALUES (
    p_wib_date,
    p_slot_time,
    p_batch_id,
    p_submission_id,
    'reserved'
  );

  RETURN jsonb_build_object(
    'success', true,
    'wib_date', p_wib_date,
    'slot_time', p_slot_time,
    'batch_id', p_batch_id
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.reserve_publication_slot_atomic TO service_role;
REVOKE ALL ON FUNCTION public.reserve_publication_slot_atomic(DATE, VARCHAR, UUID, UUID) FROM PUBLIC, anon, authenticated;

-- 5. Helper Function: invoke_bobfess_worker (pg_net + Supabase Vault Integration)
-- Securely invokes the production Vercel worker endpoint via HTTP POST.
-- Reads credentials from Supabase Vault (vault.decrypted_secrets) to prevent secret leakage in SQL.
CREATE OR REPLACE FUNCTION public.invoke_bobfess_worker(
  p_trigger_source VARCHAR(50) DEFAULT 'cron',
  p_worker_url TEXT DEFAULT NULL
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
  -- Determine worker URL from parameter or Supabase Vault
  IF p_worker_url IS NOT NULL AND length(p_worker_url) > 0 THEN
    v_url := p_worker_url;
  ELSE
    BEGIN
      SELECT decrypted_secret INTO v_url
      FROM vault.decrypted_secrets
      WHERE name = 'cron_worker_url'
      LIMIT 1;
    EXCEPTION WHEN OTHERS THEN
      v_url := NULL;
    END;
  END IF;

  IF v_url IS NULL OR length(v_url) = 0 THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'Worker URL not configured. Store cron_worker_url in Supabase Vault or pass p_worker_url parameter.'
    );
  END IF;

  -- Retrieve CRON_SECRET from Supabase Vault
  BEGIN
    SELECT decrypted_secret INTO v_secret_val
    FROM vault.decrypted_secrets
    WHERE name = 'cron_secret'
    LIMIT 1;
  EXCEPTION WHEN OTHERS THEN
    v_secret_val := NULL;
  END;

  IF v_secret_val IS NULL OR length(v_secret_val) = 0 THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', 'CRON_SECRET not found in Supabase Vault. Store cron_secret in Supabase Vault.'
    );
  END IF;

  v_auth_header := 'Bearer ' || v_secret_val;
  v_payload := jsonb_build_object('triggerSource', p_trigger_source);

  -- Dispatch asynchronous HTTP POST using pg_net
  SELECT extensions.http_post(
    url := v_url,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', v_auth_header
    ),
    body := v_payload
  ) INTO v_request_id;

  RETURN jsonb_build_object(
    'success', true,
    'request_id', v_request_id,
    'trigger_source', p_trigger_source,
    'dispatched_at', now()
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.invoke_bobfess_worker TO service_role;
REVOKE ALL ON FUNCTION public.invoke_bobfess_worker(VARCHAR, TEXT) FROM PUBLIC, anon, authenticated;

-- 6. Supabase pg_cron Idempotent Registration (KEPT INACTIVE BY DEFAULT)
-- All jobs are registered with active = false.
-- Schedule mapping (WIB to UTC):
-- - Main worker: every 5 minutes (*/5 * * * *)
-- - 12:00 WIB publication slot: 05:00 UTC (0 5 * * *)
-- - 15:00 WIB publication slot: 08:00 UTC (0 8 * * *)
-- - 19:00 WIB publication slot: 12:00 UTC (0 12 * * *)
-- - 03:00 WIB storage maintenance: 20:00 UTC previous day (0 20 * * *)
-- - 04:00 WIB token maintenance: 21:00 UTC previous day (0 21 * * *)

DO $$
BEGIN
  -- Verify pg_cron is installed before scheduling
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    -- Unschedule existing jobs to prevent duplicate entries
    PERFORM cron.unschedule(jobname)
    FROM cron.job
    WHERE jobname IN (
      'bobfess_main_worker',
      'bobfess_publish_slot_1200',
      'bobfess_publish_slot_1500',
      'bobfess_publish_slot_1900',
      'bobfess_storage_maintenance',
      'bobfess_token_maintenance'
    );

    -- Register jobs with active = false (Safe: recurring cron jobs remain INACTIVE until final approval)
    PERFORM cron.schedule(
      'bobfess_main_worker',
      '*/5 * * * *',
      'SELECT public.invoke_bobfess_worker(''cron'');'
    );
    UPDATE cron.job SET active = false WHERE jobname = 'bobfess_main_worker';

    PERFORM cron.schedule(
      'bobfess_publish_slot_1200',
      '0 5 * * *',
      'SELECT public.invoke_bobfess_worker(''cron'');'
    );
    UPDATE cron.job SET active = false WHERE jobname = 'bobfess_publish_slot_1200';

    PERFORM cron.schedule(
      'bobfess_publish_slot_1500',
      '0 8 * * *',
      'SELECT public.invoke_bobfess_worker(''cron'');'
    );
    UPDATE cron.job SET active = false WHERE jobname = 'bobfess_publish_slot_1500';

    PERFORM cron.schedule(
      'bobfess_publish_slot_1900',
      '0 12 * * *',
      'SELECT public.invoke_bobfess_worker(''cron'');'
    );
    UPDATE cron.job SET active = false WHERE jobname = 'bobfess_publish_slot_1900';

    PERFORM cron.schedule(
      'bobfess_storage_maintenance',
      '0 20 * * *',
      'SELECT public.invoke_bobfess_worker(''storage_maintenance'');'
    );
    UPDATE cron.job SET active = false WHERE jobname = 'bobfess_storage_maintenance';

    PERFORM cron.schedule(
      'bobfess_token_maintenance',
      '0 21 * * *',
      'SELECT public.invoke_bobfess_worker(''token_maintenance'');'
    );
    UPDATE cron.job SET active = false WHERE jobname = 'bobfess_token_maintenance';
  END IF;
EXCEPTION WHEN OTHERS THEN
  -- Safe notice if pg_cron requires manual Supabase Dashboard extension activation
  RAISE NOTICE 'pg_cron registration skipped or completed with notice: %', SQLERRM;
END $$;
