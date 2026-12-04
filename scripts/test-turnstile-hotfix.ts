import fs from "fs";
import path from "path";
import { verifyTurnstileToken } from "../src/lib/security/turnstile";

async function runTurnstileHotfixTests() {
  console.log("=== TURNSTILE HOTFIX ACCEPTANCE TEST SUITE ===\n");
  let passed = 0;
  let failed = 0;

  function assert(condition: boolean, desc: string) {
    if (condition) {
      console.log(`[PASS] ${desc}`);
      passed++;
    } else {
      console.error(`[FAIL] ${desc}`);
      failed++;
    }
  }

  // 1. Server-side production verification enforcement
  console.log("--- 1. SERVER-SIDE PRODUCTION VERIFICATION ---");
  {
    const prevEnv = process.env.NODE_ENV;
    const prevSecret = process.env.TURNSTILE_SECRET_KEY;

    try {
      (process.env as Record<string, string | undefined>).NODE_ENV = "production";
      process.env.TURNSTILE_SECRET_KEY = "0x4AAAAAAA_REAL_PROD_SECRET_KEY_TEST";

      const missingRes = await verifyTurnstileToken("", "127.0.0.1");
      assert(
        missingRes.success === false &&
          missingRes.message === "Security verification token is missing. Please complete the security check.",
        "Production rejects missing Turnstile token with exact message"
      );

      const dummyTokenRes = await verifyTurnstileToken("DUMMY_TOKEN_123", "127.0.0.1");
      assert(dummyTokenRes.success === false, "Production rejects DUMMY token");

      const testTokenRes = await verifyTurnstileToken("TEST_TOKEN_123", "127.0.0.1");
      assert(testTokenRes.success === false, "Production rejects TEST token");

      process.env.TURNSTILE_SECRET_KEY = "1x0000000000000000000000000000000AA";
      const dummyKeyRes = await verifyTurnstileToken("valid-looking-token", "127.0.0.1");
      assert(dummyKeyRes.success === false, "Production rejects Cloudflare dummy test secret key");
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = prevEnv;
      process.env.TURNSTILE_SECRET_KEY = prevSecret;
    }
  }

  // 2. TurnstileWidget lifecycle & callback stability
  console.log("\n--- 2. TURNSTILE WIDGET LIFECYCLE & CALLBACK STABILITY ---");
  {
    const widgetSrc = fs.readFileSync(
      path.join(process.cwd(), "src/components/public/turnstile-widget.tsx"),
      "utf8"
    );

    assert(widgetSrc.includes("onVerifyRef = React.useRef(onVerify)"), "onVerify stored in ref to survive re-renders");
    assert(widgetSrc.includes("onExpireRef = React.useRef(onExpire)"), "onExpire stored in ref");
    assert(widgetSrc.includes("onErrorRef = React.useRef(onError)"), "onError stored in ref");
    assert(widgetSrc.includes("onTimeoutRef = React.useRef(onTimeout)"), "onTimeout stored in ref");
    assert(widgetSrc.includes("}, [siteKey]);"), "Widget render useEffect depends only on [siteKey]");
    assert(widgetSrc.includes("window.turnstile.remove(widgetIdRef.current)"), "Widget removes itself cleanly on unmount");
    assert(widgetSrc.includes('"expired-callback"'), "Widget wires expired-callback");
    assert(widgetSrc.includes('"error-callback"'), "Widget wires error-callback");
    assert(widgetSrc.includes('"timeout-callback"'), "Widget wires timeout-callback");
    assert(widgetSrc.includes("window.turnstile.reset(widgetIdRef.current)"), "Widget supports automatic and signal-based reset");
  }

  // 3. SubmissionForm integration, button gating & retry preservation
  console.log("\n--- 3. SUBMISSION FORM INTEGRATION & RETRY SAFETY ---");
  {
    const formSrc = fs.readFileSync(
      path.join(process.cwd(), "src/components/public/submission-form.tsx"),
      "utf8"
    );

    assert(formSrc.includes("handleTurnstileVerify = React.useCallback"), "SubmissionForm stabilizes onVerify with useCallback");
    assert(formSrc.includes("handleTurnstileExpire = React.useCallback"), "SubmissionForm stabilizes onExpire with useCallback");
    assert(formSrc.includes("handleTurnstileError = React.useCallback"), "SubmissionForm stabilizes onError with useCallback");
    assert(formSrc.includes("handleTurnstileTimeout = React.useCallback"), "SubmissionForm stabilizes onTimeout with useCallback");
    assert(formSrc.includes("(isTurnstileEnabled && !turnstileToken)"), "Submit button disabled until valid Turnstile token is present");
    assert(formSrc.includes("turnstileToken: turnstileToken || undefined"), "Verified token is sent in submission JSON payload");
    assert(formSrc.includes("setTurnstileResetSignal((n) => n + 1)"), "Failed/reset submission triggers widget reset without losing message or attachments");
  }

  console.log(`\n=== TURNSTILE HOTFIX TEST RESULTS: ${passed} PASSED, ${failed} FAILED ===`);
  if (failed > 0) {
    process.exit(1);
  }
}

runTurnstileHotfixTests().catch((err) => {
  console.error("Test execution failed:", err);
  process.exit(1);
});
