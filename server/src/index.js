import "dotenv/config";
import cors from "cors";
import express from "express";
import multer from "multer";
import { ZodError } from "zod";
import ticketsRouter from "./routes/tickets.js";

const app = express();

function parseAllowedOrigins(raw) {
  const value = raw?.trim();
  if (!value) {
    return ["http://localhost:5173"];
  }
  return value
    .split(",")
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter(Boolean);
}

const allowedOrigins = parseAllowedOrigins(process.env.FRONTEND_URL);

app.use(
  cors({
    origin(origin, callback) {
      // Allow non-browser requests (curl, health probes) with no Origin header
      if (!origin) return callback(null, true);
      const normalized = origin.replace(/\/+$/, "");
      if (allowedOrigins.includes(normalized)) {
        return callback(null, true);
      }
      const err = new Error(`CORS blocked for origin: ${origin}`);
      err.status = 403;
      return callback(err);
    },
    allowedHeaders: ["Authorization", "Content-Type"],
    methods: ["GET", "POST", "PATCH", "OPTIONS"],
  })
);

app.use(express.json({ limit: "1mb" }));

app.get("/health", (_req, res) => {
  res.status(200).json({
    ok: true,
    service: "campusfix-ai-api",
    timestamp: new Date().toISOString(),
  });
});

app.use("/api/tickets", ticketsRouter);

// 404 JSON catch-all (Express 5 compatible — no "*" wildcard string)
app.use((req, res) => {
  res.status(404).json({ error: "Route not found" });
});

// Express 5 global 4-argument error handler
app.use((err, _req, res, next) => {
  if (res.headersSent) {
    return next(err);
  }

  if (err instanceof multer.MulterError) {
    if (err.code === "LIMIT_FILE_SIZE") {
      return res.status(400).json({ error: "Photo exceeds the 4 MB upload limit." });
    }
    return res.status(400).json({ error: err.message || "Invalid file upload." });
  }

  if (err?.type === "entity.parse.failed" || (err instanceof SyntaxError && err.status === 400)) {
    return res.status(400).json({ error: "Invalid JSON request body." });
  }

  if (err instanceof ZodError) {
    return res.status(400).json({
      error: err.issues[0]?.message || "Validation failed.",
      fields: Object.fromEntries(
        err.issues.map((issue) => [issue.path.join(".") || "body", issue.message])
      ),
    });
  }

  const status = Number.isInteger(err?.status) ? err.status : 500;
  const isProd = process.env.NODE_ENV === "production";

  if (status >= 500) {
    console.error("[server] Error:", err?.message || err);
  }

  const payload = {
    error: status >= 500 && isProd ? "Internal server error." : err?.message || "Internal server error.",
  };

  if (!isProd && err?.stack && status >= 500) {
    payload.stack = err.stack;
  }

  return res.status(status).json(payload);
});

const port = Number(process.env.PORT) || 5000;
app.listen(port, "0.0.0.0", () => {
  console.log(`CampusFix AI API listening on http://0.0.0.0:${port}`);
});

