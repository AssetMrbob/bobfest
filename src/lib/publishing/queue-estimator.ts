import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export interface EstimatedScheduleResult {
  isConfirmed: boolean;
  wibDate: string; // YYYY-MM-DD
  slotTime: "12:00" | "15:00" | "19:00";
  formattedScheduleWIB: string;
  queuePosition: number;
  explanation: string;
}

const DAILY_SLOTS: Array<"12:00" | "15:00" | "19:00"> = ["12:00", "15:00", "19:00"];

const INDONESIAN_MONTHS = [
  "Jan", "Feb", "Mar", "Apr", "Mei", "Jun",
  "Jul", "Agu", "Sep", "Okt", "Nov", "Des"
];

const INDONESIAN_DAYS = [
  "Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"
];

/**
 * Formats a WIB date string (YYYY-MM-DD) and slot time into friendly Indonesian text.
 */
export function formatWibSchedule(wibDateStr: string, slotTime: string, currentWibDateStr: string): string {
  const [year, month, day] = wibDateStr.split("-").map(Number);
  const dateObj = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  const dayName = INDONESIAN_DAYS[dateObj.getUTCDay()];
  const monthName = INDONESIAN_MONTHS[month - 1];

  let prefix = `${dayName}, ${day} ${monthName} ${year}`;
  if (wibDateStr === currentWibDateStr) {
    prefix = `Hari ini (${dayName}, ${day} ${monthName})`;
  } else {
    // Check if tomorrow
    const [cYear, cMonth, cDay] = currentWibDateStr.split("-").map(Number);
    const currDate = new Date(Date.UTC(cYear, cMonth - 1, cDay, 12, 0, 0));
    const tomorrowDate = new Date(currDate.getTime() + 24 * 60 * 60 * 1000);
    const tomorrowStr = tomorrowDate.toISOString().slice(0, 10);
    if (wibDateStr === tomorrowStr) {
      prefix = `Besok (${dayName}, ${day} ${monthName})`;
    }
  }

  return `${prefix} · ${slotTime} WIB`;
}

/**
 * Pure function: Given an index in the future queue and a list of occupied slots,
 * finds the exact calendar date and slot time.
 * Enforces:
 * - Max 3 slots per day (12:00, 15:00, 19:00 WIB).
 * - Skips past slots for today.
 * - Skips already occupied slots.
 * - Rolls over to subsequent days.
 */
export function calculateQueueSlotSchedule(params: {
  queueIndex: number; // 0-based position
  nowUtc?: Date;
  occupiedSlots?: Array<{ wibDate: string; slotTime: string }>;
}): { wibDate: string; slotTime: "12:00" | "15:00" | "19:00"; formattedScheduleWIB: string } {
  const now = params.nowUtc || new Date();
  const jakartaOffsetMs = 7 * 60 * 60 * 1000;
  const jakartaTime = new Date(now.getTime() + jakartaOffsetMs);

  const currentWibDateStr = jakartaTime.toISOString().slice(0, 10);
  const currentTotalMinutes = jakartaTime.getUTCHours() * 60 + jakartaTime.getUTCMinutes();

  const occupiedSet = new Set<string>();
  if (params.occupiedSlots) {
    for (const s of params.occupiedSlots) {
      occupiedSet.add(`${s.wibDate}_${s.slotTime}`);
    }
  }

  let slotsFound = 0;
  let dayOffset = 0;
  const maxDaySearch = 60; // Up to 60 days in future

  while (dayOffset < maxDaySearch) {
    const targetDateObj = new Date(jakartaTime.getTime() + dayOffset * 24 * 60 * 60 * 1000);
    const targetDateStr = targetDateObj.toISOString().slice(0, 10);

    for (const slot of DAILY_SLOTS) {
      const [slotHours, slotMinutes] = slot.split(":").map(Number);
      const slotTotalMinutes = slotHours * 60 + slotMinutes;

      // If today, skip slots that have already passed (allowing standard 30-min buffer)
      if (dayOffset === 0 && currentTotalMinutes >= slotTotalMinutes + 30) {
        continue;
      }

      // Check if slot is already occupied
      const key = `${targetDateStr}_${slot}`;
      if (occupiedSet.has(key)) {
        continue;
      }

      // Available future slot found!
      if (slotsFound === params.queueIndex) {
        return {
          wibDate: targetDateStr,
          slotTime: slot,
          formattedScheduleWIB: formatWibSchedule(targetDateStr, slot, currentWibDateStr),
        };
      }

      slotsFound++;
    }

    dayOffset++;
  }

  // Fallback if queue is exceptionally deep (> 180 entries)
  const fallbackDate = new Date(jakartaTime.getTime() + (dayOffset + 1) * 24 * 60 * 60 * 1000);
  const fallbackDateStr = fallbackDate.toISOString().slice(0, 10);
  return {
    wibDate: fallbackDateStr,
    slotTime: "12:00",
    formattedScheduleWIB: `${fallbackDateStr} · 12:00 WIB`,
  };
}

