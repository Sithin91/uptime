import { MAX_HISTORY_PER_MONITOR, normalizeUrl } from "./monitor-utils";
import type { CheckRecord, ExpectedStatus, HttpMethod, Monitor } from "./types";

const MONITORS_STORAGE_KEY = "pulsecheck.monitors.v1";
const AUTO_POLL_STORAGE_KEY = "pulsecheck.autopoll.v1";

export function createId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `mon_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function createDefaultMonitors(): Monitor[] {
  const now = new Date().toISOString();
  return [
    {
      id: "default-local-health",
      name: "Local App Health",
      url: "/api/health",
      method: "GET",
      expectedStatus: "2xx",
      intervalSec: 15,
      timeoutMs: 5000,
      degradedThresholdMs: 500,
      paused: false,
      createdAt: now,
      history: [],
    },
    {
      id: "default-github-zen",
      name: "GitHub API",
      url: "https://api.github.com/zen",
      method: "GET",
      expectedStatus: 200,
      intervalSec: 30,
      timeoutMs: 8000,
      degradedThresholdMs: 1500,
      paused: false,
      createdAt: now,
      history: [],
    },
    {
      id: "default-cloudflare-trace",
      name: "Cloudflare Edge",
      url: "https://www.cloudflare.com/cdn-cgi/trace",
      method: "GET",
      expectedStatus: 200,
      intervalSec: 30,
      timeoutMs: 8000,
      degradedThresholdMs: 1500,
      paused: false,
      createdAt: now,
      history: [],
    },
    {
      id: "default-example",
      name: "Example.com",
      url: "https://example.com",
      method: "HEAD",
      expectedStatus: "2xx",
      intervalSec: 60,
      timeoutMs: 8000,
      degradedThresholdMs: 1500,
      paused: false,
      createdAt: now,
      history: [],
    },
  ];
}

function sanitizeHistoryEntry(raw: unknown): CheckRecord | null {
  if (typeof raw !== "object" || raw === null) return null;
  const entry = raw as Partial<CheckRecord>;
  if (
    typeof entry.checkedAt !== "string" ||
    (entry.status !== "up" && entry.status !== "degraded" && entry.status !== "down")
  ) {
    return null;
  }
  return {
    id: typeof entry.id === "string" ? entry.id : createId(),
    checkedAt: entry.checkedAt,
    status: entry.status,
    statusCode: typeof entry.statusCode === "number" ? entry.statusCode : null,
    latencyMs: typeof entry.latencyMs === "number" ? entry.latencyMs : null,
    error: typeof entry.error === "string" ? entry.error : undefined,
  };
}

function sanitizeMonitor(raw: unknown): Monitor | null {
  if (typeof raw !== "object" || raw === null) return null;
  const item = raw as Partial<Monitor>;
  if (typeof item.url !== "string" || !item.url.trim()) return null;

  const method: HttpMethod = item.method === "HEAD" ? "HEAD" : "GET";
  const expectedStatus: ExpectedStatus =
    item.expectedStatus === "2xx" ||
    (typeof item.expectedStatus === "number" &&
      item.expectedStatus >= 100 &&
      item.expectedStatus <= 599)
      ? item.expectedStatus
      : "2xx";

  const history = Array.isArray(item.history)
    ? item.history
        .map(sanitizeHistoryEntry)
        .filter((h): h is CheckRecord => h !== null)
        .slice(0, MAX_HISTORY_PER_MONITOR)
    : [];

  return {
    id: typeof item.id === "string" && item.id ? item.id : createId(),
    name:
      typeof item.name === "string" && item.name.trim()
        ? item.name.trim()
        : item.url.trim(),
    url: normalizeUrl(item.url),
    method,
    expectedStatus,
    intervalSec:
      typeof item.intervalSec === "number" && item.intervalSec >= 5
        ? Math.round(item.intervalSec)
        : 30,
    timeoutMs:
      typeof item.timeoutMs === "number" && item.timeoutMs >= 1000
        ? Math.round(item.timeoutMs)
        : 8000,
    degradedThresholdMs:
      typeof item.degradedThresholdMs === "number" &&
      item.degradedThresholdMs >= 100
        ? Math.round(item.degradedThresholdMs)
        : 1500,
    paused: Boolean(item.paused),
    createdAt:
      typeof item.createdAt === "string"
        ? item.createdAt
        : new Date().toISOString(),
    history,
  };
}

export function loadMonitorsFromStorage(): Monitor[] {
  try {
    const raw = window.localStorage.getItem(MONITORS_STORAGE_KEY);
    if (!raw) {
      const defaults = createDefaultMonitors();
      saveMonitorsToStorage(defaults);
      return defaults;
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return createDefaultMonitors();
    }
    return parsed
      .map(sanitizeMonitor)
      .filter((m): m is Monitor => m !== null);
  } catch {
    return createDefaultMonitors();
  }
}

export function saveMonitorsToStorage(monitors: Monitor[]): void {
  try {
    window.localStorage.setItem(MONITORS_STORAGE_KEY, JSON.stringify(monitors));
  } catch {
    // Ignore storage quota or private mode errors
  }
}

export function loadAutoPollSetting(): boolean {
  try {
    const raw = window.localStorage.getItem(AUTO_POLL_STORAGE_KEY);
    return raw === null ? true : raw === "true";
  } catch {
    return true;
  }
}

export function saveAutoPollSetting(enabled: boolean): void {
  try {
    window.localStorage.setItem(AUTO_POLL_STORAGE_KEY, String(enabled));
  } catch {
    // Ignore storage errors
  }
}

export function parseImportedMonitors(jsonText: string): Monitor[] {
  const parsed = JSON.parse(jsonText);
  if (!Array.isArray(parsed)) {
    throw new Error("Expected a JSON array of monitors.");
  }
  const sanitized = parsed
    .map(sanitizeMonitor)
    .filter((m): m is Monitor => m !== null);

  if (sanitized.length === 0 && parsed.length > 0) {
    throw new Error("No valid monitor entries found in JSON.");
  }
  return sanitized;
}
