import type { Session } from "@supabase/supabase-js";
import { AlertCircle, Loader2, LogOut, RefreshCw, ShieldAlert } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Navbar } from "./components/Navbar";
import { isSupabaseConfigured, supabase, supabaseConfigError } from "./lib/supabase";
import { AdminQueue } from "./pages/AdminQueue";
import { Login } from "./pages/Login";
import { StudentDashboard } from "./pages/StudentDashboard";
import type { UserRole } from "./types";

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [authLoading, setAuthLoading] = useState(isSupabaseConfigured);

  const [role, setRole] = useState<UserRole | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);

  const loadProfileRole = useCallback(async (userId: string) => {
    if (!supabase) return;
    setProfileLoading(true);
    setProfileError(null);

    try {
      const { data, error } = await supabase
        .from("profiles")
        .select("role")
        .eq("id", userId)
        .maybeSingle();

      if (error) {
        setProfileError(error.message || "Failed to load your account profile.");
        setRole(null);
        return;
      }

      if (!data || (data.role !== "student" && data.role !== "admin")) {
        setProfileError(
          "Your profile record was not found in public.profiles. Ensure supabase/schema.sql has been executed and try again."
        );
        setRole(null);
        return;
      }

      setRole(data.role);
    } catch {
      setProfileError("Unable to verify your profile right now. Please retry.");
      setRole(null);
    } finally {
      setProfileLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!supabase) {
      setAuthLoading(false);
      return;
    }

    let mounted = true;

    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!mounted) return;
        setSession(data.session ?? null);
        setAuthLoading(false);
      })
      .catch(() => {
        if (!mounted) return;
        setSession(null);
        setAuthLoading(false);
      });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!mounted) return;
      setSession(nextSession ?? null);
      if (!nextSession) {
        setRole(null);
        setProfileError(null);
      }
    });

    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (session?.user?.id) {
      void loadProfileRole(session.user.id);
    }
  }, [session?.user?.id, loadProfileRole]);

  const handleSignOut = async () => {
    if (!supabase) return;
    setSigningOut(true);
    try {
      await supabase.auth.signOut();
    } finally {
      setSigningOut(false);
      setRole(null);
      setSession(null);
    }
  };

  if (!isSupabaseConfigured) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
        <div className="w-full max-w-lg rounded-xl border border-amber-200 bg-white p-6 shadow-xs">
          <div className="flex items-start gap-3">
            <ShieldAlert className="mt-0.5 h-6 w-6 shrink-0 text-amber-600" aria-hidden="true" />
            <div className="min-w-0">
              <h1 className="text-base font-semibold text-slate-900">
                Configuration Required
              </h1>
              <p className="mt-1 text-sm text-slate-600">{supabaseConfigError}</p>
              <div className="mt-4 rounded-lg bg-slate-50 p-3 font-mono text-xs text-slate-700">
                <div>VITE_SUPABASE_URL=https://your-project.supabase.co</div>
                <div>VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...</div>
                <div>VITE_API_URL=http://localhost:5000</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-600">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
        <span>Loading CampusFix AI…</span>
      </div>
    );
  }

  if (!session) {
    return <Login />;
  }

  if (profileLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-600">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
        <span>Loading your workspace…</span>
      </div>
    );
  }

  if (profileError || !role) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
        <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="flex items-start gap-3">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" aria-hidden="true" />
            <div className="min-w-0">
              <h1 className="text-base font-semibold text-slate-900">Profile Unavailable</h1>
              <p className="mt-1 break-words text-sm text-slate-600">
                {profileError || "Could not determine your account role."}
              </p>
            </div>
          </div>

          <div className="mt-5 flex flex-col gap-2 sm:flex-row">
            <button
              type="button"
              onClick={() => void loadProfileRole(session.user.id)}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-medium text-white transition hover:bg-slate-800"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Retry</span>
            </button>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              disabled={signingOut}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{signingOut ? "Signing out…" : "Sign Out"}</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <Navbar
        email={session.user.email ?? ""}
        role={role}
        onSignOut={() => void handleSignOut()}
        signingOut={signingOut}
      />
      {role === "admin" ? <AdminQueue /> : <StudentDashboard />}
    </div>
  );
}

