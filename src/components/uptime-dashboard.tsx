"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from "react";
import {
  MAX_HISTORY_PER_MONITOR,
  formatRelativeTime,
  formatTimestamp,
  getAverageLatency,
  getLatestCheck,
  getMonitorUptimePercent,
  getPercentileLatency,
} from "@/lib/monitor-utils";
import {
  createDefaultMonitors,
  createId,
  loadAutoPollSetting,
  loadMonitorsFromStorage,
  parseImportedMonitors,
  saveAutoPollSetting,
  saveMonitorsToStorage,
} from "@/lib/storage";
import type {
  CheckRecord,
  CheckTargetResult,
  Monitor,
} from "@/lib/types";
import { MonitorCard } from "./monitor-card";
import { MonitorModal, type MonitorFormValues } from "./monitor-modal";
import { RequestsLatencyChart } from "./requests-latency-chart";
import { StatCard } from "./stat-card";
import { StatusBadge } from "./status-badge";
import { UptimeTimelineCard } from "./uptime-timeline-card";

type NavSection =
  | "overview"
  | "services"
  | "incidents"
  | "alerts"
  | "status-pages"
  | "reports"
  | "settings";

type FilterStatus = "all" | "up" | "degraded" | "down" | "paused";

const NAV_TITLES: Record<NavSection, string> = {
  overview: "Overview",
  services: "Services",
  incidents: "Incidents",
  alerts: "Alerts",
  "status-pages": "Status pages",
  reports: "Reports",
  settings: "Settings",
};

