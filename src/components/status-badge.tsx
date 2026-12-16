import type { CheckStatus } from "@/lib/types";

export type DisplayStatus = CheckStatus | "paused" | "pending";

interface StatusBadgeProps {
  status: DisplayStatus;
  checking?: boolean;
  compact?: boolean;
}

const STATUS_STYLES: Record<
  DisplayStatus,
  { label: string; dot: string; badge: string }
> = {
  up: {
    label: "Operational",
    dot: "bg-[#19a96c]",
    badge: "border-[#c7ebd9] bg-[#e8f6ef] text-[#10784d]",
  },
  degraded: {
    label: "Degraded",
    dot: "bg-[#e79a23]",
    badge: "border-amber-200 bg-amber-50 text-amber-800",
  },
  down: {
    label: "Outage",
    dot: "bg-[#e14d43]",
    badge: "border-rose-200 bg-rose-50 text-rose-700",
  },
  paused: {
    label: "Paused",
    dot: "bg-slate-400",
    badge: "border-slate-200 bg-slate-100 text-slate-600",
  },
  pending: {
    label: "Pending",
    dot: "bg-sky-500",
    badge: "border-sky-200 bg-sky-50 text-sky-700",
  },
};

export function StatusBadge({
  status,
  checking = false,
  compact = false,
}: StatusBadgeProps) {
  const style = STATUS_STYLES[status];

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border font-medium ${style.badge} ${
        compact ? "px-2 py-0.5 text-[11px]" : "px-2.5 py-0.5 text-xs"
      }`}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${
          checking ? "animate-ping bg-[#10915c]" : style.dot
        }`}
      />
      <span>{checking ? "Checking..." : style.label}</span>
    </span>
  );
}
