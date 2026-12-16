"use client";

import { useId } from "react";

interface StatCardProps {
  title: string;
  value: string;
  unit?: string;
  badgeText: string;
  badgeTone?: "emerald" | "amber" | "rose" | "neutral";
  series: number[];
  lineColor?: string;
}

const BADGE_CLASSES: Record<NonNullable<StatCardProps["badgeTone"]>, string> = {
  emerald: "bg-[#e8f6ef] text-[#108051]",
  amber: "bg-amber-50 text-amber-700",
  rose: "bg-rose-50 text-rose-700",
  neutral: "bg-slate-100 text-slate-600",
};

export function StatCard({
  title,
  value,
  unit,
  badgeText,
  badgeTone = "emerald",
  series,
  lineColor = "#10915c",
}: StatCardProps) {
  const gradientId = useId();

  const width = 260;
  const height = 44;
  const values = series.length >= 2 ? series : [1, 1];
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = Math.max(1e-6, max - min);

  const points = values.map((val, idx) => {
    const x = (idx / (values.length - 1)) * width;
    const y =
      max === min
        ? height * 0.55
        : 6 + (height - 12) - ((val - min) / range) * (height - 12);
    return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)) };
  });

  const linePath = points
    .map((pt, idx) => `${idx === 0 ? "M" : "L"} ${pt.x} ${pt.y}`)
    .join(" ");
  const areaPath = `${linePath} L ${width} ${height} L 0 ${height} Z`;

  return (
    <div className="flex flex-col justify-between rounded-xl border border-[#e5eae7] bg-white p-4 shadow-[0_1px_2px_rgba(16,24,40,0.03)]">
      <div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-[13px] font-medium text-[#64706a]">{title}</span>
          <span
            className={`rounded-full px-2 py-0.5 font-mono text-[11px] font-medium ${BADGE_CLASSES[badgeTone]}`}
          >
            {badgeText}
          </span>
        </div>

        <div className="mt-2.5 flex items-baseline gap-1">
          <span className="text-[28px] font-semibold leading-none tracking-tight tabular-nums text-[#111815]">
            {value}
          </span>
          {unit && (
            <span className="text-sm font-medium text-[#6b7570]">{unit}</span>
          )}
        </div>
      </div>

      <div className="mt-3 overflow-hidden">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-10 w-full overflow-visible"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={lineColor} stopOpacity="0.18" />
              <stop offset="100%" stopColor={lineColor} stopOpacity="0.0" />
            </linearGradient>
          </defs>
          <path d={areaPath} fill={`url(#${gradientId})`} />
          <path
            d={linePath}
            fill="none"
            stroke={lineColor}
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </div>
    </div>
  );
}
