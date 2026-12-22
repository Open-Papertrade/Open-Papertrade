"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Eye, EyeOff, CircleCheck, Mail, ArrowLeft, AtSign, Check, X as XIcon } from "lucide-react";
import { useAuth } from "@/context/AuthContext";

const features = [
  "$100,000 virtual capital to start",
  "Stock and crypto prices from Yahoo Finance (some exchanges are delayed)",
  "Track performance analytics",
  "No credit card required",
];

export default function SignupPage() {
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [username, setUsername] = useState("");
  const [usernameError, setUsernameError] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [agreedToTerms, setAgreedToTerms] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");

  // Email verification state
  const [verificationSent, setVerificationSent] = useState(false);
  const [verificationEmail, setVerificationEmail] = useState("");
  const [resendLoading, setResendLoading] = useState(false);
  const [resendMessage, setResendMessage] = useState("");

  const [usernameManuallyEdited, setUsernameManuallyEdited] = useState(false);
  const { signup, resendVerification } = useAuth();
  const router = useRouter();

  // Validate username format
  const validateUsername = useCallback((value: string) => {
    if (!value) {
      setUsernameError("");
      return;
    }
    if (value.length < 3) {
      setUsernameError("Must be at least 3 characters");
      return;
    }
    if (!/^[a-z0-9](?:[a-z0-9-]{0,28}[a-z0-9])?$/.test(value)) {
      setUsernameError("Only lowercase letters, numbers, and hyphens");
      return;
    }
    setUsernameError("");
  }, []);

  // Auto-generate username from name if not manually edited
  useEffect(() => {
    if (usernameManuallyEdited) return;
    const name = `${firstName} ${lastName}`.trim();
    if (!name) {
      setUsername("");
      return;
    }
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    setUsername(slug);
    validateUsername(slug);
  }, [firstName, lastName, usernameManuallyEdited, validateUsername]);

  const handleUsernameChange = (value: string) => {
    const cleaned = value.toLowerCase().replace(/[^a-z0-9-]/g, '');
    setUsername(cleaned);
    setUsernameManuallyEdited(true);
    validateUsername(cleaned);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!agreedToTerms) return;
    setIsLoading(true);
    setError("");
    try {
      const name = `${firstName} ${lastName}`.trim();
      const result = await signup(name, email, password, username || undefined);

      if (result.emailVerificationRequired) {
        setVerificationEmail(email);
        setVerificationSent(true);
      } else {
        router.push("/");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Signup failed");
    } finally {
      setIsLoading(false);
    }
  };

  const handleResend = async () => {
    setResendLoading(true);
    setResendMessage("");
    setError("");
    try {
      const message = await resendVerification(verificationEmail);
      setResendMessage(message);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to resend");
    } finally {
      setResendLoading(false);
    }
  };


  const brand = (
    <Link href="/" aria-label="Open Papertrade, home" className="flex items-center gap-2 self-start rounded-sm">
      <img src="/logo.png" alt="" width={28} height={28} className="shrink-0" />
      <span className="wordmark">
        OPEN <span className="wordmark-accent">PAPERTRADE</span>
      </span>
    </Link>
  );

  // Show verification sent screen
  if (verificationSent) {
    return (
      <div className="flex min-h-full w-full bg-paper">
        {/* Left Panel - Branding */}
        <div className="hidden lg:flex flex-1 flex-col justify-between bg-paper-2 border-r border-rule p-[60px]">
          {brand}

          <div className="flex flex-col gap-8">
            <h1 className="page-title text-4xl">
              Almost There.
            </h1>
            <p className="text-lg text-muted leading-relaxed">
              Just one more step to start your
              <br />
              paper trading journey.
            </p>
          </div>

          <div aria-hidden="true" />
        </div>

        {/* Right Panel - Verification Message */}
        <div className="flex flex-col items-center justify-center-safe w-full lg:w-[520px] lg:min-w-[520px] px-8 py-10 lg:px-[80px]">
          <div className="flex flex-col items-center gap-6 w-full max-w-[360px] text-center">
            <Mail size={28} aria-hidden="true" className="text-muted" />

            <div className="flex flex-col gap-2 w-full">
              <h2 className="page-title">
                Check your email
              </h2>
              <p className="text-base text-muted leading-relaxed">
                We sent a verification link to
              </p>
              <p className="text-base font-semibold text-ink wrap-anywhere">
                {verificationEmail}
              </p>
            </div>

            <p className="text-sm text-muted leading-relaxed">
              Click the link in the email to verify your account and start trading.
              The link will open automatically in your browser.
            </p>

            {/* Resend section */}
            <div className="flex flex-col items-center gap-3 w-full pt-4 border-t border-rule">
              <span className="text-sm text-muted">
                Didn&apos;t receive the email?
              </span>
              <button
                type="button"
                onClick={handleResend}
                disabled={resendLoading}
                className="btn btn-secondary"
              >
                {resendLoading ? "Sending…" : "Resend verification email"}
              </button>

              {resendMessage && (
                <div role="status" className="notice notice-success w-full justify-center">{resendMessage}</div>
              )}
              {error && (
                <div role="alert" className="notice notice-error w-full justify-center">{error}</div>
              )}
            </div>

            {/* Back to login */}
            <Link
              href="/login"
              className="flex items-center gap-2 text-sm mt-2 font-medium text-ink-2 hover:text-ink hover:underline focus-visible:underline underline-offset-4 rounded-sm"
            >
              <ArrowLeft size={16} aria-hidden="true" />
              Back to login
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-full w-full bg-paper">
      {/* Left Panel - Branding */}
      <div className="hidden lg:flex flex-1 flex-col justify-between bg-paper-2 border-r border-rule p-[60px]">
        {/* Logo */}
        {brand}

        {/* Center Content */}
        <div className="flex flex-col gap-8">
          <h1 className="page-title text-4xl">
            Start Your
            <br />
            Trading Journey.
          </h1>
          <p className="text-lg text-muted leading-relaxed">
            Build your trading skills risk-free
            <br />
            with virtual capital. No real money needed.
          </p>

          {/* Feature List */}
          <ul className="flex flex-col gap-4">
            {features.map((feature) => (
              <li key={feature} className="flex items-center gap-3">
                <CircleCheck size={18} aria-hidden="true" className="text-muted shrink-0" />
                <span className="text-base text-ink">
                  {feature}
                </span>
              </li>
            ))}
          </ul>
        </div>

        {/* Bottom spacer: keeps the headline block centred in the panel */}
        <div aria-hidden="true" />
      </div>

      {/* Right Panel - Signup Form */}
      <div className="flex flex-col items-center justify-center-safe w-full lg:w-[520px] lg:min-w-[520px] px-8 py-10 lg:px-[80px]">
        {/* Mobile Logo */}
        <div className="flex items-center gap-2 mb-10 lg:hidden">
          <img src="/logo.png" alt="" width={28} height={28} className="shrink-0" />
          <span className="wordmark">
            OPEN <span className="wordmark-accent">PAPERTRADE</span>
          </span>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-7 w-full max-w-[360px]">
          {/* Form Header */}
          <div className="flex flex-col items-center lg:items-start gap-2 text-center lg:text-left">
            <h2 className="page-title">
              Create an account
            </h2>
            <p className="text-base text-muted">
              Start trading in under 2 minutes
            </p>
          </div>

          {/* Form Fields */}
          <div className="flex flex-col gap-4">
            {/* Name Row */}
            <div className="flex gap-3">
              <div className="flex-1 min-w-0">
                <label htmlFor="signup-first-name" className="field-label">
                  First name
                </label>
                <input
                  id="signup-first-name"
                  type="text"
                  placeholder="Your first name"
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  className="field"
                />
              </div>
              <div className="flex-1 min-w-0">
                <label htmlFor="signup-last-name" className="field-label">
                  Last name
                </label>
                <input
                  id="signup-last-name"
                  type="text"
                  placeholder="Your last name"
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  className="field"
                />
              </div>
            </div>

            {/* Username */}
            <div>
              <label htmlFor="signup-username" className="field-label">
                Username
              </label>
              <div className="relative">
                <span aria-hidden="true" className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted">@</span>
                <input
                  id="signup-username"
                  type="text"
                  placeholder="your-name"
                  value={username}
                  onChange={(e) => handleUsernameChange(e.target.value)}
                  maxLength={30}
                  aria-invalid={usernameError ? true : undefined}
                  aria-describedby="signup-username-help"
                  className="field pl-7"
                />
              </div>
              {usernameError ? (
                <p id="signup-username-help" className="field-error">{usernameError}</p>
              ) : username.length >= 3 ? (
                <p id="signup-username-help" className="field-help text-success">Username available</p>
              ) : (
                <p id="signup-username-help" className="field-help">3-30 characters, letters, numbers, and hyphens</p>
              )}
            </div>

            {/* Email */}
            <div>
              <label htmlFor="signup-email" className="field-label">
                Email
              </label>
              <input
                id="signup-email"
                type="email"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="field"
              />
            </div>

            {/* Password */}
            <div>
              <label htmlFor="signup-password" className="field-label">
                Password
              </label>
              <div className="relative">
                <input
                  id="signup-password"
                  type={showPassword ? "text" : "password"}
                  placeholder="Create a password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  aria-describedby="signup-password-help"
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
              <p id="signup-password-help" className="field-help">
                Must be at least 8 characters
              </p>
            </div>

            {/* Terms Checkbox */}
            <div className="flex items-start gap-2.5">
              <button
                type="button"
                role="checkbox"
                aria-checked={agreedToTerms}
                aria-label="I agree to the Terms of Service and Privacy Policy"
                onClick={() => setAgreedToTerms(!agreedToTerms)}
                className={`relative w-5 h-5 rounded-sm shrink-0 mt-px border flex items-center justify-center transition-colors after:absolute after:-inset-2 ${
                  agreedToTerms
                    ? "bg-accent border-accent text-accent-ink"
                    : "bg-paper border-field hover:border-ink-2"
                }`}
              >
                {agreedToTerms && (
                  <svg viewBox="0 0 12 12" fill="none" aria-hidden="true" className="w-3 h-3">
                    <path
                      d="M2 6L5 9L10 3"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                )}
              </button>
              <span className="text-sm text-ink-2 leading-snug">
                I agree to the{" "}
                <button type="button" className="inline-flex items-center min-h-8 -my-2 align-baseline font-medium text-ink hover:underline focus-visible:underline underline-offset-4 rounded-sm">
                  Terms of Service
                </button>{" "}
                and{" "}
                <button type="button" className="inline-flex items-center min-h-8 -my-2 align-baseline font-medium text-ink hover:underline focus-visible:underline underline-offset-4 rounded-sm">
                  Privacy Policy
                </button>
              </span>
            </div>
          </div>

          {/* Error Message */}
          {error && (
            <div role="alert" className="notice notice-error">
              {error}
            </div>
          )}

          {/* Signup Button */}
          <button
            type="submit"
            disabled={isLoading || !agreedToTerms}
            className="btn btn-primary btn-block"
          >
            {isLoading ? "Creating account…" : "Create account"}
          </button>

          {/* Login Prompt */}
          <div className="flex flex-wrap items-center justify-center gap-x-1.5 text-sm">
            <span className="text-muted">
              Already have an account?
            </span>
            <Link href="/login" className="font-medium text-ink-2 hover:text-ink hover:underline focus-visible:underline underline-offset-4 rounded-sm">
              Log in
            </Link>
          </div>

        </form>
      </div>
    </div>
  );
}
