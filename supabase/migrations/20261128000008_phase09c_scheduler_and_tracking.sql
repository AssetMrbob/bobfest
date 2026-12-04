-- ==============================================================================
-- BOBFESS Phase 09C: Production Scheduler, 3 Daily Publication Slots & Anonymous Tracking
-- Migration: 20261128000008_phase09c_scheduler_and_tracking.sql
-- ==============================================================================

-- 1. Anonymous Fess Tracking Token Hash
-- Secure, high-entropy 32-byte tracking tokens are hashed with SHA-256 before storage.
-- Pre-existing submissions created before this migration keep tracking_token_hash = NULL.
ALTER TABLE public.submissions
  ADD COLUMN IF NOT EXISTS tracking_token_hash VARCHAR(64) NULL;

CREATE INDEX IF NOT EXISTS idx_submissions_tracking_token_hash
  ON public.submissions (tracking_token_hash)
  WHERE tracking_token_hash IS NOT NULL;

-- 2. Expand Publication Slots to 3 Daily Publications (12:00, 15:00, 19:00 WIB)
-- Re-create slot_time check constraint and convert unique constraints to partial
-- unique indexes so cancelled slots never block re-reservation while preserving history.
ALTER TABLE public.publication_slots
  DROP CONSTRAINT IF EXISTS publication_slots_slot_time_check;

ALTER TABLE public.publication_slots
  ADD CONSTRAINT publication_slots_slot_time_check
  CHECK (slot_time IN ('12:00', '15:00', '19:00'));

ALTER TABLE public.publication_slots
  DROP CONSTRAINT IF EXISTS uq_publication_slot_time,
  DROP CONSTRAINT IF EXISTS uq_publication_slot_batch,
  DROP CONSTRAINT IF EXISTS uq_publication_slot_submission;

CREATE UNIQUE INDEX IF NOT EXISTS uq_publication_slot_time_active
  ON public.publication_slots (wib_date, slot_time)
  WHERE status != 'cancelled';

CREATE UNIQUE INDEX IF NOT EXISTS uq_publication_slot_batch_active
  ON public.publication_slots (batch_id)
  WHERE status != 'cancelled';

CREATE UNIQUE INDEX IF NOT EXISTS uq_publication_slot_submission_active
  ON public.publication_slots (submission_id)
  WHERE status != 'cancelled';

-- 3. Update app_settings Defaults & Existing Configuration
ALTER TABLE public.app_settings
  ALTER COLUMN publish_times SET DEFAULT ARRAY['12:00', '15:00', '19:00'],
  ALTER COLUMN max_daily_feed_posts SET DEFAULT 3;

UPDATE public.app_settings
SET
  publish_times = ARRAY['12:00', '15:00', '19:00'],
  max_daily_feed_posts = 3,
  master_automation_enabled = false
WHERE id = 'global';

-- 4. Reconcile Atomic Slot Reservation Function for 3 Daily Slots & Concurrency Safety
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

  -- Serialize concurrent reservations for the same WIB calendar date
  PERFORM pg_advisory_xact_lock(hashtext('pub_slot_' || p_wib_date::text));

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
EXCEPTION
  WHEN unique_violation THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', format('Concurrent slot reservation conflict for %s %s', p_wib_date, p_slot_time)
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.reserve_publication_slot_atomic TO service_role;
REVOKE ALL ON FUNCTION public.reserve_publication_slot_atomic(DATE, VARCHAR, UUID, UUID) FROM PUBLIC, anon, authenticated;

-- 5. Helper Function: invoke_bobfess_worker (Official pg_net + Supabase Vault Integration)
-- Securely invokes the production Vercel worker endpoint via net.http_post.
-- Strictly reads both cron_worker_url and cron_secret from Supabase Vault (no URL override allowed).
DROP FUNCTION IF EXISTS public.invoke_bobfess_worker(VARCHAR, TEXT);
DROP FUNCTION IF EXISTS public.invoke_bobfess_worker(VARCHAR);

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
  v_payload := jsonb_build_object('triggerSource', p_trigger_source);

  -- Dispatch asynchronous HTTP POST using official Supabase pg_net (net.http_post)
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

-- 6. Verify Required Extensions & Register 3 Independent pg_cron Jobs (KEPT INACTIVE BY DEFAULT)
-- Fails loudly if pg_cron, pg_net, or supabase_vault is missing or registration fails.
-- Schedule mapping (WIB to UTC):
-- - Main worker (covers 12:00, 15:00, 19:00 WIB slots): every 5 minutes (*/5 * * * *)
-- - Storage maintenance (03:00 WIB): 20:00 UTC previous day (0 20 * * *)
-- - Token maintenance (04:00 WIB): 21:00 UTC previous day (0 21 * * *)

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    RAISE EXCEPTION 'Required extension pg_cron is not installed. Enable pg_cron in Supabase Dashboard -> Database -> Extensions.';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_net') THEN
    RAISE EXCEPTION 'Required extension pg_net is not installed. Enable pg_net in Supabase Dashboard -> Database -> Extensions.';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'supabase_vault') THEN
    RAISE EXCEPTION 'Required extension supabase_vault is not installed. Enable supabase_vault in Supabase Dashboard -> Database -> Extensions.';
  END IF;

  -- Unschedule any existing/legacy BOBFESS jobs to prevent duplicates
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

  -- 1. Main Worker (every 5 minutes, covers 12:00, 15:00, and 19:00 WIB publication slots)
  PERFORM cron.schedule(
    'bobfess_main_worker',
    '*/5 * * * *',
    'SELECT public.invoke_bobfess_worker(''cron'');'
  );
  UPDATE cron.job SET active = false WHERE jobname = 'bobfess_main_worker';

  -- 2. Storage Maintenance (03:00 WIB = 20:00 UTC)
  PERFORM cron.schedule(
    'bobfess_storage_maintenance',
    '0 20 * * *',
    'SELECT public.invoke_bobfess_worker(''storage_maintenance'');'
  );
  UPDATE cron.job SET active = false WHERE jobname = 'bobfess_storage_maintenance';

  -- 3. Token Health & Refresh Maintenance (04:00 WIB = 21:00 UTC)
  PERFORM cron.schedule(
    'bobfess_token_maintenance',
    '0 21 * * *',
    'SELECT public.invoke_bobfess_worker(''token_maintenance'');'
  );
  UPDATE cron.job SET active = false WHERE jobname = 'bobfess_token_maintenance';
END $$;
