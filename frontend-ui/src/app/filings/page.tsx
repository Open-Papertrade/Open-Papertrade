"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { Loader2, Send, ExternalLink, AlertTriangle, Sparkles, Plus, CheckCircle2, XCircle, Trash2, CornerDownRight } from "lucide-react";
import Sidebar from "@/components/Sidebar";
import PageHeader from "@/components/PageHeader";
import { API_HOST } from "@/lib/api";

interface Citation {
  index: number;
  chunk_id: number;
  company_ticker: string;
  filing_form: string;
  filing_date: string;
  section_name: string;
  snippet: string;
  source_url: string;
  score: number;
}

interface AskResponse {
  question: string;
  answer: string;
  declined: boolean;
  confidence: string;
  citations: Citation[];
  usage?: { provider: string; model: string; input_tokens: number; output_tokens: number };
  // Agent mode only: the agent's messages in order. The steps worth showing are its tool calls.
  trace?: {
    type: string;
    content: string;
    tool_calls?: { name: string | null; args: Record<string, unknown> | null }[];
    tool_name?: string | null;
  }[];
}

/** The tool calls the agent made, in order, each as a short readable line. */
function agentSteps(trace: AskResponse["trace"]): { name: string; detail: string }[] {
  if (!Array.isArray(trace)) return [];
  return trace.flatMap((message) =>
    (message.tool_calls ?? []).map((call) => ({
      name: (call.name || "tool").replace(/_/g, " "),
      detail: Object.entries(call.args ?? {})
        .filter(([, value]) => value !== null && value !== undefined && value !== "")
        .map(([key, value]) => `${key}: ${typeof value === "string" ? value : JSON.stringify(value)}`)
        .join(", "),
    })),
  );
}

interface FilingRow {
  id: number;
  company_ticker: string;
  company_name: string;
  form_type: string;
  accession_number: string;
  filed_date: string;
  fiscal_year: number | null;
  source_url: string;
  ingested_at: string;
  chunk_count: number;
  section_count: number;
}

interface IngestJob {
  id: number;
  url: string;
  status: "pending" | "running" | "success" | "failed";
  progress: string;
  error: string;
  section_count: number;
  chunk_count: number;
  created_at: string;
  finished_at: string | null;
  filing: {
    id: number;
    company_ticker: string;
    company_name: string;
    form_type: string;
    filed_date: string;
    source_url: string;
  } | null;
}

const SAMPLE_QUESTIONS = [
  "What are the largest risk factors disclosed in this filing?",
  "Summarize the Management's Discussion & Analysis (MD&A) section.",
  "How does the company describe its competitive landscape?",
  "What forward-looking statements or guidance does the company provide?",
];

