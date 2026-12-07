import { createHmac, randomBytes, timingSafeEqual } from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { checkIdempotencyPersistent, setIdempotencyPersistent } from "@/lib/security/rate-limit";

const UPLOAD_SESSION_TTL_MS = 15 * 60 * 1000; // 15 minutes
const UPLOAD_SESSION_SCOPE = "public_media_session";

interface UploadSessionPayload {
  jti: string;
  ch: string;
  exp: number;
  scope: string;
}

function getSigningSecret(): string {
  const secret =
    process.env.RATE_LIMIT_SALT ||
    process.env.SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!secret) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("Upload session signing secret is not configured in production.");
    }
    return "dev-only-upload-session-secret";
  }

  return secret;
}

function signPayload(encodedPayload: string, secret: string): string {
  return createHmac("sha256", secret).update(encodedPayload).digest("base64url");
}

function safeEqualString(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

/**
 * Issues a short-lived, client-bound HMAC-signed upload/submission session token
 * after a valid single-use Turnstile check.
 */
export function issueUploadSessionToken(clientHmac: string): string {
  const secret = getSigningSecret();
  const payload: UploadSessionPayload = {
    jti: randomBytes(16).toString("hex"),
    ch: clientHmac,
    exp: Date.now() + UPLOAD_SESSION_TTL_MS,
    scope: UPLOAD_SESSION_SCOPE,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = signPayload(encoded, secret);
  return `${encoded}.${signature}`;
}

/**
 * Verifies an upload session token's HMAC signature, scope, client binding, and expiration.
 */
export function verifyUploadSessionToken(
  token: unknown,
  expectedClientHmac: string
): { valid: boolean; jti?: string; expired?: boolean; reason?: string } {
  if (!token || typeof token !== "string") {
    return { valid: false, reason: "Missing upload session token." };
  }

  const parts = token.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return { valid: false, reason: "Malformed upload session token." };
  }

  const [encoded, providedSig] = parts;

  try {
    const secret = getSigningSecret();
    const expectedSig = signPayload(encoded, secret);
    if (!safeEqualString(providedSig, expectedSig)) {
      return { valid: false, reason: "Invalid upload session signature." };
    }

    const decoded = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8")
    ) as Partial<UploadSessionPayload>;

    if (
      decoded.scope !== UPLOAD_SESSION_SCOPE ||
      typeof decoded.jti !== "string" ||
      typeof decoded.ch !== "string" ||
      typeof decoded.exp !== "number"
    ) {
      return { valid: false, reason: "Invalid upload session payload." };
    }

    if (!safeEqualString(decoded.ch, expectedClientHmac)) {
      return { valid: false, reason: "Upload session client mismatch." };
    }

    if (decoded.exp <= Date.now()) {
      return { valid: false, expired: true, reason: "Upload session expired." };
    }

    return { valid: true, jti: decoded.jti };
  } catch {
    return { valid: false, reason: "Failed to verify upload session token." };
  }
}

/**
 * Verifies and consumes a single-use final-submission grant derived from an upload session token.
 * Prevents replay of the same upload session token across multiple Menfess submissions.
 */
export async function consumeUploadSessionForSubmission(
  supabase: SupabaseClient,
  token: unknown,
  expectedClientHmac: string
): Promise<{ success: boolean; expired?: boolean; reason?: string }> {
  const verified = verifyUploadSessionToken(token, expectedClientHmac);
  if (!verified.valid || !verified.jti) {
    return { success: false, expired: verified.expired, reason: verified.reason };
  }

  const replayKey = `upload_grant:${verified.jti}`;
  const alreadyUsed = await checkIdempotencyPersistent(supabase, replayKey);
  if (alreadyUsed) {
    return { success: false, reason: "Upload session grant already consumed." };
  }

  await setIdempotencyPersistent(supabase, replayKey, "consumed");
  return { success: true };
}
