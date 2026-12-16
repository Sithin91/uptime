import { useId } from "react";
import type { CheckRecord } from "@/lib/types";

interface LatencySparklineProps {
  history: CheckRecord[];
  width?: number;
  height?: number;
}

export function LatencySparkline({
  history,
  width = 136,
  height = 34,
}: LatencySparklineProps) {
  const gradientId = useId();
  const samples = history
    .slice(0, 24)
    .reverse()
    .map((entry) => entry.latencyMs)
    .filter((ms): ms is number => typeof ms === "number");

  if (samples.length < 2) {
    return (
      <div
        style={{ width, height }}
        className="flex items-center justify-center rounded-md border border-[#e5eae7] bg-[#f7f9f8] text-[10px] text-[#7c8681]"
      >
        {samples.length === 1 ? `${samples[0]} ms` : "Awaiting data"}
      </div>
    );
  }

  const min = Math.min(...samples);
  const max = Math.max(...samples);
  const range = Math.max(1, max - min);
  const padX = 3;
  const padY = 4;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;

  const points = samples.map((value, idx) => {
    const x = padX + (idx / (samples.length - 1)) * innerW;
    const y = padY + innerH - ((value - min) / range) * innerH;
    return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)) };
  });

  const linePath = points
    .map((pt, idx) => `${idx === 0 ? "M" : "L"} ${pt.x} ${pt.y}`)
    .join(" ");

  const areaPath = `${linePath} L ${points[points.length - 1].x} ${height} L ${points[0].x} ${height} Z`;
  const lastPoint = points[points.length - 1];

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="overflow-visible rounded-md border border-[#e5eae7] bg-[#f9fbfa]"
      role="img"
      aria-label={`Latency sparkline from ${min}ms to ${max}ms`}
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#10915c" stopOpacity="0.22" />
          <stop offset="100%" stopColor="#10915c" stopOpacity="0.0" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill={`url(#${gradientId})`} />
      <path
        d={linePath}
        fill="none"
        stroke="#10915c"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle
        cx={lastPoint.x}
        cy={lastPoint.y}
        r="2.5"
        className="fill-[#10915c]"
      />
    </svg>
  );
}
