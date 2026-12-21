import {
  AlertCircle,
  AlertTriangle,
  Building2,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  CopyCheck,
  Inbox,
  Loader2,
  RefreshCw,
  Send,
  Tag,
  X,
} from "lucide-react";
import { type ChangeEvent, type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { PriorityBadge } from "../components/PriorityBadge";
import { StatusBadge } from "../components/StatusBadge";
import { COLD_START_MESSAGE, createTicket, fetchTickets } from "../lib/api";
import { formatCategoryLabel, type Ticket } from "../types";

const BLOCK_SUGGESTIONS = ["Block A", "Block B", "Block C", "Block D"];
const ALLOWED_MIME_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_PHOTO_BYTES = 4 * 1024 * 1024;
const MAX_DESC_LENGTH = 1200;

function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function isTicketOverdue(ticket: Ticket): boolean {
  if (ticket.status === "resolved") return false;
  return new Date(ticket.sla_due_at).getTime() < Date.now();
}

export function StudentDashboard() {
  const [hostelBlock, setHostelBlock] = useState("");
  const [roomNo, setRoomNo] = useState("");
  const [description, setDescription] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [lastCreated, setLastCreated] = useState<Ticket | null>(null);

  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());

  const [slowSubmit, setSlowSubmit] = useState(false);
  const [slowList, setSlowList] = useState(false);

  const loadMyTickets = useCallback(async () => {
    setLoadingList(true);
    setListError(null);
    try {
      const data = await fetchTickets(undefined, setSlowList);
      setTickets(data.tickets);
    } catch (err) {
      setListError(err instanceof Error ? err.message : "Failed to load your tickets.");
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    void loadMyTickets();
  }, [loadMyTickets]);

  useEffect(() => {
    return () => {
      if (photoPreviewUrl) {
        URL.revokeObjectURL(photoPreviewUrl);
      }
    };
  }, [photoPreviewUrl]);

  const clearPhoto = () => {
    if (photoPreviewUrl) {
      URL.revokeObjectURL(photoPreviewUrl);
    }
    setPhoto(null);
    setPhotoPreviewUrl(null);
    setFileError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const handlePhotoChange = (e: ChangeEvent<HTMLInputElement>) => {
    setFileError(null);
    const file = e.target.files?.[0];
    if (!file) {
      clearPhoto();
      return;
    }

    if (!ALLOWED_MIME_TYPES.has(file.type)) {
      setFileError("Please select a JPEG, PNG, or WebP image.");
      e.target.value = "";
      return;
    }

    if (file.size > MAX_PHOTO_BYTES) {
      setFileError("Photo must be 4 MB or smaller.");
      e.target.value = "";
      return;
    }

    if (photoPreviewUrl) {
      URL.revokeObjectURL(photoPreviewUrl);
    }
    setPhoto(file);
    setPhotoPreviewUrl(URL.createObjectURL(file));
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    setFileError(null);

    const trimmedBlock = hostelBlock.trim();
    const trimmedRoom = roomNo.trim();
    const trimmedDesc = description.trim();

    if (!trimmedBlock) {
      setSubmitError("Hostel block is required.");
      return;
    }
    if (!trimmedRoom) {
      setSubmitError("Room number is required.");
      return;
    }
    if (trimmedDesc.length < 8) {
      setSubmitError("Please describe the issue in at least 8 characters.");
      return;
    }
    if (trimmedDesc.length > MAX_DESC_LENGTH) {
      setSubmitError(`Description must be ${MAX_DESC_LENGTH} characters or fewer.`);
      return;
    }

    const formData = new FormData();
    formData.append("hostel_block", trimmedBlock);
    formData.append("room_no", trimmedRoom);
    formData.append("description", trimmedDesc);
    if (photo) {
      formData.append("photo", photo);
    }

    setSubmitting(true);
    try {
      const created = await createTicket(formData, setSlowSubmit);
      setLastCreated(created);
      setHostelBlock("");
      setRoomNo("");
      setDescription("");
      clearPhoto();
      await loadMyTickets();
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : "Failed to submit complaint. Please try again."
      );
    } finally {
      setSubmitting(false);
    }
  };

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <main className="mx-auto max-w-4xl space-y-6 px-3 py-5 sm:px-6 sm:py-8">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">
          Report a Maintenance Issue
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Submit a complaint with an optional photo. Gemini AI automatically categorizes urgency,
          sets an SLA deadline, and checks for duplicates in your block.
        </p>
      </div>

      {(slowSubmit || slowList) && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-800"
        >
          <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
          <span>{COLD_START_MESSAGE}</span>
        </div>
      )}

      {/* Confirmation card after AI triage */}
      {lastCreated && (
        <section
          aria-live="polite"
          className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 sm:p-5"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <CheckCircle2
                className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700"
                aria-hidden="true"
              />
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-emerald-950">
                  Complaint submitted &amp; triaged
                </h2>
                <p className="mt-0.5 break-words text-sm text-emerald-900">
                  {lastCreated.ai_summary}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setLastCreated(null)}
              className="rounded-md p-1 text-emerald-700 transition hover:bg-emerald-100"
              aria-label="Dismiss confirmation"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-0.5 text-xs font-medium text-slate-700 ring-1 ring-inset ring-slate-200">
              <Tag className="h-3 w-3 text-slate-500" aria-hidden="true" />
              {formatCategoryLabel(lastCreated.category)}
            </span>
            <PriorityBadge priority={lastCreated.priority_label} urgency={lastCreated.urgency} />
            <span className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-0.5 text-xs font-medium text-slate-700 ring-1 ring-inset ring-slate-200">
              <Clock className="h-3 w-3 text-slate-500" aria-hidden="true" />
              SLA due {formatDateTime(lastCreated.sla_due_at)}
            </span>
          </div>

          {lastCreated.duplicate_of && (
            <div className="mt-3 flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              <CopyCheck className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
              <div className="min-w-0 break-words">
                <span className="font-semibold">Flagged as likely duplicate.</span>{" "}
                {lastCreated.duplicate_reason && <span>{lastCreated.duplicate_reason}</span>}
                {lastCreated.duplicate_ticket && (
                  <span className="mt-1 block text-amber-800">
                    Matches Room {lastCreated.duplicate_ticket.room_no}: &ldquo;
                    {lastCreated.duplicate_ticket.ai_summary}&rdquo;
                  </span>
                )}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Submission form card */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs sm:p-6">
        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          {submitError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="break-words">{submitError}</span>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="hostel-block"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                Hostel Block <span className="text-red-500">*</span>
              </label>
              <input
                id="hostel-block"
                type="text"
                maxLength={40}
                value={hostelBlock}
                onChange={(e) => setHostelBlock(e.target.value)}
                placeholder="e.g. Block A"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10 focus:outline-none"
              />
              <div className="mt-2 flex flex-wrap gap-1.5">
                {BLOCK_SUGGESTIONS.map((block) => (
                  <button
                    key={block}
                    type="button"
                    onClick={() => setHostelBlock(block)}
                    className={`rounded-md border px-2 py-0.5 text-xs font-medium transition ${
                      hostelBlock.trim().toLowerCase() === block.toLowerCase()
                        ? "border-slate-900 bg-slate-900 text-white"
                        : "border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                    }`}
                  >
                    {block}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label
                htmlFor="room-no"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                Room Number / Location <span className="text-red-500">*</span>
              </label>
              <input
                id="room-no"
                type="text"
                maxLength={30}
                value={roomNo}
                onChange={(e) => setRoomNo(e.target.value)}
                placeholder="e.g. 204 or 2nd Floor Washroom"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <label htmlFor="description" className="text-xs font-medium text-slate-700">
                Issue Description <span className="text-red-500">*</span>
              </label>
              <span
                className={`text-xs tabular-nums ${
                  description.length > MAX_DESC_LENGTH ? "text-red-600" : "text-slate-400"
                }`}
              >
                {description.length}/{MAX_DESC_LENGTH}
              </span>
            </div>
            <textarea
              id="description"
              rows={4}
              maxLength={MAX_DESC_LENGTH}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe what happened, when it started, and any safety risks (e.g., water leaking onto an electrical socket)…"
              className="w-full resize-y rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10 focus:outline-none"
            />
          </div>

          <div>
            <span className="mb-1.5 block text-xs font-medium text-slate-700">
              Photo Attachment <span className="font-normal text-slate-400">(optional · JPEG, PNG, WebP · max 4 MB)</span>
            </span>

            {!photoPreviewUrl ? (
              <label className="flex cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 bg-slate-50/70 px-4 py-4 text-center transition hover:border-slate-400 hover:bg-slate-50">
                <Camera className="h-5 w-5 text-slate-400" aria-hidden="true" />
                <span className="mt-1.5 text-xs font-medium text-slate-700">
                  Tap to attach a photo
                </span>
                <span className="mt-0.5 text-[11px] text-slate-500">
                  Helps AI assess severity faster
                </span>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handlePhotoChange}
                  className="sr-only"
                />
              </label>
            ) : (
              <div className="flex items-start gap-3 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                <img
                  src={photoPreviewUrl}
                  alt="Attached complaint preview"
                  className="h-16 w-16 shrink-0 rounded-md border border-slate-200 object-cover"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium text-slate-800">{photo?.name}</p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    {photo ? `${(photo.size / 1024 / 1024).toFixed(2)} MB` : ""}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={clearPhoto}
                  className="inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Remove</span>
                </button>
              </div>
            )}

            {fileError && (
              <p role="alert" className="mt-1.5 text-xs text-red-600">
                {fileError}
              </p>
            )}
          </div>

          <div className="flex flex-col gap-2 pt-1 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-slate-500">
              AI triage runs live when you submit and assigns a priority SLA.
            </p>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Triaging with AI…</span>
                </>
              ) : (
                <>
                  <Send className="h-4 w-4" aria-hidden="true" />
                  <span>Submit Complaint</span>
                </>
              )}
            </button>
          </div>
        </form>
      </section>

      {/* My Submitted Tickets */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900 sm:text-lg">
              My Submitted Tickets
            </h2>
            <p className="text-xs text-slate-500">
              {tickets.length} {tickets.length === 1 ? "ticket" : "tickets"} recorded
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadMyTickets()}
            disabled={loadingList}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loadingList ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            <span>Refresh</span>
          </button>
        </div>

        {listError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="break-words">{listError}</span>
          </div>
        )}

        {loadingList && tickets.length === 0 ? (
          <div className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white py-12 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            <span>Loading your tickets…</span>
          </div>
        ) : tickets.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white px-4 py-12 text-center">
            <Inbox className="h-8 w-8 text-slate-300" aria-hidden="true" />
            <p className="mt-2 text-sm font-medium text-slate-700">No complaints submitted yet</p>
            <p className="mt-1 max-w-sm text-xs text-slate-500">
              Once you submit an issue above, its AI-assigned priority, SLA deadline, and status
              updates will appear here.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {tickets.map((ticket) => {
              const overdue = isTicketOverdue(ticket);
              const expanded = expandedIds.has(ticket.id);

              return (
                <article
                  key={ticket.id}
                  className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs"
                >
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <StatusBadge status={ticket.status} />
                        <PriorityBadge
                          priority={ticket.priority_label}
                          urgency={ticket.urgency}
                        />
                        <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700 ring-1 ring-inset ring-slate-200">
                          {formatCategoryLabel(ticket.category)}
                        </span>
                        {overdue && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-red-600 px-2 py-0.5 text-[11px] font-medium text-white">
                            <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                            Overdue
                          </span>
                        )}
                      </div>

                      <h3 className="mt-2 break-words text-sm font-semibold text-slate-900 sm:text-base">
                        {ticket.ai_summary}
                      </h3>

                      <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                        <span className="inline-flex items-center gap-1">
                          <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
                          {ticket.hostel_block} · Room {ticket.room_no}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 ${
                            overdue ? "font-medium text-red-600" : ""
                          }`}
                        >
                          <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                          SLA due {formatDateTime(ticket.sla_due_at)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {ticket.duplicate_of && (
                    <div className="mt-3 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                      <CopyCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" aria-hidden="true" />
                      <div className="min-w-0 break-words">
                        <span className="font-medium">Possible duplicate:</span>{" "}
                        {ticket.duplicate_reason || "Matches an active issue in this block."}
                        {ticket.duplicate_ticket && (
                          <span className="mt-0.5 block text-amber-800">
                            Linked to Room {ticket.duplicate_ticket.room_no} —{" "}
                            {ticket.duplicate_ticket.ai_summary}
                          </span>
                        )}
                      </div>
                    </div>
                  )}

                  <div className="mt-3 border-t border-slate-100 pt-2.5">
                    <button
                      type="button"
                      onClick={() => toggleExpand(ticket.id)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 transition hover:text-slate-900"
                    >
                      {expanded ? (
                        <>
                          <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Hide full description</span>
                        </>
                      ) : (
                        <>
                          <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>View full description</span>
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
      </section>
    </main>
  );
}