export function UptimeDashboard() {
  const [monitors, setMonitors] = useState<Monitor[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const [autoPoll, setAutoPoll] = useState(true);
  const [checkingIds, setCheckingIds] = useState<Set<string>>(() => new Set());
  const [nowMs, setNowMs] = useState<number>(0);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<number | null>(null);

  const [activeNav, setActiveNav] = useState<NavSection>("overview");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<FilterStatus>("all");

  const [modalOpen, setModalOpen] = useState(false);
  const [editingMonitor, setEditingMonitor] = useState<Monitor | null>(null);
  const [bannerMessage, setBannerMessage] = useState<{
    tone: "info" | "error";
    text: string;
  } | null>(null);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const monitorsRef = useRef<Monitor[]>([]);
  const inFlightRef = useRef<Set<string>>(new Set());
  const initialSweepDoneRef = useRef(false);

  useEffect(() => {
    monitorsRef.current = monitors;
  }, [monitors]);

  const runChecks = useCallback(async (targets: Monitor[]) => {
    const eligible = targets.filter((m) => !inFlightRef.current.has(m.id));
    if (eligible.length === 0) return;

    for (const target of eligible) {
      inFlightRef.current.add(target.id);
    }
    setCheckingIds(new Set(inFlightRef.current));

    try {
      const response = await fetch("/api/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targets: eligible.map((m) => ({
            id: m.id,
            url: m.url,
            method: m.method,
            expectedStatus: m.expectedStatus,
            timeoutMs: m.timeoutMs,
            degradedThresholdMs: m.degradedThresholdMs,
          })),
        }),
      });

      if (!response.ok) {
        throw new Error(`Check endpoint returned HTTP ${response.status}`);
      }

      const payload = (await response.json()) as {
        results: CheckTargetResult[];
      };
      const resultMap = new Map<string, CheckTargetResult>();
      for (const result of payload.results ?? []) {
        resultMap.set(result.id, result);
      }

      setMonitors((prev) =>
        prev.map((monitor) => {
          const result = resultMap.get(monitor.id);
          if (!result) return monitor;
          const record: CheckRecord = {
            id: createId(),
            checkedAt: result.checkedAt,
            status: result.status,
            statusCode: result.statusCode,
            latencyMs: result.latencyMs,
            error: result.error,
          };
          return {
            ...monitor,
            history: [record, ...monitor.history].slice(
              0,
              MAX_HISTORY_PER_MONITOR
            ),
          };
        })
      );
      setLastUpdatedAt(Date.now());
    } catch (err) {
      setBannerMessage({
        tone: "error",
        text:
          err instanceof Error
            ? `Failed to execute checks: ${err.message}`
            : "Failed to execute checks.",
      });
    } finally {
      for (const target of eligible) {
        inFlightRef.current.delete(target.id);
      }
      setCheckingIds(new Set(inFlightRef.current));
    }
  }, []);

  // Hydrate from localStorage asynchronously to avoid synchronous setState in effect body
  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      const storedMonitors = loadMonitorsFromStorage();
      const storedAutoPoll = loadAutoPollSetting();
      setMonitors(storedMonitors);
      monitorsRef.current = storedMonitors;
      setAutoPoll(storedAutoPoll);
      const current = Date.now();
      setNowMs(current);
      setLastUpdatedAt(current);
      setHydrated(true);
    });
    return () => {
      active = false;
    };
  }, []);

  // Persist monitors to localStorage
  useEffect(() => {
    if (!hydrated) return;
    saveMonitorsToStorage(monitors);
  }, [monitors, hydrated]);

  // Persist auto-poll preference
  useEffect(() => {
    if (!hydrated) return;
    saveAutoPollSetting(autoPoll);
  }, [autoPoll, hydrated]);

  // Initial check sweep on first hydration
  useEffect(() => {
    if (!hydrated || initialSweepDoneRef.current) return;
    initialSweepDoneRef.current = true;
    const active = monitorsRef.current.filter((m) => !m.paused);
    if (active.length > 0) {
      void runChecks(active);
    }
  }, [hydrated, runChecks]);

  // 1-second ticker for relative times & due monitor scheduling
  useEffect(() => {
    if (!hydrated) return;

    const timer = window.setInterval(() => {
      const currentMs = Date.now();
      setNowMs(currentMs);

      if (!autoPoll) return;

      const due = monitorsRef.current.filter((monitor) => {
        if (monitor.paused) return false;
        if (inFlightRef.current.has(monitor.id)) return false;
        const latest = getLatestCheck(monitor);
        if (!latest) return true;
        const elapsedMs = currentMs - new Date(latest.checkedAt).getTime();
        return elapsedMs >= monitor.intervalSec * 1000;
      });

      if (due.length > 0) {
        void runChecks(due);
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [hydrated, autoPoll, runChecks]);

  // Cmd/Ctrl + K search shortcut
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchInputRef.current?.focus();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  function handleSaveMonitor(values: MonitorFormValues) {
    if (editingMonitor) {
      const updatedId = editingMonitor.id;
      setMonitors((prev) =>
        prev.map((m) => (m.id === updatedId ? { ...m, ...values } : m))
      );
      setEditingMonitor(null);
      setModalOpen(false);
      const target = monitorsRef.current.find((m) => m.id === updatedId);
      if (target && !target.paused) {
        void runChecks([{ ...target, ...values }]);
      }
      return;
    }

    const newMonitor: Monitor = {
      id: createId(),
      ...values,
      paused: false,
      createdAt: new Date().toISOString(),
      history: [],
    };
    setMonitors((prev) => [newMonitor, ...prev]);
    setModalOpen(false);
    void runChecks([newMonitor]);
  }

  function handleTogglePause(id: string) {
    setMonitors((prev) =>
      prev.map((m) => (m.id === id ? { ...m, paused: !m.paused } : m))
    );
  }

  function handleDeleteMonitor(id: string) {
    setMonitors((prev) => prev.filter((m) => m.id !== id));
  }

  function handleCheckAll() {
    const active = monitors.filter((m) => !m.paused);
    if (active.length === 0) {
      setBannerMessage({
        tone: "info",
        text: "All services are currently paused.",
      });
      return;
    }
    void runChecks(active);
  }

  function handleExportJson() {
    const blob = new Blob([JSON.stringify(monitors, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `tphrc-monitors-${new Date().toISOString().slice(0, 10)}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  async function handleImportFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    try {
      const text = await file.text();
      const imported = parseImportedMonitors(text);
      setMonitors(imported);
      setBannerMessage({
        tone: "info",
        text: `Imported ${imported.length} service(s) from ${file.name}.`,
      });
      const active = imported.filter((m) => !m.paused);
      if (active.length > 0) {
        void runChecks(active);
      }
    } catch (err) {
      setBannerMessage({
        tone: "error",
        text:
          err instanceof Error
            ? `Import failed: ${err.message}`
            : "Could not parse imported JSON file.",
      });
    }
  }

  function handleClearHistory() {
    setMonitors((prev) => prev.map((m) => ({ ...m, history: [] })));
    setBannerMessage({
      tone: "info",
      text: "Cleared recorded check history for all services.",
    });
  }

  function handleResetDefaults() {
    const defaults = createDefaultMonitors();
    setMonitors(defaults);
    setBannerMessage({
      tone: "info",
      text: "Restored default starter monitors.",
    });
    void runChecks(defaults);
  }

  const stats = useMemo(() => {
    let upCount = 0;
    let degradedCount = 0;
    let downCount = 0;
    let pausedCount = 0;
    let totalChecks = 0;
    let healthyChecks = 0;
    let errorChecks = 0;
    const allLatencies: number[] = [];

    for (const m of monitors) {
      for (const h of m.history) {
        totalChecks += 1;
        if (h.status !== "down") {
          healthyChecks += 1;
        } else {
          errorChecks += 1;
        }
        if (typeof h.latencyMs === "number") {
          allLatencies.push(h.latencyMs);
        }
      }

      if (m.paused) {
        pausedCount += 1;
        continue;
      }
      const latest = getLatestCheck(m);
      if (!latest) continue;
      if (latest.status === "up") upCount += 1;
      else if (latest.status === "degraded") degradedCount += 1;
      else downCount += 1;
    }

    const globalUptime =
      totalChecks > 0
        ? Number(((healthyChecks / totalChecks) * 100).toFixed(3))
        : null;
    const errorRate =
      totalChecks > 0
        ? Number(((errorChecks / totalChecks) * 100).toFixed(2))
        : null;
    const p95Latency = getPercentileLatency(allLatencies, 95);
    const avgLatency =
      allLatencies.length > 0
        ? Math.round(
            allLatencies.reduce((sum, ms) => sum + ms, 0) / allLatencies.length
          )
        : null;

    // Sparkline series from chronological recent checks
    const chronological = monitors
      .flatMap((m) => m.history)
      .sort(
        (a, b) =>
          new Date(a.checkedAt).getTime() - new Date(b.checkedAt).getTime()
      )
      .slice(-24);

    const uptimeSeries = chronological.map((c) =>
      c.status === "up" ? 100 : c.status === "degraded" ? 96 : 60
    );
    const latencySeries = chronological
      .map((c) => c.latencyMs)
      .filter((ms): ms is number => typeof ms === "number");
    const errorSeries = chronological.map((c) => (c.status === "down" ? 1 : 0));

    return {
      total: monitors.length,
      active: monitors.length - pausedCount,
      upCount,
      degradedCount,
      downCount,
      pausedCount,
      totalChecks,
      globalUptime,
      errorRate,
      p95Latency,
      avgLatency,
      uptimeSeries,
      latencySeries,
      errorSeries,
    };
  }, [monitors]);

  const incidents = useMemo(() => {
    const events: Array<{
      id: string;
      monitorId: string;
      monitorName: string;
      url: string;
      record: CheckRecord;
    }> = [];

    for (const m of monitors) {
      for (const h of m.history) {
        if (h.status === "down" || h.status === "degraded") {
          events.push({
            id: `${m.id}-${h.id}`,
            monitorId: m.id,
            monitorName: m.name,
            url: m.url,
            record: h,
          });
        }
      }
    }

    return events.sort(
      (a, b) =>
        new Date(b.record.checkedAt).getTime() -
        new Date(a.record.checkedAt).getTime()
    );
  }, [monitors]);

  const activeIncidentCount = stats.downCount + stats.degradedCount;

  const filteredMonitors = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return monitors.filter((m) => {
      if (query) {
        const matchesText =
          m.name.toLowerCase().includes(query) ||
          m.url.toLowerCase().includes(query);
        if (!matchesText) return false;
      }

      if (statusFilter === "all") return true;
      if (statusFilter === "paused") return m.paused;
      if (m.paused) return false;
      const latest = getLatestCheck(m);
      return latest?.status === statusFilter;
    });
  }, [monitors, searchQuery, statusFilter]);

  const updatedAgoLabel = lastUpdatedAt
    ? formatRelativeTime(new Date(lastUpdatedAt).toISOString(), nowMs)
    : "just now";

  function handleSearchChange(value: string) {
    setSearchQuery(value);
    if (value.trim() && activeNav === "overview") {
      setActiveNav("services");
    }
  }

  return (
    <div className="flex min-h-screen bg-[#f7f9f8] text-[#111815]">
      {/* Mobile Sidebar Overlay */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-[#111815]/30 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Left Sidebar matching reference */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-[236px] shrink-0 flex-col border-r border-[#e5eae7] bg-white px-3.5 py-5 transition-transform lg:static lg:translate-x-0 ${
          mobileMenuOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        {/* Brand */}
        <div className="mb-4 flex items-center gap-2.5 px-1.5">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#10915c] text-white shadow-xs">
            <svg
              className="h-4 w-4"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M22 12h-4l-3 9L9 3l-3 9H2" />
            </svg>
          </div>
          <span className="text-[15px] font-semibold tracking-tight text-[#111815]">
          TPHRC
          </span>
        </div>

        {/* Workspace Card */}
        <div className="mb-6 flex items-center justify-between rounded-xl border border-[#e5eae7] bg-[#fcfefd] px-2.5 py-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-7 w-7 items-center justify-center rounded-md bg-[#111815] text-[11px] font-semibold text-white">
              NL
            </div>
            <div className="leading-tight">
              <div className="text-xs font-semibold text-[#111815]">
                Local Workspace
              </div>
              <div className="text-[11px] text-[#7c8681]">Production · No-DB</div>
            </div>
          </div>
          <svg
            className="h-3.5 w-3.5 text-[#8a948f]"
            viewBox="0 0 20 20"
            fill="currentColor"
          >
            <path
              fillRule="evenodd"
              d="M10 3a1 1 0 01.707.293l3 3a1 1 0 01-1.414 1.414L10 5.414 7.707 7.707a1 1 0 01-1.414-1.414l3-3A1 1 0 0110 3zm-3.707 9.293a1 1 0 011.414 0L10 14.586l2.293-2.293a1 1 0 011.414 1.414l-3 3a1 1 0 01-1.414 0l-3-3a1 1 0 010-1.414z"
              clipRule="evenodd"
            />
          </svg>
        </div>

        {/* Monitor Nav Group */}
        <div className="space-y-6">
          <div>
            <div className="mb-1.5 px-2.5 text-[10px] font-semibold tracking-wider text-[#8a948f] uppercase">
              Monitor
            </div>
            <nav className="space-y-0.5">
              {(
                [
                  {
                    id: "overview",
                    label: "Overview",
                    icon: (
                      <path d="M3 3h7v7H3zM14 3h7v7h-7zM14 14h7v7h-7zM3 14h7v7H3z" />
                    ),
                  },
                  {
                    id: "services",
                    label: "Services",
                    badge: hydrated ? String(stats.total) : undefined,
                    badgeTone: "neutral" as const,
                    icon: (
                      <>
                        <rect x="3" y="4" width="18" height="6" rx="1.5" />
                        <rect x="3" y="14" width="18" height="6" rx="1.5" />
                      </>
                    ),
                  },
                  {
                    id: "incidents",
                    label: "Incidents",
                    badge:
                      hydrated && activeIncidentCount > 0
                        ? String(activeIncidentCount)
                        : undefined,
                    badgeTone: "amber" as const,
                    icon: (
                      <path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0zM12 9v4M12 17h.01" />
                    ),
                  },
                  {
                    id: "alerts",
                    label: "Alerts",
                    icon: (
                      <path d="M18 8A6 6 0 006 8c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 01-3.46 0" />
                    ),
                  },
                  {
                    id: "status-pages",
                    label: "Status pages",
                    icon: (
                      <>
                        <circle cx="12" cy="12" r="9" />
                        <path d="M3.6 9h16.8M3.6 15h16.8M12 3a14 14 0 010 18M12 3a14 14 0 000 18" />
                      </>
                    ),
                  },
                  {
                    id: "reports",
                    label: "Reports",
                    icon: <path d="M18 20V10M12 20V4M6 20v-6" />,
                  },
                ] as const
              ).map((item) => {
                const isActive = activeNav === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveNav(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-[13px] font-medium transition ${
                      isActive
                        ? "bg-[#e8f6ef] text-[#10784d]"
                        : "text-[#4a5550] hover:bg-[#f3f6f4] hover:text-[#111815]"
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <svg
                        className={`h-4 w-4 ${
                          isActive ? "text-[#10915c]" : "text-[#7c8681]"
                        }`}
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        {item.icon}
                      </svg>
                      {item.label}
                    </span>
                    {"badge" in item && item.badge && (
                      <span
                        className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                          item.badgeTone === "amber"
                            ? "bg-amber-100 text-amber-800"
                            : "bg-[#eef2f0] text-[#5d6863]"
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          <div>
            <div className="mb-1.5 px-2.5 text-[10px] font-semibold tracking-wider text-[#8a948f] uppercase">
              Workspace
            </div>
            <nav className="space-y-0.5">
              <button
                type="button"
                onClick={() => {
                  setActiveNav("settings");
                  setMobileMenuOpen(false);
                }}
                className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium transition ${
                  activeNav === "settings"
                    ? "bg-[#e8f6ef] text-[#10784d]"
                    : "text-[#4a5550] hover:bg-[#f3f6f4] hover:text-[#111815]"
                }`}
              >
                <svg
                  className={`h-4 w-4 ${
                    activeNav === "settings" ? "text-[#10915c]" : "text-[#7c8681]"
                  }`}
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6" />
                </svg>
                Settings
              </button>
            </nav>
          </div>
        </div>

        {/* Bottom Storage Note */}
        <div className="mt-auto rounded-xl border border-[#e5eae7] bg-[#f9fbfa] p-3 text-[11px] text-[#6b7570]">
          <div className="flex items-center justify-between font-medium text-[#1b2420]">
            <span>Browser Storage</span>
            <span className="h-2 w-2 rounded-full bg-[#19a96c]" />
          </div>
          <p className="mt-1 leading-relaxed">
            Persisted in localStorage · probes execute via{" "}
            <code className="font-mono text-[10px] text-[#108051]">
              /api/check
            </code>
          </p>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Breadcrumb & Search Header */}
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-4 border-b border-[#e5eae7] bg-white/95 px-4 backdrop-blur-xs sm:px-7">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-lg border border-[#e5eae7] p-1.5 text-[#4a5550] hover:bg-[#f3f6f4] lg:hidden"
              aria-label="Open navigation menu"
            >
              <svg
                className="h-4 w-4"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <path d="M4 6h16M4 12h16M4 18h16" />
              </svg>
            </button>
            <div className="flex items-center gap-2 text-[13px]">
              <span className="text-[#7c8681]">Production</span>
              <span className="text-[#b8c2bd]">/</span>
              <span className="font-medium text-[#111815]">
                {NAV_TITLES[activeNav]}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <div className="relative hidden sm:block">
              <svg
                className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[#8a948f]"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <circle cx="11" cy="11" r="8" />
                <path d="M21 21l-4.35-4.35" />
              </svg>
              <input
                ref={searchInputRef}
                type="search"
                value={searchQuery}
                onChange={(e) => handleSearchChange(e.target.value)}
                placeholder="Search services, incidents..."
                className="h-8 w-60 rounded-lg border border-[#e5eae7] bg-[#f7f9f8] pr-11 pl-8 text-xs text-[#111815] placeholder:text-[#8a948f] focus:border-[#10915c] focus:bg-white focus:outline-none lg:w-72"
              />
              <kbd className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 rounded border border-[#dce2df] bg-white px-1.5 py-0.5 font-mono text-[10px] text-[#7c8681]">
                ⌘K
              </kbd>
            </div>

            <button
              type="button"
              onClick={() => setAutoPoll((prev) => !prev)}
              className={`hidden items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition md:inline-flex ${
                autoPoll
                  ? "border-[#c7ebd9] bg-[#e8f6ef] text-[#10784d]"
                  : "border-[#e5eae7] bg-white text-[#64706a] hover:bg-[#f7f9f8]"
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  autoPoll ? "animate-pulse bg-[#10915c]" : "bg-slate-400"
                }`}
              />
              Live {autoPoll ? "ON" : "OFF"}
            </button>

            <button
              type="button"
              onClick={handleCheckAll}
              disabled={checkingIds.size > 0}
              className="rounded-lg border border-[#dce2df] bg-white px-2.5 py-1.5 text-xs font-medium text-[#1b2420] transition hover:bg-[#f7f9f8] disabled:opacity-50"
            >
              {checkingIds.size > 0
                ? `Probing (${checkingIds.size})`
                : "Check all"}
            </button>

            <button
              type="button"
              onClick={() => {
                setEditingMonitor(null);
                setModalOpen(true);
              }}
              className="rounded-lg bg-[#10915c] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#0d7c4e]"
            >
              + Add service
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1220px] flex-1 px-4 py-6 sm:px-7">
          {bannerMessage && (
            <div
              className={`mb-5 flex items-center justify-between rounded-xl border px-4 py-2.5 text-xs ${
                bannerMessage.tone === "error"
                  ? "border-rose-200 bg-rose-50 text-rose-700"
                  : "border-[#c7ebd9] bg-[#e8f6ef] text-[#10784d]"
              }`}
            >
              <span>{bannerMessage.text}</span>
              <button
                type="button"
                onClick={() => setBannerMessage(null)}
                className="ml-4 font-medium underline"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* OVERVIEW VIEW */}
          {activeNav === "overview" && (
            <div className="space-y-5">
              {/* Heading */}
              <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
                <div>
                  <h1 className="text-[22px] font-semibold tracking-tight text-[#111815]">
                    System overview
                  </h1>
                  <p className="text-xs text-[#6b7570]">
                    Updated {updatedAgoLabel} · {stats.total} service
                    {stats.total === 1 ? "" : "s"} monitored ·{" "}
                    {stats.totalChecks} total checks
                  </p>
                </div>
              </div>

              {/* 3 Top KPI Stat Cards matching reference */}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <StatCard
                  title="Uptime"
                  value={
                    hydrated && stats.globalUptime !== null
                      ? stats.globalUptime.toFixed(3)
                      : "—"
                  }
                  unit={
                    hydrated && stats.globalUptime !== null ? "%" : undefined
                  }
                  badgeText={
                    stats.downCount === 0
                      ? `↑ ${stats.upCount}/${stats.active} up`
                      : `${stats.downCount} outage`
                  }
                  badgeTone={stats.downCount === 0 ? "emerald" : "rose"}
                  series={stats.uptimeSeries}
                  lineColor={stats.downCount === 0 ? "#10915c" : "#e14d43"}
                />

                <StatCard
                  title="p95 latency"
                  value={
                    hydrated && stats.p95Latency !== null
                      ? String(stats.p95Latency)
                      : "—"
                  }
                  unit={hydrated && stats.p95Latency !== null ? "ms" : undefined}
                  badgeText={
                    stats.avgLatency !== null
                      ? `avg ${stats.avgLatency} ms`
                      : "waiting"
                  }
                  badgeTone="emerald"
                  series={stats.latencySeries}
                  lineColor="#10915c"
                />

                <StatCard
                  title="Error rate"
                  value={
                    hydrated && stats.errorRate !== null
                      ? stats.errorRate.toFixed(2)
                      : "—"
                  }
                  unit={hydrated && stats.errorRate !== null ? "%" : undefined}
                  badgeText={
                    stats.errorRate === 0 || stats.errorRate === null
                      ? "0 incidents"
                      : `${incidents.length} alert${incidents.length === 1 ? "" : "s"}`
                  }
                  badgeTone={
                    stats.errorRate && stats.errorRate > 0 ? "amber" : "emerald"
                  }
                  series={stats.errorSeries}
                  lineColor={
                    stats.errorRate && stats.errorRate > 0
                      ? "#e14d43"
                      : "#10915c"
                  }
                />
              </div>

              {/* 2-Column Main Grid */}
              <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,2.15fr)_minmax(290px,1fr)]">
                {/* Left Column: Chart + Uptime Bars */}
                <div className="space-y-4">
                  <RequestsLatencyChart monitors={monitors} nowMs={nowMs} />
                  <UptimeTimelineCard
                    monitors={monitors}
                    onSelectMonitor={(m) => {
                      setEditingMonitor(m);
                      setModalOpen(true);
                    }}
                  />
                </div>

                {/* Right Column: Services + Recent Incidents */}
                <div className="space-y-4">
                  {/* Services Card */}
                  <div className="rounded-xl border border-[#e5eae7] bg-white p-5 shadow-[0_1px_2px_rgba(16,24,40,0.03)]">
                    <div className="mb-3 flex items-center justify-between">
                      <h2 className="text-[15px] font-semibold text-[#111815]">
                        Services
                      </h2>
                      <button
                        type="button"
                        onClick={() => setActiveNav("services")}
                        className="text-xs font-medium text-[#108051] hover:underline"
                      >
                        View all →
                      </button>
                    </div>

                    <div className="mb-3 flex flex-wrap items-center gap-3 border-b border-[#eff3f1] pb-3 text-xs">
                      <span className="inline-flex items-center gap-1.5 font-medium text-[#111815]">
                        <span className="h-2 w-2 rounded-full bg-[#19a96c]" />
                        {stats.upCount} Healthy
                      </span>
                      {stats.degradedCount > 0 && (
                        <span className="inline-flex items-center gap-1.5 font-medium text-amber-700">
                          <span className="h-2 w-2 rounded-full bg-[#e79a23]" />
                          {stats.degradedCount} Degraded
                        </span>
                      )}
                      {stats.downCount > 0 && (
                        <span className="inline-flex items-center gap-1.5 font-medium text-rose-700">
                          <span className="h-2 w-2 rounded-full bg-[#e14d43]" />
                          {stats.downCount} Down
                        </span>
                      )}
                    </div>

                    <div className="divide-y divide-[#f1f4f2]">
                      {monitors.length === 0 ? (
                        <div className="py-6 text-center text-xs text-[#6b7570]">
                          No services configured.
                        </div>
                      ) : (
                        monitors.map((monitor) => {
                          const latest = getLatestCheck(monitor);
                          const isChecking = checkingIds.has(monitor.id);
                          const dotColor = monitor.paused
                            ? "bg-slate-400"
                            : !latest
                              ? "bg-sky-400"
                              : latest.status === "up"
                                ? "bg-[#19a96c]"
                                : latest.status === "degraded"
                                  ? "bg-[#e79a23]"
                                  : "bg-[#e14d43]";

                          return (
                            <div
                              key={monitor.id}
                              className="flex items-center justify-between gap-2 py-2.5"
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingMonitor(monitor);
                                  setModalOpen(true);
                                }}
                                className="flex min-w-0 items-center gap-2 text-left"
                              >
                                <span
                                  className={`h-2 w-2 shrink-0 rounded-full ${
                                    isChecking
                                      ? "animate-ping bg-[#10915c]"
                                      : dotColor
                                  }`}
                                />
                                <span className="truncate text-[13px] font-medium text-[#1b2420] hover:text-[#10915c]">
                                  {monitor.name}
                                </span>
                              </button>

                              <div className="flex shrink-0 items-center gap-2">
                                <span className="font-mono text-xs tabular-nums text-[#64706a]">
                                  {monitor.paused
                                    ? "paused"
                                    : latest?.latencyMs !== null &&
                                        latest?.latencyMs !== undefined
                                      ? `${latest.latencyMs}ms`
                                      : "—"}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => void runChecks([monitor])}
                                  disabled={isChecking || monitor.paused}
                                  className="rounded border border-[#e5eae7] px-1.5 py-0.5 text-[10px] font-medium text-[#4a5550] hover:bg-[#f3f6f4] disabled:opacity-40"
                                >
                                  Ping
                                </button>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>

                  {/* Recent Incidents Card */}
                  <div className="rounded-xl border border-[#e5eae7] bg-white p-5 shadow-[0_1px_2px_rgba(16,24,40,0.03)]">
                    <div className="mb-3 flex items-center justify-between">
                      <h2 className="text-[15px] font-semibold text-[#111815]">
                        Recent incidents
                      </h2>
                      <button
                        type="button"
                        onClick={() => setActiveNav("incidents")}
                        className="text-xs font-medium text-[#108051] hover:underline"
                      >
                        All ({incidents.length})
                      </button>
                    </div>

                    {incidents.length === 0 ? (
                      <div className="rounded-lg border border-dashed border-[#e5eae7] bg-[#f9fbfa] px-3 py-5 text-center text-xs text-[#6b7570]">
                        All checks healthy — no recent incidents recorded.
                      </div>
                    ) : (
                      <div className="divide-y divide-[#f1f4f2]">
                        {incidents.slice(0, 5).map((item) => (
                          <div key={item.id} className="py-2.5">
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex min-w-0 items-center gap-2">
                                <span
                                  className={`mt-0.5 h-2 w-2 shrink-0 rounded-full ${
                                    item.record.status === "down"
                                      ? "bg-[#e14d43]"
                                      : "bg-[#e79a23]"
                                  }`}
                                />
                                <span className="truncate text-[13px] font-medium text-[#111815]">
                                  {item.monitorName}
                                </span>
                              </div>
                              <span className="shrink-0 font-mono text-[11px] text-[#8a948f]">
                                {formatRelativeTime(
                                  item.record.checkedAt,
                                  nowMs
                                )}
                              </span>
                            </div>
                            <p className="mt-1 truncate pl-4 font-mono text-[11px] text-[#6b7570]">
                              {item.record.error ??
                                `HTTP ${item.record.statusCode ?? "ERR"}`}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* SERVICES VIEW */}
          {activeNav === "services" && (
            <div className="space-y-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h1 className="text-[22px] font-semibold tracking-tight text-[#111815]">
                    Services
                  </h1>
                  <p className="text-xs text-[#6b7570]">
                    Manage endpoints, probe intervals, and inspect check logs.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1 rounded-lg border border-[#e5eae7] bg-white p-1">
                  {(
                    [
                      { key: "all", label: "All" },
                      { key: "up", label: "Operational" },
                      { key: "degraded", label: "Degraded" },
                      { key: "down", label: "Outage" },
                      { key: "paused", label: "Paused" },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setStatusFilter(tab.key)}
                      className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                        statusFilter === tab.key
                          ? "bg-[#e8f6ef] text-[#10784d]"
                          : "text-[#5d6863] hover:bg-[#f7f9f8]"
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              {filteredMonitors.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#dce2df] bg-white px-6 py-12 text-center">
                  <p className="text-sm font-medium text-[#1b2420]">
                    {monitors.length === 0
                      ? "No monitors configured yet."
                      : "No services match your filter."}
                  </p>
                  <div className="mt-4 flex justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingMonitor(null);
                        setModalOpen(true);
                      }}
                      className="rounded-lg bg-[#10915c] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0d7c4e]"
                    >
                      + Add service
                    </button>
                    {monitors.length === 0 && (
                      <button
                        type="button"
                        onClick={handleResetDefaults}
                        className="rounded-lg border border-[#dce2df] bg-white px-3.5 py-2 text-xs font-medium text-[#3f4a45] hover:bg-[#f7f9f8]"
                      >
                        Load defaults
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredMonitors.map((monitor) => (
                    <MonitorCard
                      key={monitor.id}
                      monitor={monitor}
                      isChecking={checkingIds.has(monitor.id)}
                      nowMs={nowMs}
                      autoPollEnabled={autoPoll}
                      onCheckNow={(m) => void runChecks([m])}
                      onTogglePause={handleTogglePause}
                      onEdit={(m) => {
                        setEditingMonitor(m);
                        setModalOpen(true);
                      }}
                      onDelete={handleDeleteMonitor}
                    />
                  ))}
                </div>
              )}
            </div>
          )}

          {/* INCIDENTS VIEW */}
          {activeNav === "incidents" && (
            <div className="space-y-4">
              <div>
                <h1 className="text-[22px] font-semibold tracking-tight text-[#111815]">
                  Incidents
                </h1>
                <p className="text-xs text-[#6b7570]">
                  Recorded outages and degraded-latency probes from your browser
                  session.
                </p>
              </div>

              <div className="overflow-hidden rounded-xl border border-[#e5eae7] bg-white shadow-[0_1px_2px_rgba(16,24,40,0.03)]">
                {incidents.length === 0 ? (
                  <div className="px-6 py-12 text-center text-sm text-[#6b7570]">
                    No incidents recorded. Every probe passed within thresholds.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-[#e5eae7] bg-[#f7f9f8] text-[11px] uppercase tracking-wider text-[#64706a]">
                        <tr>
                          <th className="px-4 py-3 font-medium">Service</th>
                          <th className="px-4 py-3 font-medium">Severity</th>
                          <th className="px-4 py-3 font-medium">HTTP</th>
                          <th className="px-4 py-3 font-medium">Latency</th>
                          <th className="px-4 py-3 font-medium">Reason</th>
                          <th className="px-4 py-3 font-medium">Time</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#eef2f0]">
                        {incidents.map((item) => (
                          <tr key={item.id} className="hover:bg-[#fafcfb]">
                            <td className="px-4 py-3 font-medium text-[#111815]">
                              <div>{item.monitorName}</div>
                              <div className="font-mono text-[11px] text-[#7c8681]">
                                {item.url}
                              </div>
                            </td>
                            <td className="px-4 py-3">
                              <StatusBadge status={item.record.status} compact />
                            </td>
                            <td className="px-4 py-3 font-mono text-[#3f4a45]">
                              {item.record.statusCode ?? "ERR"}
                            </td>
                            <td className="px-4 py-3 font-mono text-[#3f4a45]">
                              {item.record.latencyMs !== null
                                ? `${item.record.latencyMs}ms`
                                : "—"}
                            </td>
                            <td className="px-4 py-3 font-mono text-[#5d6863]">
                              {item.record.error ?? "Failed check"}
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 font-mono text-[#7c8681]">
                              {formatTimestamp(item.record.checkedAt)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ALERTS VIEW */}
          {activeNav === "alerts" && (
            <div className="space-y-4">
              <div>
                <h1 className="text-[22px] font-semibold tracking-tight text-[#111815]">
                  Alert thresholds
                </h1>
                <p className="text-xs text-[#6b7570]">
                  Each service triggers degraded or outage states using its
                  configured HTTP expectation and latency threshold.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {monitors.map((m) => (
                  <div
                    key={m.id}
                    className="flex items-center justify-between rounded-xl border border-[#e5eae7] bg-white p-4"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-[#111815]">
                        {m.name}
                      </div>
                      <div className="mt-1 font-mono text-xs text-[#6b7570]">
                        Expect {m.expectedStatus} · Slow &gt;{" "}
                        {m.degradedThresholdMs}ms · Timeout {m.timeoutMs}ms
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingMonitor(m);
                        setModalOpen(true);
                      }}
                      className="shrink-0 rounded-lg border border-[#dce2df] px-3 py-1.5 text-xs font-medium text-[#1b2420] hover:bg-[#f7f9f8]"
                    >
                      Configure
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* STATUS PAGES VIEW */}
          {activeNav === "status-pages" && (
            <div className="mx-auto max-w-3xl space-y-5">
              <div className="rounded-xl border border-[#e5eae7] bg-white p-6 text-center shadow-[0_1px_2px_rgba(16,24,40,0.03)]">
                <div className="mx-auto mb-2 inline-flex items-center gap-2 rounded-full border border-[#c7ebd9] bg-[#e8f6ef] px-3 py-1 text-xs font-semibold text-[#10784d]">
                  <span
                    className={`h-2 w-2 rounded-full ${
                      stats.downCount > 0
                        ? "bg-[#e14d43]"
                        : stats.degradedCount > 0
                          ? "bg-[#e79a23]"
                          : "bg-[#19a96c]"
                    }`}
                  />
                  {stats.downCount > 0
                    ? "Partial System Outage"
                    : stats.degradedCount > 0
                      ? "Degraded Performance"
                      : "All Systems Operational"}
                </div>
                <h1 className="text-xl font-semibold text-[#111815]">
                  TPHRC Public Status Preview
                </h1>
                <p className="mt-1 text-xs text-[#6b7570]">
                  Live snapshot across {stats.active} active endpoints · updated{" "}
                  {updatedAgoLabel}
                </p>
              </div>

              <UptimeTimelineCard
                monitors={monitors}
                onSelectMonitor={(m) => {
                  setEditingMonitor(m);
                  setModalOpen(true);
                }}
              />
            </div>
          )}

          {/* REPORTS VIEW */}
          {activeNav === "reports" && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h1 className="text-[22px] font-semibold tracking-tight text-[#111815]">
                    Reports
                  </h1>
                  <p className="text-xs text-[#6b7570]">
                    Aggregated reliability and latency summary across all checks.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleExportJson}
                  className="rounded-lg border border-[#dce2df] bg-white px-3 py-1.5 text-xs font-medium text-[#1b2420] hover:bg-[#f7f9f8]"
                >
                  Export JSON
                </button>
              </div>

              <div className="overflow-hidden rounded-xl border border-[#e5eae7] bg-white shadow-[0_1px_2px_rgba(16,24,40,0.03)]">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[#e5eae7] bg-[#f7f9f8] text-[11px] uppercase tracking-wider text-[#64706a]">
                      <tr>
                        <th className="px-4 py-3 font-medium">Service</th>
                        <th className="px-4 py-3 font-medium">Checks</th>
                        <th className="px-4 py-3 font-medium">Uptime</th>
                        <th className="px-4 py-3 font-medium">Avg latency</th>
                        <th className="px-4 py-3 font-medium">p95 latency</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#eef2f0]">
                      {monitors.map((m) => {
                        const uptime = getMonitorUptimePercent(m.history);
                        const avg = getAverageLatency(m.history);
                        const p95 = getPercentileLatency(
                          m.history
                            .map((h) => h.latencyMs)
                            .filter((ms): ms is number => typeof ms === "number"),
                          95
                        );
                        return (
                          <tr key={m.id} className="hover:bg-[#fafcfb]">
                            <td className="px-4 py-3 font-medium text-[#111815]">
                              {m.name}
                            </td>
                            <td className="px-4 py-3 font-mono text-[#3f4a45]">
                              {m.history.length}
                            </td>
                            <td className="px-4 py-3 font-mono font-semibold text-[#108051]">
                              {uptime !== null ? `${uptime.toFixed(2)}%` : "—"}
                            </td>
                            <td className="px-4 py-3 font-mono text-[#3f4a45]">
                              {avg !== null ? `${avg} ms` : "—"}
                            </td>
                            <td className="px-4 py-3 font-mono text-[#3f4a45]">
                              {p95 !== null ? `${p95} ms` : "—"}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* SETTINGS VIEW */}
          {activeNav === "settings" && (
            <div className="max-w-2xl space-y-4">
              <div>
                <h1 className="text-[22px] font-semibold tracking-tight text-[#111815]">
                  Settings
                </h1>
                <p className="text-xs text-[#6b7570]">
                  Configure client-side persistence, backup JSON files, and
                  polling behavior.
                </p>
              </div>

              <div className="divide-y divide-[#eef2f0] rounded-xl border border-[#e5eae7] bg-white">
                <div className="flex items-center justify-between p-4">
                  <div>
                    <div className="text-sm font-medium text-[#111815]">
                      Automatic background polling
                    </div>
                    <div className="text-xs text-[#6b7570]">
                      Automatically probe active monitors according to their
                      configured interval.
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAutoPoll((prev) => !prev)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                      autoPoll
                        ? "bg-[#10915c] text-white"
                        : "border border-[#dce2df] bg-[#f7f9f8] text-[#4a5550]"
                    }`}
                  >
                    {autoPoll ? "Enabled" : "Disabled"}
                  </button>
                </div>

                <div className="flex items-center justify-between p-4">
                  <div>
                    <div className="text-sm font-medium text-[#111815]">
                      Backup &amp; Restore Configuration
                    </div>
                    <div className="text-xs text-[#6b7570]">
                      Export or import your monitors and check history as JSON.
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={handleExportJson}
                      className="rounded-lg border border-[#dce2df] bg-white px-3 py-1.5 text-xs font-medium text-[#1b2420] hover:bg-[#f7f9f8]"
                    >
                      Export JSON
                    </button>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="rounded-lg border border-[#dce2df] bg-white px-3 py-1.5 text-xs font-medium text-[#1b2420] hover:bg-[#f7f9f8]"
                    >
                      Import JSON
                    </button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="application/json,.json"
                      onChange={handleImportFile}
                      className="hidden"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between p-4">
                  <div>
                    <div className="text-sm font-medium text-[#111815]">
                      History &amp; Defaults
                    </div>
                    <div className="text-xs text-[#6b7570]">
                      Clear recorded check logs or restore starter monitors.
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={handleClearHistory}
                      className="rounded-lg border border-[#dce2df] bg-white px-3 py-1.5 text-xs font-medium text-[#4a5550] hover:bg-[#f7f9f8]"
                    >
                      Clear History
                    </button>
                    <button
                      type="button"
                      onClick={handleResetDefaults}
                      className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100"
                    >
                      Reset Defaults
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>

      {modalOpen && (
        <MonitorModal
          initialMonitor={editingMonitor}
          onClose={() => {
            setModalOpen(false);
            setEditingMonitor(null);
          }}
          onSave={handleSaveMonitor}
        />
      )}
    </div>
  );
}
