"use client";

import { useState } from "react";
import {
  formatTimestamp,
  getMonitorUptimePercent,
} from "@/lib/monitor-utils";
import type { CheckRecord, Monitor } from "@/lib/types";

interface UptimeTimelineCardProps {
  monitors: Monitor[];
  onSelectMonitor: (monitor: Monitor) => void;
}

const SLOTS = 42;

const BAR_CLASS: Record<CheckRecord["status"], string> = {
  up: "bg-[#19a96c] hover:bg-[#128956]",
  degraded: "bg-[#e79a23] hover:bg-[#cf8414]",
  down: "bg-[#e14d43] hover:bg-[#c53a30]",
};

export function UptimeTimelineCard({
  monitors,
  onSelectMonitor,
}: UptimeTimelineCardProps) {
  const [hovered, setHovered] = useState<{
    monitorName: string;
    record: CheckRecord;
  } | null>(null);

  return (
    <div className="rounded-xl border border-[#e5eae7] bg-white p-5 shadow-[0_1px_2px_rgba(16,24,40,0.03)]">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-[15px] font-semibold text-[#111815]">
            Uptime · recent checks
          </h2>
          {hovered && (
            <span className="rounded-md bg-[#161a19] px-2 py-0.5 font-mono text-[11px] text-white">
              {hovered.monitorName} · {formatTimestamp(hovered.record.checkedAt)} ·{" "}
              {hovered.record.status.toUpperCase()}
              {hovered.record.latencyMs !== null
                ? ` · ${hovered.record.latencyMs}ms`
                : ""}
            </span>
          )}
        </div>

        <div className="flex items-center gap-3.5 text-xs text-[#5d6863]">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-[2px] bg-[#19a96c]" />
            Operational
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-[2px] bg-[#e79a23]" />
            Degraded
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-[2px] bg-[#e14d43]" />
            Outage
          </span>
        </div>
      </div>

      {monitors.length === 0 ? (
        <div className="py-8 text-center text-xs text-[#6b7570]">
          Add a service to view its segmented uptime history.
        </div>
      ) : (
        <div className="space-y-3" onMouseLeave={() => setHovered(null)}>
          {monitors.map((monitor) => {
            const uptime = getMonitorUptimePercent(monitor.history);
            const recent = monitor.history.slice(0, SLOTS).reverse();
            const emptyCount = Math.max(0, SLOTS - recent.length);

            return (
              <div
                key={monitor.id}
                className="grid grid-cols-[130px_1fr_64px] items-center gap-3 sm:grid-cols-[150px_1fr_72px]"
              >
                <button
                  type="button"
                  onClick={() => onSelectMonitor(monitor)}
                  className="truncate text-left text-[13px] font-medium text-[#1b2420] transition hover:text-[#10915c]"
                  title={monitor.url}
                >
                  {monitor.name}
                </button>

                <div className="flex h-6 items-center gap-[2.5px]">
                  {Array.from({ length: emptyCount }).map((_, idx) => (
                    <span
                      key={`empty-${monitor.id}-${idx}`}
                      className="h-5 flex-1 rounded-[2px] bg-[#eef2f0]"
                    />
                  ))}
                  {recent.map((record) => (
                    <button
                      key={record.id}
                      type="button"
                      onMouseEnter={() =>
                        setHovered({ monitorName: monitor.name, record })
                      }
                      onFocus={() =>
                        setHovered({ monitorName: monitor.name, record })
                      }
                      className={`h-6 flex-1 rounded-[2px] transition ${BAR_CLASS[record.status]}`}
                      aria-label={`${monitor.name} ${record.status} at ${formatTimestamp(record.checkedAt)}`}
                    />
                  ))}
                </div>

                <div className="text-right font-mono text-xs font-medium tabular-nums text-[#3f4a45]">
                  {uptime !== null ? `${uptime.toFixed(2)}%` : "—"}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
