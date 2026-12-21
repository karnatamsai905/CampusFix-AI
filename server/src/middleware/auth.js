import { supabaseAdmin } from "../lib/supabase.js";

/**
 * Validates the Supabase Bearer JWT and attaches `req.user` and `req.role`.
 */
export async function requireAuth(req, res, next) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({ error: "Missing or invalid Authorization header." });
    }

    const token = authHeader.slice("Bearer ".length).trim();
    if (!token) {
      return res.status(401).json({ error: "Missing bearer token." });
    }

    const { data: userData, error: authError } = await supabaseAdmin.auth.getUser(token);
    if (authError || !userData?.user) {
      return res.status(401).json({ error: "Invalid or expired session token." });
    }

    const { data: profile, error: profileError } = await supabaseAdmin
      .from("profiles")
      .select("role")
      .eq("id", userData.user.id)
      .maybeSingle();

    if (profileError) {
      console.error("[auth] Failed to fetch profile:", profileError.message);
      return res.status(500).json({ error: "Unable to verify user profile." });
    }

    if (!profile) {
      return res.status(403).json({
        error: "User profile not found. Ensure the database trigger in supabase/schema.sql is installed.",
      });
    }

    req.user = userData.user;
    req.role = profile.role;
    return next();
  } catch (err) {
    return next(err);
  }
}

/**
 * Restricts route access to Warden Admin accounts.
 */
export function requireAdmin(req, res, next) {
  if (req.role !== "admin") {
    return res.status(403).json({ error: "Admin access required." });
  }
  return next();
}

