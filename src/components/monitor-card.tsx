"use client";

import { useState } from "react";
import {
  formatRelativeTime,
  formatTimestamp,
  getAverageLatency,
  getLatestCheck,
  getMonitorUptimePercent,
} from "@/lib/monitor-utils";
import type { Monitor } from "@/lib/types";
import { LatencySparkline } from "./latency-sparkline";
import { StatusBadge, type DisplayStatus } from "./status-badge";
import { UptimeBars } from "./uptime-bars";

interface MonitorCardProps {
  monitor: Monitor;
  isChecking: boolean;
  nowMs: number;
  autoPollEnabled: boolean;
  onCheckNow: (monitor: Monitor) => void;
  onTogglePause: (id: string) => void;
  onEdit: (monitor: Monitor) => void;
  onDelete: (id: string) => void;
}

export function MonitorCard({
  monitor,
  isChecking,
  nowMs,
  autoPollEnabled,
  onCheckNow,
  onTogglePause,
  onEdit,
  onDelete,
}: MonitorCardProps) {
  const [expanded, setExpanded] = useState(false);

  const latest = getLatestCheck(monitor);
  const uptime = getMonitorUptimePercent(monitor.history);
  const avgLatency = getAverageLatency(monitor.history);

  const displayStatus: DisplayStatus = monitor.paused
    ? "paused"
    : latest
      ? latest.status
      : "pending";

  const nextCheckInSec = (() => {
    if (monitor.paused || !autoPollEnabled) return null;
    if (!latest) return 0;
    const elapsedSec = Math.floor(
      (nowMs - new Date(latest.checkedAt).getTime()) / 1000
    );
    return Math.max(0, monitor.intervalSec - elapsedSec);
  })();

  return (
    <article className="rounded-xl border border-[#e5eae7] bg-white p-5 shadow-[0_1px_2px_rgba(16,24,40,0.03)] transition hover:border-[#cfd7d3]">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="truncate text-[15px] font-semibold text-[#111815]">
              {monitor.name}
            </h3>
            <StatusBadge status={displayStatus} checking={isChecking} />
            <span className="rounded border border-[#e5eae7] bg-[#f7f9f8] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#5d6863]">
              {monitor.method}
            </span>
            <span className="rounded border border-[#e5eae7] bg-[#f7f9f8] px-1.5 py-0.5 font-mono text-[10px] text-[#5d6863]">
              {monitor.intervalSec}s
            </span>
            <span className="rounded border border-[#e5eae7] bg-[#f7f9f8] px-1.5 py-0.5 font-mono text-[10px] text-[#5d6863]">
              expect {monitor.expectedStatus}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#6b7570]">
            <a
              href={monitor.url}
              target="_blank"
              rel="noreferrer"
              className="truncate font-mono text-[#108051] hover:underline"
            >
              {monitor.url}
            </a>
            {latest && (
              <span>Checked {formatRelativeTime(latest.checkedAt, nowMs)}</span>
            )}
            {nextCheckInSec !== null && (
              <span className="font-mono text-[11px] text-[#8a948f]">
                · next in {nextCheckInSec}s
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 lg:justify-end">
          <div className="flex items-center gap-5">
            <div className="text-right">
              <div className="text-[11px] text-[#7c8681]">Uptime</div>
              <div className="font-mono text-sm font-semibold tabular-nums text-[#111815]">
                {uptime !== null ? `${uptime.toFixed(2)}%` : "—"}
              </div>
            </div>
            <div className="text-right">
              <div className="text-[11px] text-[#7c8681]">Latency</div>
              <div className="font-mono text-sm font-semibold tabular-nums text-[#111815]">
                {latest?.latencyMs !== null && latest?.latencyMs !== undefined
                  ? `${latest.latencyMs}ms`
                  : "—"}
              </div>
              {avgLatency !== null && (
                <div className="font-mono text-[10px] text-[#8a948f]">
                  avg {avgLatency}ms
                </div>
              )}
            </div>
            <LatencySparkline history={monitor.history} />
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onCheckNow(monitor)}
              disabled={isChecking}
              className="rounded-lg border border-[#dce2df] bg-white px-2.5 py-1.5 text-xs font-medium text-[#1b2420] transition hover:bg-[#f7f9f8] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isChecking ? "Checking..." : "Check"}
            </button>
            <button
              type="button"
              onClick={() => onTogglePause(monitor.id)}
              className="rounded-lg border border-[#e5eae7] bg-[#f7f9f8] px-2.5 py-1.5 text-xs font-medium text-[#4a5550] transition hover:bg-[#eef2f0]"
            >
              {monitor.paused ? "Resume" : "Pause"}
            </button>
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                expanded
                  ? "border-[#bfe7d3] bg-[#e8f6ef] text-[#10784d]"
                  : "border-[#e5eae7] bg-[#f7f9f8] text-[#4a5550] hover:bg-[#eef2f0]"
              }`}
            >
              Logs ({monitor.history.length})
            </button>
            <button
              type="button"
              onClick={() => onEdit(monitor)}
              className="rounded-lg border border-[#e5eae7] bg-[#f7f9f8] px-2.5 py-1.5 text-xs font-medium text-[#4a5550] transition hover:bg-[#eef2f0]"
            >
              Edit
            </button>
            <button
              type="button"
              onClick={() => onDelete(monitor.id)}
              className="rounded-lg border border-[#e5eae7] bg-[#f7f9f8] px-2.5 py-1.5 text-xs font-medium text-rose-600 transition hover:border-rose-200 hover:bg-rose-50"
              aria-label={`Delete ${monitor.name}`}
            >
              Delete
            </button>
          </div>
        </div>
      </div>

      <div className="mt-4 border-t border-[#eff3f1] pt-3.5">
        <UptimeBars history={monitor.history} />
      </div>

      {latest?.error && !monitor.paused && (
        <div
          className={`mt-3 rounded-lg border px-3 py-2 font-mono text-xs ${
            latest.status === "down"
              ? "border-rose-200 bg-rose-50 text-rose-700"
              : "border-amber-200 bg-amber-50 text-amber-800"
          }`}
        >
          {latest.error}
        </div>
      )}

      {expanded && (
        <div className="mt-4 overflow-hidden rounded-lg border border-[#e5eae7] bg-[#fafcfb]">
          {monitor.history.length === 0 ? (
            <div className="px-4 py-6 text-center text-xs text-[#7c8681]">
              No check records captured yet. Click &ldquo;Check&rdquo; to run a probe.
            </div>
          ) : (
            <div className="max-h-64 overflow-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 border-b border-[#e5eae7] bg-[#f3f6f4] text-[11px] uppercase tracking-wider text-[#64706a]">
                  <tr>
                    <th className="px-3.5 py-2 font-medium">Time</th>
                    <th className="px-3.5 py-2 font-medium">Status</th>
                    <th className="px-3.5 py-2 font-medium">HTTP</th>
                    <th className="px-3.5 py-2 font-medium">Latency</th>
                    <th className="px-3.5 py-2 font-medium">Message</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#eef2f0] font-mono">
                  {monitor.history.slice(0, 15).map((entry) => (
                    <tr key={entry.id} className="hover:bg-[#f3f6f4]/60">
                      <td className="whitespace-nowrap px-3.5 py-2 text-[#3f4a45]">
                        {formatTimestamp(entry.checkedAt)}
                      </td>
                      <td className="whitespace-nowrap px-3.5 py-2">
                        <StatusBadge status={entry.status} compact />
                      </td>
                      <td className="whitespace-nowrap px-3.5 py-2 text-[#3f4a45]">
                        {entry.statusCode ?? "ERR"}
                      </td>
                      <td className="whitespace-nowrap px-3.5 py-2 text-[#3f4a45]">
                        {entry.latencyMs !== null ? `${entry.latencyMs} ms` : "—"}
                      </td>
                      <td className="max-w-xs truncate px-3.5 py-2 text-[#6b7570]">
                        {entry.error ?? "OK"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </article>
  );
}
