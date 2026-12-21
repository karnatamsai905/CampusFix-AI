import { GoogleGenAI } from "@google/genai";
import { z } from "zod";

const CATEGORIES = [
  "plumbing",
  "electrical",
  "internet",
  "carpentry",
  "safety",
  "cleanliness",
  "other",
];

const TriageSchema = z.object({
  category: z.enum(CATEGORIES),
  urgency: z
    .number()
    .int()
    .describe("Urgency score from 1 (minor inconvenience) to 5 (urgent safety hazard)"),
  ai_summary: z.string().describe("Concise single-line title under 15 words"),
  duplicate_of_ticket_id: z
    .string()
    .nullable()
    .describe("Exact UUID from openTickets if describing the same physical issue, otherwise null"),
  duplicate_reason: z
    .string()
    .nullable()
    .describe("Brief reason if duplicate_of_ticket_id is non-null, otherwise null"),
});

const triageJsonSchema = z.toJSONSchema(TriageSchema);

const PRIORITY_BY_URGENCY = {
  5: "critical",
  4: "high",
  3: "medium",
  2: "low",
  1: "low",
};

const SLA_HOURS_BY_URGENCY = {
  5: 2,
  4: 6,
  3: 24,
  2: 72,
  1: 72,
};

function clampUrgency(value) {
  const num = Number.isFinite(value) ? Math.round(value) : 3;
  return Math.max(1, Math.min(5, num));
}

function normalizeSummary(text, fallbackDescription) {
  const cleaned = (text || "").replace(/\s+/g, " ").trim();
  if (cleaned.length > 0) {
    return cleaned.slice(0, 140);
  }
  return fallbackDescription.replace(/\s+/g, " ").trim().slice(0, 140);
}

function createBadGatewayError(message, cause) {
  const err = new Error(message);
  err.status = 502;
  if (cause) {
    err.cause = cause;
  }
  return err;
}

/**
 * Calls Gemini 3.5 Flash-Lite via the Interactions API to triage a maintenance complaint
 * and deterministically enforces bounds, duplicate ticket existence, priority, and SLA math.
 */
export async function triageComplaint({ hostelBlock, roomNo, description, openTickets = [], photo }) {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw createBadGatewayError(
      "AI triage service is not configured. Set GEMINI_API_KEY in server/.env."
    );
  }

  const ai = new GoogleGenAI({ apiKey });

  const openTicketLines =
    openTickets.length > 0
      ? openTickets
          .map(
            (t) =>
              `- id: ${t.id} | room: ${t.room_no} | status: ${t.status} | summary: ${t.ai_summary}`
          )
          .join("\n")
      : "(none)";

  const prompt = [
    "You are a hostel and campus maintenance triage assistant.",
    "Analyze the student's complaint (and attached photo if provided) and return ONLY valid JSON matching the required schema.",
    "",
    "Guidelines:",
    "- Choose the single best category from: plumbing, electrical, internet, carpentry, safety, cleanliness, other.",
    "- Assign urgency integer from 1 to 5:",
    "  5 = immediate safety/fire/shock/major flooding hazard",
    "  4 = severe disruption affecting essential living/study (power outage, broken lock, major leak)",
    "  3 = moderate functional issue (AC/fan problem, slow/down Wi-Fi, clogged drain)",
    "  2 = minor inconvenience (flickering bulb, squeaky door, loose handle)",
    "  1 = cosmetic or low-impact request",
    "- Write ai_summary as a concise single-line title under 15 words (no trailing period needed).",
    "- Check if this complaint describes the SAME physical issue as one of the existing non-resolved tickets in the same hostel block listed below.",
    "  - If YES, set duplicate_of_ticket_id to that EXACT ticket UUID and provide a brief duplicate_reason.",
    "  - If NO (or uncertain), set both duplicate_of_ticket_id and duplicate_reason to null.",
    "  - Do NOT flag tickets in unrelated rooms unless the issue clearly affects a shared corridor/floor/block utility (e.g., Wi-Fi, water supply, elevator, power).",
    "",
    `Hostel Block: ${hostelBlock}`,
    `Room Number: ${roomNo}`,
    `Complaint Description: ${description}`,
    photo ? "Photo Attachment: Included below. Use visual evidence to refine category and urgency." : "Photo Attachment: None.",
    "",
    "Existing non-resolved tickets in this hostel block:",
    openTicketLines,
  ].join("\n");

  const input = photo
    ? [
        { type: "text", text: prompt },
        {
          type: "image",
          data: photo.buffer.toString("base64"),
          mime_type: photo.mimetype,
        },
      ]
    : prompt;

  let interaction;
  try {
    interaction = await ai.interactions.create({
      model: "gemini-3.5-flash-lite",
      store: false,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: triageJsonSchema,
      },
      input,
    });
  } catch (err) {
    console.error("[triage] Gemini API call failed:", err?.message || err);
    throw createBadGatewayError(
      "AI triage service failed while analyzing the complaint. Please try again shortly.",
      err
    );
  }

  const rawText = interaction?.output_text;
  if (typeof rawText !== "string" || !rawText.trim()) {
    throw createBadGatewayError("AI triage service returned an empty response.");
  }

  let parsedJson;
  try {
    parsedJson = JSON.parse(rawText);
  } catch (err) {
    console.error("[triage] Failed to parse Gemini JSON:", rawText);
    throw createBadGatewayError("AI triage service returned malformed JSON.", err);
  }

  let validated;
  try {
    validated = TriageSchema.parse(parsedJson);
  } catch (err) {
    console.error("[triage] Gemini output failed schema validation:", err?.message || err);
    throw createBadGatewayError("AI triage output did not match the expected schema.", err);
  }

  // Deterministic enforcement in JS (never blindly trust the LLM)
  const urgency = clampUrgency(validated.urgency);
  const priority_label = PRIORITY_BY_URGENCY[urgency];
  const slaHours = SLA_HOURS_BY_URGENCY[urgency];
  const sla_due_at = new Date(Date.now() + slaHours * 60 * 60 * 1000).toISOString();
  const ai_summary = normalizeSummary(validated.ai_summary, description);

  const validOpenIds = new Set(openTickets.map((t) => t.id));
  const candidateDuplicateId =
    typeof validated.duplicate_of_ticket_id === "string"
      ? validated.duplicate_of_ticket_id.trim()
      : null;

  let duplicate_of = null;
  let duplicate_reason = null;

  if (candidateDuplicateId && validOpenIds.has(candidateDuplicateId)) {
    duplicate_of = candidateDuplicateId;
    const cleanedReason =
      typeof validated.duplicate_reason === "string"
        ? validated.duplicate_reason.replace(/\s+/g, " ").trim().slice(0, 240)
        : "";
    duplicate_reason =
      cleanedReason || "Matches an active issue already reported in this hostel block.";
  }

  return {
    category: validated.category,
    urgency,
    priority_label,
    ai_summary,
    duplicate_of,
    duplicate_reason,
    sla_due_at,
  };
}

