"use client";

import { useState, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { Eye, EyeOff, CircleCheck, CircleX, Loader2 } from "lucide-react";
import { useAuth } from "@/context/AuthContext";

function ResetPasswordContent() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token") || "";
  const { resetPassword } = useAuth();

  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);

  if (!token) {
    return (
      <div className="flex min-h-full w-full items-center-safe justify-center bg-paper">
        <div className="flex flex-col items-center gap-6 max-w-[400px] text-center px-8 py-10">
          <Logo />
          <CircleX size={28} aria-hidden="true" className="text-error" />
          <h1 className="page-title">
            Invalid reset link
          </h1>
          <p className="text-base text-muted">
            This password reset link is missing a token. Please request a new one.
          </p>
          <div className="flex flex-wrap justify-center gap-3 mt-4">
            <Link
              href="/forgot-password"
              className="btn btn-secondary"
            >
              Request new link
            </Link>
            <Link
              href="/login"
              className="btn btn-primary"
            >
              Log in
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (success) {
    return (
      <div className="flex min-h-full w-full items-center-safe justify-center bg-paper">
        <div className="flex flex-col items-center gap-6 max-w-[400px] text-center px-8 py-10">
          <Logo />
          <CircleCheck size={28} aria-hidden="true" className="text-success" />
          <h1 className="page-title">
            Password reset!
          </h1>
          <p className="text-base text-muted">
            Your password has been updated successfully. You can now log in with your new password.
          </p>
          <Link
            href="/login"
            className="btn btn-primary min-w-40 mt-2"
          >
            Log in
          </Link>
        </div>
      </div>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    if (password !== confirmPassword) {
      setError("Passwords do not match");
      return;
    }

    if (password.length < 8) {
      setError("Password must be at least 8 characters");
      return;
    }

    setIsLoading(true);
    try {
      await resetPassword(token, password);
      setSuccess(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Password reset failed");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="flex min-h-full w-full items-center-safe justify-center bg-paper">
      <div className="flex flex-col items-center gap-6 w-full max-w-[400px] px-8 py-10">
        <Logo />

        <form onSubmit={handleSubmit} className="flex flex-col gap-6 w-full">
          <div className="flex flex-col items-center gap-2 text-center">
            <h1 className="page-title">
              Set new password
            </h1>
            <p className="text-base text-muted">
              Enter your new password below.
            </p>
          </div>

          <div className="flex flex-col gap-5">
            {/* New Password */}
            <div>
              <label htmlFor="reset-password" className="field-label">
                New Password
              </label>
              <div className="relative">
                <input
                  id="reset-password"
                  type={showPassword ? "text" : "password"}
                  placeholder="At least 8 characters"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  autoFocus
                  className="field pr-11"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? "Hide passwords" : "Show passwords"}
                  className="btn btn-ghost btn-icon absolute right-1 top-1/2 -translate-y-1/2"
                >
                  {showPassword ? <Eye size={16} aria-hidden="true" /> : <EyeOff size={16} aria-hidden="true" />}
                </button>
              </div>
            </div>

            {/* Confirm Password */}
            <div>
              <label htmlFor="reset-password-confirm" className="field-label">
                Confirm Password
              </label>
              <input
                id="reset-password-confirm"
                type={showPassword ? "text" : "password"}
                placeholder="Re-enter your password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
                className="field"
              />
            </div>
          </div>

          {error && (
            <div role="alert" className="notice notice-error">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={isLoading || !password || !confirmPassword}
            className="btn btn-primary btn-block"
          >
            {isLoading ? "Resetting…" : "Reset password"}
          </button>

          <Link
            href="/login"
            className="self-center text-sm font-medium text-ink-2 hover:text-ink hover:underline focus-visible:underline underline-offset-4 rounded-sm"
          >
            Back to login
          </Link>
        </form>
      </div>
    </div>
  );
}

function Logo() {
  return (
    <Link href="/" aria-label="Open Papertrade, home" className="flex items-center gap-2 rounded-sm mb-4">
      <img src="/logo.png" alt="" width={28} height={28} className="shrink-0" />
      <span className="wordmark">
        OPEN <span className="wordmark-accent">PAPERTRADE</span>
      </span>
    </Link>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense
      fallback={
        <div className="flex h-full w-full items-center justify-center bg-paper" role="status" aria-label="Loading">
          <Loader2 size={32} aria-hidden="true" className="text-accent animate-spin motion-reduce:animate-none" />
        </div>
      }
    >
      <ResetPasswordContent />
    </Suspense>
  );
}
