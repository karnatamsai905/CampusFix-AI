export type UserRole = "student" | "admin";

export type TicketStatus = "open" | "in_progress" | "resolved";

export type TicketCategory =
  | "plumbing"
  | "electrical"
  | "internet"
  | "carpentry"
  | "safety"
  | "cleanliness"
  | "other";

export type PriorityLabel = "low" | "medium" | "high" | "critical";

export interface DuplicateTicketRef {
  id: string;
  room_no: string;
  ai_summary: string;
  status: TicketStatus;
}

export interface Ticket {
  id: string;
  created_by: string;
  hostel_block: string;
  room_no: string;
  description: string;
  category: TicketCategory;
  urgency: number;
  priority_label: PriorityLabel;
  ai_summary: string;
  duplicate_of: string | null;
  duplicate_reason: string | null;
  sla_due_at: string;
  status: TicketStatus;
  created_at: string;
  reporter_email?: string | null;
  duplicate_ticket?: DuplicateTicketRef | null;
}

export interface TicketStats {
  open_count: number;
  in_progress_count: number;
  resolved_count: number;
  sla_overdue_count: number;
  likely_duplicate_count: number;
}

export interface TicketsResponse {
  tickets: Ticket[];
  stats: TicketStats;
  role: UserRole;
}

export const TICKET_CATEGORIES: { value: TicketCategory; label: string }[] = [
  { value: "plumbing", label: "Plumbing" },
  { value: "electrical", label: "Electrical" },
  { value: "internet", label: "Internet / Wi-Fi" },
  { value: "carpentry", label: "Carpentry" },
  { value: "safety", label: "Safety" },
  { value: "cleanliness", label: "Cleanliness" },
  { value: "other", label: "Other" },
];

export function formatCategoryLabel(category: TicketCategory): string {
  const match = TICKET_CATEGORIES.find((c) => c.value === category);
  return match ? match.label : category;
}

