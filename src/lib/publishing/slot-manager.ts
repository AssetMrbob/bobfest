import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export interface SlotEvaluation {
  isPublicationWindow: boolean;
  currentWibDate: string; // YYYY-MM-DD
  currentSlot: string; // HH:MM
  activeSlotTime: string | null;
  minutesIntoWindow: number;
  nextSlotTime: string;
  nextSlotDate: string;
}

export const SLOT_INTERVAL_MINUTES = 30;

/** Satu slot tiap 30 menit, 24 jam: "00:00", "00:30", ... "23:30" WIB. */
export const PUBLICATION_SLOTS: readonly string[] = Array.from(
  { length: (24 * 60) / SLOT_INTERVAL_MINUTES },
  (_, i) => {
    const total = i * SLOT_INTERVAL_MINUTES;
    return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
  }
);

function slotIndexAt(jakartaTime: Date): number {
  return Math.floor((jakartaTime.getUTCHours() * 60 + jakartaTime.getUTCMinutes()) / SLOT_INTERVAL_MINUTES);
}

/**
 * Calculates current Asia/Jakarta time and slot eligibility.
 * Slots: every 30 minutes, 24 hours a day.
 * With a catch-up window of 30 minutes or more, a slot stays open until the next one starts.
 */
export function evaluatePublicationSlot(
  nowUtc: Date = new Date(),
  catchupWindowMinutes: number = 30
): SlotEvaluation {
  // Convert UTC to Asia/Jakarta (UTC + 7)
  const jakartaTime = new Date(nowUtc.getTime() + 7 * 60 * 60 * 1000);
  const nextSlot = new Date(jakartaTime.getTime() + SLOT_INTERVAL_MINUTES * 60 * 1000);

  const minutes = jakartaTime.getUTCMinutes() % SLOT_INTERVAL_MINUTES;
  const isPublicationWindow = minutes <= catchupWindowMinutes;
  const currentSlot = PUBLICATION_SLOTS[slotIndexAt(jakartaTime)];

  return {
    isPublicationWindow,
    currentWibDate: jakartaTime.toISOString().slice(0, 10),
    currentSlot,
    activeSlotTime: isPublicationWindow ? currentSlot : null,
    minutesIntoWindow: isPublicationWindow ? minutes : 0,
    nextSlotTime: PUBLICATION_SLOTS[slotIndexAt(nextSlot)],
    nextSlotDate: nextSlot.toISOString().slice(0, 10),
  };
}

/**
 * Whether a slot already has an active reservation.
 * On a query error this returns false; the atomic reservation still guards the slot.
 */
export async function isSlotTaken(wibDate: string, slotTime: string): Promise<boolean> {
  const { data } = await createAdminSupabaseClient()
    .from("publication_slots")
    .select("id")
    .eq("wib_date", wibDate)
    .eq("slot_time", slotTime)
    .neq("status", "cancelled")
    .limit(1);
  return Boolean(data && data.length > 0);
}

/**
 * Atomically reserves a publication slot for a batch and submission.
 * Enforces:
 * 1. Exactly 1 batch per 30-minute WIB slot.
 * 2. Maximum 48 publication batches per WIB calendar day.
 * 3. A submission can only be reserved in one slot.
 */
export async function reservePublicationSlot(params: {
  wibDate: string;
  slotTime: string;
  batchId: string;
  submissionId: string;
}): Promise<{ success: boolean; error?: string }> {
  const adminClient = createAdminSupabaseClient();

  try {
    const { data, error } = await adminClient.rpc("reserve_publication_slot_atomic", {
      p_wib_date: params.wibDate,
      p_slot_time: params.slotTime,
      p_batch_id: params.batchId,
      p_submission_id: params.submissionId,
    });

    if (!error && data) {
      if (data.success === true) {
        return { success: true };
      }
      return { success: false, error: data.error };
    }
    return { success: false, error: error?.message || "Slot reservation RPC returned no data" };
  } catch (err) {
    return { success: false, error: (err as Error).message };
  }
}
