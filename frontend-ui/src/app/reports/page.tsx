"use client";

import { useState, useRef, useCallback, useEffect } from "react";
import { domToPng } from "modern-screenshot";
import { jsPDF } from "jspdf";
import {
  Check,
  AlertTriangle,
  FileImage,
  FileText,
  X,
  Linkedin,
  Twitter,
  Instagram,
  Link as LinkIcon,
  Loader2,
  BarChart3,
  Lock,
  CalendarDays,
  CalendarRange,
  Sparkles,
} from "lucide-react";
import Sidebar from "@/components/Sidebar";
import PageHeader from "@/components/PageHeader";
import {
  WrappedReport,
  WeeklyReport,
  MonthlyReport,
} from "@/components/reports";
import { userAPI, API_HOST } from "@/lib/api";
import { usePortfolio } from "@/context/PortfolioContext";

const tabConfig = [
  { id: "Weekly" as const, label: "Weekly", desc: "This week's performance", icon: CalendarDays },
  { id: "Monthly" as const, label: "Monthly", desc: "Last month's recap", icon: CalendarRange },
  { id: "Yearly Wrapped" as const, label: "Wrapped", desc: "Annual year in review", icon: Sparkles },
];
type Tab = (typeof tabConfig)[number]["id"];

export default function ReportsPage() {
  const { user } = usePortfolio();
  const [activeTab, setActiveTab] = useState<Tab>("Weekly");
  const [showShareModal, setShowShareModal] = useState(false);
  const [copied, setCopied] = useState(false);
  const reportRef = useRef<HTMLDivElement>(null);

  /* eslint-disable @typescript-eslint/no-explicit-any */
  const [reportData, setReportData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [empty, setEmpty] = useState(false);
  const [locked, setLocked] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    let cancelled = false;

    async function fetchReport() {
      setLoading(true);
      setError(null);
      setEmpty(false);
      setLocked(null);
      setReportData(null);

      try {
        let data: any;
        if (activeTab === "Weekly") {
          data = await userAPI.getWeeklyReport();
        } else if (activeTab === "Monthly") {
          data = await userAPI.getMonthlyReport();
        } else {
          data = await userAPI.getYearlyReport();
        }

        if (cancelled) return;

        if (data.locked) {
          setLocked(data.message);
          setReportData(null);
        } else if (data.empty) {
          setEmpty(true);
          setReportData(null);
        } else {
          setReportData(data);
        }
      } catch (err: any) {
        if (cancelled) return;
        setError(err.message || "Failed to load report");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    fetchReport();
    return () => { cancelled = true; };
  }, [activeTab, retryKey]);

  const fileName = activeTab.toLowerCase().replace(" ", "-") + "-report";

  const captureBlob = useCallback(async (): Promise<Blob | null> => {
    if (!reportRef.current) return null;
    const dataUrl = await domToPng(reportRef.current, {
      scale: 2,
      quality: 1,
    });
    const res = await fetch(dataUrl);
    return res.blob();
  }, []);

  const handleDownloadPNG = useCallback(async () => {
    const blob = await captureBlob();
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.download = `${fileName}.png`;
    link.href = url;
    link.click();
    URL.revokeObjectURL(url);
  }, [captureBlob, fileName]);

  const handleDownloadPDF = useCallback(async () => {
    const blob = await captureBlob();
    if (!blob) return;
    const dataUrl = URL.createObjectURL(blob);
    const img = new Image();
    img.src = dataUrl;
    await new Promise((r) => { img.onload = r; });
    const pdfW = img.width * 0.264583;
    const pdfH = img.height * 0.264583;
    const pdf = new jsPDF({
      orientation: pdfW > pdfH ? "landscape" : "portrait",
      unit: "mm",
      format: [pdfW, pdfH],
    });
    pdf.addImage(img.src, "PNG", 0, 0, pdfW, pdfH);
    pdf.save(`${fileName}.pdf`);
    URL.revokeObjectURL(dataUrl);
  }, [captureBlob, fileName]);

  const handleCopyImage = useCallback(async () => {
    const blob = await captureBlob();
    if (!blob) return;
    await navigator.clipboard.write([
      new ClipboardItem({ "image/png": blob }),
    ]);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }, [captureBlob]);

  const handleShareSocial = useCallback(
    async (platform: "linkedin" | "twitter" | "instagram") => {
      const blob = await captureBlob();
      if (!blob) return;

      // Try native share first (works on mobile)
      if (navigator.share && navigator.canShare) {
        const file = new File([blob], `${fileName}.png`, { type: "image/png" });
        if (navigator.canShare({ files: [file] })) {
          try {
            await navigator.share({ title: `${activeTab} Report`, files: [file] });
            return;
          } catch { /* user cancelled */ }
        }
      }

      // Copy to clipboard
      try {
        await navigator.clipboard.write([
          new ClipboardItem({ "image/png": blob }),
        ]);
      } catch { /* clipboard may not be available */ }

      const text = encodeURIComponent(
        `Check out my ${activeTab} trading report! #OpenPaperTrade`
      );

      switch (platform) {
        case "twitter":
          window.open(`https://twitter.com/intent/tweet?text=${text}`, "_blank");
          break;
        case "linkedin":
          window.open(`https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(window.location.href)}`, "_blank");
          break;
        case "instagram": {
          const url = URL.createObjectURL(blob);
          const link = document.createElement("a");
          link.download = `${fileName}.png`;
          link.href = url;
          link.click();
          URL.revokeObjectURL(url);
          break;
        }
      }
    },
    [captureBlob, fileName, activeTab]
  );

  const handleShare = useCallback(() => {
    setShowShareModal(true);
  }, []);

  const tabLabel = activeTab === "Yearly Wrapped" ? "Yearly" : activeTab;

  const resolvedAvatar = user.avatarUrl
    ? user.avatarUrl.startsWith('http') ? user.avatarUrl : `${API_HOST}${user.avatarUrl}`
    : null;

  return (
    <div className="app-shell">
      <Sidebar />
      <main className="app-main">
          <PageHeader
            title="Reports"
            subtitle="Shareable trading report cards"
          />

          {/* Tabs */}
          <div className="flex flex-col gap-3">
            <div className="tabs" role="tablist" aria-label="Report period">
              {tabConfig.map(({ id, label, icon: Icon }) => {
                const isActive = activeTab === id;
                return (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    key={id}
                    onClick={() => { setReportData(null); setActiveTab(id); }}
                    className={`tab ${isActive ? "is-active" : ""}`}
                  >
                    <Icon size={15} aria-hidden="true" />
                    {label}
                  </button>
                );
              })}
            </div>
            <p className="text-sm text-muted">
              {tabConfig.find((t) => t.id === activeTab)?.desc}
            </p>
          </div>

          {/* Loading state */}
          {loading && (
            <div className="empty py-24" role="status">
              <Loader2 size={28} aria-hidden="true" className="text-accent animate-spin mb-1" />
              <p className="empty-title">
                Generating your {tabLabel} report…
              </p>
              <p className="text-sm text-muted">
                Crunching your trading data
              </p>
            </div>
          )}

          {/* Error state */}
          {!loading && error && (
            <div role="alert" className="notice notice-error flex-wrap items-center">
              <AlertTriangle size={16} aria-hidden="true" className="text-error shrink-0" />
              <div className="flex-1 min-w-48">
                <p className="font-semibold">
                  Failed to load report
                </p>
                <p className="text-sm text-muted">{error}</p>
              </div>
              <button
                type="button"
                onClick={() => setRetryKey((k) => k + 1)}
                className="btn btn-secondary btn-sm"
              >
                Try again
              </button>
            </div>
          )}

          {/* Locked state */}
          {!loading && !error && locked && (
            <div className="empty py-24">
              <Lock size={28} aria-hidden="true" className="text-muted mb-1" />
              <p className="empty-title">
                Report not yet available
              </p>
              <p className="text-sm text-muted max-w-sm">
                {locked}
              </p>
            </div>
          )}

          {/* Empty state */}
          {!loading && !error && !locked && empty && (
            <div className="empty py-24">
              <BarChart3 size={28} aria-hidden="true" className="text-muted mb-1" />
              <p className="empty-title">
                No trades found for this period
              </p>
              <p className="text-sm text-muted">
                Start trading to generate your {tabLabel} report
              </p>
            </div>
          )}

          {/* Report preview: the card scrolls sideways inside its row on narrow screens.
              The hairline frame sits outside reportRef, so the exported image is unchanged. */}
          {!loading && !error && !empty && !locked && reportData && (
            <div className="overflow-x-auto">
              <div className="mx-auto w-fit rounded-[9px] border border-rule">
                <div
                  ref={reportRef}
                  className="rounded-2xl overflow-hidden"
                  style={{ maxWidth: 1080 }}
                >
                  {activeTab === "Weekly" && (
                    <WeeklyReport {...reportData} username={user.username} initials={user.initials} avatarUrl={resolvedAvatar} onShare={handleShare} />
                  )}
                  {activeTab === "Monthly" && (
                    <MonthlyReport {...reportData} username={user.username} initials={user.initials} avatarUrl={resolvedAvatar} onShare={handleShare} />
                  )}
                  {activeTab === "Yearly Wrapped" && (
                    <WrappedReport {...reportData} username={user.username} initials={user.initials} avatarUrl={resolvedAvatar} onShare={handleShare} />
                  )}
                </div>
              </div>
            </div>
          )}
      </main>

      {/* Share Modal */}
      {showShareModal && (
        <div
          className="scrim fixed inset-0 z-50 flex items-center justify-center p-4"
          onClick={() => setShowShareModal(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="share-report-title"
            className="dialog w-full max-w-md max-h-full overflow-y-auto p-6"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal header */}
            <div className="flex items-start justify-between gap-4 mb-6">
              <div className="min-w-0">
                <h2 id="share-report-title" className="text-lg font-semibold text-ink">
                  Share Report
                </h2>
                <p className="text-xs text-muted">
                  {activeTab} Report
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowShareModal(false)}
                aria-label="Close"
                title="Close"
                className="btn btn-ghost btn-icon -mr-2 -mt-1"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            {/* Download options */}
            <h3 className="label mb-2">
              Download
            </h3>
            <div className="flex gap-3 mb-6">
              <button
                type="button"
                onClick={handleDownloadPNG}
                className="btn btn-primary flex-1 flex-col gap-1.5 py-4 whitespace-normal text-center leading-tight"
              >
                <FileImage size={20} aria-hidden="true" />
                <span className="text-sm font-semibold">PNG</span>
                <span className="text-xs font-normal">High quality image</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadPDF}
                className="btn btn-secondary flex-1 flex-col gap-1.5 py-4 whitespace-normal text-center leading-tight"
              >
                <FileText size={20} aria-hidden="true" className="text-ink-2" />
                <span className="text-sm font-semibold">PDF</span>
                <span className="text-xs font-normal text-muted">Print-ready document</span>
              </button>
            </div>

            {/* Social share */}
            <h3 className="label mb-2">
              Share on social
            </h3>
            <div className="flex flex-wrap gap-3 mb-6">
              <button
                type="button"
                onClick={() => handleShareSocial("twitter")}
                className="btn btn-secondary flex-1"
              >
                <Twitter size={16} aria-hidden="true" className="text-ink-2" />
                X
              </button>
              <button
                type="button"
                onClick={() => handleShareSocial("linkedin")}
                className="btn btn-secondary flex-1"
              >
                <Linkedin size={16} aria-hidden="true" className="text-ink-2" />
                LinkedIn
              </button>
              <button
                type="button"
                onClick={() => handleShareSocial("instagram")}
                className="btn btn-secondary flex-1"
              >
                <Instagram size={16} aria-hidden="true" className="text-ink-2" />
                Instagram
              </button>
            </div>

            {/* Copy image */}
            <button
              type="button"
              onClick={handleCopyImage}
              className="btn btn-secondary btn-block whitespace-nowrap"
            >
              {copied ? (
                <>
                  <Check size={16} aria-hidden="true" className="text-success" />
                  <span className="text-success">
                    Copied to clipboard!
                  </span>
                </>
              ) : (
                <>
                  <LinkIcon size={16} aria-hidden="true" className="text-muted" />
                  <span className="text-ink-2">
                    Copy image to clipboard
                  </span>
                </>
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
