import type { CheckRecord, CheckStatus, ExpectedStatus, Monitor } from "./types";

export const MAX_HISTORY_PER_MONITOR = 45;

export function normalizeUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.startsWith("/")) return trimmed;
  return `https://${trimmed}`;
}

export function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function deriveMonitorName(url: string): string {
  try {
    const parsed = new URL(url);
    const path = parsed.pathname === "/" ? "" : parsed.pathname;
    return `${parsed.host}${path}`;
  } catch {
    return url;
  }
}

export function matchesExpectedStatus(
  statusCode: number,
  expected: ExpectedStatus
): boolean {
  if (expected === "2xx") {
    return statusCode >= 200 && statusCode < 300;
  }
  return statusCode === expected;
}

export function evaluateResponse(
  statusCode: number,
  latencyMs: number,
  expected: ExpectedStatus,
  degradedThresholdMs: number
): { status: CheckStatus; error?: string } {
  if (!matchesExpectedStatus(statusCode, expected)) {
    const expectedLabel = expected === "2xx" ? "2xx" : String(expected);
    return {
      status: "down",
      error: `Expected HTTP ${expectedLabel}, got ${statusCode}`,
    };
  }

  if (latencyMs > degradedThresholdMs) {
    return {
      status: "degraded",
      error: `Slow response (${latencyMs}ms > ${degradedThresholdMs}ms threshold)`,
    };
  }

  return { status: "up" };
}

export function getMonitorUptimePercent(history: CheckRecord[]): number | null {
  if (history.length === 0) return null;
  const healthy = history.filter((entry) => entry.status !== "down").length;
  return Number(((healthy / history.length) * 100).toFixed(2));
}

export function getAverageLatency(history: CheckRecord[]): number | null {
  const samples = history
    .map((entry) => entry.latencyMs)
    .filter((ms): ms is number => typeof ms === "number");
  if (samples.length === 0) return null;
  const total = samples.reduce((sum, ms) => sum + ms, 0);
  return Math.round(total / samples.length);
}

export function getPercentileLatency(
  samples: number[],
  percentile: number
): number | null {
  if (samples.length === 0) return null;
  const sorted = [...samples].sort((a, b) => a - b);
  const index = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((percentile / 100) * sorted.length) - 1)
  );
  return Math.round(sorted[index]);
}

export function getLatestCheck(monitor: Monitor): CheckRecord | null {
  return monitor.history.length > 0 ? monitor.history[0] : null;
}

export function formatRelativeTime(isoString: string, nowMs: number): string {
  const diffSec = Math.max(
    0,
    Math.floor((nowMs - new Date(isoString).getTime()) / 1000)
  );
  if (diffSec < 5) return "just now";
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}d ago`;
}

export function formatTimestamp(isoString: string): string {
  const date = new Date(isoString);
  return date.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function formatShortTime(isoString: string): string {
  const date = new Date(isoString);
  return date.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
}
