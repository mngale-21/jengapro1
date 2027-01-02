import { billing } from "./billing.ts";
import { effectiveSubscription, currentSubscriptionExpired } from "./subscription.ts";
import { Router } from "express";
import { z } from "zod";
import { type Context, type Tx, audit, checkProject, checkSite, fail, requireRole, route } from "./core.ts";
import { email, name, invite, issueReset } from "./auth.ts";
import { db } from "./db.ts";
import { platformAllowed } from "./previewAccess.ts";
import { enforceMemberLimit } from "./limits.ts";

export const admin = Router();
const plan = z.string().trim().min(1).max(50);
const cap = z.int().positive().max(1000000).nullish();
const terms = {
  memberLimit: cap,
  projectLimit: cap,
};
const pagination = z.strictObject({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(100),
});
function portion(query: unknown) {
  const { page, pageSize } = pagination.parse(query);
  return { skip: (page - 1) * pageSize, take: pageSize };
}
const role = z.enum([
  "COMPANY_ADMIN",
  "PROJECT_MANAGER",
  "SITE_ENGINEER",
  "STOREKEEPER",
  "ACCOUNTANT",
  "SUPERVISOR",
  "PROCUREMENT_OFFICER",
]);
admin.use("/platform", async (req, res, next) => {
  const { userId, companyId } = res.locals.session;
  if (companyId || !platformAllowed(req) || !(await db.user.count({ where: { id: userId, platform: true } })))
    fail(403, "PLATFORM_REQUIRED");
  next();
});
admin.use(billing);
admin.get("/platform/overview", async (_req, res) => {
  const since = new Date(Date.now() - 30 * 86400000);
  const [companies, active, suspended, registrations, members, projects, subscriptions, recent] =
    await db.$transaction(
      [
        db.company.count(),
        db.company.count({ where: { status: "ACTIVE" } }),
        db.company.count({ where: { status: "SUSPENDED" } }),
        db.company.count({ where: { createdAt: { gte: since } } }),
        db.membership.count({ where: { status: "ACTIVE" } }),
        db.project.count(),
        db.company.findMany({ select: { subscriptionStatus: true, subscriptionExpiresAt: true } }),
        db.company.findMany({
          select: { name: true, createdAt: true, id: true },
          orderBy: { createdAt: "desc" },
          take: 4,
        }),
      ],
      { isolationLevel: "RepeatableRead" },
    );
  res.json({
    data: {
      companies,
      active,
      suspended,
      registrations,
      members,
      projects,
      recent,
      subscriptions: subscriptions.reduce<Record<string, number>>((counts, c) => {
        const key = effectiveSubscription(c);
        counts[key] = (counts[key] ?? 0) + 1;
        return counts;
      }, {}),
    },
    meta: {},
  });
});
admin.get("/platform/companies", async (req, res) => {
  const { q, status, companyId, ...params } = pagination
    .extend({
      companyId: z.uuid().optional(),
      q: z.string().trim().max(120).optional(),
      status: z.enum(["ACTIVE", "SUSPENDED"]).optional(),
    })
    .parse(req.query);
  const search = { contains: q, mode: "insensitive" as const };
  const data = await db.company.findMany({
    where: {
      status,
      id: companyId,
      ...(q && {
        OR: [{ name: search }, { slug: search }, { plan: search }, { subscriptionStatus: search }],
      }),
    },
    select: {
      id: true,
      name: true,
      slug: true,
      status: true,
      plan: true,
      version: true,
      createdAt: true,
      subscriptionStatus: true,
      ownerEmail: true,
      subscriptionExpiresAt: true,
      memberLimit: true,
      projectLimit: true,
      _count: { select: { memberships: { where: { status: "ACTIVE", role: "OWNER" } } } },
    },
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    ...portion(params),
  });
  res.json({
    data: data.map(({ _count, ...c }) => ({
      ...c,
      subscriptionStatus: effectiveSubscription(c),
      hasOwner: _count.memberships > 0,
    })),
    meta: {},
  });
});
admin.post("/platform/companies", async (req, res) => {
  const input = z
    .strictObject({
      name,
      email,
      slug: z
        .string()
        .min(2)
        .max(50)
        .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
      plan: plan.default("Standard"),
      ...terms,
    })
    .parse(req.body);
  const data = await db.$transaction(async (tx) => {
    const { email: address, ...registration } = input;
    if (await tx.user.count({ where: { email: address, platform: true } })) fail(409, "PLATFORM_ACCOUNT");
    const company = await tx.company.create({
      data: { ...registration, ownerEmail: address, subscriptionStatus: "PENDING" },
    });
    await audit(
      tx,
      { userId: res.locals.session.userId, companyId: company.id },
      "company.created",
      "Company",
      company.id,
    );
    return { companyId: company.id, ownerEmail: address, subscriptionStatus: company.subscriptionStatus };
  });
  res.json({ data, meta: {} });
});
admin.post("/platform/companies/:id/owner-invite", async (req, res) => {
  const id = z.uuid().parse(req.params.id);
  const data = await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Company" WHERE id = ${id}::uuid FOR UPDATE`;
    if (await tx.membership.count({ where: { companyId: id, role: "OWNER" } })) fail(409, "OWNER_EXISTS");
    const company = await tx.company.findUniqueOrThrow({ where: { id } });
    if (currentSubscriptionExpired(company)) fail(403, "SUBSCRIPTION_EXPIRED");
    const link = await tx.invite.findFirst({
      where: { companyId: id, role: "OWNER", usedAt: null, revokedAt: null },
      orderBy: { createdAt: "desc" },
    });
    const address = company.ownerEmail ?? link?.email;
    if (!address) fail(404, "NOT_FOUND");
    await audit(tx, { companyId: id, userId: res.locals.session.userId }, "owner.reinvited", "Company", id);
    return invite(tx, id, address, "OWNER", { name: link?.name, phone: link?.phone });
  });
  res.json({ data, meta: {} });
});
admin.patch("/platform/companies/:id", async (req, res) => {
  const { expectedVersion, ...input } = z
    .strictObject({
      expectedVersion: z.int().positive(),
      status: z.enum(["SUSPENDED", "ACTIVE"]).optional(),
      ...terms,
    })
    .refine((o) => Object.keys(o).length > 1)
    .parse(req.body);
  const id = z.uuid().parse(req.params.id);
  const data = await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Company" WHERE id = ${id}::uuid FOR UPDATE`;
    if (!(await tx.company.count({ where: { id } }))) fail(404, "NOT_FOUND");
    if (input.projectLimit && (await tx.project.count({ where: { companyId: id } })) > input.projectLimit)
      fail(409, "PROJECT_LIMIT_TOO_LOW");
    if (input.memberLimit) {
      const active = await tx.membership.count({ where: { companyId: id, status: "ACTIVE" } });
      const invited = await tx.invite.count({
        where: { companyId: id, usedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
      });
      if (active + invited > input.memberLimit) fail(409, "MEMBER_LIMIT_TOO_LOW");
    }
    const row = await tx.company.update({
      where: { id, version: expectedVersion },
      data: { ...input, version: { increment: 1 } },
    });
    if (input.status === "SUSPENDED") await tx.session.deleteMany({ where: { companyId: id } });
    await audit(
      tx,
      { userId: res.locals.session.userId, companyId: id },
      "company.updated",
      "Company",
      id,
      Object.fromEntries(Object.entries(input).map(([k, v]) => [k, v ?? "Unlimited"])),
    );
    return row;
  });
  res.json({ data, meta: {} });
});
admin.get(
  "/company",
  route(async (tx, c) =>
    tx.company.findUniqueOrThrow({
      where: { id: c.companyId },
      select: { id: true, name: true, slug: true, currency: true, timezone: true, version: true },
    }),
  ),
);
admin.patch(
  "/company",
  route(async (tx, c, req) => {
    requireRole(c);
    const { expectedVersion, ...data } = z
      .strictObject({ name, expectedVersion: z.int().positive() })
      .parse(req.body);
    await audit(tx, c, "company.renamed", "Company", c.companyId);
    return tx.company.update({
      where: { id: c.companyId, version: expectedVersion },
      data: { ...data, version: { increment: 1 } },
    });
  }),
);
const phone = z
  .string()
  .trim()
  .min(7)
  .max(30)
  .regex(/^\+?[\d() -]+$/)
  .refine((v) => v.replace(/\D/g, "").length >= 7)
  .nullish();
