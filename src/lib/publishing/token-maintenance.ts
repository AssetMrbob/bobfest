import { DistributedLockManager } from "./distributed-lock";
import { verifyThreadsConnection, refreshThreadsToken } from "@/lib/threads/threads-service";
import { verifyInstagramConnection } from "@/lib/instagram/instagram-service";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export interface TokenHealthReport {
  instagram: {
    status: "connected" | "expired" | "revoked" | "error" | "unverified";
    username?: string;
    error?: string;
  };
  threads: {
    status: "connected" | "expired" | "revoked" | "error" | "unverified";
    username?: string;
    expiresAt?: string | null;
    daysRemaining?: number;
    urgency: "healthy" | "warn_14_days" | "critical_7_days" | "expired";
    error?: string;
  };
  refreshedThreads: boolean;
}

/**
 * Checks Meta tokens health and performs distributed-safe auto-refresh for Threads.
 * Runs on distributed lock `lock:token_refresh` to prevent concurrent refresh across workers.
 */
export async function performTokenHealthAndRefresh(): Promise<TokenHealthReport> {
  const adminClient = createAdminSupabaseClient();
  const workerId = DistributedLockManager.getWorkerId();

  let refreshedThreads = false;

  const nowIso = new Date().toISOString();

  // 1. Instagram Health Check (always verify via Graph API; do not assume valid because expires_at is NULL)
  const igResult = await verifyInstagramConnection();
  const igConnected = igResult.status === "connected" || igResult.status === "username_changed";
  const igPersistedStatus: "connected" | "expired" | "error" = igConnected
    ? "connected"
    : igResult.error?.toLowerCase().includes("expired") || igResult.error?.toLowerCase().includes("oauth")
    ? "expired"
    : "error";

  const igStatus: TokenHealthReport["instagram"] = {
    status: igPersistedStatus,
    username: igResult.detectedUsername || igResult.username,
    error: igResult.error,
  };

  try {
    await adminClient
      .from("app_credentials")
      .update({
        last_status: igPersistedStatus,
        ...(igStatus.username ? { account_username: igStatus.username } : {}),
        last_health_check_at: nowIso,
        sanitized_last_error: igResult.error ? igResult.error.slice(0, 300) : null,
        updated_at: nowIso,
      })
      .eq("id", "instagram_unified");
  } catch {
    // Graceful if column/row unavailable
  }

  // 2. Threads Health Check & Refresh with Distributed Lock
  const threadsHealth = await verifyThreadsConnection();
  const threadsConnected = threadsHealth.status === "connected" || threadsHealth.status === "username_changed";
  let threadsPersistedStatus: "connected" | "expired" | "error" = threadsConnected
    ? "connected"
    : threadsHealth.error?.toLowerCase().includes("expired")
    ? "expired"
    : "error";
  let threadsUrgency: TokenHealthReport["threads"]["urgency"] = "healthy";
  let daysRemaining: number | undefined = undefined;

  // Query app_credentials for Threads expiration
  const { data: cred } = await adminClient
    .from("app_credentials")
    .select("expires_at, last_refreshed_at")
    .eq("id", "threads_official")
    .maybeSingle();

  let effectiveExpiresAt = cred?.expires_at || null;
  if (effectiveExpiresAt) {
    const expiresMs = new Date(effectiveExpiresAt).getTime();
    const nowMs = Date.now();
    const diffDays = Math.floor((expiresMs - nowMs) / (1000 * 60 * 60 * 24));
    daysRemaining = diffDays;

    if (diffDays <= 0) {
      threadsUrgency = "expired";
    } else if (diffDays <= 7) {
      threadsUrgency = "critical_7_days";
    } else if (diffDays <= 14) {
      threadsUrgency = "warn_14_days";
    }
  }

  // Auto-refresh Threads token if <= 30 days remaining
  const shouldRefresh = daysRemaining !== undefined && daysRemaining <= 30;

  if (shouldRefresh) {
    // Acquire distributed lock for 120 seconds
    const lock = await DistributedLockManager.acquireLock("lock:token_refresh", 120, workerId);
    if (lock.acquired) {
      try {
        const refreshRes = await refreshThreadsToken();
        if (refreshRes.success) {
          refreshedThreads = true;
          threadsUrgency = "healthy";
          threadsPersistedStatus = "connected";
          if (refreshRes.expiresIn) {
            effectiveExpiresAt = new Date(Date.now() + refreshRes.expiresIn * 1000).toISOString();
          }
        }
      } finally {
        await DistributedLockManager.releaseLock("lock:token_refresh", workerId, lock.fencingToken);
      }
    }
  }

  const threadsUsername = threadsHealth.detectedUsername || threadsHealth.username;
  try {
    await adminClient
      .from("app_credentials")
      .update({
        last_status: threadsPersistedStatus,
        ...(threadsUsername ? { account_username: threadsUsername } : {}),
        ...(effectiveExpiresAt ? { expires_at: effectiveExpiresAt } : {}),
        last_health_check_at: nowIso,
        sanitized_last_error: threadsHealth.error ? threadsHealth.error.slice(0, 300) : null,
        updated_at: nowIso,
      })
      .eq("id", "threads_official");
  } catch {
    // Graceful if column/row unavailable
  }

  // Update scheduler_health record
  try {
    const { error: healthErr } = await adminClient
      .from("scheduler_health")
      .update({
        last_token_check_at: new Date().toISOString(),
        ...(refreshedThreads ? { last_token_refresh_at: new Date().toISOString() } : {}),
        updated_at: new Date().toISOString(),
      })
      .eq("id", "global");

    if (healthErr) {
      console.warn("[TokenMaintenance] Could not update scheduler_health:", healthErr.message);
    }
  } catch {
    // Graceful if table not created
  }

  return {
    instagram: igStatus,
    threads: {
      status: threadsPersistedStatus,
      username: threadsUsername,
      expiresAt: effectiveExpiresAt,
      daysRemaining,
      urgency: threadsUrgency,
      error: threadsHealth.error,
    },
    refreshedThreads,
  };
}
