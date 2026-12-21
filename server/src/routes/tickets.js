import { Router } from "express";
import multer from "multer";
import { z } from "zod";
import { supabaseAdmin } from "../lib/supabase.js";
import { requireAdmin, requireAuth } from "../middleware/auth.js";
import { triageComplaint } from "../services/triage.js";

const router = Router();

const ALLOWED_IMAGE_MIME_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_UPLOAD_BYTES = 4 * 1024 * 1024; // 4 MB

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_UPLOAD_BYTES,
  },
  fileFilter: (req, file, cb) => {
    if (!ALLOWED_IMAGE_MIME_TYPES.has(file.mimetype)) {
      const err = new Error("Unsupported photo format. Please upload a JPEG, PNG, or WebP image.");
      err.status = 400;
      return cb(err);
    }
    return cb(null, true);
  },
});

const CreateTicketSchema = z.object({
  hostel_block: z
    .string()
    .trim()
    .min(1, "Hostel block is required.")
    .max(40, "Hostel block must be 40 characters or fewer."),
  room_no: z
    .string()
    .trim()
    .min(1, "Room number is required.")
    .max(30, "Room number must be 30 characters or fewer."),
  description: z
    .string()
    .trim()
    .min(8, "Description must be at least 8 characters long.")
    .max(1200, "Description must be 1200 characters or fewer."),
});

const UuidParamSchema = z.string().uuid("Invalid ticket ID.");

const UpdateStatusSchema = z.object({
  status: z.enum(["open", "in_progress", "resolved"], {
    message: "Status must be one of: open, in_progress, resolved.",
  }),
});

const VALID_STATUSES = new Set(["open", "in_progress", "resolved"]);
const VALID_CATEGORIES = new Set([
  "plumbing",
  "electrical",
  "internet",
  "carpentry",
  "safety",
  "cleanliness",
  "other",
]);

function escapeIlikePattern(value) {
  return value.replace(/[\\%_]/g, "\\$&");
}

function formatZodFieldErrors(error) {
  const fields = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "body";
    if (!fields[key]) {
      fields[key] = issue.message;
    }
  }
  const firstMessage = error.issues[0]?.message || "Invalid request input.";
  return { error: firstMessage, fields };
}

function computeStats(tickets) {
  const nowMs = Date.now();
  let open_count = 0;
  let in_progress_count = 0;
  let resolved_count = 0;
  let sla_overdue_count = 0;
  let likely_duplicate_count = 0;

  for (const t of tickets) {
    if (t.status === "open") open_count += 1;
    else if (t.status === "in_progress") in_progress_count += 1;
    else if (t.status === "resolved") resolved_count += 1;

    if (t.status !== "resolved") {
      const dueMs = new Date(t.sla_due_at).getTime();
      if (Number.isFinite(dueMs) && dueMs < nowMs) {
        sla_overdue_count += 1;
      }
      if (t.duplicate_of !== null) {
        likely_duplicate_count += 1;
      }
    }
  }

  return {
    open_count,
    in_progress_count,
    resolved_count,
    sla_overdue_count,
    likely_duplicate_count,
  };
}

function sortTickets(tickets) {
  return [...tickets].sort((a, b) => {
    const aResolved = a.status === "resolved" ? 1 : 0;
    const bResolved = b.status === "resolved" ? 1 : 0;
    if (aResolved !== bResolved) return aResolved - bResolved;

    if (b.urgency !== a.urgency) return b.urgency - a.urgency;

    const aDue = new Date(a.sla_due_at).getTime();
    const bDue = new Date(b.sla_due_at).getTime();
    if (aDue !== bDue) return aDue - bDue;

    return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
  });
}

async function enrichTickets(rows, { includeReporterEmail = false } = {}) {
  if (rows.length === 0) return [];

  const duplicateIds = [...new Set(rows.map((r) => r.duplicate_of).filter(Boolean))];
  const duplicateMap = new Map();

  for (const row of rows) {
    duplicateMap.set(row.id, {
      id: row.id,
      room_no: row.room_no,
      ai_summary: row.ai_summary,
      status: row.status,
    });
  }

  const missingDuplicateIds = duplicateIds.filter((id) => !duplicateMap.has(id));
  if (missingDuplicateIds.length > 0) {
    const { data: dupRows, error: dupErr } = await supabaseAdmin
      .from("tickets")
      .select("id, room_no, ai_summary, status")
      .in("id", missingDuplicateIds);

    if (dupErr) {
      console.error("[tickets] Failed to fetch duplicate references:", dupErr.message);
    } else if (dupRows) {
      for (const d of dupRows) {
        duplicateMap.set(d.id, d);
      }
    }
  }

  const emailMap = new Map();
  if (includeReporterEmail) {
    const creatorIds = [...new Set(rows.map((r) => r.created_by).filter(Boolean))];
    if (creatorIds.length > 0) {
      const { data: profiles, error: profErr } = await supabaseAdmin
        .from("profiles")
        .select("id, email")
        .in("id", creatorIds);

      if (profErr) {
        console.error("[tickets] Failed to fetch reporter emails:", profErr.message);
      } else if (profiles) {
        for (const p of profiles) {
          emailMap.set(p.id, p.email);
        }
      }
    }
  }

  return rows.map((row) => ({
    ...row,
    reporter_email: includeReporterEmail ? emailMap.get(row.created_by) ?? null : undefined,
    duplicate_ticket: row.duplicate_of ? duplicateMap.get(row.duplicate_of) ?? null : null,
  }));
}

/**
 * POST /api/tickets
 * Creates a complaint ticket after running Gemini AI triage & duplicate checks.
 */
