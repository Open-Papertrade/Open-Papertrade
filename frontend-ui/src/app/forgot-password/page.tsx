"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, Mail } from "lucide-react";
import { useAuth } from "@/context/AuthContext";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  const { forgotPassword } = useAuth();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setError("");
    try {
      await forgotPassword(email);
      setSent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send reset email");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="flex min-h-full w-full items-center-safe justify-center bg-paper">
      <div className="flex flex-col items-center gap-6 w-full max-w-[400px] px-8 py-10">
        {/* Logo */}
        <Link href="/" aria-label="Open Papertrade, home" className="flex items-center gap-2 rounded-sm mb-4">
          <img src="/logo.png" alt="" width={28} height={28} className="shrink-0" />
          <span className="wordmark">
            OPEN <span className="wordmark-accent">PAPERTRADE</span>
          </span>
        </Link>

        {sent ? (
          <>
            <Mail size={28} aria-hidden="true" className="text-muted" />
            <h1 className="page-title text-center">
              Check your email
            </h1>
            <p className="text-base text-muted text-center leading-relaxed">
              If an account exists for <span className="text-ink font-medium wrap-anywhere">{email}</span>, we&apos;ve sent a password reset link. The link expires in 1 hour.
            </p>
            <button
              type="button"
              onClick={() => { setSent(false); setEmail(""); }}
              className="btn btn-secondary mt-2"
            >
              Try a different email
            </button>
            <Link
              href="/login"
              className="flex items-center gap-2 text-sm mt-2 font-medium text-ink-2 hover:text-ink hover:underline focus-visible:underline underline-offset-4 rounded-sm"
            >
              <ArrowLeft size={16} aria-hidden="true" />
              Back to login
            </Link>
          </>
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-col gap-6 w-full">
            <div className="flex flex-col items-center gap-2 text-center">
              <h1 className="page-title">
                Forgot password?
              </h1>
              <p className="text-base text-muted">
                Enter your email and we&apos;ll send you a reset link.
              </p>
            </div>

            <div>
              <label htmlFor="forgot-email" className="field-label">
                Email
              </label>
              <input
                id="forgot-email"
                type="email"
                placeholder="Enter your email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoFocus
                className="field"
              />
            </div>

            {error && (
              <div role="alert" className="notice notice-error">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={isLoading || !email}
              className="btn btn-primary btn-block"
            >
              {isLoading ? "Sending…" : "Send reset link"}
            </button>

            <Link
              href="/login"
              className="flex items-center justify-center gap-2 self-center text-sm font-medium text-ink-2 hover:text-ink hover:underline focus-visible:underline underline-offset-4 rounded-sm"
            >
              <ArrowLeft size={16} aria-hidden="true" />
              Back to login
            </Link>
          </form>
        )}
      </div>
    </div>
  );
}
