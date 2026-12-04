"use client";

import * as React from "react";

interface TurnstileWidgetProps {
  onVerify: (token: string) => void;
  onExpire?: () => void;
  onError?: (errorCode?: string) => void;
  onTimeout?: () => void;
  resetSignal?: number;
}

declare global {
  interface Window {
    turnstile?: {
      render: (
        container: string | HTMLElement,
        options: {
          sitekey: string;
          callback: (token: string) => void;
          "expired-callback"?: () => void;
          "error-callback"?: (errorCode?: string) => void;
          "timeout-callback"?: () => void;
          theme?: "light" | "dark" | "auto";
          size?: "normal" | "flexible" | "compact";
        }
      ) => string;
      reset: (widgetId?: string) => void;
      remove: (widgetId: string) => void;
    };
    onTurnstileLoad?: () => void;
  }
}

export function TurnstileWidget({
  onVerify,
  onExpire,
  onError,
  onTimeout,
  resetSignal = 0,
}: TurnstileWidgetProps) {
  const containerRef = React.useRef<HTMLDivElement>(null);
  const widgetIdRef = React.useRef<string | null>(null);
  const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;

  // Keep latest callbacks in refs so widget lifecycle never re-runs on parent re-renders
  const onVerifyRef = React.useRef(onVerify);
  const onExpireRef = React.useRef(onExpire);
  const onErrorRef = React.useRef(onError);
  const onTimeoutRef = React.useRef(onTimeout);

  React.useEffect(() => {
    onVerifyRef.current = onVerify;
  }, [onVerify]);

  React.useEffect(() => {
    onExpireRef.current = onExpire;
  }, [onExpire]);

  React.useEffect(() => {
    onErrorRef.current = onError;
  }, [onError]);

  React.useEffect(() => {
    onTimeoutRef.current = onTimeout;
  }, [onTimeout]);

  React.useEffect(() => {
    // If no site key is defined in environment, skip rendering widget
    if (!siteKey || siteKey.includes("placeholder")) {
      return;
    }

    let isMounted = true;
    let loadListenerAttached = false;

    const renderWidget = () => {
      if (!isMounted || !containerRef.current || !window.turnstile) return;
      if (widgetIdRef.current) return; // already rendered

      try {
        const id = window.turnstile.render(containerRef.current, {
          sitekey: siteKey,
          callback: (token: string) => {
            if (isMounted) {
              onVerifyRef.current(token);
            }
          },
          "expired-callback": () => {
            if (!isMounted) return;
            onExpireRef.current?.();
            if (widgetIdRef.current && window.turnstile?.reset) {
              try {
                window.turnstile.reset(widgetIdRef.current);
              } catch {
                // Ignore reset errors on unmounting widget
              }
            }
          },
          "error-callback": (errorCode?: string) => {
            if (isMounted) {
              onErrorRef.current?.(errorCode);
            }
          },
          "timeout-callback": () => {
            if (!isMounted) return;
            onTimeoutRef.current?.();
            if (widgetIdRef.current && window.turnstile?.reset) {
              try {
                window.turnstile.reset(widgetIdRef.current);
              } catch {
                // Ignore reset errors
              }
            }
          },
          theme: "light",
          size: "flexible",
        });
        widgetIdRef.current = id;
      } catch (err) {
        console.error("Turnstile render error:", err);
      }
    };

    const existingScript = document.getElementById("turnstile-script") as HTMLScriptElement | null;

    if (window.turnstile) {
      renderWidget();
    } else if (!existingScript) {
      const script = document.createElement("script");
      script.id = "turnstile-script";
      script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      script.async = true;
      script.defer = true;
      script.addEventListener("load", renderWidget);
      loadListenerAttached = true;
      document.head.appendChild(script);
    } else {
      existingScript.addEventListener("load", renderWidget);
      loadListenerAttached = true;
    }

    return () => {
      isMounted = false;
      if (loadListenerAttached) {
        const scriptEl = document.getElementById("turnstile-script");
        scriptEl?.removeEventListener("load", renderWidget);
      }
      if (widgetIdRef.current && window.turnstile?.remove) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {
          // Ignore removal errors if DOM already detached
        }
        widgetIdRef.current = null;
      }
    };
  }, [siteKey]);

  // Reset widget when parent increments resetSignal (e.g., after failed submit or form reset)
  React.useEffect(() => {
    if (resetSignal <= 0) return;
    if (widgetIdRef.current && window.turnstile?.reset) {
      try {
        window.turnstile.reset(widgetIdRef.current);
      } catch (err) {
        console.error("Turnstile reset error:", err);
      }
    }
  }, [resetSignal]);

  if (!siteKey || siteKey.includes("placeholder")) {
    return null;
  }

  return (
    <div className="w-full flex justify-center py-2 min-h-[65px]">
      <div ref={containerRef} className="w-full max-w-[300px]" />
    </div>
  );
}
