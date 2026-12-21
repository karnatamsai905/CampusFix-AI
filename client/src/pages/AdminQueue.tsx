import {
  AlertCircle,
  AlertTriangle,
  Building2,
  ChevronDown,
  ChevronUp,
  Clock,
  CopyCheck,
  Filter,
  Inbox,
  Loader2,
  Mail,
  RefreshCw,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { PriorityBadge } from "../components/PriorityBadge";
import { StatusBadge } from "../components/StatusBadge";
import { COLD_START_MESSAGE, fetchTickets, updateTicketStatus } from "../lib/api";
import {
  formatCategoryLabel,
  TICKET_CATEGORIES,
  type Ticket,
  type TicketStats,
  type TicketStatus,
} from "../types";

type QueueFilterPill = "all" | "open" | "in_progress" | "resolved" | "overdue" | "duplicates";

const STATUS_PILLS: { id: QueueFilterPill; label: string }[] = [
  { id: "all", label: "All" },
  { id: "open", label: "Open" },
  { id: "in_progress", label: "In Progress" },
  { id: "resolved", label: "Resolved" },
  { id: "overdue", label: "Overdue" },
  { id: "duplicates", label: "Duplicates" },
];

const EMPTY_STATS: TicketStats = {
  open_count: 0,
  in_progress_count: 0,
  resolved_count: 0,
  sla_overdue_count: 0,
  likely_duplicate_count: 0,
};

function formatDuration(ms: number): string {
  const totalMinutes = Math.max(1, Math.floor(ms / 60000));
  if (totalMinutes < 60) {
    return `${totalMinutes}m`;
  }
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hours < 48) {
    return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
  }
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return remHours > 0 ? `${days}d ${remHours}h` : `${days}d`;
}

function getSlaBadgeInfo(ticket: Ticket, nowMs: number) {
  const dueMs = new Date(ticket.sla_due_at).getTime();
  if (ticket.status === "resolved") {
    return {
      overdue: false,
      label: `Resolved · SLA ${new Date(ticket.sla_due_at).toLocaleString(undefined, {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })}`,
    };
  }

  const diffMs = dueMs - nowMs;
  if (diffMs < 0) {
    return {
      overdue: true,
      label: `OVERDUE by ${formatDuration(Math.abs(diffMs))}`,
    };
  }
  return {
    overdue: false,
    label: `Due in ${formatDuration(diffMs)}`,
  };
}

