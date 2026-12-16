"use client";

import { useState } from "react";
import { formatTimestamp } from "@/lib/monitor-utils";
import type { CheckRecord } from "@/lib/types";

interface UptimeBarsProps {
  history: CheckRecord[];
  slots?: number;
}

const BAR_COLORS: Record<CheckRecord["status"], string> = {
  up: "bg-[#19a96c] hover:bg-[#128956]",
  degraded: "bg-[#e79a23] hover:bg-[#cf8414]",
  down: "bg-[#e14d43] hover:bg-[#c53a30]",
};

export function UptimeBars({ history, slots = 36 }: UptimeBarsProps) {
  const [hovered, setHovered] = useState<CheckRecord | null>(null);

  const recent = history.slice(0, slots).reverse();
  const emptyCount = Math.max(0, slots - recent.length);

  return (
    <div className="space-y-1.5">
      <div
        className="flex h-6 items-end gap-[3px]"
        onMouseLeave={() => setHovered(null)}
        aria-label="Recent check heartbeat history"
      >
        {Array.from({ length: emptyCount }).map((_, idx) => (
          <span
            key={`empty-${idx}`}
            className="h-4 flex-1 rounded-[2px] bg-[#eef2f0]"
          />
        ))}
        {recent.map((record) => (
          <button
            key={record.id}
            type="button"
            onMouseEnter={() => setHovered(record)}
            onFocus={() => setHovered(record)}
            className={`h-6 flex-1 rounded-[2px] transition-all duration-150 focus:outline-none focus:ring-1 focus:ring-[#10915c] ${BAR_COLORS[record.status]}`}
            aria-label={`${record.status} at ${formatTimestamp(record.checkedAt)}`}
          />
        ))}
      </div>

      <div className="flex min-h-[16px] items-center justify-between text-[11px] text-[#6b7570]">
        {hovered ? (
          <span className="truncate font-mono text-[#111815]">
            {formatTimestamp(hovered.checkedAt)} ·{" "}
            <span
              className={
                hovered.status === "up"
                  ? "text-[#108051]"
                  : hovered.status === "degraded"
                    ? "text-amber-700"
                    : "text-rose-700"
              }
            >
              {hovered.status.toUpperCase()}
            </span>
            {hovered.statusCode !== null ? ` · HTTP ${hovered.statusCode}` : ""}
            {hovered.latencyMs !== null ? ` · ${hovered.latencyMs}ms` : ""}
            {hovered.error ? ` · ${hovered.error}` : ""}
          </span>
        ) : (
          <>
            <span>
              {recent.length > 0 ? `Last ${recent.length} checks` : "No checks yet"}
            </span>
            <span className="text-[#8a948f]">Hover bar to inspect</span>
          </>
        )}
      </div>
    </div>
  );
}
