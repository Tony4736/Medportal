import "dotenv/config";
import "express-async-errors";
import express, { Request, Response, NextFunction } from "express";
import helmet from "helmet";
import cors from "cors";
import compression from "compression";
import cookieParser from "cookie-parser";
import morgan from "morgan";
import swaggerUi from "swagger-ui-express";
import { createServer } from "http";

import { env } from "./config/env";
import { logger } from "./utils/logger";
import { swaggerSpec } from "./config/swagger";
import { connectDatabase } from "./db/database";
import { connectRedis } from "./db/redis";
import { globalRateLimiter } from "./middleware/rateLimiter";
import { errorHandler } from "./middleware/errorHandler";
import { requestLogger } from "./middleware/requestLogger";
import { sessionExpireJob } from "./jobs/sessionExpire";
import { accessGrantExpireJob } from "./jobs/accessGrantExpire";

// Routes
import authRouter from "./routes/auth";
import patientsRouter from "./routes/patients";
import recordsRouter from "./routes/medicalRecords";
import accessRouter from "./routes/access";
import messagesRouter from "./routes/messages";
import auditRouter from "./routes/audit";
import usersRouter from "./routes/users";
import alertsRouter from "./routes/alerts";

const app = express();

// ── Security headers ──────────────────────────────────────────
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", "data:", "blob:"],
      },
    },
    hsts: { maxAge: 63072000, includeSubDomains: true, preload: true },
  })
);

// ── CORS ──────────────────────────────────────────────────────
app.use(
  cors({
    origin: (origin, callback) => {
      const allowed = env.FRONTEND_URL.split(",");
      if (!origin || allowed.includes(origin)) return callback(null, true);
      callback(new Error(`CORS: origin ${origin} not allowed`));
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "X-Request-ID"],
  })
);

app.use(compression());
app.use(express.json({ limit: "2mb" }));
app.use(express.urlencoded({ extended: true, limit: "2mb" }));
app.use(cookieParser());

// ── Logging ───────────────────────────────────────────────────
if (env.NODE_ENV !== "test") {
  app.use(morgan("combined", { stream: { write: (msg) => logger.http(msg.trim()) } }));
}
app.use(requestLogger);

// ── Global rate limiter ───────────────────────────────────────
app.use(globalRateLimiter);

// ── Health / readiness probes ─────────────────────────────────
app.get("/health", (_req, res) => res.json({ status: "ok", ts: new Date() }));
app.get("/ready", async (_req, res) => {
  // TODO: check DB + Redis connectivity
  res.json({ status: "ready" });
});

// ── API documentation ─────────────────────────────────────────
if (env.NODE_ENV !== "production") {
  app.use("/api-docs", swaggerUi.serve, swaggerUi.setup(swaggerSpec));
  logger.info(`Swagger docs: http://localhost:${env.PORT}/api-docs`);
}

// ── API v1 routes ─────────────────────────────────────────────
const API = "/api/v1";
app.use(`${API}/auth`,      authRouter);
app.use(`${API}/users`,     usersRouter);
app.use(`${API}/patients`,  patientsRouter);
app.use(`${API}/records`,   recordsRouter);
app.use(`${API}/access`,    accessRouter);
app.use(`${API}/messages`,  messagesRouter);
app.use(`${API}/audit`,     auditRouter);
app.use(`${API}/alerts`,    alertsRouter);

// ── 404 handler ───────────────────────────────────────────────
app.use((_req, res) => res.status(404).json({ error: "Not found" }));

// ── Global error handler ──────────────────────────────────────
app.use(errorHandler);

// ── Bootstrap ─────────────────────────────────────────────────
async function bootstrap() {
  await connectDatabase();
  await connectRedis();

  // Start background jobs
  sessionExpireJob.start();
  accessGrantExpireJob.start();

  const server = createServer(app);
  server.listen(env.PORT, () => {
    logger.info(`MedPortal API running on port ${env.PORT} [${env.NODE_ENV}]`);
  });

  // Graceful shutdown
  const shutdown = async (signal: string) => {
    logger.info(`${signal} received — shutting down gracefully`);
    server.close(() => {
      logger.info("HTTP server closed");
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000);
  };

  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT",  () => shutdown("SIGINT"));
}

bootstrap().catch((err) => {
  logger.error("Bootstrap failed:", err);
  process.exit(1);
});

export default app; // for tests