export function AdminQueue() {
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [stats, setStats] = useState<TicketStats>(EMPTY_STATS);
  const [knownBlocks, setKnownBlocks] = useState<string[]>([]);

  const [statusFilter, setStatusFilter] = useState<QueueFilterPill>("all");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [blockFilter, setBlockFilter] = useState<string>("all");

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [slowRequest, setSlowRequest] = useState(false);

  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [savingIds, setSavingIds] = useState<Set<string>>(new Set());
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Update live SLA countdowns every 30 seconds
  useEffect(() => {
    const interval = setInterval(() => setNowMs(Date.now()), 30000);
    return () => clearInterval(interval);
  }, []);

  const loadQueue = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchTickets(
        {
          status: statusFilter,
          category: categoryFilter,
          hostel_block: blockFilter,
        },
        setSlowRequest
      );
      setTickets(data.tickets);
      setStats(data.stats);
      setNowMs(Date.now());

      // Accumulate known hostel blocks so dropdown stays usable even when filtered
      setKnownBlocks((prev) => {
        const merged = new Map<string, string>();
        for (const b of prev) {
          merged.set(b.trim().toLowerCase(), b);
        }
        for (const t of data.tickets) {
          const key = t.hostel_block.trim().toLowerCase();
          if (!merged.has(key)) {
            merged.set(key, t.hostel_block.trim());
          }
        }
        return [...merged.values()].sort((a, b) => a.localeCompare(b));
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load admin queue.");
    } finally {
      setLoading(false);
    }
  }, [statusFilter, categoryFilter, blockFilter]);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  const blockOptions = useMemo(() => knownBlocks, [knownBlocks]);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleStatusChange = async (ticket: Ticket, nextStatus: TicketStatus) => {
    if (nextStatus === ticket.status) return;

    const previousTickets = tickets;
    setRowErrors((prev) => {
      const copy = { ...prev };
      delete copy[ticket.id];
      return copy;
    });

    // Optimistic update
    setTickets((prev) =>
      prev.map((t) => (t.id === ticket.id ? { ...t, status: nextStatus } : t))
    );
    setSavingIds((prev) => {
      const next = new Set(prev);
      next.add(ticket.id);
      return next;
    });

    try {
      await updateTicketStatus(ticket.id, nextStatus, setSlowRequest);
      // Reload from server to keep priority ordering and KPI stats authoritative
      await loadQueue();
    } catch (err) {
      // Roll back optimistic status change on failure
      setTickets(previousTickets);
      setRowErrors((prev) => ({
        ...prev,
        [ticket.id]:
          err instanceof Error ? err.message : "Could not update ticket status.",
      }));
    } finally {
      setSavingIds((prev) => {
        const next = new Set(prev);
        next.delete(ticket.id);
        return next;
      });
    }
  };

  return (
    <main className="mx-auto max-w-6xl space-y-5 px-3 py-5 sm:px-6 sm:py-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">
            Warden Triage Queue
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Active tickets sorted by AI urgency and nearest SLA deadline.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadQueue()}
          disabled={loading}
          className="inline-flex w-fit items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
            aria-hidden="true"
          />
          <span>Refresh Queue</span>
        </button>
      </div>

      {slowRequest && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-800"
        >
          <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
          <span>{COLD_START_MESSAGE}</span>
        </div>
      )}

      {/* KPI Cards */}
      <section aria-label="Queue summary metrics" className="space-y-2.5">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Open</p>
            <div className="mt-1.5 flex items-baseline justify-between gap-2">
              <span className="text-3xl font-semibold tabular-nums text-indigo-700">
                {stats.open_count}
              </span>
              <span className="text-xs text-slate-500">awaiting action</span>
            </div>
          </div>

          <div
            className={`rounded-xl border p-4 shadow-xs ${
              stats.sla_overdue_count > 0
                ? "border-red-200 bg-red-50/60"
                : "border-slate-200 bg-white"
            }`}
          >
            <p
              className={`text-xs font-medium uppercase tracking-wide ${
                stats.sla_overdue_count > 0 ? "text-red-700" : "text-slate-500"
              }`}
            >
              SLA Overdue
            </p>
            <div className="mt-1.5 flex items-baseline justify-between gap-2">
              <span
                className={`text-3xl font-semibold tabular-nums ${
                  stats.sla_overdue_count > 0 ? "text-red-700" : "text-slate-900"
                }`}
              >
                {stats.sla_overdue_count}
              </span>
              <span
                className={`text-xs ${
                  stats.sla_overdue_count > 0 ? "text-red-600" : "text-slate-500"
                }`}
              >
                past deadline
              </span>
            </div>
          </div>

          <div
            className={`rounded-xl border p-4 shadow-xs ${
              stats.likely_duplicate_count > 0
                ? "border-amber-200 bg-amber-50/60"
                : "border-slate-200 bg-white"
            }`}
          >
            <p
              className={`text-xs font-medium uppercase tracking-wide ${
                stats.likely_duplicate_count > 0 ? "text-amber-800" : "text-slate-500"
              }`}
            >
              Likely Duplicates
            </p>
            <div className="mt-1.5 flex items-baseline justify-between gap-2">
              <span
                className={`text-3xl font-semibold tabular-nums ${
                  stats.likely_duplicate_count > 0 ? "text-amber-800" : "text-slate-900"
                }`}
              >
                {stats.likely_duplicate_count}
              </span>
              <span
                className={`text-xs ${
                  stats.likely_duplicate_count > 0 ? "text-amber-700" : "text-slate-500"
                }`}
              >
                active matches
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-xs text-slate-600">
          <span>
            In Progress:{" "}
            <strong className="font-semibold tabular-nums text-blue-700">
              {stats.in_progress_count}
            </strong>
          </span>
          <span>
            Resolved:{" "}
            <strong className="font-semibold tabular-nums text-emerald-700">
              {stats.resolved_count}
            </strong>
          </span>
        </div>
      </section>

      {/* Filter Bar */}
      <section className="rounded-xl border border-slate-200 bg-white p-3 shadow-xs sm:p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter by status">
            {STATUS_PILLS.map((pill) => {
              const active = statusFilter === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setStatusFilter(pill.id)}
                  className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                    active
                      ? "bg-slate-900 text-white"
                      : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                  }`}
                >
                  {pill.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
              <Filter className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="sr-only sm:not-sr-only">Filters:</span>
            </div>
            <select
              aria-label="Filter by category"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10 focus:outline-none"
            >
              <option value="all">All Categories</option>
              {TICKET_CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by hostel block"
              value={blockFilter}
              onChange={(e) => setBlockFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10 focus:outline-none"
            >
              <option value="all">All Blocks</option>
              {blockOptions.map((block) => (
                <option key={block} value={block}>
                  {block}
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="break-words">{error}</span>
        </div>
      )}

      {/* Ticket Queue */}
      {loading && tickets.length === 0 ? (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white py-14 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          <span>Loading triage queue…</span>
        </div>
      ) : tickets.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white px-4 py-14 text-center">
          <Inbox className="h-8 w-8 text-slate-300" aria-hidden="true" />
          <p className="mt-2 text-sm font-medium text-slate-700">
            No tickets match the current filters
          </p>
          <p className="mt-1 max-w-sm text-xs text-slate-500">
            Try switching back to &ldquo;All&rdquo; or clearing the category and block filters.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {tickets.map((ticket) => {
            const sla = getSlaBadgeInfo(ticket, nowMs);
            const expanded = expandedIds.has(ticket.id);
            const saving = savingIds.has(ticket.id);
            const rowError = rowErrors[ticket.id];

            return (
              <article
                key={ticket.id}
                className={`rounded-xl border bg-white p-4 shadow-xs transition sm:p-5 ${
                  sla.overdue ? "border-red-200 ring-1 ring-red-100" : "border-slate-200"
                }`}
              >
                <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <PriorityBadge
                        priority={ticket.priority_label}
                        urgency={ticket.urgency}
                      />
                      <StatusBadge status={ticket.status} />
                      <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700 ring-1 ring-inset ring-slate-200">
                        {formatCategoryLabel(ticket.category)}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ${
                          sla.overdue
                            ? "bg-red-600 text-white"
                            : ticket.status === "resolved"
                              ? "bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200"
                              : "bg-slate-50 text-slate-700 ring-1 ring-inset ring-slate-200"
                        }`}
                      >
                        {sla.overdue ? (
                          <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                        ) : (
                          <Clock className="h-3 w-3" aria-hidden="true" />
                        )}
                        <span>{sla.label}</span>
                      </span>
                    </div>

                    <h2 className="mt-2.5 break-words text-sm font-semibold text-slate-900 sm:text-base">
                      {ticket.ai_summary}
                    </h2>

                    <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                      <span className="inline-flex items-center gap-1">
                        <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
                        {ticket.hostel_block} · Room {ticket.room_no}
                      </span>
                      {ticket.reporter_email && (
                        <span className="inline-flex min-w-0 items-center gap-1 break-all">
                          <Mail className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>{ticket.reporter_email}</span>
                        </span>
                      )}
                    </div>

                    {ticket.duplicate_of && (
                      <div className="mt-3 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                        <CopyCheck
                          className="mt-0.5 h-4 w-4 shrink-0 text-amber-700"
                          aria-hidden="true"
                        />
                        <div className="min-w-0 break-words">
                          <span className="font-semibold">Likely duplicate:</span>{" "}
                          {ticket.duplicate_reason ||
                            "Matches an active issue reported in this hostel block."}
                          {ticket.duplicate_ticket && (
                            <span className="mt-0.5 block text-amber-800">
                              Linked to Room {ticket.duplicate_ticket.room_no}: &ldquo;
                              {ticket.duplicate_ticket.ai_summary}&rdquo; (
                              {ticket.duplicate_ticket.status.replace("_", " ")})
                            </span>
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Status action control */}
                  <div className="flex shrink-0 flex-col gap-1.5 md:w-44 md:items-end">
                    <label
                      htmlFor={`status-${ticket.id}`}
                      className="text-[11px] font-medium uppercase tracking-wide text-slate-500"
                    >
                      Update Status
                    </label>
                    <div className="flex w-full items-center gap-2">
                      <select
                        id={`status-${ticket.id}`}
                        value={ticket.status}
                        disabled={saving}
                        onChange={(e) =>
                          void handleStatusChange(ticket, e.target.value as TicketStatus)
                        }
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-medium text-slate-900 focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        <option value="open">Open</option>
                        <option value="in_progress">In Progress</option>
                        <option value="resolved">Resolved</option>
                      </select>
                      {saving && (
                        <Loader2
                          className="h-4 w-4 shrink-0 animate-spin text-slate-500"
                          aria-label="Saving status"
                        />
                      )}
                    </div>
                    {rowError && (
                      <p role="alert" className="text-xs text-red-600 md:text-right">
                        {rowError}
                      </p>
                    )}
                  </div>
                </div>

                {/* Expandable description */}
                <div className="mt-3 border-t border-slate-100 pt-2.5">
                  <button
                    type="button"
                    onClick={() => toggleExpand(ticket.id)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 transition hover:text-slate-900"
                  >
                    {expanded ? (
                      <>
                        <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Hide description</span>
                      </>
                    ) : (
                      <>
                        <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Show full description</span>
                      </>
                    )}
                  </button>
                  {expanded && (
                    <p className="mt-2 whitespace-pre-wrap break-words text-xs leading-relaxed text-slate-600 sm:text-sm">
                      {ticket.description}
                    </p>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </main>
  );
}

