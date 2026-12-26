import { randomUUID } from "node:crypto";
import express from "express";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import { guardOrigin, authenticated, errors } from "./core.ts";
import { auth } from "./auth.ts";
import { admin } from "./admin.ts";
import { projects } from "./projects.ts";
import { operations } from "./operations.ts";
import { reports } from "./reports.ts";

import { tasksRouter } from "./tasks.ts";
import { procurement } from "./procurement.ts";
import { preview } from "./env.ts";
import { accessGuard } from "./previewAccess.ts";
import { messages } from "./messages.ts";

export const app = express();
app.disable("x-powered-by");
app.use(helmet({ strictTransportSecurity: process.env.NODE_ENV === "production" }));
app.get("/healthz", (_req, res) => {
  res.set("Cache-Control", "no-store").json({ data: { status: "ok" }, meta: {} });
});
if (preview) {
  app.use(
    "/api/v1",
    accessGuard({
      directCustomers: process.env.DIRECT_CUSTOMER_LOGIN === "true",
      issuer: process.env.CF_ACCESS_ISSUER ?? "",
      audience: process.env.CF_ACCESS_AUD ?? "",
      secret: process.env.ORIGIN_SECRET ?? "",
    }),
  );
}
app.use("/api/v1", guardOrigin, cookieParser(), express.json({ limit: "256kb" }));
app.use("/api/v1/auth", auth);
app.use("/api/v1", authenticated, admin, projects, tasksRouter, procurement, operations, reports, messages);
app.use((_req, res) => {
  res.status(404).json({
    error: { code: "NOT_FOUND", message: "Resource not found.", fieldErrors: {}, requestId: randomUUID() },
  });
});
app.use(errors);
