"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Eye, EyeOff } from "lucide-react";
import { useAuth } from "@/context/AuthContext";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");
  const [unverifiedEmail, setUnverifiedEmail] = useState("");
  const [resendLoading, setResendLoading] = useState(false);
  const [resendMessage, setResendMessage] = useState("");
  const [twoFactorRequired, setTwoFactorRequired] = useState(false);
  const [tempToken, setTempToken] = useState("");
  const [twoFactorCode, setTwoFactorCode] = useState("");
  const { login, resendVerification, verify2FALogin } = useAuth();
  const router = useRouter();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setError("");
    setUnverifiedEmail("");
    setResendMessage("");
    try {
      const result = await login(email, password);
      if (result.twoFactorRequired) {
        setTwoFactorRequired(true);
        setTempToken(result.tempToken || "");
      } else {
        router.push("/");
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "Login failed";
      setError(message);
      // Check if it's an unverified email error
      if (message.toLowerCase().includes("verify your email")) {
        setUnverifiedEmail(email);
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handle2FASubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setError("");
    try {
      await verify2FALogin(tempToken, twoFactorCode);
      router.push("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Verification failed");
    } finally {
      setIsLoading(false);
    }
  };

  const handleResend = async () => {
    setResendLoading(true);
    setResendMessage("");
    try {
      const message = await resendVerification(unverifiedEmail);
      setResendMessage(message);
    } catch (err) {
      setResendMessage(err instanceof Error ? err.message : "Failed to resend");
    } finally {
      setResendLoading(false);
    }
  };

  return (
    <div className="flex min-h-full w-full bg-paper">
      {/* Left Panel - Branding */}
      <div className="hidden lg:flex flex-1 flex-col justify-between bg-paper-2 border-r border-rule p-[60px]">
        {/* Logo */}
        <Link href="/" aria-label="Open Papertrade, home" className="flex items-center gap-2 self-start rounded-sm">
          <img src="/logo.png" alt="" width={28} height={28} className="shrink-0" />
          <span className="wordmark">
            OPEN <span className="wordmark-accent">PAPERTRADE</span>
          </span>
        </Link>

        {/* Center Content */}
        <div className="flex flex-col gap-8">
          <h1 className="page-title text-4xl">
            Trade Smarter.
            <br />
            Risk Nothing.
          </h1>
          <p className="text-lg text-muted leading-relaxed">
            Practice with $100K virtual funds.
            <br />
            Master the markets before going live.
          </p>

          {/* Stats */}
          <div className="flex gap-12">
            <div className="flex flex-col gap-1">
              <span className="figure-lg">10,000+</span>
              <span className="text-sm text-muted">Stocks &amp; Crypto</span>
            </div>
            <div className="flex flex-col gap-1">
              <span className="figure-lg">Live</span>
              <span className="text-sm text-muted">Market Prices</span>
            </div>
          </div>
        </div>

        {/* Bottom spacer: keeps the headline block centred in the panel */}
        <div aria-hidden="true" />
      </div>

      {/* Right Panel - Login Form */}
      <div className="flex flex-col items-center justify-center-safe w-full lg:w-[520px] lg:min-w-[520px] px-8 py-[60px] lg:px-[80px]">
        {/* Mobile Logo */}
        <div className="flex items-center gap-2 mb-12 lg:hidden">
          <img src="/logo.png" alt="" width={28} height={28} className="shrink-0" />
          <span className="wordmark">
            OPEN <span className="wordmark-accent">PAPERTRADE</span>
          </span>
        </div>

        {twoFactorRequired ? (
          <form onSubmit={handle2FASubmit} className="flex flex-col gap-8 w-full max-w-[360px]">
            <div className="flex flex-col items-center lg:items-start gap-2 text-center lg:text-left">
              <h2 className="page-title">Two-Factor Authentication</h2>
              <p className="text-base text-muted">
                Enter the 6-digit code from your authenticator app, or a backup code
              </p>
            </div>

            <div>
              <label htmlFor="login-2fa-code" className="field-label">
                Verification Code
              </label>
              <input
                id="login-2fa-code"
                type="text"
                placeholder="Enter code"
                value={twoFactorCode}
                onChange={(e) => setTwoFactorCode(e.target.value)}
                maxLength={8}
                autoFocus
                className="field min-h-12 text-center text-xl tabular-nums"
              />
            </div>

            {error && (
              <div role="alert" className="notice notice-error">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={isLoading || !twoFactorCode}
              className="btn btn-primary btn-block"
            >
              {isLoading ? "Verifying…" : "Verify"}
            </button>

            <button
              type="button"
              onClick={() => {
                setTwoFactorRequired(false);
                setTempToken("");
                setTwoFactorCode("");
                setError("");
              }}
              className="self-center text-sm font-medium text-ink-2 hover:text-ink hover:underline focus-visible:underline underline-offset-4 rounded-sm"
            >
              Back to login
            </button>
          </form>
        ) : (
        <form onSubmit={handleSubmit} className="flex flex-col gap-8 w-full max-w-[360px]">
          {/* Form Header */}
          <div className="flex flex-col items-center lg:items-start gap-2 text-center lg:text-left">
            <h2 className="page-title">Welcome back</h2>
            <p className="text-base text-muted">
              Log in to your account
            </p>
          </div>

          {/* Form Fields */}
          <div className="flex flex-col gap-5">
            {/* Email */}
            <div>
              <label htmlFor="login-email" className="field-label">
                Email
              </label>
              <input
                id="login-email"
                type="email"
                placeholder="Enter your email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="field"
              />
            </div>

            {/* Password */}
            <div>
              <div className="flex items-baseline justify-between gap-3 mb-1">
                <label htmlFor="login-password" className="field-label mb-0">
                  Password
                </label>
                <Link href="/forgot-password" className="text-xs font-medium text-ink-2 hover:text-ink hover:underline focus-visible:underline underline-offset-4 rounded-sm">
                  Forgot password?
                </Link>
              </div>
              <div className="relative">
                <input
                  id="login-password"
                  type={showPassword ? "text" : "password"}
                  placeholder="Enter your password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="field pr-11"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="btn btn-ghost btn-icon absolute right-1 top-1/2 -translate-y-1/2"
                >
                  {showPassword ? <Eye size={16} aria-hidden="true" /> : <EyeOff size={16} aria-hidden="true" />}
                </button>
              </div>
            </div>
          </div>

          {/* Error Message */}
          {error && (
            <div role="alert" className="notice notice-error flex-col">
              <span>{error}</span>
              {unverifiedEmail && (
                <button
                  type="button"
                  onClick={handleResend}
                  disabled={resendLoading}
                  className="btn btn-secondary btn-sm"
                >
                  {resendLoading ? "Sending…" : "Resend verification email"}
                </button>
              )}
            </div>
          )}
          {resendMessage && (
            <div role="status" className="notice notice-success">
              {resendMessage}
            </div>
          )}

          {/* Login Button */}
          <button
            type="submit"
            disabled={isLoading}
            className="btn btn-primary btn-block"
          >
            {isLoading ? "Logging in…" : "Log in"}
          </button>

          {/* Sign Up Prompt */}
          <div className="flex flex-wrap items-center justify-center gap-x-1.5 text-sm">
            <span className="text-muted">
              Don&apos;t have an account?
            </span>
            <Link href="/signup" className="font-medium text-ink-2 hover:text-ink hover:underline focus-visible:underline underline-offset-4 rounded-sm">
              Sign up
            </Link>
          </div>

        </form>
        )}
      </div>
    </div>
  );
}
