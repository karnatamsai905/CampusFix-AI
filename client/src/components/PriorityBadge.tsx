import { AlertOctagon, AlertTriangle, Info, MinusCircle } from "lucide-react";
import type { PriorityLabel } from "../types";

interface PriorityBadgeProps {
  priority: PriorityLabel;
  urgency?: number;
}

const PRIORITY_META: Record<
  PriorityLabel,
  { label: string; className: string; Icon: typeof AlertOctagon }
> = {
  critical: {
    label: "Critical",
    className: "bg-red-50 text-red-700 ring-red-200",
    Icon: AlertOctagon,
  },
  high: {
    label: "High",
    className: "bg-orange-50 text-orange-700 ring-orange-200",
    Icon: AlertTriangle,
  },
  medium: {
    label: "Medium",
    className: "bg-amber-50 text-amber-800 ring-amber-200",
    Icon: Info,
  },
  low: {
    label: "Low",
    className: "bg-slate-100 text-slate-700 ring-slate-200",
    Icon: MinusCircle,
  },
};

export function PriorityBadge({ priority, urgency }: PriorityBadgeProps) {
  const { label, className, Icon } = PRIORITY_META[priority];
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${className}`}
    >
      <Icon className="h-3 w-3" aria-hidden="true" />
      <span>{label}</span>
      {typeof urgency === "number" && (
        <span className="opacity-75">· {urgency}/5</span>
      )}
    </span>
  );
}