const memberStatus = z.enum(["ACTIVE", "SUSPENDED", "ARCHIVED", "REVOKED"]);
const teamFilters = pagination.extend({
  q: z.string().trim().max(120).optional(),
  role: z.enum([...role.options, "OWNER"]).optional(),
  withTotal: z.literal("1").optional(),
});
const actions = z.enum(["FINANCE", "INVENTORY", "PLANNING", "REPORTS", "PROGRESS", "PROCUREMENT", "TASKS"]);
const assignmentFields = { projectId: true, siteId: true } as const;
function checkGrant(c: Context, targetRole: string) {
  if (targetRole === "OWNER") fail(403, "FORBIDDEN");
  if (targetRole === "COMPANY_ADMIN" && c.role !== "OWNER") fail(403, "OWNER_REQUIRED");
}

admin.get(
  "/members",
  route(async (tx, c, req) => {
    requireRole(c);
    const { q, role, status, withTotal, ...params } = teamFilters
      .extend({ status: memberStatus.optional() })
      .parse(req.query);
    const search = { contains: q, mode: "insensitive" as const };
    const where = {
      companyId: c.companyId,
      role,
      status,
      ...(q && {
        OR: [
          { displayName: search },
          { phone: search },
          { user: { email: search } },
          { displayName: null, user: { name: search } },
        ],
      }),
    };
    const members = await tx.membership.findMany({
      where,
      ...portion(params),
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      include: {
        user: { select: { name: true, email: true } },
        assignments: { where: { companyId: c.companyId }, select: assignmentFields },
      },
    });
    const joined = await tx.auditLog.findMany({
      where: {
        companyId: c.companyId,
        action: "member.joined",
        targetType: "Membership",
        targetId: { in: members.map((m) => m.id) },
      },
      select: { targetId: true },
    });
    const invited = new Set(joined.map((entry) => entry.targetId));
    const rows = members.map(({ user, ...m }) => ({
      ...m,
      email: user.email,
      name: m.displayName ?? user.name,
      invited: invited.has(m.id),
    }));
    return withTotal ? { rows, total: await tx.membership.count({ where }) } : rows;
  }),
);