export default function FilingsPage() {
  const [question, setQuestion] = useState("");
  const [filings, setFilings] = useState<FilingRow[]>([]);
  const [result, setResult] = useState<AskResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [useHybrid, setUseHybrid] = useState(true);
  const [useRerank, setUseRerank] = useState(true);
  const [useAgent, setUseAgent] = useState(false);

  const [ingestUrl, setIngestUrl] = useState("");
  const [ingestSubmitting, setIngestSubmitting] = useState(false);
  const [ingestError, setIngestError] = useState<string | null>(null);
  const [jobs, setJobs] = useState<IngestJob[]>([]);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const activeJobsRef = useRef(false);

  const loadFilings = useCallback(async () => {
    try {
      const res = await fetch(`${API_HOST}/api/filings/filings/`, { credentials: "include" });
      if (!res.ok) return;
      setFilings(await res.json());
    } catch { /* ignore */ }
  }, []);

  const loadJobs = useCallback(async () => {
    try {
      const res = await fetch(`${API_HOST}/api/filings/ingest/jobs/?limit=8`, { credentials: "include" });
      if (!res.ok) return;
      const data: IngestJob[] = await res.json();
      setJobs(data);
      const hasActive = data.some(j => j.status === "pending" || j.status === "running");
      if (!hasActive && activeJobsRef.current) {
        activeJobsRef.current = false;
        loadFilings();
      } else if (hasActive) {
        activeJobsRef.current = true;
      }
    } catch { /* ignore */ }
  }, [loadFilings]);

  useEffect(() => { loadFilings(); loadJobs(); }, [loadFilings, loadJobs]);

  const deleteFiling = async (row: FilingRow) => {
    const label = `${row.company_ticker} ${row.form_type} (${row.filed_date})`;
    if (!confirm(`Delete ${label}?\n\nThis removes the filing and all its ${row.chunk_count} chunks. Cannot be undone.`)) return;
    setDeletingId(row.id);
    try {
      const res = await fetch(`${API_HOST}/api/filings/filings/${row.id}/`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Failed to delete filing");
      }
      await loadFilings();
    } catch (e) {
      alert(e instanceof Error ? e.message : "Failed to delete filing");
    }
    setDeletingId(null);
  };

  useEffect(() => {
    const anyActive = jobs.some(j => j.status === "pending" || j.status === "running");
    if (!anyActive) return;
    const interval = setInterval(() => { loadJobs(); }, 2000);
    return () => clearInterval(interval);
  }, [jobs, loadJobs]);

  const submitIngest = async () => {
    const url = ingestUrl.trim();
    if (!url || ingestSubmitting) return;
    setIngestSubmitting(true);
    setIngestError(null);
    try {
      const res = await fetch(`${API_HOST}/api/filings/ingest/`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ url }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to enqueue ingestion");
      setIngestUrl("");
      loadJobs();
      loadFilings();
    } catch (e) {
      setIngestError(e instanceof Error ? e.message : "Failed to enqueue ingestion");
    }
    setIngestSubmitting(false);
  };

  const submit = async () => {
    if (!question.trim() || loading) return;
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const res = await fetch(`${API_HOST}/api/filings/ask/`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          question: question.trim(),
          hybrid: useHybrid,
          rerank: useRerank,
          agent: useAgent,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Request failed");
      setResult(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Request failed");
    }
    setLoading(false);
  };

  const renderAnswerWithCitations = (text: string, citations: Citation[]) => {
    const parts = text.split(/(\[S\d+\])/g);
    return parts.map((part, i) => {
      const m = part.match(/^\[S(\d+)\]$/);
      if (!m) return <span key={i}>{part}</span>;
      const n = parseInt(m[1], 10);
      const found = citations.find(c => c.index === n);
      return (
        <sup key={i} className="mx-0.5">
          <a
            href={found?.source_url || "#"}
            target="_blank"
            rel="noreferrer"
            className="font-semibold tabular-nums text-ink-2 hover:text-ink hover:underline underline-offset-2 rounded-sm"
            title={found ? `${found.company_ticker} ${found.filing_form}, ${found.section_name}` : `Source ${n}`}
          >
            [{n}]
          </a>
        </sup>
      );
    });
  };

  return (
    <div className="app-shell">
      <Sidebar />
      <main className="app-main">
        <PageHeader
          title="Filings Research"
          subtitle="Ask questions about SEC filings: every answer cites its sources"
        />

        <div className="flex flex-col gap-6">
          {/* Ask */}
          <section className="panel p-5" aria-label="Ask a question">
            <label htmlFor="filings-question" className="field-label">
              Your question
            </label>
            <textarea
              id="filings-question"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit(); }}
              placeholder="e.g., How has Tesla described production capacity constraints?"
              rows={3}
              className="field resize-none"
            />

            <div className="flex flex-wrap items-center justify-between gap-3 mt-3">
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-ink-2">
                <label className="flex items-center gap-1.5 min-h-8 cursor-pointer">
                  <input type="checkbox" checked={useHybrid} onChange={(e) => setUseHybrid(e.target.checked)} className="accent-accent" />
                  Hybrid (dense + BM25)
                </label>
                <label className="flex items-center gap-1.5 min-h-8 cursor-pointer">
                  <input type="checkbox" checked={useRerank} onChange={(e) => setUseRerank(e.target.checked)} className="accent-accent" />
                  Cross-encoder rerank
                </label>
                <label className="flex items-center gap-1.5 min-h-8 cursor-pointer">
                  <input type="checkbox" checked={useAgent} onChange={(e) => setUseAgent(e.target.checked)} className="accent-accent" />
                  <Sparkles size={12} aria-hidden="true" className="text-muted" /> Agentic mode
                </label>
              </div>

              <button
                type="button"
                onClick={submit}
                disabled={loading || !question.trim()}
                className="btn btn-primary"
              >
                {loading ? <Loader2 size={15} aria-hidden="true" className="animate-spin" /> : <Send size={15} aria-hidden="true" />}
                Ask
              </button>
            </div>

            {/* Example questions: a list of rows that fill the box above; long questions wrap like text */}
            <ul className="mt-4 flex flex-col border-t border-rule" aria-label="Example questions">
              {SAMPLE_QUESTIONS.map(q => (
                <li key={q} className="border-b border-rule last:border-b-0">
                  <button
                    type="button"
                    onClick={() => setQuestion(q)}
                    className="flex w-[calc(100%+1rem)] items-start gap-2.5 py-2.5 px-2 -mx-2 text-left text-sm text-ink-2 rounded-sm hover:bg-paper-3 hover:text-ink transition-colors"
                  >
                    <CornerDownRight size={14} aria-hidden="true" className="mt-0.5 shrink-0 text-muted" />
                    <span className="block min-w-0">{q}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>

          {/* Add a filing */}
          <section className="panel" aria-labelledby="filings-ingest-title">
            <div className="panel-head">
              <h2 id="filings-ingest-title" className="panel-title">
                Add a filing by URL
              </h2>
            </div>

            <div className="panel-body flex flex-col gap-3">
              <div className="flex gap-2">
                <input
                  type="url"
                  value={ingestUrl}
                  onChange={(e) => setIngestUrl(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") submitIngest(); }}
                  placeholder="https://www.sec.gov/Archives/edgar/data/320193/000032019324000123/aapl-20240928.htm"
                  aria-labelledby="filings-ingest-title"
                  aria-describedby="filings-ingest-help"
                  aria-invalid={ingestError ? true : undefined}
                  className="field flex-1 min-w-0"
                />
                <button
                  type="button"
                  onClick={submitIngest}
                  disabled={ingestSubmitting || !ingestUrl.trim()}
                  className="btn btn-secondary"
                >
                  {ingestSubmitting ? <Loader2 size={14} aria-hidden="true" className="animate-spin" /> : <Plus size={14} aria-hidden="true" />}
                  Ingest
                </button>
              </div>

              <p id="filings-ingest-help" className="text-xs text-muted">
                Paste any SEC EDGAR filing URL (10-K, 10-Q, 8-K). Ingestion runs in the background and takes 30–120 seconds.
              </p>

              {ingestError && (
                <p role="alert" className="field-error mt-0 flex items-center gap-1.5">
                  <AlertTriangle size={13} aria-hidden="true" className="shrink-0" /> {ingestError}
                </p>
              )}

              {jobs.length > 0 && (
                <ul className="pt-3 border-t border-rule flex flex-col gap-2">
                  {jobs.map(j => (
                    <li key={j.id} className="flex items-center justify-between gap-3 min-h-6 text-xs">
                      <div className="flex items-center gap-2 flex-1 min-w-0">
                        {j.status === "success" && <CheckCircle2 size={13} role="img" aria-label="Ingested" className="text-success shrink-0" />}
                        {j.status === "failed" && <XCircle size={13} role="img" aria-label="Failed" className="text-error shrink-0" />}
                        {(j.status === "pending" || j.status === "running") && <Loader2 size={13} role="img" aria-label="In progress" className="animate-spin text-accent shrink-0" />}
                        {j.filing ? (
                          <span className="flex items-baseline gap-2 min-w-0">
                            <span className="ticker">{j.filing.company_ticker}</span>
                            <span className="text-ink-2">{j.filing.form_type}</span>
                            <span className="text-muted tabular-nums truncate">{j.filing.filed_date}</span>
                          </span>
                        ) : (
                          <span className="text-ink-2 truncate">{j.url.split("/").slice(-2).join("/")}</span>
                        )}
                      </div>
                      <span className="text-muted tabular-nums shrink-0 max-w-[55%] truncate text-right">
                        {j.status === "success"
                          ? `${j.chunk_count} chunks`
                          : j.status === "failed"
                          ? (j.error.slice(0, 60) || "failed")
                          : (j.progress || j.status)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          {/* Ingested filings */}
          {filings.length > 0 && (
            <section className="panel overflow-hidden" aria-labelledby="filings-list-title">
              <div className="panel-head">
                <h2 id="filings-list-title" className="panel-title">
                  Ingested filings <span className="font-normal text-muted tabular-nums">({filings.length})</span>
                </h2>
              </div>
              <ul>
                {filings.map(f => (
                  <li key={f.id} className="list-row justify-between">
                    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 min-w-0 flex-1">
                      <span className="ticker text-sm sm:w-16 shrink-0">{f.company_ticker}</span>
                      <span className="text-xs text-ink-2 sm:w-14 shrink-0">{f.form_type}</span>
                      <span className="text-xs text-muted tabular-nums sm:w-24 shrink-0">{f.filed_date}</span>
                      <span className="flex gap-3 min-w-0 basis-full sm:basis-auto text-xs text-muted tabular-nums">
                        <span>{f.chunk_count} chunks</span>
                        <span>{f.section_count} sections</span>
                      </span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <a
                        href={f.source_url}
                        target="_blank"
                        rel="noreferrer"
                        className="btn btn-ghost btn-icon"
                        title="Open source filing on sec.gov"
                        aria-label={`Open ${f.company_ticker} ${f.form_type} on sec.gov`}
                      >
                        <ExternalLink size={14} aria-hidden="true" />
                      </a>
                      <button
                        type="button"
                        onClick={() => deleteFiling(f)}
                        disabled={deletingId === f.id}
                        className="btn btn-ghost btn-icon hover:text-down"
                        title="Delete this filing"
                        aria-label={`Delete ${f.company_ticker} ${f.form_type} (${f.filed_date})`}
                      >
                        {deletingId === f.id ? <Loader2 size={14} aria-hidden="true" className="animate-spin" /> : <Trash2 size={14} aria-hidden="true" />}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {error && (
            <div role="alert" className="notice notice-error">
              <AlertTriangle size={16} aria-hidden="true" className="text-error shrink-0 mt-0.5" />
              <div>{error}</div>
            </div>
          )}

          {/* Answer */}
          {result && (
            <section className="panel" aria-labelledby="filings-answer-title">
              <div className="panel-head flex-wrap">
                <h2 id="filings-answer-title" className="panel-title">
                  Answer
                </h2>
                <div className="flex items-center gap-2 text-xs text-muted">
                  <span>Confidence: <span className="text-ink">{result.confidence}</span></span>
                  {result.declined && <span className="tag tag-warn">Declined</span>}
                </div>
              </div>

              <div className="panel-body flex flex-col gap-5">
                <div className="max-w-[70ch] text-sm leading-relaxed text-ink whitespace-pre-wrap">
                  {renderAnswerWithCitations(result.answer, result.citations)}
                </div>

                {agentSteps(result.trace).length > 0 && (
                  <details className="text-xs text-muted">
                    <summary className="cursor-pointer w-fit font-medium text-ink-2 hover:text-ink rounded-sm">
                      How the agent worked ({agentSteps(result.trace).length}{" "}
                      {agentSteps(result.trace).length === 1 ? "step" : "steps"})
                    </summary>
                    <ol className="mt-2 max-w-[70ch] space-y-1 list-decimal list-inside">
                      {agentSteps(result.trace).map((step, i) => (
                        <li key={i}>
                          <span className="text-ink">{step.name}</span>
                          {step.detail && <span className="ml-1 text-muted">{step.detail}</span>}
                        </li>
                      ))}
                    </ol>
                  </details>
                )}

                {result.citations.length > 0 && (
                  <div className="pt-4 border-t border-rule">
                    <h3 className="label mb-2">
                      Citations
                    </h3>
                    <ol className="flex flex-col gap-2">
                      {result.citations.map(c => (
                        <li key={c.index} className="well p-3 text-xs">
                          <div className="flex items-start justify-between gap-3 mb-1.5">
                            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 min-w-0">
                              <span className="font-semibold tabular-nums text-muted">[{c.index}]</span>
                              <span className="ticker">{c.company_ticker}</span>
                              <span className="text-ink-2">{c.filing_form}</span>
                              <span className="text-muted tabular-nums">{c.filing_date}</span>
                              <span className="text-muted">{c.section_name}</span>
                            </div>
                            <a href={c.source_url} target="_blank" rel="noreferrer"
                               className="shrink-0 inline-flex items-center gap-1 font-medium text-ink-2 hover:text-ink hover:underline underline-offset-2 rounded-sm">
                              Source <ExternalLink size={11} aria-hidden="true" />
                            </a>
                          </div>
                          <p className="max-w-[70ch] text-ink-2 leading-relaxed">{c.snippet}</p>
                        </li>
                      ))}
                    </ol>
                  </div>
                )}
              </div>
            </section>
          )}
        </div>
      </main>
    </div>
  );
}
