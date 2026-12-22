import { Router, type Response } from "express";
import PDFDocument from "pdfkit";
import { z } from "zod";
import { db } from "./db.ts";
import { audit, fail, route, type Tx } from "./core.ts";
import { invite } from "./auth.ts";
import { enqueue } from "./mail.ts";
import { effectiveSubscription, addSubscriptionMonths } from "./subscription.ts";

// Mounted after the platform guard in admin.ts. Owner reads use the normal tenant guard.
export const billing = Router();
const pages = z.strictObject({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
const status = z.enum(["PENDING", "VERIFIED", "REJECTED", "REVERSED"]);
const fields = z.strictObject({
  companyId: z.uuid(),
  plan: z.string().trim().min(1).max(50),
  amount: z
    .string()
    .regex(/^(0|[1-9]\d{0,15})(\.\d{1,2})?$/)
    .refine((s) => /[1-9]/.test(s)),
  method: z.enum(["MPESA", "AIRTEL_MONEY", "MIXX_BY_YAS", "BANK_TRANSFER", "CASH", "OTHER"]),
  reference: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9][A-Z0-9 ._/-]{0,99}$/),
  paymentDate: z.iso.date().refine((s) => s <= new Date(Date.now() + 10800000).toISOString().slice(0, 10)),
  durationMonths: z.int().min(1).max(120),
  notes: z.string().trim().max(500).optional(),
});
const orderBy = [{ createdAt: "desc" as const }, { id: "asc" as const }];
billing.get("/platform/payments", async (req, res) => {
  const {
    companyId,
    q,
    status: state,
    page,
    pageSize,
  } = pages
    .extend({
      companyId: z.uuid().optional(),
      q: z.string().trim().max(100).optional(),
      status: status.optional(),
    })
    .parse(req.query);
  const search = { contains: q, mode: "insensitive" as const };
  const where = {
    companyId,
    status: state,
    ...(q && { OR: [{ reference: search }, { companyName: search }, { receiptNumber: search }] }),
  };
  const [rows, total, stats, pending] = await db.$transaction(
    [
      db.subscriptionPayment.findMany({
        where,
        skip: (page - 1) * pageSize,
        take: pageSize,
        orderBy,
        include: { verifier: { select: { name: true } } },
      }),
      db.subscriptionPayment.count({ where }),
      db.subscriptionPayment.aggregate({
        where: { companyId, status: "VERIFIED" },
        _sum: { amount: true },
        _count: true,
      }),
      db.subscriptionPayment.count({ where: { companyId, status: "PENDING" } }),
    ],
    { isolationLevel: "RepeatableRead" },
  );
  res.json({
    data: {
      rows: rows.map(({ verifier, ...row }) => ({ ...row, verifiedBy: verifier?.name })),
      total,
      pending,
      verified: stats._count,
      revenue: stats._sum.amount ?? "0",
    },
    meta: {},
  });
});
billing.post("/platform/payments", async (req, res) => {
  const input = fields.parse(req.body);
  const userId = res.locals.session.userId;
  const data = await db.$transaction(async (tx) => {
    const company = await tx.company.findUnique({ where: { id: input.companyId } });
    if (!company) fail(404, "NOT_FOUND");
    const p = await tx.subscriptionPayment.create({
      data: {
        ...input,
        paymentDate: new Date(input.paymentDate),
        companyName: company.name,
        createdBy: userId,
      },
    });
    await audit(tx, { companyId: p.companyId, userId }, "payment.recorded", "SubscriptionPayment", p.id);
    return p;
  });
  res.json({ data, meta: {} });
});
for (const action of ["confirm", "reject", "reverse"] as const) {
  billing.post("/platform/payments/:id/" + action, async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const { expectedVersion, reason } = z
      .strictObject({
        expectedVersion: z.int().positive(),
        reason: action === "confirm" ? z.undefined().optional() : z.string().trim().min(3).max(500),
      })
      .parse(req.body);
    const userId = res.locals.session.userId;
    const data = await db.$transaction(async (tx) => {
      const record = await tx.subscriptionPayment.findUnique({ where: { id }, select: { companyId: true } });
      if (!record) fail(404, "NOT_FOUND");
      const { companyId } = record;
      // Lock subscriptions, including concurrent renewals with different payment IDs.
      await tx.$queryRaw`SELECT id FROM "Company" WHERE id = ${companyId}::uuid FOR UPDATE`;
      const p = await tx.subscriptionPayment.findUniqueOrThrow({ where: { id }, include: { company: true } });
      if (p.version !== expectedVersion || p.status !== (action === "reverse" ? "VERIFIED" : "PENDING"))
        fail(409, "CONFLICT");
      const company = p.company;
      const now = new Date();
      const where = { id, version: expectedVersion };
      const version = { increment: 1 };
      const actor = { companyId, userId };
      if (action === "reject") {
        const payment = await tx.subscriptionPayment.update({
          where,
          data: { version, status: "REJECTED", reason, cancelledAt: now, cancelledBy: userId },
        });
        await audit(tx, actor, "payment.rejected", "SubscriptionPayment", id);
        return { payment };
      }
      const owner = await tx.membership.findFirst({
        where: { companyId, role: "OWNER" },
        include: { user: true },
      });
      let recipient = owner?.status === "ACTIVE" ? owner.user.email : undefined;
      let activation = {};
      if (action === "confirm") {
        if (company.status !== "ACTIVE") fail(403, "INACTIVE_COMPANY");
        const start =
          company.subscriptionExpiresAt && company.subscriptionExpiresAt > now
            ? company.subscriptionExpiresAt
            : now;
        const end = addSubscriptionMonths(start, p.durationMonths);
        await tx.subscriptionPayment.update({
          where,
          data: {
            version,
            status: "VERIFIED",
            verifiedAt: now,
            verifiedBy: userId,
            receiptNumber: "JP-" + id.toUpperCase(),
            subscriptionStartsAt: start,
            subscriptionExpiresAt: end,
          },
        });
        await tx.company.update({
          where: { id: companyId },
          data: { version, plan: p.plan, subscriptionStatus: "ACTIVE", subscriptionExpiresAt: end },
        });
        if (!owner && company.ownerEmail) {
          recipient = company.ownerEmail;
          activation = await invite(tx, companyId, recipient, "OWNER");
        }
      } else {
        if (company.subscriptionExpiresAt?.getTime() !== p.subscriptionExpiresAt?.getTime())
          fail(409, "REVERSE_LATEST_FIRST");
        await tx.subscriptionPayment.update({
          where,
          data: { version, status: "REVERSED", reason, cancelledAt: now, cancelledBy: userId },
        });
        const previous = await tx.subscriptionPayment.findFirst({
          where: { companyId, status: "VERIFIED" },
          orderBy: { subscriptionExpiresAt: "desc" },
        });
        const end = previous?.subscriptionExpiresAt ?? now;
        await tx.company.update({
          where: { id: companyId },
          data: {
            version,
            plan: previous?.plan ?? company.plan,
            subscriptionExpiresAt: end,
            subscriptionStatus: end <= now ? "EXPIRED" : "ACTIVE",
          },
        });
        if (end <= now)
          await tx.invite.updateMany({
            where: { companyId, usedAt: null, revokedAt: null },
            data: { revokedAt: now },
          });
        if (!owner) recipient = company.ownerEmail ?? undefined;
      }
      // Mail is queued only. Provider failure cannot undo a verified payment.
      if (recipient) {
        const user = await tx.user.findUniqueOrThrow({ where: { email: recipient } });
        const message = { companyId, userId: user.id, recipient, referenceId: id };
        await enqueue(tx, {
          ...message,
          kind: action === "confirm" ? "PAYMENT_CONFIRMED" : "PAYMENT_REVERSED",
        });
        if (owner && action === "confirm") await enqueue(tx, { ...message, kind: "SUBSCRIPTION" });
      }
      await audit(
        tx,
        actor,
        action === "confirm" ? "payment.verified" : "payment.reversed",
        "SubscriptionPayment",
        id,
        { plan: p.plan },
      );
      return { payment: await tx.subscriptionPayment.findUniqueOrThrow({ where: { id } }), ...activation };
    });
    res.json({ data, meta: {} });
  });
}
billing.get(
  "/subscription",
  route(async (tx, c, req) => {
    if (c.role !== "OWNER") fail(403, "OWNER_REQUIRED");
    const { page, pageSize } = pages.parse(req.query);
    const company = await tx.company.findUniqueOrThrow({ where: { id: c.companyId } });
    const where = { companyId: c.companyId };
    const expiry = company.subscriptionExpiresAt;
    const rows = await tx.subscriptionPayment.findMany({
      where,
      select: {
        id: true,
        reference: true,
        method: true,
        amount: true,
        paymentDate: true,
        plan: true,
        status: true,
        receiptNumber: true,
        durationMonths: true,
        subscriptionExpiresAt: true,
      },
      skip: (page - 1) * pageSize,
      take: pageSize,
      orderBy,
    });
    return {
      plan: company.plan,
      subscriptionStatus: effectiveSubscription(company),
      subscriptionExpiresAt: expiry,
      remainingDays: expiry ? Math.max(0, Math.ceil((expiry.getTime() - Date.now()) / 86400000)) : null,
      rows,
      total: await tx.subscriptionPayment.count({ where }),
    };
  }),
);
async function receipt(tx: Tx, id: string, res: Response, companyId?: string) {
  const p = await tx.subscriptionPayment.findFirst({
    where: { id, companyId, status: { in: ["VERIFIED", "REVERSED"] } },
  });
  if (!p?.receiptNumber) fail(404, "NOT_FOUND");
  const pdf = new PDFDocument({ margin: 52 });
  res
    .type("application/pdf")
    .attachment(p.receiptNumber + ".pdf")
    .set("Cache-Control", "private, no-store");
  pdf.pipe(res);
  pdf
    .fontSize(20)
    .text("JengaPro | Evodi Technologies")
    .moveDown()
    .fontSize(14)
    .text("Subscription receipt / Risiti   " + p.status)
    .moveDown()
    .fontSize(11);
  for (const line of [
    p.receiptNumber,
    p.companyName,
    "TZS " + p.amount.toFixed(2),
    p.method + " / " + p.reference,
    "Paid " + p.paymentDate.toISOString().slice(0, 10),
    p.plan + " / " + p.durationMonths + " months",
    "Verified " + p.verifiedAt?.toISOString(),
    "Valid until " + p.subscriptionExpiresAt?.toISOString(),
  ])
    pdf.text(line).moveDown(0.6);
  pdf.end();
}
billing.get("/platform/payments/:id/receipt", async (req, res) =>
  receipt(db, z.uuid().parse(req.params.id), res),
);
billing.get(
  "/subscription/payments/:id/receipt",
  route(
    async (tx, c, req, res) => {
      if (c.role !== "OWNER") fail(403, "OWNER_REQUIRED");
      await receipt(tx, z.uuid().parse(req.params.id), res, c.companyId);
    },
    { raw: true },
  ),
);