admin.get(
  "/invites",
  route(async (tx, c, req) => {
    requireRole(c);
    const {
      q,
      role: filterRole,
      status,
      withTotal,
      ...params
    } = teamFilters
      .extend({
        role: role.optional(),
        status: z.enum(["PENDING", "EXPIRED", "REVOKED"]).optional(),
      })
      .parse(req.query);
    const search = { contains: q, mode: "insensitive" as const };
    const now = new Date();
    const where = {
      companyId: c.companyId,
      role: filterRole ?? { not: "OWNER" },
      ...(status === "REVOKED"
        ? { revokedAt: { not: null } }
        : {
            usedAt: null,
            revokedAt: null,
            ...(status && { expiresAt: status === "PENDING" ? { gt: now } : { lte: now } }),
          }),
      ...(q && { OR: [{ name: search }, { email: search }, { phone: search }] }),
    };
    const invites = await tx.invite.findMany({
      where,
      ...portion(params),
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        role: true,
        expiresAt: true,
        createdAt: true,
        revokedAt: true,
      },
    });
    const rows = invites.map((row) => ({
      ...row,
      status: row.revokedAt ? "REVOKED" : "PENDING",
      invitationStatus: row.revokedAt ? "REVOKED" : row.expiresAt <= now ? "EXPIRED" : "PENDING",
    }));
    return withTotal ? { rows, total: await tx.invite.count({ where }) } : rows;
  }),
);

admin.post(
  "/invites",
  route(async (tx, c, req) => {
    requireRole(c);
    const input = z.strictObject({ email, role, name: name.optional(), phone }).parse(req.body);
    checkGrant(c, input.role);
    const previous = await tx.invite.findFirst({
      where: { companyId: c.companyId, email: input.email, usedAt: null, revokedAt: null },
      select: { role: true },
    });
    if (previous) checkGrant(c, previous.role);
    const result = await invite(tx, c.companyId, input.email, input.role, {
      name: input.name,
      phone: input.phone,
    });
    await audit(tx, c, "member.invited", "Invite", result.invitationId, { role: input.role });
    return result;
  }),
);

