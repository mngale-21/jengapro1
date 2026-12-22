import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import type { Request, Response, RequestHandler, ErrorRequestHandler } from "express";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { db } from "./db.ts";
import { currentSubscriptionExpired } from "./subscription.ts";
import { publish } from "./events.ts";
import { accessEmail } from "./previewAccess.ts";
import { origin, preview } from "./env.ts";

export type Tx = Prisma.TransactionClient;
export type Context = {
  userId: string;
  companyId: string;
  membershipId: string;
  role: string;
  disabledActions: string[];
  all: boolean;
  projectIds: string[];
  fullProjectIds: string[];
  siteIds: string[];
  version: number;
};
class Problem extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
export function fail(status: number, code: string, message?: string): never {
  throw new Problem(
    status,
    code,
    message ?? (status === 404 ? "Resource not found." : code.toLowerCase().replaceAll("_", " ")),
  );
}
export const sha = (s: string) => createHash("sha256").update(s).digest("hex");
export function mac(value: string) {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) throw Error("Missing local session secret");
  return createHmac("sha256", secret).update(value).digest("hex");
}
export const cookieName = "jp_session";
export const readOnly = (req: Request) => ["GET", "HEAD"].includes(req.method);
export const guardOrigin: RequestHandler = (req, res, next) => {
  res.set("Cache-Control", "no-store");
  if (!readOnly(req) && req.get("origin") !== origin) fail(403, "INVALID_ORIGIN");
  next();
};
export async function session(tx: Tx, req: Request) {
  const token = req.cookies?.[cookieName];
  if (!token) fail(401, "AUTH_REQUIRED");
  const email = accessEmail(req);
  if (preview && !email) fail(403, "ACCESS_REQUIRED");
  const row = await tx.session.findUnique({
    where: { tokenHash: sha(token), user: { status: "ACTIVE", ...(preview ? { email } : {}) } },
  });
  const now = Date.now();
  if (!row || row.expiresAt.getTime() <= now || row.lastSeen.getTime() < now - 30 * 60_000)
    fail(401, "SESSION_EXPIRED");
  return row;
}
export const authenticated: RequestHandler = async (req, res, next) => {
  const s = await session(db, req);
  if (!readOnly(req)) {
    const token = Buffer.from(req.get("X-CSRF-Token") ?? "");
    const expected = Buffer.from(mac(s.tokenHash));
    if (token.length !== expected.length || !timingSafeEqual(token, expected)) fail(403, "INVALID_CSRF");
  }
  if (Date.now() - s.lastSeen.getTime() > 60_000)
    await db.session.updateMany({ where: { id: s.id }, data: { lastSeen: new Date() } });
  res.locals.session = s;
  next();
};

export async function context(
  tx: Tx,
  userId: string,
  companyId: string,
  allowSubscription = false,
): Promise<Context> {
  const member = await tx.membership.findFirst({
    where: { userId, companyId, status: "ACTIVE", company: { status: "ACTIVE" } },
    include: {
      assignments: { where: { companyId } },
      company: { select: { subscriptionStatus: true, subscriptionExpiresAt: true } },
    },
  });
  if (!member) fail(403, "INACTIVE_MEMBERSHIP");
  if (currentSubscriptionExpired(member.company) && !(allowSubscription && member.role === "OWNER"))
    fail(403, "SUBSCRIPTION_EXPIRED");
  const { assignments, role, version } = member;
  return {
    userId,
    companyId,
    membershipId: member.id,
    disabledActions: member.disabledActions,
    role,
    version,
    all: ["OWNER", "COMPANY_ADMIN"].includes(role),
    projectIds: [...new Set(assignments.map((a) => a.projectId))],
    fullProjectIds: assignments.filter((a) => !a.siteId).map((a) => a.projectId),
    siteIds: assignments.flatMap((a) => (a.siteId ? [a.siteId] : [])),
  };
}
export function requireRole(c: Context, ...roles: string[]) {
  if (!c.all && !roles.includes(c.role)) fail(403, "FORBIDDEN");
}
export async function checkProject(tx: Tx, c: Context, projectId: string) {
  if (!z.uuid().safeParse(projectId).success || (!c.all && !c.projectIds.includes(projectId)))
    fail(404, "NOT_FOUND");
  return (
    (await tx.project.findFirst({ where: { id: projectId, companyId: c.companyId } })) ??
    fail(404, "NOT_FOUND")
  );
}
export async function checkSite(tx: Tx, c: Context, projectId: string, siteId: string) {
  if (
    !z.uuid().safeParse(siteId).success ||
    (!c.all && !c.fullProjectIds.includes(projectId) && !c.siteIds.includes(siteId))
  )
    fail(404, "NOT_FOUND");
  return (
    (await tx.site.findFirst({ where: { id: siteId, companyId: c.companyId, projectId } })) ??
    fail(404, "NOT_FOUND")
  );
}
export async function audit(
  tx: Tx,
  c: { companyId: string | null; userId: string },
  action: string,
  targetType: string,
  targetId: string,
  details: Record<string, string | number | boolean> = {},
) {
  await tx.auditLog.create({
    data: { companyId: c.companyId, actorId: c.userId, action, targetType, targetId, details },
  });
  if (c.companyId) await publish(tx, c.companyId, action, targetId, details);
}

