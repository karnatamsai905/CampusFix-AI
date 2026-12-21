import { CheckCircle2, CircleDot, Loader2 } from "lucide-react";
import type { TicketStatus } from "../types";

interface StatusBadgeProps {
  status: TicketStatus;
}

const STATUS_META: Record<
  TicketStatus,
  { label: string; className: string; Icon: typeof CircleDot }
> = {
  open: {
    label: "Open",
    className: "bg-indigo-50 text-indigo-700 ring-indigo-200",
    Icon: CircleDot,
  },
  in_progress: {
    label: "In Progress",
    className: "bg-blue-50 text-blue-700 ring-blue-200",
    Icon: Loader2,
  },
  resolved: {
    label: "Resolved",
    className: "bg-emerald-50 text-emerald-700 ring-emerald-200",
    Icon: CheckCircle2,
  },
};

export function StatusBadge({ status }: StatusBadgeProps) {
  const { label, className, Icon } = STATUS_META[status];
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${className}`}
    >
      <Icon
        className={`h-3 w-3 ${status === "in_progress" ? "animate-spin" : ""}`}
        aria-hidden="true"
      />
      <span>{label}</span>
    </span>
  );
}