/**
 * Calculates confirmed or estimated publication schedule for a specific submission.
 *
 * Rules:
 * - If submission has an active row in `publication_slots`, returns the CONFIRMED slot schedule.
 * - If submission is approved or pending, computes queue order and estimates the next available slot.
 * - NEVER mutates the database or reserves slots for unapproved items.
 */
export async function estimatePublicationSchedule(
  submissionId?: string,
  nowUtc: Date = new Date()
): Promise<EstimatedScheduleResult> {
  const adminClient = createAdminSupabaseClient();
  const jakartaOffsetMs = 7 * 60 * 60 * 1000;
  const currentWibDateStr = new Date(nowUtc.getTime() + jakartaOffsetMs).toISOString().slice(0, 10);

  // 1. Check if submission already has a confirmed slot
  if (submissionId) {
    const { data: slot } = await adminClient
      .from("publication_slots")
      .select("wib_date, slot_time, status")
      .eq("submission_id", submissionId)
      .neq("status", "cancelled")
      .maybeSingle();

    if (slot && (slot.slot_time === "12:00" || slot.slot_time === "15:00" || slot.slot_time === "19:00")) {
      return {
        isConfirmed: true,
        wibDate: slot.wib_date,
        slotTime: slot.slot_time,
        formattedScheduleWIB: formatWibSchedule(slot.wib_date, slot.slot_time, currentWibDateStr),
        queuePosition: 1,
        explanation: "Jadwal tayang resmi telah dikonfirmasi oleh sistem publikasi otomatis.",
      };
    }
  }

  // 2. Fetch all reserved publication slots starting from today
  const { data: activeSlots } = await adminClient
    .from("publication_slots")
    .select("wib_date, slot_time")
    .gte("wib_date", currentWibDateStr)
    .neq("status", "cancelled");

  const occupiedSlots = (activeSlots || []).map((s) => ({
    wibDate: s.wib_date,
    slotTime: s.slot_time,
  }));

  // 3. Fetch submissions ahead in line
  // Ordering:
  // Approved / Queued first (by updated_at, created_at, id)
  // Pending next (by created_at, id)
  const { data: activeSubmissions } = await adminClient
    .from("submissions")
    .select("id, status, created_at, updated_at")
    .in("status", ["approved", "queued", "pending"])
    .not("public_code", "ilike", "TEST%")
    .order("created_at", { ascending: true });

  // Exclude submissions that already have a reserved slot
  const reservedSubmissionIds = new Set<string>();
  if (activeSlots) {
    const { data: allReservedSubs } = await adminClient
      .from("publication_slots")
      .select("submission_id")
      .neq("status", "cancelled");
    for (const r of allReservedSubs || []) {
      if (r.submission_id) reservedSubmissionIds.add(r.submission_id);
    }
  }

  const unreservedQueue = (activeSubmissions || []).filter(
    (sub) => !reservedSubmissionIds.has(sub.id)
  );

  // Split into approved and pending
  const approvedList = unreservedQueue.filter(
    (s) => s.status === "approved" || s.status === "queued"
  );
  const pendingList = unreservedQueue.filter((s) => s.status === "pending");

  const combinedQueue = [...approvedList, ...pendingList];

  let queuePosition = combinedQueue.length; // Default to tail of queue
  if (submissionId) {
    const foundIndex = combinedQueue.findIndex((s) => s.id === submissionId);
    if (foundIndex !== -1) {
      queuePosition = foundIndex;
    }
  }

  // 4. Calculate slot using pure scheduling logic
  const slotResult = calculateQueueSlotSchedule({
    queueIndex: queuePosition,
    nowUtc,
    occupiedSlots,
  });

  return {
    isConfirmed: false,
    wibDate: slotResult.wibDate,
    slotTime: slotResult.slotTime,
    formattedScheduleWIB: slotResult.formattedScheduleWIB,
    queuePosition: queuePosition + 1,
    explanation: "Estimasi jadwal tayang jika lolos moderasi. Jadwal dapat berubah tergantung antrean dan hasil moderasi.",
  };
}