export function route(
  fn: (tx: Tx, c: Context, req: Request, res: Response) => Promise<unknown>,
  options: { raw?: boolean } = {},
): RequestHandler {
  return async (req, res) => {
    const write = !readOnly(req) && !options.raw;
    const companyId: string | null = res.locals.session.companyId;
    if (!companyId) fail(403, "COMPANY_REQUIRED");
    const data = await db.$transaction(
      async (tx) => {
        // Serialize commands for one company, then resolve access again after waiting.
        if (write) await tx.$queryRaw`SELECT id FROM "Company" WHERE id = ${companyId}::uuid FOR UPDATE`;
        const s = await session(tx, req);
        if (s.companyId !== companyId) fail(403, "COMPANY_REQUIRED");
        const subscription = readOnly(req) && /^\/subscription(?:\/|$)/.test(String(req.route.path));
        const c = await context(tx, s.userId, companyId, subscription);
        // Use Express's matched route pattern, never a user-controlled spelling of the path.
        const path = String(req.route.path).toLowerCase().split("/");
        const disabled = (key: string, ...parts: string[]) =>
          c.disabledActions.includes(key) && parts.some((part) => path.includes(part));
        if (
          (path.includes("suppliers") &&
            c.disabledActions.includes(c.role === "PROCUREMENT_OFFICER" ? "PROCUREMENT" : "INVENTORY")) ||
          disabled("TASKS", "tasks", "task-team") ||
          disabled(
            "FINANCE",
            "budgets",
            "funding",
            "expenses",
            "budget-lines",
            "finance",
            "payments",
            "refunds",
            "reversals",
          ) ||
          disabled(
            "INVENTORY",
            "inventory",
            "materials",
            "movements",
            "transfers",
            "adjustments",
            "material-requests",
            "stock",
          ) ||
          disabled("PROCUREMENT", "procurement") ||
          disabled("REPORTS", "reports", "audit") ||
          disabled("PROGRESS", "daily-reports", "progress", "daily", "reports-daily") ||
          (write &&
            disabled(
              "PLANNING",
              "proposals",
              "work-packages",
              "baseline",
              "completion",
              "milestones",
              "assignments",
              "sites",
              "activate",
            ))
        )
          fail(403, "PERMISSION_DISABLED");
        if (!write) return fn(tx, c, req, res);
        const key = z.string().trim().min(1).max(128).parse(req.get("Idempotency-Key"));
        const scope = { companyId, actorId: c.userId, route: req.method + " " + req.path, key };
        const requestHash = sha(JSON.stringify([req.query, req.body, c.membershipId, c.version]));
        const old = await tx.idempotencyRecord.findFirst({ where: scope });
        if (old) {
          if (old.requestHash !== requestHash || old.expiresAt < new Date()) fail(409, "KEY_CONFLICT");
          return old.result;
        }
        const result = await fn(tx, c, req, res);
        // Local invitations are shown once. Never persist a usable link in replay data.
        const replay = JSON.parse(
          JSON.stringify(result ?? {}, (k, v) => (k === "inviteUrl" ? undefined : v)),
        );
        await tx.idempotencyRecord.create({
          data: { ...scope, requestHash, result: replay, expiresAt: new Date(Date.now() + 86400000) },
        });
        return result;
      },
      { isolationLevel: write ? "ReadCommitted" : "RepeatableRead" },
    );
    if (!options.raw) res.json({ data, meta: {} });
  };
}

export const errors: ErrorRequestHandler = (err, _req, res, next) => {
  if (res.headersSent) {
    next(err);
    return;
  }
  let status = 500,
    code = "INTERNAL_ERROR",
    message = "The request could not be completed.";
  let fieldErrors: Record<string, string[] | undefined> = {};
  if (err instanceof Problem) {
    status = err.status;
    code = err.code;
    message = err.message;
  } else if (err instanceof z.ZodError) {
    status = 400;
    code = "VALIDATION_ERROR";
    message = "Check your input.";
    fieldErrors = z.flattenError(err).fieldErrors;
  } else if (
    err?.code === "P2002" ||
    err?.code === "P2034" ||
    err?.code === "P2025" ||
    err?.code === "P2003"
  ) {
    status = 409;
    code = "CONFLICT";
    message = "Record conflict.";
  } else if (err?.code === "LIMIT_FILE_SIZE" || err?.status === 413) {
    status = 413;
    code = "TOO_LARGE";
    message = "File or request too large.";
  } else if (err?.status === 400 || err?.name === "MulterError" || err?.code === "P2023") {
    status = 400;
    code = "INVALID_REQUEST";
    message = "Invalid request.";
  }
  const requestId = randomUUID();
  if (status === 500) console.error("Request failed", requestId, err?.name, err?.code);
  res.status(status).json({ error: { code, message, fieldErrors, requestId } });
};