router.post("/", requireAuth, upload.single("photo"), async (req, res, next) => {
  try {
    const parsed = CreateTicketSchema.safeParse({
      hostel_block: req.body?.hostel_block,
      room_no: req.body?.room_no,
      description: req.body?.description,
    });

    if (!parsed.success) {
      return res.status(400).json(formatZodFieldErrors(parsed.error));
    }

    const { hostel_block, room_no, description } = parsed.data;

    // Fetch up to 50 recent non-resolved tickets in the same hostel block for duplicate detection
    const { data: openTickets, error: openErr } = await supabaseAdmin
      .from("tickets")
      .select("id, room_no, ai_summary, status")
      .ilike("hostel_block", escapeIlikePattern(hostel_block))
      .neq("status", "resolved")
      .order("created_at", { ascending: false })
      .limit(50);

    if (openErr) {
      console.error("[tickets] Failed to query open tickets for duplicate check:", openErr.message);
      return res.status(500).json({ error: "Failed to check existing block tickets." });
    }

    const triage = await triageComplaint({
      hostelBlock: hostel_block,
      roomNo: room_no,
      description,
      openTickets: openTickets ?? [],
      photo: req.file,
    });

    const { data: created, error: insertErr } = await supabaseAdmin
      .from("tickets")
      .insert({
        created_by: req.user.id,
        hostel_block,
        room_no,
        description,
        category: triage.category,
        urgency: triage.urgency,
        priority_label: triage.priority_label,
        ai_summary: triage.ai_summary,
        duplicate_of: triage.duplicate_of,
        duplicate_reason: triage.duplicate_reason,
        sla_due_at: triage.sla_due_at,
        status: "open",
      })
      .select("*")
      .single();

    if (insertErr) {
      console.error("[tickets] Failed to insert ticket:", insertErr.message);
      return res.status(500).json({ error: "Failed to save ticket." });
    }

    let duplicate_ticket = null;
    if (created.duplicate_of) {
      const match = (openTickets ?? []).find((t) => t.id === created.duplicate_of);
      if (match) {
        duplicate_ticket = match;
      }
    }

    return res.status(201).json({
      ...created,
      duplicate_ticket,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * GET /api/tickets
 * Lists scoped tickets (own for students, all for admins) along with accurate server KPI stats.
 */
router.get("/", requireAuth, async (req, res, next) => {
  try {
    const isAdmin = req.role === "admin";

    let query = supabaseAdmin.from("tickets").select("*");
    if (!isAdmin) {
      query = query.eq("created_by", req.user.id);
    }

    const { data: allScopedRows, error } = await query;
    if (error) {
      console.error("[tickets] Failed to fetch tickets:", error.message);
      return res.status(500).json({ error: "Failed to load tickets." });
    }

    const scopedRows = allScopedRows ?? [];

    // KPI counts are computed over the user's scoped base set (unfiltered by query pills)
    const stats = computeStats(scopedRows);

    const statusFilter = typeof req.query.status === "string" ? req.query.status.trim() : "";
    const categoryFilter = typeof req.query.category === "string" ? req.query.category.trim() : "";
    const blockFilter =
      typeof req.query.hostel_block === "string" ? req.query.hostel_block.trim().toLowerCase() : "";

    let filtered = scopedRows;

    if (statusFilter && statusFilter !== "all") {
      if (statusFilter === "overdue") {
        const nowMs = Date.now();
        filtered = filtered.filter(
          (t) => t.status !== "resolved" && new Date(t.sla_due_at).getTime() < nowMs
        );
      } else if (statusFilter === "duplicates") {
        filtered = filtered.filter((t) => t.status !== "resolved" && t.duplicate_of !== null);
      } else if (VALID_STATUSES.has(statusFilter)) {
        filtered = filtered.filter((t) => t.status === statusFilter);
      } else {
        return res.status(400).json({
          error: "Invalid status filter. Use open, in_progress, resolved, overdue, or duplicates.",
        });
      }
    }

    if (categoryFilter && categoryFilter !== "all") {
      if (VALID_CATEGORIES.has(categoryFilter)) {
        filtered = filtered.filter((t) => t.category === categoryFilter);
      } else {
        return res.status(400).json({ error: "Invalid category filter." });
      }
    }

    if (blockFilter && blockFilter !== "all") {
      filtered = filtered.filter((t) => t.hostel_block.trim().toLowerCase() === blockFilter);
    }

    const sorted = sortTickets(filtered);
    const enriched = await enrichTickets(sorted, { includeReporterEmail: isAdmin });

    return res.json({
      tickets: enriched,
      stats,
      role: req.role,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * PATCH /api/tickets/:id/status
 * Updates a ticket's workflow status (Warden Admin only).
 */
router.patch("/:id/status", requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const idParsed = UuidParamSchema.safeParse(req.params.id);
    if (!idParsed.success) {
      return res.status(400).json({ error: "Invalid ticket ID format." });
    }

    const bodyParsed = UpdateStatusSchema.safeParse(req.body);
    if (!bodyParsed.success) {
      return res.status(400).json(formatZodFieldErrors(bodyParsed.error));
    }

    const { data: updated, error } = await supabaseAdmin
      .from("tickets")
      .update({ status: bodyParsed.data.status })
      .eq("id", idParsed.data)
      .select("*")
      .maybeSingle();

    if (error) {
      console.error("[tickets] Failed to update status:", error.message);
      return res.status(500).json({ error: "Failed to update ticket status." });
    }

    if (!updated) {
      return res.status(404).json({ error: "Ticket not found." });
    }

    const [enriched] = await enrichTickets([updated], { includeReporterEmail: true });
    return res.json(enriched);
  } catch (err) {
    return next(err);
  }
});

export default router;

