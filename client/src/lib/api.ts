/// <reference types="vite/client" />
import type { Ticket, TicketStatus, TicketsResponse } from "../types";
import { supabase } from "./supabase";

const API_BASE_URL = (import.meta.env.VITE_API_URL?.trim() || "http://localhost:5000").replace(
  /\/+$/,
  ""
);

export const COLD_START_MESSAGE =
  "Waking up server — first request may take up to a minute...";

export class ApiError extends Error {
  status: number;
  fields?: Record<string, string>;

  constructor(message: string, status: number, fields?: Record<string, string>) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.fields = fields;
  }
}

interface RequestOptions {
  method?: "GET" | "POST" | "PATCH";
  body?: unknown;
  onSlowRequest?: (isSlow: boolean) => void;
}

async function getAccessToken(): Promise<string> {
  if (!supabase) {
    throw new ApiError("Supabase client is not configured.", 500);
  }
  const { data, error } = await supabase.auth.getSession();
  if (error || !data.session?.access_token) {
    throw new ApiError("Your session has expired. Please sign in again.", 401);
  }
  return data.session.access_token;
}

async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const token = await getAccessToken();
  const method = options.method ?? "GET";
  const isFormData = options.body instanceof FormData;

  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
  };

  if (!isFormData && options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  let slowTimer: ReturnType<typeof setTimeout> | null = null;
  if (options.onSlowRequest) {
    slowTimer = setTimeout(() => {
      options.onSlowRequest?.(true);
    }, 4000);
  }

  try {
    const response = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers,
      body: isFormData
        ? (options.body as FormData)
        : options.body !== undefined
          ? JSON.stringify(options.body)
          : undefined,
    });

    const contentType = response.headers.get("content-type") || "";
    const isJson = contentType.includes("application/json");
    const payload = isJson ? await response.json().catch(() => null) : null;

    if (!response.ok) {
      const message =
        payload && typeof payload.error === "string"
          ? payload.error
          : `Request failed with status ${response.status}.`;
      const fields =
        payload && payload.fields && typeof payload.fields === "object"
          ? (payload.fields as Record<string, string>)
          : undefined;
      throw new ApiError(message, response.status, fields);
    }

    return payload as T;
  } catch (err) {
    if (err instanceof ApiError) {
      throw err;
    }
    throw new ApiError(
      "Could not reach the CampusFix API server. Check your connection or verify the server is running.",
      0
    );
  } finally {
    if (slowTimer) {
      clearTimeout(slowTimer);
    }
    options.onSlowRequest?.(false);
  }
}

export async function fetchTickets(
  filters?: {
    status?: string;
    category?: string;
    hostel_block?: string;
  },
  onSlowRequest?: (isSlow: boolean) => void
): Promise<TicketsResponse> {
  const params = new URLSearchParams();
  if (filters?.status && filters.status !== "all") {
    params.set("status", filters.status);
  }
  if (filters?.category && filters.category !== "all") {
    params.set("category", filters.category);
  }
  if (filters?.hostel_block && filters.hostel_block !== "all") {
    params.set("hostel_block", filters.hostel_block);
  }

  const query = params.toString();
  return apiRequest<TicketsResponse>(`/api/tickets${query ? `?${query}` : ""}`, {
    method: "GET",
    onSlowRequest,
  });
}

export async function createTicket(
  formData: FormData,
  onSlowRequest?: (isSlow: boolean) => void
): Promise<Ticket> {
  return apiRequest<Ticket>("/api/tickets", {
    method: "POST",
    body: formData,
    onSlowRequest,
  });
}

export async function updateTicketStatus(
  ticketId: string,
  status: TicketStatus,
  onSlowRequest?: (isSlow: boolean) => void
): Promise<Ticket> {
  return apiRequest<Ticket>(`/api/tickets/${encodeURIComponent(ticketId)}/status`, {
    method: "PATCH",
    body: { status },
    onSlowRequest,
  });
}

