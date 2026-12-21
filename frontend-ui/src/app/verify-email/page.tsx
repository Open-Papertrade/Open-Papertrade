"use client";

import { useEffect, useState, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { CircleCheck, CircleX, Loader2 } from "lucide-react";
import { useAuth } from "@/context/AuthContext";

function VerifyEmailContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { verifyEmail } = useAuth();
  const [verifyStatus, setVerifyStatus] = useState<"loading" | "success" | "error">("loading");
  const [verifyError, setVerifyError] = useState("");

  // A missing token needs no request, so its error is derived here rather than set by the effect.
  const hasToken = Boolean(searchParams.get("token"));
  const status = hasToken ? verifyStatus : "error";
  const errorMessage = hasToken ? verifyError : "No verification token found. Please check your email link.";

  useEffect(() => {
    const token = searchParams.get("token");

    if (!token) return;

    verifyEmail(token)
      .then(() => {
        setVerifyStatus("success");
        // Redirect to dashboard after a short delay
        setTimeout(() => router.push("/"), 2000);
      })
      .catch((err) => {
        setVerifyStatus("error");
        setVerifyError(err instanceof Error ? err.message : "Verification failed");
      });
  }, [searchParams, verifyEmail, router]);

  return (
    <div className="flex min-h-full w-full items-center-safe justify-center bg-paper">
      <div className="flex flex-col items-center gap-6 max-w-[400px] text-center px-8 py-10">
        {/* Logo */}
        <Link href="/" aria-label="Open Papertrade, home" className="flex items-center gap-2 rounded-sm mb-4">
          <img src="/logo.png" alt="" width={28} height={28} className="shrink-0" />
          <span className="wordmark">
            OPEN <span className="wordmark-accent">PAPERTRADE</span>
          </span>
        </Link>

        {status === "loading" && (
          <>
            <Loader2 size={32} aria-hidden="true" className="text-accent animate-spin motion-reduce:animate-none" />
            <h1 className="page-title">
              Verifying your email…
            </h1>
            <p className="text-base text-muted">
              Please wait while we confirm your email address.
            </p>
          </>
        )}

        {status === "success" && (
          <>
            <CircleCheck size={28} aria-hidden="true" className="text-success" />
            <h1 className="page-title">
              Email verified!
            </h1>
            <p className="text-base text-muted">
              Your account is now active. Redirecting you to the dashboard…
            </p>
          </>
        )}

        {status === "error" && (
          <>
            <CircleX size={28} aria-hidden="true" className="text-error" />
            <h1 className="page-title">
              Verification failed
            </h1>
            <div role="alert" className="notice notice-error w-full justify-center">
              {errorMessage}
            </div>
            <div className="flex flex-wrap justify-center gap-3 mt-4">
              <Link
                href="/signup"
                className="btn btn-secondary"
              >
                Sign up again
              </Link>
              <Link
                href="/login"
                className="btn btn-primary"
              >
                Log in
              </Link>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export default function VerifyEmailPage() {
  return (
    <Suspense
      fallback={
        <div className="flex h-full w-full items-center justify-center bg-paper" role="status" aria-label="Loading">
          <Loader2 size={32} aria-hidden="true" className="text-accent animate-spin motion-reduce:animate-none" />
        </div>
      }
    >
      <VerifyEmailContent />
    </Suspense>
  );
}
