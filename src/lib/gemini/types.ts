export type ModerationDecision = "approved" | "needs_review" | "rejected";

export type ModerationRiskLevel = "low" | "medium" | "high" | "critical";

export type ModerationFlag =
  | "spam"
  | "harassment"
  | "bullying"
  | "sexual_content"
  | "hate_speech"
  | "threats"
  | "violence"
  | "self_harm"
  | "personal_information"
  | "impersonation"
  | "defamatory_allegations"
  | "inappropriate_language"
  | "prompt_injection"
  | "unclear_context"
  | "sensitive_document"
  | "private_conversation_screenshot"
  | "qr_or_identifier"
  | "identifiable_person_privacy";

export interface ModerationResult {
  decision: ModerationDecision;
  risk_level: ModerationRiskLevel;
  category: string;
  reason_code: string;
  short_reason: string;
  detected_flags: ModerationFlag[];
  requires_human_review: boolean;
  model_version: string;
  affected_slide?: number | null;
  structured_valid?: boolean;
  tokens_used?: {
    prompt_tokens: number;
    candidate_tokens: number;
  };
}

export type CanonicalModerationMode = "smart_auto" | "ai_assisted" | "manual";

/**
 * Canonical moderation mode used across DB, workers, and UI.
 * Legacy uppercase values ("SMART_AUTOMATIC", "AI_ASSISTED", "MANUAL")
 * are normalized via normalizeModerationMode().
 */
export type ModerationMode = CanonicalModerationMode;

export function normalizeModerationMode(raw?: string | null): CanonicalModerationMode {
  const val = (raw || "").trim().toLowerCase();
  if (val === "smart_auto" || val === "smart_automatic") {
    return "smart_auto";
  }
  if (val === "manual") {
    return "manual";
  }
  return "ai_assisted";
}

export interface AIQuotaUsage {
  requests_today: number;
  successful_requests: number;
  failed_requests: number;
  retry_attempts: number;
  daily_budget: number;
  model_name: string;
  last_request_at: string | null;
  last_error: string | null;
}
