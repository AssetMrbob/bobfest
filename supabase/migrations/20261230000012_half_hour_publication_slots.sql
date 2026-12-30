-- Tayang tiap 30 menit, 24 jam (sebelumnya tiap jam).

ALTER TABLE public.publication_slots DROP CONSTRAINT IF EXISTS publication_slots_slot_time_check;
ALTER TABLE public.publication_slots
  ADD CONSTRAINT publication_slots_slot_time_check
  CHECK (slot_time ~ '^([01][0-9]|2[0-3]):(00|30)$');

ALTER TABLE public.app_settings
  ALTER COLUMN max_daily_feed_posts SET DEFAULT 48,
  ALTER COLUMN publish_times SET DEFAULT ARRAY['00:00', '00:30', '01:00', '01:30', '02:00', '02:30', '03:00', '03:30', '04:00', '04:30', '05:00', '05:30', '06:00', '06:30', '07:00', '07:30', '08:00', '08:30', '09:00', '09:30', '10:00', '10:30', '11:00', '11:30', '12:00', '12:30', '13:00', '13:30', '14:00', '14:30', '15:00', '15:30', '16:00', '16:30', '17:00', '17:30', '18:00', '18:30', '19:00', '19:30', '20:00', '20:30', '21:00', '21:30', '22:00', '22:30', '23:00', '23:30'];

UPDATE public.app_settings
SET max_daily_feed_posts = 48,
    publish_times = ARRAY['00:00', '00:30', '01:00', '01:30', '02:00', '02:30', '03:00', '03:30', '04:00', '04:30', '05:00', '05:30', '06:00', '06:30', '07:00', '07:30', '08:00', '08:30', '09:00', '09:30', '10:00', '10:30', '11:00', '11:30', '12:00', '12:30', '13:00', '13:30', '14:00', '14:30', '15:00', '15:30', '16:00', '16:30', '17:00', '17:30', '18:00', '18:30', '19:00', '19:30', '20:00', '20:30', '21:00', '21:30', '22:00', '22:30', '23:00', '23:30']
WHERE id = 'global';

CREATE OR REPLACE FUNCTION public.reserve_publication_slot_atomic(
  p_wib_date date,
  p_slot_time character varying,
  p_batch_id uuid,
  p_submission_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
#variable_conflict use_column
DECLARE
  v_existing_slot RECORD;
  v_existing_sub RECORD;
BEGIN
  IF p_slot_time IS NULL OR p_slot_time !~ '^([01][0-9]|2[0-3]):(00|30)$' THEN
    RETURN jsonb_build_object(
      'success', false,
      'error', format('Invalid publication slot time %s. Slots are every 30 minutes (HH:00 or HH:30 WIB)', p_slot_time)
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

  -- 3. Insert slot reservation
  INSERT INTO public.publication_slots (wib_date, slot_time, batch_id, submission_id, status)
  VALUES (p_wib_date, p_slot_time, p_batch_id, p_submission_id, 'reserved');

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
$function$;
