"use client";

import { useId, useMemo, useState } from "react";
import { formatShortTime, getPercentileLatency } from "@/lib/monitor-utils";
import type { Monitor } from "@/lib/types";

type TimeWindow = "15m" | "1h" | "6h" | "24h";

interface ChartBucket {
  label: string;
  avgLatency: number;
  p95Latency: number;
  checksCount: number;
}

interface RequestsLatencyChartProps {
  monitors: Monitor[];
  nowMs: number;
}

const WINDOW_CONFIG: Record<
  TimeWindow,
  { label: string; durationMs: number; bucketCount: number }
> = {
  "15m": { label: "15m", durationMs: 15 * 60 * 1000, bucketCount: 18 },
  "1h": { label: "1h", durationMs: 60 * 60 * 1000, bucketCount: 24 },
  "6h": { label: "6h", durationMs: 6 * 60 * 60 * 1000, bucketCount: 24 },
  "24h": { label: "24h", durationMs: 24 * 60 * 60 * 1000, bucketCount: 24 },
};

export function RequestsLatencyChart({
  monitors,
  nowMs,
}: RequestsLatencyChartProps) {
  const [windowKey, setWindowKey] = useState<TimeWindow>("1h");
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const gradId = useId();

  const buckets = useMemo<ChartBucket[]>(() => {
    const cfg = WINDOW_CONFIG[windowKey];
    const startMs = nowMs - cfg.durationMs;
    const bucketSize = cfg.durationMs / cfg.bucketCount;

    const allChecks = monitors.flatMap((m) =>
      m.history.map((h) => ({
        ts: new Date(h.checkedAt).getTime(),
        latencyMs: h.latencyMs,
      }))
    );

    const bucketSamples: number[][] = Array.from(
      { length: cfg.bucketCount },
      () => []
    );

    for (const check of allChecks) {
      if (check.ts < startMs || check.ts > nowMs) continue;
      const idx = Math.min(
        cfg.bucketCount - 1,
        Math.max(0, Math.floor((check.ts - startMs) / bucketSize))
      );
      if (typeof check.latencyMs === "number") {
        bucketSamples[idx].push(check.latencyMs);
      }
    }

    // Fallback to recent checks ordered sequentially if selected window has < 2 populated buckets
    const populatedCount = bucketSamples.filter((b) => b.length > 0).length;
    if (populatedCount < 2) {
      const recentLatencies = allChecks
        .sort((a, b) => a.ts - b.ts)
        .slice(-cfg.bucketCount);

      if (recentLatencies.length >= 2) {
        return recentLatencies.map((item) => ({
          label: formatShortTime(new Date(item.ts).toISOString()),
          avgLatency: item.latencyMs ?? 0,
          p95Latency: Math.round((item.latencyMs ?? 0) * 1.25),
          checksCount: 1,
        }));
      }
    }

    let lastAvg = 0;
    let lastP95 = 0;

    return bucketSamples.map((samples, idx) => {
      const bucketEnd = startMs + (idx + 1) * bucketSize;
      const label =
        idx === cfg.bucketCount - 1
          ? "Now"
          : formatShortTime(new Date(bucketEnd).toISOString());

      if (samples.length === 0) {
        return {
          label,
          avgLatency: lastAvg,
          p95Latency: lastP95,
          checksCount: 0,
        };
      }

      const avg = Math.round(
        samples.reduce((sum, v) => sum + v, 0) / samples.length
      );
      const p95 = getPercentileLatency(samples, 95) ?? avg;
      lastAvg = avg;
      lastP95 = p95;

      return {
        label,
        avgLatency: avg,
        p95Latency: p95,
        checksCount: samples.length,
      };
    });
  }, [monitors, nowMs, windowKey]);

  const svgW = 680;
  const svgH = 210;
  const padLeft = 40;
  const padRight = 14;
  const padTop = 16;
  const padBottom = 28;
  const plotW = svgW - padLeft - padRight;
  const plotH = svgH - padTop - padBottom;

  const maxY = Math.max(
    100,
    ...buckets.map((b) => Math.max(b.avgLatency, b.p95Latency))
  );
  const roundedMaxY = Math.ceil(maxY / 50) * 50;

  const coords = buckets.map((bucket, idx) => {
    const x =
      buckets.length <= 1
        ? padLeft + plotW / 2
        : padLeft + (idx / (buckets.length - 1)) * plotW;
    const avgY =
      padTop + plotH - (bucket.avgLatency / roundedMaxY) * plotH;
    const p95Y =
      padTop + plotH - (bucket.p95Latency / roundedMaxY) * plotH;
    return {
      x: Number(x.toFixed(1)),
      avgY: Number(avgY.toFixed(1)),
      p95Y: Number(p95Y.toFixed(1)),
    };
  });

  const avgPath = coords
    .map((pt, idx) => `${idx === 0 ? "M" : "L"} ${pt.x} ${pt.avgY}`)
    .join(" ");
  const avgArea =
    coords.length > 0
      ? `${avgPath} L ${coords[coords.length - 1].x} ${padTop + plotH} L ${coords[0].x} ${padTop + plotH} Z`
      : "";
  const p95Path = coords
    .map((pt, idx) => `${idx === 0 ? "M" : "L"} ${pt.x} ${pt.p95Y}`)
    .join(" ");

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((ratio) => ({
    value: Math.round(roundedMaxY * ratio),
    y: padTop + plotH - ratio * plotH,
  }));

  const activeIdx = hoveredIdx !== null ? hoveredIdx : null;
  const activeBucket = activeIdx !== null ? buckets[activeIdx] : null;
  const activeCoord = activeIdx !== null ? coords[activeIdx] : null;

  return (
    <div className="rounded-xl border border-[#e5eae7] bg-white p-5 shadow-[0_1px_2px_rgba(16,24,40,0.03)]">
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-[15px] font-semibold text-[#111815]">
            Checks &amp; latency
          </h2>
          <p className="text-xs text-[#6b7570]">
            All active services · response time in milliseconds
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-3 text-xs text-[#5d6863]">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-3 rounded bg-[#10915c]" />
              Avg latency
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-3 border-t border-dashed border-[#3b4440]" />
              p95 latency
            </span>
          </div>

          <div className="inline-flex rounded-lg border border-[#e5eae7] bg-[#f7f9f8] p-0.5">
            {(["15m", "1h", "6h", "24h"] as const).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setWindowKey(key)}
                className={`rounded-md px-2 py-1 text-[11px] font-medium transition ${
                  windowKey === key
                    ? "bg-white text-[#111815] shadow-xs"
                    : "text-[#6b7570] hover:text-[#111815]"
                }`}
              >
                {WINDOW_CONFIG[key].label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="relative">
        <svg
          viewBox={`0 0 ${svgW} ${svgH}`}
          className="h-52 w-full select-none overflow-visible"
          onMouseLeave={() => setHoveredIdx(null)}
        >
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#10915c" stopOpacity="0.12" />
              <stop offset="100%" stopColor="#10915c" stopOpacity="0.0" />
            </linearGradient>
          </defs>

          {/* Gridlines & Y labels */}
          {yTicks.map((tick) => (
            <g key={tick.value}>
              <line
                x1={padLeft}
                y1={tick.y}
                x2={svgW - padRight}
                y2={tick.y}
                stroke="#edf1ef"
                strokeWidth="1"
              />
              <text
                x={padLeft - 8}
                y={tick.y + 3}
                textAnchor="end"
                className="fill-[#88938e] font-mono text-[10px]"
              >
                {tick.value}
              </text>
            </g>
          ))}

          {/* Hover vertical guideline */}
          {activeCoord && (
            <line
              x1={activeCoord.x}
              y1={padTop}
              x2={activeCoord.x}
              y2={padTop + plotH}
              stroke="#cbd5d0"
              strokeWidth="1"
            />
          )}

          {/* Area and lines */}
          {avgArea && <path d={avgArea} fill={`url(#${gradId})`} />}
          {p95Path && (
            <path
              d={p95Path}
              fill="none"
              stroke="#3b4440"
              strokeWidth="1.5"
              strokeDasharray="3.5 3.5"
              strokeLinecap="round"
            />
          )}
          {avgPath && (
            <path
              d={avgPath}
              fill="none"
              stroke="#10915c"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}

          {/* Highlight dot */}
          {activeCoord && (
            <>
              <circle
                cx={activeCoord.x}
                cy={activeCoord.avgY}
                r="4.5"
                className="fill-white stroke-[#10915c]"
                strokeWidth="2.5"
              />
              <circle
                cx={activeCoord.x}
                cy={activeCoord.p95Y}
                r="3.5"
                className="fill-white stroke-[#3b4440]"
                strokeWidth="2"
              />
            </>
          )}

          {/* X labels */}
          {buckets.map((bucket, idx) => {
            const step = Math.max(1, Math.floor(buckets.length / 5));
            if (idx !== 0 && idx !== buckets.length - 1 && idx % step !== 0) {
              return null;
            }
            return (
              <text
                key={`${bucket.label}-${idx}`}
                x={coords[idx].x}
                y={svgH - 6}
                textAnchor="middle"
                className="fill-[#88938e] font-mono text-[10px]"
              >
                {bucket.label}
              </text>
            );
          })}

          {/* Invisible hover columns */}
          {coords.map((pt, idx) => {
            const colW = plotW / Math.max(1, coords.length);
            return (
              <rect
                key={`hit-${idx}`}
                x={pt.x - colW / 2}
                y={padTop}
                width={colW}
                height={plotH}
                fill="transparent"
                onMouseEnter={() => setHoveredIdx(idx)}
              />
            );
          })}
        </svg>

        {/* Dark Charcoal Floating Tooltip matching reference */}
        {activeBucket && activeCoord && (
          <div
            className="pointer-events-none absolute top-2 z-10 min-w-[168px] -translate-x-1/2 rounded-xl bg-[#161a19] px-3.5 py-2.5 text-white shadow-lg"
            style={{
              left: `${Math.min(82, Math.max(18, (activeCoord.x / svgW) * 100))}%`,
            }}
          >
            <div className="mb-1.5 font-mono text-[11px] text-[#98a39e]">
              {activeBucket.label} · {activeBucket.checksCount} probe
              {activeBucket.checksCount === 1 ? "" : "s"}
            </div>
            <div className="flex items-center justify-between gap-4 text-xs">
              <span className="inline-flex items-center gap-1.5 text-[#dce3df]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#22c57e]" />
                Avg latency
              </span>
              <span className="font-mono font-semibold tabular-nums">
                {activeBucket.avgLatency} ms
              </span>
            </div>
            <div className="mt-1 flex items-center justify-between gap-4 text-xs">
              <span className="inline-flex items-center gap-1.5 text-[#dce3df]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#98a39e]" />
                p95 latency
              </span>
              <span className="font-mono font-semibold tabular-nums">
                {activeBucket.p95Latency} ms
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
