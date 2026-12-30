import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export interface SlotEvaluation {
  isPublicationWindow: boolean;
  currentWibDate: string; // YYYY-MM-DD
  currentHourSlot: string; // HH:00
  activeSlotTime: string | null;
  minutesIntoWindow: number;
  nextSlotTime: string;
  nextSlotDate: string;
}

/** Satu slot tiap jam, 24 jam: "00:00" sampai "23:00" WIB. */
export const HOURLY_SLOTS: readonly string[] = Array.from(
  { length: 24 },
  (_, hour) => `${String(hour).padStart(2, "0")}:00`
);

/**
 * Calculates current Asia/Jakarta time and slot eligibility.
 * Slots: every hour on the hour, 24 hours a day.
 * Catch-up window: default 30 minutes.
 */
export function evaluatePublicationSlot(
  nowUtc: Date = new Date(),
  catchupWindowMinutes: number = 30
): SlotEvaluation {
  // Convert UTC to Asia/Jakarta (UTC + 7)
  const jakartaTime = new Date(nowUtc.getTime() + 7 * 60 * 60 * 1000);
  const nextHour = new Date(jakartaTime.getTime() + 60 * 60 * 1000);

  const minutes = jakartaTime.getUTCMinutes();
  const isPublicationWindow = minutes <= catchupWindowMinutes;
  const currentHourSlot = HOURLY_SLOTS[jakartaTime.getUTCHours()];

  return {
    isPublicationWindow,
    currentWibDate: jakartaTime.toISOString().slice(0, 10),
    currentHourSlot,
    activeSlotTime: isPublicationWindow ? currentHourSlot : null,
    minutesIntoWindow: isPublicationWindow ? minutes : 0,
    nextSlotTime: HOURLY_SLOTS[nextHour.getUTCHours()],
    nextSlotDate: nextHour.toISOString().slice(0, 10),
  };
}

/**
 * Whether an hourly slot already has an active reservation.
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
 * 1. Exactly 1 batch per hourly WIB slot.
 * 2. Maximum 24 publication batches per WIB calendar day.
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
