import { Router, type RequestHandler } from "express";
import { z } from "zod";
import { db } from "./db.ts";
import { context, fail, route, type Context } from "./core.ts";
import { subjects, type Kind, verifyMail, smtpConfig, configError } from "./mail.ts";

import { platformAllowed } from "./previewAccess.ts";
export const messages = Router();
function visible(c: Context) {
  const disabled: Record<string, string[]> = {
    FINANCE: ["EXPENSE", "BUDGET"],
    INVENTORY: ["MATERIAL"],
    TASKS: ["TASK"],
    PROCUREMENT: ["PROCUREMENT"],
    PROGRESS: ["PROGRESS"],
    PLANNING: ["COMPLETION"],
  };
  return {
    companyId: c.companyId,
    membershipId: c.membershipId,
    kind: { notIn: c.disabledActions.flatMap((x) => disabled[x] ?? []) },
    ...(!c.all
      ? {
          OR: [
            { projectId: null },
            { projectId: { in: c.fullProjectIds } },
            { siteId: { in: c.siteIds } },
            { kind: "TASK", projectId: { in: c.projectIds }, siteId: null },
          ],
        }
      : {}),
  };
}
messages.get(
  "/notifications",
  route(async (tx, c) => {
    const where = visible(c);
    const rows = await tx.notification.findMany({
      where,
      orderBy: [{ readAt: { sort: "asc", nulls: "first" } }, { createdAt: "desc" }],
      take: 50,
    });
    return rows.map((r) => ({ ...r, sw: subjects[r.kind as Kind]?.[1] }));
  }),
);
messages.post(
  "/notifications/:id/read",
  route(async (tx, c, req) => {
    const where = { ...visible(c), id: z.uuid().parse(req.params.id) };
    if (!(await tx.notification.findFirst({ where }))) fail(404, "NOT_FOUND");
    await tx.notification.updateMany({ where: { ...where, readAt: null }, data: { readAt: new Date() } });
    return { ok: true };
  }),
);
const mailAccess: RequestHandler = async (req, res, next) => {
  const { companyId, userId } = res.locals.session;
  if (companyId) {
    const c = await context(db, userId, companyId);
    if (!c.all) fail(403, "FORBIDDEN");
    res.locals.scope = { companyId };
  } else {
    if (
      !platformAllowed(req) ||
      !(await db.user.findFirst({ where: { id: userId, platform: true, status: "ACTIVE" } }))
    )
      fail(403, "FORBIDDEN");
    res.locals.scope = {
      kind: { in: ["OWNER_INVITE", "PAYMENT_CONFIRMED", "PAYMENT_REVERSED", "SUBSCRIPTION"] },
    };
  }
  next();
};
messages.get("/mail", mailAccess, async (req, res) => {
  const page = z.coerce.number().int().min(1).max(10000).default(1).parse(req.query.page);
  const rows = await db.emailDelivery.findMany({
    where: res.locals.scope,
    select: {
      id: true,
      recipient: true,
      subject: true,
      status: true,
      failureReason: true,
      createdAt: true,
      acceptedAt: true,
      attempts: true,
    },
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    take: 25,
    skip: (page - 1) * 25,
  });
  res.json({ data: { rows, configured: !!smtpConfig() }, meta: {} });
});
messages.post("/mail/verify", mailAccess, async (_req, res) => {
  res.json({ data: await verifyMail(), meta: {} });
});
messages.post("/mail/:id/retry", mailAccess, async (req, res) => {
  const id = z.uuid().parse(req.params.id);
  const where = { ...res.locals.scope, id, status: { in: ["FAILED", "CONFIG_ERROR"] } };
  if (!(await db.emailDelivery.findFirst({ where }))) fail(404, "NOT_FOUND");
  if (!smtpConfig()) fail(409, "CONFIG_ERROR", configError);
  const result = await db.emailDelivery.updateMany({
    where,
    data: { status: "QUEUED", failureReason: null },
  });
  if (!result.count) fail(409, "MAIL_ALREADY_QUEUED");
  res.json({ data: { status: "QUEUED" }, meta: {} });
});