async function openInvite(tx: Tx, c: Context, id: string) {
  requireRole(c);
  const row = await tx.invite.findFirst({
    where: { companyId: c.companyId, id, usedAt: null, revokedAt: null },
    select: { id: true, email: true, role: true, name: true, phone: true },
  });
  if (!row) fail(404, "NOT_FOUND");
  checkGrant(c, row.role);
  return row;
}

admin.post(
  "/invites/:id/resend",
  route(async (tx, c, req) => {
    const row = await openInvite(tx, c, z.uuid().parse(req.params.id));
    const result = await invite(tx, c.companyId, row.email, row.role, { name: row.name, phone: row.phone });
    await audit(tx, c, "member.reinvited", "Invite", result.invitationId, {
      previousId: row.id,
      role: row.role,
    });
    return result;
  }),
);
admin.post(
  "/invites/:id/revoke",
  route(async (tx, c, req) => {
    const row = await openInvite(tx, c, z.uuid().parse(req.params.id));
    const now = new Date();
    await tx.invite.update({
      where: { companyId: c.companyId, id: row.id, usedAt: null, revokedAt: null },
      data: { usedAt: now, revokedAt: now },
    });
    await audit(tx, c, "member.invite_revoked", "Invite", row.id, { role: row.role });
    return { id: row.id, status: "REVOKED" };
  }),
);

async function managedMember(tx: Tx, c: Context, id: string) {
  requireRole(c);
  const member = await tx.membership.findFirst({
    where: { companyId: c.companyId, id },
    include: {
      user: { select: { id: true, email: true } },
      assignments: { where: { companyId: c.companyId }, select: assignmentFields },
    },
  });
  if (!member) fail(404, "NOT_FOUND");
  checkGrant(c, member.role);
  if (member.userId === c.userId) fail(403, "FORBIDDEN");
  return member;
}

function revokeMemberSessions(tx: Tx, c: Context, member: { userId: string }) {
  return tx.session.deleteMany({ where: { companyId: c.companyId, userId: member.userId } });
}

admin.post(
  "/members/:id/revoke-sessions",
  route(async (tx, c, req) => {
    if (c.role !== "OWNER") fail(403, "OWNER_REQUIRED");
    const member = await managedMember(tx, c, z.uuid().parse(req.params.id));
    const { expectedVersion } = z.strictObject({ expectedVersion: z.int().positive() }).parse(req.body);
    if (member.version !== expectedVersion) fail(409, "STALE_VERSION");
    if (member.status !== "ACTIVE") fail(409, "INACTIVE_MEMBERSHIP");

    const { count: revokedCount } = await revokeMemberSessions(tx, c, member);
    await audit(tx, c, "member.sessions_revoked", "Membership", member.id, { revokedCount });
    return { revokedCount };
  }),
);

admin.post(
  "/members/:id/reset",
  route(async (tx, c, req) => {
    const member = await managedMember(tx, c, z.uuid().parse(req.params.id));
    if (member.status !== "ACTIVE") fail(409, "INACTIVE_MEMBERSHIP");
    const { deliveryStatus } = await issueReset(tx, member.user, c.companyId);
    await audit(tx, c, "member.reset_requested", "Membership", member.id);
    return { deliveryStatus };
  }),
);

admin.get(
  "/members/:id/activity",
  route(async (tx, c, req) => {
    const member = await managedMember(tx, c, z.uuid().parse(req.params.id));
    const where = {
      companyId: c.companyId,
      OR: [{ actorId: member.userId }, { targetType: "Membership", targetId: member.id }],
    };
    const rows = await tx.auditLog.findMany({
      where,
      ...portion(req.query),
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { id: true, action: true, targetType: true, createdAt: true, actorId: true },
    });
    return {
      rows: rows.map(({ actorId, ...a }) => ({ ...a, byMember: actorId === member.userId })),
      total: await tx.auditLog.count({ where }),
    };
  }),
);
const assignment = z.strictObject({ projectId: z.uuid(), siteId: z.uuid().nullish() });
function assignmentKeys(items: z.infer<typeof assignment>[]) {
  return items.map(({ projectId, siteId }) => projectId + "/" + (siteId ?? "")).sort();
}

