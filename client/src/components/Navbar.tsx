import { LogOut, ShieldCheck, User, Wrench } from "lucide-react";
import type { UserRole } from "../types";

interface NavbarProps {
  email: string;
  role: UserRole;
  onSignOut: () => void;
  signingOut: boolean;
}

export function Navbar({ email, role, onSignOut, signingOut }: NavbarProps) {
  const isAdmin = role === "admin";

  return (
    <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-2 px-3 sm:px-6">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-white">
            <Wrench className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate text-sm font-semibold tracking-tight text-slate-900 sm:text-base">
              CampusFix AI
            </span>
            <span
              className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ${
                isAdmin
                  ? "bg-slate-900 text-white ring-slate-900"
                  : "bg-slate-100 text-slate-700 ring-slate-200"
              }`}
            >
              {isAdmin ? (
                <ShieldCheck className="h-3 w-3" aria-hidden="true" />
              ) : (
                <User className="h-3 w-3" aria-hidden="true" />
              )}
              <span>{isAdmin ? "Warden Admin" : "Student"}</span>
            </span>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          <span
            className="hidden max-w-[200px] truncate text-xs text-slate-500 sm:inline"
            title={email}
          >
            {email}
          </span>
          <button
            type="button"
            onClick={onSignOut}
            disabled={signingOut}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{signingOut ? "Signing out…" : "Sign Out"}</span>
          </button>
        </div>
      </div>
    </header>
  );
}

