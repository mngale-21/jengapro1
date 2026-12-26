import { email, newPassword as password } from "@jengapro/contracts";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import bcrypt from "bcryptjs";
import { Router, type Response } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { audit, authenticated, cookieName, fail, mac, sha, type Tx } from "./core.ts";
import { db } from "./db.ts";
import { enqueue, linkToken, localLink, smtpConfig } from "./mail.ts";
import { accessRateKey, permitsAccount, platformAllowed, previewUserFilter } from "./previewAccess.ts";
import { testing, preview } from "./env.ts";
import { currentSubscriptionExpired } from "./subscription.ts";
import { enforceMemberLimit } from "./limits.ts";

export const auth = Router();
const authLimit = rateLimit({
  windowMs: 15 * 60000,
  limit: testing ? 500 : 35,
  ...(preview
    ? { keyGenerator: (req: import("express").Request) => sha(accessRateKey(req)) }
    : {}),
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) =>
    res.status(429).json({
      error: {
        code: "RATE_LIMIT",
        message: "Please try again later.",
        fieldErrors: {},
        requestId: randomUUID(),
      },
    }),
});
export { email };
export const name = z.string().trim().min(2).max(100);
const token = z.string().regex(/^[a-f0-9]{64}$/);
const makeToken = () => randomBytes(32).toString("hex");
const cookie = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax",
  path: "/",
} as const;
const userFields = { id: true, name: true, email: true, platform: true } as const;
async function profile(tx: Tx, id: string, companyId: string | null, tokenHash: string) {
  const user = await tx.user.findUniqueOrThrow({ where: { id }, select: userFields });
  const list = await tx.membership.findMany({
    where: { userId: id, status: "ACTIVE", company: { status: "ACTIVE" } },
    include: { company: true },
    orderBy: { createdAt: "asc" },
  });
  const role = companyId
    ? list.find((x) => x.companyId === companyId)?.role
    : user.platform
      ? "PLATFORM_ADMIN"
      : null;
  if (!role) fail(403, "INACTIVE_MEMBERSHIP");
  return {
    user: {
      id,
      name: list.find((m) => m.companyId === companyId)?.displayName || user.name,
      email: user.email,
    },
    subscriptionExpired: list.some((m) => m.companyId === companyId && currentSubscriptionExpired(m.company)),
    disabledActions: list.find((m) => m.companyId === companyId)?.disabledActions ?? [],
    companyId,
    role,
    platform: user.platform && companyId === null,
    csrfToken: mac(tokenHash),
    memberships: list.map((m) => ({
      id: m.id,
      companyId: m.companyId,
      companyName: m.company.name,
      role: m.role,
    })),
  };
}
export async function openSession(tx: Tx, userId: string, companyId: string | null) {
  const raw = makeToken();
  const tokenHash = sha(raw);
  const data = await profile(tx, userId, companyId, tokenHash);
  await tx.session.create({
    data: { userId, companyId, tokenHash, expiresAt: new Date(Date.now() + 12 * 3600000) },
  });
  return { raw, data };
}
function signedIn(res: Response, result: Awaited<ReturnType<typeof openSession>>) {
  res.cookie(cookieName, result.raw, cookie).json({ data: result.data, meta: {} });
}
export async function invite(
  tx: Tx,
  companyId: string,
  address: string,
  role: string,
  profile: { name?: string | null; phone?: string | null } = {},
) {
  const where = { companyId, email: address };
  if (await tx.membership.findFirst({ where: { companyId, user: { email: address } } }))
    fail(409, "ALREADY_MEMBER");
  await enforceMemberLimit(tx, companyId, address);
  const user = await tx.user.upsert({
    where: { email: address },
    update: {},
    create: { email: address, name: profile.name || address, passwordHash: "!", status: "PENDING" },
  });
  if (user.platform || !["ACTIVE", "PENDING"].includes(user.status)) fail(409, "INVALID_INVITEE");
  await tx.invite.updateMany({
    where: { ...where, usedAt: null, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  const id = randomUUID();
  const raw = linkToken("invite", id);
  await tx.invite.create({
    data: {
      ...where,
      ...profile,
      id,
      role,
      tokenHash: sha(raw),
      expiresAt: new Date(Date.now() + 48 * 3600000),
    },
  });
  const deliveryStatus = await enqueue(tx, {
    companyId,
    userId: user.id,
    recipient: address,
    kind: role === "OWNER" ? "OWNER_INVITE" : "INVITE",
    referenceId: id,
  });
  return { invitationId: id, deliveryStatus, ...(testing ? { inviteUrl: localLink("invite", raw) } : {}) };
}
export async function issueReset(tx: Tx, user: { id: string; email: string }, companyId: string | null) {
  const id = randomUUID();
  const raw = linkToken("reset", id);
  await tx.reset.updateMany({ where: { userId: user.id, usedAt: null }, data: { usedAt: new Date() } });
  await tx.reset.create({
    data: { id, userId: user.id, tokenHash: sha(raw), expiresAt: new Date(Date.now() + 15 * 60000) },
  });
  const deliveryStatus = await enqueue(tx, {
    companyId,
    userId: user.id,
    recipient: user.email,
    kind: "RESET",
    referenceId: id,
  });
  if (!testing && process.env.NODE_ENV !== "production" && !smtpConfig()) {
    const dir = resolve("../../.local/outbox");
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    writeFileSync(resolve(dir, sha(user.email) + ".txt"), localLink("reset", raw), { mode: 0o600 });
  }
  return { deliveryStatus };
}
const dummy = await bcrypt.hash(makeToken(), 12);
auth.post("/login", authLimit, async (req, res) => {
  const input = z.strictObject({ email, password: z.string().min(1).max(120) }).parse(req.body);
  if (!permitsAccount(req, input.email)) fail(401, "INVALID_LOGIN");
  const user = await db.user.findUnique({ where: { email: input.email } });
  const eligible = user?.status === "ACTIVE" && (!user.platform || platformAllowed(req));
  const valid = await bcrypt.compare(input.password, eligible ? user.passwordHash : dummy);
  if (!valid || !eligible || Buffer.byteLength(input.password) > 72)
    fail(401, "INVALID_LOGIN");
  const memberships = await db.membership.findMany({
    where: { userId: user.id, status: "ACTIVE", company: { status: "ACTIVE" } },
    include: { company: { select: { subscriptionStatus: true, subscriptionExpiresAt: true } } },
    orderBy: { createdAt: "asc" },
  });
  const membership =
    memberships.find((m) => !currentSubscriptionExpired(m.company)) ??
    memberships.find((m) => m.role === "OWNER") ??
    memberships[0];
  signedIn(
    res,
    await db.$transaction(async (tx) => {
      const lastLoginAt = new Date();
      await tx.user.update({ where: { id: user.id }, data: { lastLoginAt } });
      if (membership && !user.platform)
        await tx.membership.update({ where: { id: membership.id }, data: { lastLoginAt } });
      return openSession(tx, user.id, user.platform ? null : (membership?.companyId ?? null));
    }),
  );
});

auth.post("/invites/accept", authLimit, async (req, res) => {
  const input = z.strictObject({ token, password, name }).parse(req.body);
  const hash = await bcrypt.hash(input.password, 12);
  const result = await db.$transaction(async (tx) => {
    const where = {
      tokenHash: sha(input.token),
      usedAt: null,
      revokedAt: null,
      expiresAt: { gt: new Date() },
      company: { status: "ACTIVE" },
    };
    const link = await tx.invite.findFirst({ where });
    if (!link || !permitsAccount(req, link.email)) fail(409, "INVALID_INVITE");
    await tx.$queryRaw`SELECT id FROM "Company" WHERE id = ${link.companyId}::uuid FOR UPDATE`;
    await enforceMemberLimit(tx, link.companyId);
    if (
      !(
        await tx.invite.updateMany({
          where: { ...where, expiresAt: { gt: new Date() } },
          data: { usedAt: new Date() },
        })
      ).count
    )
      fail(409, "INVALID_INVITE");
    let user = await tx.user.findUnique({ where: { email: link.email } });
    if (user?.status === "PENDING" && !user.platform) {
      const activated = await tx.user.updateMany({
        where: { id: user.id, status: "PENDING" },
        data: { status: "ACTIVE", name: input.name, passwordHash: hash },
      });
      if (!activated.count) fail(409, "INVALID_INVITE");
    } else if (user) {
      if (
        user.platform ||
        user.status !== "ACTIVE" ||
        !(await bcrypt.compare(input.password, user.passwordHash))
      )
        fail(401, "INVALID_LOGIN");
    } else user = await tx.user.create({ data: { name: input.name, email: link.email, passwordHash: hash } });
    // Possession of the single-use emailed link verifies the address in the activation transaction.
    await tx.user.updateMany({
      where: { id: user.id, emailVerifiedAt: null },
      data: { emailVerifiedAt: new Date() },
    });
    const member = await tx.membership.create({
      data: {
        userId: user.id,
        companyId: link.companyId,
        role: link.role,
        displayName: link.name ?? input.name,
        phone: link.phone,
      },
    });
    await audit(tx, member, "member.joined", "Membership", member.id);
    return openSession(tx, user.id, link.companyId);
  });
  signedIn(res, result);
});

auth.post("/reset/request", authLimit, async (req, res) => {
  const input = z.strictObject({ email }).parse(req.body);
  const user = await db.user.findUnique({ where: { email: input.email } });
  if (user?.status === "ACTIVE" && permitsAccount(req, input.email) && (!user.platform || platformAllowed(req))) {
    await db.$transaction(async (tx) => issueReset(tx, user, null));
  }
  res.json({ data: { ok: true }, meta: {} });
});
auth.post("/reset/confirm", authLimit, async (req, res) => {
  const input = z.strictObject({ token, password }).parse(req.body);
  const passwordHash = await bcrypt.hash(input.password, 12);
  await db.$transaction(async (tx) => {
    const where = {
      tokenHash: sha(input.token),
      usedAt: null,
      expiresAt: { gt: new Date() },
      ...(preview ? { user: previewUserFilter(req) } : {}),
    };
    const link = await tx.reset.findFirst({ where });
    if (!link || !(await tx.reset.updateMany({ where, data: { usedAt: new Date() } })).count)
      fail(409, "INVALID_LINK");
    await tx.user.update({ where: { id: link.userId }, data: { passwordHash, emailVerifiedAt: new Date() } });
    await tx.session.deleteMany({ where: { userId: link.userId } });
  });
  res.json({ data: { ok: true }, meta: {} });
});
auth.get("/me", authenticated, async (_req, res) => {
  const { userId, companyId, tokenHash } = res.locals.session;
  res.json({ data: await profile(db, userId, companyId, tokenHash), meta: {} });
});
auth.post("/switch-company", authenticated, async (req, res) => {
  const { companyId } = z.strictObject({ companyId: z.uuid() }).parse(req.body);
  const { id, userId } = res.locals.session;
  signedIn(
    res,
    await db.$transaction(async (tx) => {
      await tx.session.delete({ where: { id } });
      return openSession(tx, userId, companyId);
    }),
  );
});
auth.post("/logout", authenticated, async (_req, res) => {
  await db.session.deleteMany({ where: { id: res.locals.session.id } });
  res.clearCookie(cookieName, cookie).json({ data: { ok: true }, meta: {} });
});
