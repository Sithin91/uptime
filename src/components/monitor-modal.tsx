"use client";

import { useState, type FormEvent } from "react";
import {
  deriveMonitorName,
  isValidHttpUrl,
  normalizeUrl,
} from "@/lib/monitor-utils";
import type { ExpectedStatus, HttpMethod, Monitor } from "@/lib/types";

export interface MonitorFormValues {
  name: string;
  url: string;
  method: HttpMethod;
  expectedStatus: ExpectedStatus;
  intervalSec: number;
  timeoutMs: number;
  degradedThresholdMs: number;
}

interface MonitorModalProps {
  initialMonitor?: Monitor | null;
  onClose: () => void;
  onSave: (values: MonitorFormValues) => void;
}

const PRESETS: Array<{ label: string; name: string; url: string; method: HttpMethod }> = [
  { label: "Local Health", name: "Local Health", url: "/api/health", method: "GET" },
  { label: "GitHub API", name: "GitHub API", url: "https://api.github.com/zen", method: "GET" },
  { label: "Vercel", name: "Vercel Edge", url: "https://vercel.com", method: "HEAD" },
  { label: "404 Test", name: "Simulated 404", url: "https://httpbin.org/status/404", method: "GET" },
];

export function MonitorModal({
  initialMonitor,
  onClose,
  onSave,
}: MonitorModalProps) {
  const isEditing = Boolean(initialMonitor);

  const [name, setName] = useState(initialMonitor?.name ?? "");
  const [url, setUrl] = useState(initialMonitor?.url ?? "");
  const [method, setMethod] = useState<HttpMethod>(
    initialMonitor?.method ?? "GET"
  );
  const [expectedMode, setExpectedMode] = useState<"2xx" | "custom">(
    initialMonitor?.expectedStatus && initialMonitor.expectedStatus !== "2xx"
      ? "custom"
      : "2xx"
  );
  const [customStatus, setCustomStatus] = useState(
    initialMonitor?.expectedStatus && initialMonitor.expectedStatus !== "2xx"
      ? String(initialMonitor.expectedStatus)
      : "200"
  );
  const [intervalSec, setIntervalSec] = useState(
    initialMonitor?.intervalSec ?? 30
  );
  const [timeoutMs, setTimeoutMs] = useState(initialMonitor?.timeoutMs ?? 8000);
  const [degradedThresholdMs, setDegradedThresholdMs] = useState(
    initialMonitor?.degradedThresholdMs ?? 1500
  );
  const [error, setError] = useState<string | null>(null);

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const normalized = normalizeUrl(url);
    if (!normalized) {
      setError("Please enter a target URL or relative /api path.");
      return;
    }

    const isRelative = normalized.startsWith("/");
    if (!isRelative && !isValidHttpUrl(normalized)) {
      setError("Enter a valid http://, https://, or relative /path URL.");
      return;
    }

    let expectedStatus: ExpectedStatus = "2xx";
    if (expectedMode === "custom") {
      const parsedCode = Number(customStatus);
      if (!Number.isInteger(parsedCode) || parsedCode < 100 || parsedCode > 599) {
        setError("Expected status code must be an integer between 100 and 599.");
        return;
      }
      expectedStatus = parsedCode;
    }

    setError(null);
    onSave({
      name: name.trim() || deriveMonitorName(normalized),
      url: normalized,
      method,
      expectedStatus,
      intervalSec,
      timeoutMs,
      degradedThresholdMs,
    });
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#111815]/35 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="monitor-modal-title"
    >
      <div className="w-full max-w-lg rounded-2xl border border-[#e5eae7] bg-white p-6 shadow-xl">
        <div className="mb-5 flex items-center justify-between">
          <div>
            <h2
              id="monitor-modal-title"
              className="text-base font-semibold text-[#111815]"
            >
              {isEditing ? "Edit service monitor" : "Add service monitor"}
            </h2>
            <p className="text-xs text-[#6b7570]">
              Server-side HTTP checks via Next.js Route Handlers · stored locally.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#6b7570] transition hover:bg-[#f2f5f3] hover:text-[#111815]"
            aria-label="Close modal"
          >
            <svg className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor">
              <path
                fillRule="evenodd"
                d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z"
                clipRule="evenodd"
              />
            </svg>
          </button>
        </div>

        {!isEditing && (
          <div className="mb-4 flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-medium text-[#6b7570]">
              Quick fill:
            </span>
            {PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => {
                  setName(preset.name);
                  setUrl(preset.url);
                  setMethod(preset.method);
                  setError(null);
                }}
                className="rounded-md border border-[#e5eae7] bg-[#f7f9f8] px-2 py-1 text-[11px] font-medium text-[#3f4a45] transition hover:border-[#cfd7d3] hover:bg-[#eef2f0]"
              >
                {preset.label}
              </button>
            ))}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="monitor-url"
              className="mb-1.5 block text-xs font-medium text-[#3f4a45]"
            >
              Target URL
            </label>
            <input
              id="monitor-url"
              type="text"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://api.example.com/health or /api/health"
              className="w-full rounded-lg border border-[#dce2df] bg-white px-3 py-2 font-mono text-sm text-[#111815] placeholder:text-[#9aa59f] focus:border-[#10915c] focus:outline-none"
              autoFocus
            />
          </div>

          <div>
            <label
              htmlFor="monitor-name"
              className="mb-1.5 block text-xs font-medium text-[#3f4a45]"
            >
              Service Name{" "}
              <span className="font-normal text-[#8a948f]">(optional)</span>
            </label>
            <input
              id="monitor-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. API Gateway"
              className="w-full rounded-lg border border-[#dce2df] bg-white px-3 py-2 text-sm text-[#111815] placeholder:text-[#9aa59f] focus:border-[#10915c] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="monitor-method"
                className="mb-1.5 block text-xs font-medium text-[#3f4a45]"
              >
                HTTP Method
              </label>
              <select
                id="monitor-method"
                value={method}
                onChange={(e) => setMethod(e.target.value as HttpMethod)}
                className="w-full rounded-lg border border-[#dce2df] bg-white px-3 py-2 text-sm text-[#111815] focus:border-[#10915c] focus:outline-none"
              >
                <option value="GET">GET</option>
                <option value="HEAD">HEAD</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="monitor-interval"
                className="mb-1.5 block text-xs font-medium text-[#3f4a45]"
              >
                Check Interval
              </label>
              <select
                id="monitor-interval"
                value={intervalSec}
                onChange={(e) => setIntervalSec(Number(e.target.value))}
                className="w-full rounded-lg border border-[#dce2df] bg-white px-3 py-2 text-sm text-[#111815] focus:border-[#10915c] focus:outline-none"
              >
                <option value={10}>Every 10s</option>
                <option value={15}>Every 15s</option>
                <option value={30}>Every 30s</option>
                <option value={60}>Every 1m</option>
                <option value={300}>Every 5m</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="monitor-expected"
                className="mb-1.5 block text-xs font-medium text-[#3f4a45]"
              >
                Expected Status
              </label>
              <div className="flex gap-2">
                <select
                  id="monitor-expected"
                  value={expectedMode}
                  onChange={(e) =>
                    setExpectedMode(e.target.value as "2xx" | "custom")
                  }
                  className="w-full rounded-lg border border-[#dce2df] bg-white px-2.5 py-2 text-sm text-[#111815] focus:border-[#10915c] focus:outline-none"
                >
                  <option value="2xx">Any 2xx</option>
                  <option value="custom">Exact code</option>
                </select>
                {expectedMode === "custom" && (
                  <input
                    type="number"
                    min={100}
                    max={599}
                    value={customStatus}
                    onChange={(e) => setCustomStatus(e.target.value)}
                    aria-label="Custom HTTP status code"
                    className="w-20 rounded-lg border border-[#dce2df] bg-white px-2.5 py-2 font-mono text-sm text-[#111815] focus:border-[#10915c] focus:outline-none"
                  />
                )}
              </div>
            </div>

            <div>
              <label
                htmlFor="monitor-degraded"
                className="mb-1.5 block text-xs font-medium text-[#3f4a45]"
              >
                Slow Threshold
              </label>
              <select
                id="monitor-degraded"
                value={degradedThresholdMs}
                onChange={(e) => setDegradedThresholdMs(Number(e.target.value))}
                className="w-full rounded-lg border border-[#dce2df] bg-white px-3 py-2 text-sm text-[#111815] focus:border-[#10915c] focus:outline-none"
              >
                <option value={500}>500 ms</option>
                <option value={1000}>1,000 ms</option>
                <option value={1500}>1,500 ms</option>
                <option value={3000}>3,000 ms</option>
              </select>
            </div>
          </div>

          <div>
            <label
              htmlFor="monitor-timeout"
              className="mb-1.5 block text-xs font-medium text-[#3f4a45]"
            >
              Request Timeout
            </label>
            <select
              id="monitor-timeout"
              value={timeoutMs}
              onChange={(e) => setTimeoutMs(Number(e.target.value))}
              className="w-full rounded-lg border border-[#dce2df] bg-white px-3 py-2 text-sm text-[#111815] focus:border-[#10915c] focus:outline-none"
            >
              <option value={3000}>3 seconds</option>
              <option value={5000}>5 seconds</option>
              <option value={8000}>8 seconds</option>
              <option value={15000}>15 seconds</option>
            </select>
          </div>

          {error && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-[#dce2df] bg-white px-4 py-2 text-xs font-medium text-[#3f4a45] transition hover:bg-[#f7f9f8]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-[#10915c] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#0d7c4e]"
            >
              {isEditing ? "Save changes" : "Add service"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
