"use client";

import { useState, useRef, useEffect } from "react";
import { Send, Loader2, Bot, User, AlertCircle } from "lucide-react";
import { API_HOST } from "@/lib/api";

interface Message {
  role: "user" | "assistant";
  content: string;
}

interface Props {
  available: boolean;
  model: string | null;
}

const QUICK_PROMPTS = [
  "What are my biggest weaknesses?",
  "Am I overtrading?",
  "How can I improve my win rate?",
  "Give me a full coaching session",
  "What should I focus on this week?",
];

// Inline code in sans: no monospace outside the wordmark.
const codeChip = "font-sans font-medium text-ink-2 bg-paper-3 px-1 rounded-xs break-all";

export default function CoachChat({ available, model }: Props) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const sendMessage = async (text?: string) => {
    const msg = (text || input).trim();
    if (!msg || loading) return;

    setInput("");
    setError(null);
    const userMsg: Message = { role: "user", content: msg };
    setMessages((prev) => [...prev, userMsg]);
    setLoading(true);

    try {
      const res = await fetch(`${API_HOST}/api/users/coaching/chat/`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          message: msg,
          conversation: [...messages, userMsg],
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        setError(data.error || "Failed to get response");
      } else {
        setMessages((prev) => [
          ...prev,
          { role: "assistant", content: data.response },
        ]);
      }
    } catch {
      setError("Network error. Check your connection.");
    }
    setLoading(false);
  };

  if (!available) {
    return (
      <div className="panel empty py-12">
        <Bot size={28} aria-hidden="true" className="text-muted mb-1" />
        <p className="empty-title">
          AI Coach requires an OpenRouter API key.
        </p>
        <p className="text-xs text-muted max-w-md">
          Set <code className={codeChip}>OPENROUTER_API_KEY</code> in
          your backend environment to enable conversational coaching.
        </p>
        <p className="text-xs text-muted max-w-md">
          Free models like <code className={codeChip}>meta-llama/llama-4-maverick:free</code> are
          supported via OpenRouter.
        </p>
      </div>
    );
  }

  return (
    <section className="panel flex flex-col h-[500px]" aria-labelledby="coach-chat-title">
      {/* Header */}
      <div className="panel-head">
        <h2 id="coach-chat-title" className="panel-title">
          AI Trade Coach
        </h2>
        {model && (
          <span className="text-xs text-muted truncate">
            {model.split("/").pop()}
          </span>
        )}
      </div>

      {/* Messages */}
      <div role="log" className="flex-1 overflow-auto px-5 py-4 space-y-4">
        {messages.length === 0 && (
          <div className="flex flex-col items-center gap-4 py-2">
            <p className="text-sm text-muted text-center">
              Ask me anything about your trading performance, habits, or how to improve.
            </p>
            <div className="flex flex-wrap gap-2 justify-center">
              {QUICK_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => sendMessage(prompt)}
                  className="btn btn-secondary btn-sm"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((msg, i) => (
          <div
            key={i}
            className={`flex gap-3 ${
              msg.role === "user" ? "justify-end" : "justify-start"
            }`}
          >
            {msg.role === "assistant" && (
              <span className="avatar w-7 h-7" aria-hidden="true">
                <Bot size={14} />
              </span>
            )}
            <div
              className={`relative max-w-[80%] px-4 py-2.5 rounded-xl text-sm leading-relaxed ${
                msg.role === "user"
                  ? "bg-paper-3 text-ink"
                  : "panel text-ink-2"
              }`}
            >
              <span className="visually-hidden">{msg.role === "user" ? "You: " : "Coach: "}</span>
              <div className="whitespace-pre-wrap">{msg.content}</div>
            </div>
            {msg.role === "user" && (
              <span className="avatar w-7 h-7" aria-hidden="true">
                <User size={14} />
              </span>
            )}
          </div>
        ))}

        {loading && (
          <div className="flex gap-3" role="status">
            <span className="avatar w-7 h-7" aria-hidden="true">
              <Bot size={14} />
            </span>
            <div className="panel relative rounded-xl px-4 py-2.5">
              <Loader2 size={14} aria-hidden="true" className="animate-spin text-muted" />
              <span className="visually-hidden">The coach is replying…</span>
            </div>
          </div>
        )}

        {error && (
          <div role="alert" className="notice notice-error w-fit max-w-full mx-auto text-xs">
            <AlertCircle size={14} aria-hidden="true" className="text-error shrink-0 mt-px" />
            <span>{error}</span>
          </div>
        )}

        <div ref={bottomRef} />
      </div>

      {/* Input */}
      <div className="px-4 py-3 border-t border-rule">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendMessage();
          }}
          className="flex items-center gap-2"
        >
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask your coach…"
            aria-label="Ask your coach"
            disabled={loading}
            className="field flex-1 min-w-0"
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            aria-label="Send message"
            title="Send"
            className="btn btn-primary aspect-square px-0 shrink-0"
          >
            <Send size={16} aria-hidden="true" />
          </button>
        </form>
      </div>
    </section>
  );
}