admin.patch(
  "/members/:id",
  route(async (tx, c, req) => {
    const id = z.uuid().parse(req.params.id);
    const member = await managedMember(tx, c, id);
    const data = z
      .strictObject({
        role: role.optional(),
        status: memberStatus.optional(),
        displayName: name.optional(),
        phone,
        disabledActions: z.array(actions).max(actions.options.length).optional(),
        expectedVersion: z.int().positive().optional(),
        assignments: z.array(assignment).max(100).optional(),
      })
      .refine((input) => Object.keys(input).some((key) => key !== "expectedVersion"))
      .parse(req.body);
    if (data.expectedVersion !== undefined && data.expectedVersion !== member.version)
      fail(409, "STALE_VERSION");
    const nextRole = data.role ?? member.role;
    checkGrant(c, nextRole);
    const statusChanged = data.status !== undefined && data.status !== member.status;
    if (statusChanged && data.status === "ACTIVE")
      await enforceMemberLimit(tx, c.companyId, member.user.email);

    // Changing roles must not silently carry over a former, broader assignment.
    const assignments = data.assignments ?? (nextRole !== member.role ? [] : member.assignments);
    const keys = assignmentKeys(assignments);
    const assignmentsChanged = keys.join() !== assignmentKeys(member.assignments).join();
    if (data.assignments || nextRole !== member.role) {
      if (
        new Set(keys).size !== keys.length ||
        assignments.some((a) => a.siteId && keys.includes(a.projectId + "/"))
      )
        fail(400, "DUPLICATE_ASSIGNMENT");
      if (assignments.length && nextRole === "COMPANY_ADMIN") fail(400, "ADMIN_HAS_GLOBAL_ACCESS");
      for (const a of assignments) {
        if (a.siteId) await checkSite(tx, c, a.projectId, a.siteId);
        else await checkProject(tx, c, a.projectId);
        if (!a.siteId && ["STOREKEEPER", "SUPERVISOR"].includes(nextRole)) fail(400, "SITE_REQUIRED");
      }
    }
    if (assignmentsChanged) {
      await tx.assignment.deleteMany({ where: { companyId: c.companyId, membershipId: id } });
      if (assignments.length)
        await tx.assignment.createMany({
          data: assignments.map((a) => ({ ...a, companyId: c.companyId, membershipId: id })),
        });
    }
    const disabledActions = data.disabledActions
      ? [...new Set(data.disabledActions)].sort()
      : member.disabledActions;
    const row = await tx.membership.update({
      where: { id, companyId: c.companyId, version: member.version },
      data: {
        role: data.role,
        status: data.status,
        displayName: data.displayName,
        phone: data.phone,
        disabledActions,
        version: { increment: 1 },
      },
    });
    if (statusChanged) await revokeMemberSessions(tx, c, member);
    await audit(tx, c, "member.updated", "Membership", id, {
      role: row.role,
      status: row.status,
      version: row.version,
      assignmentsChanged,
      statusChanged,
      previousRole: member.role,
      previousStatus: member.status,
      profileChanged: member.displayName !== row.displayName || member.phone !== row.phone,
      disabledActions: disabledActions.join(","),
    });
    return row;
  }),
);
admin.get(
  "/audit",
  route(async (tx, c, req) => {
    requireRole(c);
    const rows = await tx.auditLog.findMany({
      where: { companyId: c.companyId },
      ...portion(req.query),
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    const authors = await tx.membership.findMany({
      where: { companyId: c.companyId, userId: { in: rows.map((a) => a.actorId) } },
      select: { userId: true, displayName: true, user: { select: { name: true } } },
    });
    const names = new Map(authors.map((a) => [a.userId, a.displayName ?? a.user.name]));
    return rows.map(({ actorId, ...a }) => ({ ...a, actorName: names.get(actorId) ?? "Platform" }));
  }),
);
