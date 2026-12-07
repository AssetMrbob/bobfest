"use client";

import * as React from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { BrandLogo } from "@/components/ui/brand-logo";
import { Input } from "@/components/ui/input";
import { Lock, ArrowLeft, AlertCircle, ShieldCheck } from "lucide-react";
import { signInAdmin } from "@/app/admin/actions";

export default function AdminLoginPage() {
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [isLoading, setIsLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setIsLoading(true);
    setError(null);

    const formData = new FormData();
    formData.append("email", email);
    formData.append("password", password);

    const result = await signInAdmin(formData);
    if (result && result.error) {
      setError(result.error);
      setIsLoading(false);
    }
  };

  return (
    <div className="liquid-bg-admin min-h-dvh flex flex-col justify-center items-center px-3 sm:px-4 py-6 sm:py-12 pb-[max(2rem,env(safe-area-inset-bottom))]">
      {/* Unified Outer Master Container */}
      <div className="w-full max-w-md glass-master-container rounded-[30px] sm:rounded-[32px] p-4 sm:p-6 space-y-4">
        {/* Brand */}
        <div className="text-center flex flex-col items-center">
          <Link
            href="/"
            className="min-h-[44px] inline-flex items-center justify-center hover:opacity-90 transition-opacity"
          >
            <BrandLogo size="lg" align="center" />
          </Link>
          <p className="text-xs font-medium text-[#52667D] mt-1">
            Admin & Moderation Portal · Managed by Mr.BOB
          </p>
        </div>

        {/* Security / Provisioning Notice */}
        <div className="p-3.5 glass-panel rounded-2xl text-xs text-[#52667D] flex items-start gap-2.5">
          <ShieldCheck className="w-4 h-4 shrink-0 text-[#2563EB] mt-0.5" />
          <p className="leading-relaxed">
            Secured via Supabase Auth. Only pre-provisioned administrators in <code>admin_profiles</code> can authenticate.
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="p-3.5 bg-red-500/15 border border-red-500/25 rounded-2xl text-xs font-medium text-red-700 flex items-start gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
            <p className="flex-1 leading-relaxed">{error}</p>
          </div>
        )}

        {/* Login Form */}
        <form
          onSubmit={handleSubmit}
          className="glass-panel-strong rounded-[26px] p-5 sm:p-6 space-y-4"
        >
          <div>
            <label
              htmlFor="admin-email"
              className="block text-xs font-semibold text-[#182637] mb-1.5"
            >
              Email Address
            </label>
            <Input
              id="admin-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="h-11 sm:h-10 text-base sm:text-xs"
              placeholder="admin@domain.com"
              required
              autoCapitalize="none"
              autoComplete="email"
            />
          </div>

          <div>
            <label
              htmlFor="admin-password"
              className="block text-xs font-semibold text-[#182637] mb-1.5"
            >
              Password
            </label>
            <Input
              id="admin-password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="h-11 sm:h-10 text-base sm:text-xs"
              required
              autoComplete="current-password"
            />
          </div>

          <div className="pt-1">
            <Button
              type="submit"
              variant="primary"
              size="lg"
              isLoading={isLoading}
              className="w-full text-sm font-semibold h-12"
            >
              <Lock className="w-4 h-4 mr-1.5" />
              Sign In to Dashboard
            </Button>
          </div>
        </form>

        <div className="mt-6 text-center">
          <Link
            href="/"
            className="min-h-[44px] inline-flex items-center gap-1.5 text-xs text-[#737373] hover:text-[#171717] transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Return to public submission page</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
