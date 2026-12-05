"use client";

import { useEffect, useState } from "react";
import { Wrench, Github, Twitter, Mail, MessageCircle } from "lucide-react";

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL || "/api";

interface Links {
  email?: string;
  github?: string;
  twitter?: string;
  discord?: string;
}

export default function MaintenancePage() {
  const [message, setMessage] = useState(
    "We are currently undergoing scheduled maintenance. Please check back soon."
  );
  const [links, setLinks] = useState<Links>({});

  useEffect(() => {
    fetch(`${API_BASE_URL}/maintenance-status/`, { cache: "no-store" })
      .then((res) => res.json())
      .then((data) => {
        if (data.message) setMessage(data.message);
        if (data.links) setLinks(data.links);
        if (!data.enabled) {
          window.location.href = "/";
        }
      })
      .catch(() => {});
  }, []);

  const hasLinks =
    links.email || links.github || links.twitter || links.discord;

  return (
    <div className="flex min-h-screen items-center justify-center bg-paper px-6">
      <div className="flex flex-col items-center gap-8 text-center max-w-md">
        {/* Logo */}
        <div className="flex items-center gap-2">
          <img src="/logo.png" alt="" width={28} height={28} className="shrink-0" />
          <span className="wordmark">
            OPEN <span className="wordmark-accent">PAPERTRADE</span>
          </span>
        </div>

        {/* Icon */}
        <Wrench size={28} aria-hidden="true" className="text-muted" />

        {/* Heading */}
        <div className="flex flex-col gap-3">
          <h1 className="page-title text-3xl">
            Under Maintenance
          </h1>
          <p className="text-base text-muted leading-relaxed">
            {message}
          </p>
        </div>

        {/* Contact / Social Links */}
        {hasLinks && (
          <div className="flex flex-col items-center gap-4">
            <p className="text-sm text-muted">Stay in touch</p>
            <div className="flex flex-wrap items-center justify-center gap-3">
              {links.github && (
                <a
                  href={links.github}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-secondary btn-icon w-10 min-h-10 text-ink-2 hover:text-ink focus-visible:text-ink"
                  title="GitHub"
                  aria-label="GitHub"
                >
                  <Github size={18} aria-hidden="true" />
                </a>
              )}
              {links.twitter && (
                <a
                  href={links.twitter}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-secondary btn-icon w-10 min-h-10 text-ink-2 hover:text-ink focus-visible:text-ink"
                  title="Twitter / X"
                  aria-label="Twitter / X"
                >
                  <Twitter size={18} aria-hidden="true" />
                </a>
              )}
              {links.discord && (
                <a
                  href={links.discord}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-secondary btn-icon w-10 min-h-10 text-ink-2 hover:text-ink focus-visible:text-ink"
                  title="Discord"
                  aria-label="Discord"
                >
                  <MessageCircle size={18} aria-hidden="true" />
                </a>
              )}
              {links.email && (
                <a
                  href={`mailto:${links.email}`}
                  className="btn btn-secondary btn-icon w-10 min-h-10 text-ink-2 hover:text-ink focus-visible:text-ink"
                  title={links.email}
                  aria-label={`Email ${links.email}`}
                >
                  <Mail size={18} aria-hidden="true" />
                </a>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
