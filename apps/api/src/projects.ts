import { randomUUID } from "node:crypto";
import { Decimal } from "decimal.js";
import { Router } from "express";
import { z } from "zod";
import { route, requireRole, checkProject, checkSite, fail, audit, type Context, type Tx } from "./core.ts";
import {
  id,
  money,
  positiveQuantity as quantity,
  date as day,
  text as title,
  full,
  page as windowFor,
} from "./operationRules.ts";
import { ledger, D } from "./ledger.ts";
import { attachments, claimFile } from "./attachments.ts";
import { enforceProjectLimit } from "./limits.ts";

export const projects = Router();
projects.use(attachments);

const reason = z.string().trim().min(1).max(1000);
const note = z.string().trim().max(2000);
const expectedVersion = z.int().positive();
const pagination = {
  page: z.coerce.number().int().min(1).max(100000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
};
function version(row: { version: number }, expected: number) {
  if (row.version !== expected) fail(409, "STALE_VERSION");
}
function manage(c: Context, projectId: string) {
  requireRole(c, "PROJECT_MANAGER");
  if (!full(c, projectId)) fail(403, "FORBIDDEN");
}
function mutable(project: { status: string }) {
  if (!["DRAFT", "ACTIVE", "ON_HOLD"].includes(project.status)) fail(409, "PROJECT_CLOSED");
}
function active(project: { status: string }) {
  if (project.status !== "ACTIVE") fail(409, "PROJECT_NOT_ACTIVE");
}

const projectStatus = z.enum(["DRAFT", "ACTIVE", "ON_HOLD", "COMPLETED", "CANCELLED", "ARCHIVED"]);
const projectFields = z.strictObject({
  name: title,
  clientRef: title,
  location: title,
  plannedStart: day,
  plannedEnd: day,
  currency: z.literal("TZS").optional(),
  notes: note.optional(),
  blockers: note.optional(),
});

projects.get(
  "/projects",
  route(async (tx, c, req) => {
    const q = z
      .strictObject({ ...pagination, status: projectStatus.optional(), q: title.optional() })
      .parse(req.query);
    const search = q.q ? { contains: q.q, mode: "insensitive" as const } : undefined;
    return tx.project.findMany({
      where: {
        companyId: c.companyId,
        id: c.all ? undefined : { in: c.projectIds },
        status: q.status,
        OR: search ? [{ name: search }, { code: search }, { location: search }] : undefined,
      },
      ...windowFor(q),
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    });
  }),
);

projects.post(
  "/projects",
  route(async (tx, c, req) => {
    requireRole(c);
    const data = projectFields.parse(req.body);
    if (data.plannedEnd < data.plannedStart) fail(400, "DATE_RANGE");
    await enforceProjectLimit(tx, c.companyId);
    const code = "JP-" + randomUUID().slice(0, 8).toUpperCase();
    const project = await tx.project.create({ data: { ...data, companyId: c.companyId, code } });
    await audit(tx, c, "project.create", "Project", project.id, { code });
    return project;
  }),
);

projects.get(
  "/projects/:id",
  route(async (tx, c, req) => {
    const p = await checkProject(tx, c, id.parse(req.params.id));
    const whole = full(c, p.id);
    return {
      ...p,
      whole,
      progress: await projectProgress(tx, c.companyId, p.id, whole ? undefined : c.siteIds),
    };
  }),
);

projects.get(
  "/projects/:id/owners",
  route(async (tx, c, req) => {
    const p = await checkProject(tx, c, id.parse(req.params.id));
    manage(c, p.id);
    const q = z.strictObject(pagination).parse(req.query);
    const rows = await tx.membership.findMany({
      where: {
        companyId: c.companyId,
        status: "ACTIVE",
        OR: [
          { role: { in: ["OWNER", "COMPANY_ADMIN"] } },
          { assignments: { some: { companyId: c.companyId, projectId: p.id } } },
        ],
      },
      select: { id: true, user: { select: { name: true } } },
      ...windowFor(q),
      orderBy: { id: "asc" },
    });
    return rows.map((row) => ({ id: row.id, name: row.user.name }));
  }),
);

const transitions: Record<string, string[]> = {
  DRAFT: ["ACTIVE", "CANCELLED"],
  ACTIVE: ["ON_HOLD", "CANCELLED"],
  ON_HOLD: ["ACTIVE", "CANCELLED"],
  COMPLETED: ["ARCHIVED"],
  CANCELLED: ["ARCHIVED"],
};
async function ensureResolved(tx: Tx, companyId: string, projectId: string) {
  const scope = { companyId, projectId };
  const checks = await Promise.all([
    tx.expense.count({ where: { ...scope, status: { in: ["DRAFT", "SUBMITTED", "APPROVED"] } } }),
    tx.funding.count({ where: { ...scope, status: "DRAFT" } }),
    tx.movement.count({ where: { ...scope, status: { in: ["DRAFT", "APPROVED"] } } }),
    tx.transfer.count({ where: { ...scope, status: { in: ["DRAFT", "IN_TRANSIT"] } } }),
    tx.budgetRevision.count({ where: { ...scope, status: { in: ["DRAFT", "SUBMITTED"] } } }),
    tx.materialRequest.count({ where: { ...scope, status: { in: ["SUBMITTED", "APPROVED"] } } }),
    tx.dailyReport.count({ where: { ...scope, status: { in: ["DRAFT", "SUBMITTED"] } } }),
  ]);
  if (checks.some(Boolean)) fail(409, "PENDING_TRANSACTIONS");
}

projects.patch(
  "/projects/:id",
  route(async (tx, c, req) => {
    const p = await checkProject(tx, c, id.parse(req.params.id));
    manage(c, p.id);
    const {
      expectedVersion: v,
      status,
      reason: why,
      ...fields
    } = projectFields
      .partial()
      .extend({ expectedVersion, status: projectStatus.optional(), reason: reason.optional() })
      .parse(req.body);
    // Detail edits and status transitions share this route but have separate permissions.
    const detailKeys = Object.keys(fields);
    if (detailKeys.length && c.disabledActions.includes("PLANNING")) fail(403, "PERMISSION_DISABLED");
    version(p, v);
    if (!status && !detailKeys.length) fail(400, "EMPTY_PATCH");
    if (status && !transitions[p.status]?.includes(status)) fail(409, "INVALID_TRANSITION");
    if (status) requireRole(c);
    if (detailKeys.length) {
      mutable(p);
      if (
        (p.status !== "DRAFT" || !editablePlan(p)) &&
        detailKeys.some((k) => !["notes", "blockers"].includes(k))
      )
        fail(409, "BASELINE_FROZEN");
      if ((fields.plannedEnd ?? p.plannedEnd) < (fields.plannedStart ?? p.plannedStart))
        fail(400, "DATE_RANGE");
    }
    if (status === "CANCELLED" && !why) fail(400, "REASON_REQUIRED");
    if (status === "ACTIVE" && p.status === "DRAFT") {
      const scope = { companyId: c.companyId, projectId: p.id };
      if (p.baselineStatus !== "APPROVED") fail(409, "BASELINE_REQUIRED");
      await validateBaseline(tx, p);
      if (!(await tx.budgetRevision.count({ where: { ...scope, status: "APPROVED" } })))
        fail(409, "BUDGET_REQUIRED");
    }
    if (status && p.completionStatus === "SUBMITTED") fail(409, "PENDING_COMPLETION");
    if (status && ["ARCHIVED", "CANCELLED"].includes(status)) await ensureResolved(tx, c.companyId, p.id);
    const project = await tx.project.update({
      where: { id: p.id, companyId: c.companyId, version: v },
      data: {
        ...fields,
        status,
        version: { increment: 1 },
        cancelReason: status === "CANCELLED" ? why : undefined,
        activatedAt: status === "ACTIVE" && !p.activatedAt ? new Date() : undefined,
      },
    });
    await audit(tx, c, "project.update", "Project", p.id, {
      projectId: p.id,
      from: p.status,
      to: project.status,
      version: project.version,
    });
    return project;
  }),
);

projects.get(
  ["/sites", "/projects/:id/sites"],
  route(async (tx, c, req) => {
    const q = z.strictObject({ ...pagination, projectId: id.optional() }).parse(req.query);
    const projectId = id.optional().parse(req.params.id) ?? q.projectId;
    if (projectId) await checkProject(tx, c, projectId);
    return tx.site.findMany({
      where: {
        companyId: c.companyId,
        projectId,
        OR: c.all ? undefined : [{ projectId: { in: c.fullProjectIds } }, { id: { in: c.siteIds } }],
      },
      ...windowFor(q),
      orderBy: [{ name: "asc" }, { id: "asc" }],
    });
  }),
);

projects.post(
  "/projects/:id/sites",
  route(async (tx, c, req) => {
    const p = await checkProject(tx, c, id.parse(req.params.id));
    manage(c, p.id);
    mutable(p);
    if (p.status === "DRAFT" && !editablePlan(p)) fail(409, "BASELINE_FROZEN");
    const input = z.strictObject({ name: title, location: title.optional() }).parse(req.body);
    const site = await tx.site.create({ data: { ...input, companyId: c.companyId, projectId: p.id } });
    await audit(tx, c, "site.create", "Site", site.id, { projectId: p.id });
    return site;
  }),
);

// Planning is open to assigned staff before activation. A submitted baseline is
// frozen until the owner sends it back, including work package dates and sites.
function editablePlan(p: { status: string; baselineStatus: string }) {
  return p.status === "DRAFT" && ["DRAFT", "REJECTED"].includes(p.baselineStatus);
}
async function validateBaseline(
  tx: Tx,
  p: { id: string; companyId: string; plannedStart: Date; plannedEnd: Date },
) {
  const scope = { companyId: p.companyId, projectId: p.id };
  if (!(await tx.site.count({ where: scope }))) fail(409, "SITE_REQUIRED");
  const totals = await tx.workPackage.aggregate({ where: scope, _sum: { weight: true } });
  if (!totals._sum.weight?.equals(100)) fail(409, "WEIGHTS_NOT_100");
  if (!(await tx.workPackage.count({ where: { ...scope, proposal: { ...scope, status: "ACCEPTED" } } })))
    fail(409, "ENGINEER_PROPOSAL_REQUIRED");
  if (await tx.planProposal.count({ where: { ...scope, status: "SUBMITTED" } }))
    fail(409, "PENDING_PROPOSALS");
  if (
    await tx.workPackage.count({
      where: {
        ...scope,
        OR: [
          { plannedStart: { lt: p.plannedStart } },
          { dueDate: { gt: p.plannedEnd } },
          { dueDate: { lt: p.plannedStart } },
        ],
      },
    })
  )
    fail(409, "DATE_RANGE");
}
const proposal = z.strictObject({
  siteId: id,
  name: title,
  description: title,
  unit: title,
  targetQty: quantity,
  requirements: note.min(1),
  estimatedCost: money,
});
projects.get(
  "/projects/:id/proposals",
  route(async (tx, c, req) => {
    const p = await checkProject(tx, c, id.parse(req.params.id));
    requireRole(c, "SITE_ENGINEER", "PROJECT_MANAGER", "ACCOUNTANT");
    if (c.role !== "SITE_ENGINEER" && !full(c, p.id)) fail(403, "FORBIDDEN");
    return tx.planProposal.findMany({
      where: {
        companyId: c.companyId,
        projectId: p.id,
        ...(!full(c, p.id) && { siteId: { in: c.siteIds } }),
      },
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      ...windowFor(z.strictObject(pagination).parse(req.query)),
    });
  }),
);
projects.post(
  "/projects/:id/proposals",
  route(async (tx, c, req) => {
    const p = await checkProject(tx, c, id.parse(req.params.id));
    if (c.role !== "SITE_ENGINEER") fail(403, "ENGINEER_REQUIRED");
    if (!editablePlan(p)) fail(409, "BASELINE_FROZEN");
    const body = proposal.parse(req.body);
    await checkSite(tx, c, p.id, body.siteId);
    const row = await tx.planProposal.create({
      data: { ...body, companyId: c.companyId, projectId: p.id, authorId: c.userId },
    });
    await audit(tx, c, "proposal.submit", "PlanProposal", row.id, { projectId: p.id });
    return row;
  }),
);
projects.post(
  "/projects/:id/proposals/:proposalId/reject",
  route(async (tx, c, req) => {
    const p = await checkProject(tx, c, id.parse(req.params.id));
    if (c.role !== "PROJECT_MANAGER" || !full(c, p.id)) fail(403, "FORBIDDEN");
    if (!editablePlan(p)) fail(409, "BASELINE_FROZEN");
    const body = z.strictObject({ expectedVersion, reason }).parse(req.body);
    const where = { id: id.parse(req.params.proposalId), companyId: c.companyId, projectId: p.id };
    const old = await tx.planProposal.findFirst({ where });
    if (!old) fail(404, "NOT_FOUND");
    if (old.authorId === c.userId) fail(403, "SELF_APPROVAL");
    version(old, body.expectedVersion);
    if (old.status !== "SUBMITTED") fail(409, "INVALID_TRANSITION");
    const row = await tx.planProposal.update({
      where,
      data: {
        status: "REJECTED",
        decisionNote: body.reason,
        reviewedBy: c.userId,
        reviewedAt: new Date(),
        version: { increment: 1 },
      },
    });
    await audit(tx, c, "proposal.reject", "PlanProposal", row.id, { projectId: p.id });
    return row;
  }),
);
for (const action of ["submit", "approve", "reject"]) {
  projects.post(
    "/projects/:id/baseline/" + action,
    route(async (tx, c, req) => {
      const p = await checkProject(tx, c, id.parse(req.params.id));
      const submit = action === "submit";
      if (submit ? c.role !== "PROJECT_MANAGER" || !full(c, p.id) : !c.all) fail(403, "FORBIDDEN");
      const body = z.strictObject({ expectedVersion, reason: reason.optional() }).parse(req.body);
      version(p, body.expectedVersion);
      if (p.status !== "DRAFT" || (submit ? !editablePlan(p) : p.baselineStatus !== "SUBMITTED"))
        fail(409, "INVALID_TRANSITION");
      if (!submit && p.baselineSubmittedBy === c.userId) fail(403, "SELF_APPROVAL");
      if (!submit && !body.reason) fail(400, "REASON_REQUIRED");
      if (action !== "reject") await validateBaseline(tx, p);
      const change = submit
        ? {
            baselineStatus: "SUBMITTED",
            baselineSubmittedBy: c.userId,
            baselineSubmittedAt: new Date(),
            baselineDecidedBy: null,
            baselineDecidedAt: null,
            baselineNote: null,
          }
        : {
            baselineStatus: action === "approve" ? "APPROVED" : "REJECTED",
            baselineDecidedBy: c.userId,
            baselineDecidedAt: new Date(),
            baselineNote: body.reason,
          };
      const result = await tx.project.update({
        where: { id: p.id, companyId: c.companyId, version: p.version },
        data: { ...change, version: { increment: 1 } },
      });
      await audit(tx, c, "baseline." + action, "Project", p.id, {
        projectId: p.id,
        version: result.version,
        reason: body.reason ?? "",
      });
      return result;
    }),
  );
}

const work = z.strictObject({
  name: title.optional(),
  siteId: id.nullish(),
  proposalId: id.optional(),
  plannedStart: day.optional(),
  description: title,
  unit: title,
  targetQty: quantity,
  weight: money.refine((s) => Number(s) <= 100),
  ownerId: id.optional(),
  dueDate: day,
});

projects.post(
  "/projects/:id/work-packages",
  route(async (tx, c, req) => {
    const p = await checkProject(tx, c, id.parse(req.params.id));
    manage(c, p.id);
    if (!editablePlan(p)) fail(409, "BASELINE_FROZEN");
    const input = work.parse(req.body);
    const scope = { companyId: c.companyId, projectId: p.id };
    if (input.proposalId) {
      if (c.role !== "PROJECT_MANAGER") fail(403, "FORBIDDEN");
      const source = await tx.planProposal.findFirst({ where: { ...scope, id: input.proposalId } });
      if (!source) fail(404, "NOT_FOUND");
      if (source.authorId === c.userId) fail(403, "SELF_APPROVAL");
      if (source.status !== "SUBMITTED") fail(409, "INVALID_TRANSITION");
      if (input.siteId && input.siteId !== source.siteId) fail(409, "INVALID_SITE");
      input.siteId = source.siteId;
      await tx.planProposal.update({
        where: { ...scope, id: source.id, status: "SUBMITTED" },
        data: { status: "ACCEPTED", reviewedBy: c.userId, reviewedAt: new Date(), version: { increment: 1 } },
      });
      await audit(tx, c, "proposal.accept", "PlanProposal", source.id, { projectId: p.id });
    }
    if (input.siteId) await checkSite(tx, c, p.id, input.siteId);
    const plannedStart = input.plannedStart ?? p.plannedStart;
    if (plannedStart < p.plannedStart || input.dueDate < plannedStart || input.dueDate > p.plannedEnd)
      fail(400, "DATE_RANGE");
    const ownerId = input.ownerId ?? c.membershipId;
    const owner = await tx.membership.findFirst({
      where: { companyId: c.companyId, id: ownerId, status: "ACTIVE" },
    });
    if (!owner) fail(404, "NOT_FOUND");
    if (
      !["OWNER", "COMPANY_ADMIN"].includes(owner.role) &&
      !(await tx.assignment.count({
        where: {
          ...scope,
          membershipId: ownerId,
          ...(input.siteId && { OR: [{ siteId: null }, { siteId: input.siteId }] }),
        },
      }))
    )
      fail(404, "NOT_FOUND");
    // Draft weights may temporarily exceed the final limit. validateBaseline
    // checks the exact aggregate at submission, approval and activation.
    const row = await tx.workPackage.create({
      data: { ...input, ...scope, ownerId, plannedStart, name: input.name ?? input.description },
    });
    await audit(tx, c, "workPackage.create", "WorkPackage", row.id, { projectId: p.id });
    return row;
  }),
);

projects.patch(
  "/projects/:id/work-packages/:packageId",
  route(async (tx, c, req) => {
    const p = await checkProject(tx, c, id.parse(req.params.id));
    manage(c, p.id);
    if (!editablePlan(p)) fail(409, "BASELINE_FROZEN");
    const { expectedVersion: v, ...fields } = work
      .omit({ ownerId: true, siteId: true, proposalId: true })
      .partial()
      .extend({ expectedVersion })
      .parse(req.body);
    const scope = { companyId: c.companyId, projectId: p.id };
    const row = await tx.workPackage.findFirst({ where: { ...scope, id: id.parse(req.params.packageId) } });
    if (!row) fail(404, "NOT_FOUND");
    version(row, v);
    const plannedStart = fields.plannedStart ?? row.plannedStart ?? p.plannedStart;
    const dueDate = fields.dueDate ?? row.dueDate;
    if (plannedStart < p.plannedStart || dueDate < plannedStart || dueDate > p.plannedEnd)
      fail(400, "DATE_RANGE");
    if (
      await tx.task.count({
        where: {
          ...scope,
          workPackageId: row.id,
          OR: [{ plannedStart: { lt: plannedStart } }, { dueDate: { gt: dueDate } }],
        },
      })
    )
      fail(409, "TASK_DATE_RANGE");
    const result = await tx.workPackage.update({
      where: { ...scope, id: row.id, version: v },
      data: { ...fields, version: { increment: 1 } },
    });
    await audit(tx, c, "workPackage.update", "WorkPackage", row.id, { projectId: p.id });
    return result;
  }),
);

projects.get(
  "/projects/:id/milestones",
  route(async (tx, c, req) => {
    const p = await checkProject(tx, c, id.parse(req.params.id));
    const q = z.strictObject(pagination).parse(req.query);
    const rows = await tx.milestone.findMany({
      where: { projectId: p.id, companyId: c.companyId },
      ...windowFor(q),
      orderBy: [{ plannedDate: "asc" }, { id: "asc" }],
    });
    const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Africa/Dar_es_Salaam" }).format(new Date());
    return rows.map((row) => ({
      ...row,
      status: row.actualDate
        ? "COMPLETE"
        : row.plannedDate.toISOString().slice(0, 10) < today
          ? "OVERDUE"
          : row.startedDate
            ? "IN_PROGRESS"
            : "NOT_STARTED",
    }));
  }),
);

projects.post(
  "/projects/:id/milestones",
  route(async (tx, c, req) => {
    const p = await checkProject(tx, c, id.parse(req.params.id));
    manage(c, p.id);
    mutable(p);
    const input = z.strictObject({ name: title, plannedDate: day, notes: note.optional() }).parse(req.body);
    const row = await tx.milestone.create({ data: { ...input, companyId: c.companyId, projectId: p.id } });
    await audit(tx, c, "milestone.create", "Milestone", row.id, { projectId: p.id });
    return row;
  }),
);

projects.patch(
  "/projects/:id/milestones/:milestoneId",
  route(async (tx, c, req) => {
    const p = await checkProject(tx, c, id.parse(req.params.id));
    manage(c, p.id);
    active(p);
    const { expectedVersion: v, ...input } = z
      .strictObject({
        expectedVersion,
        startedDate: day.optional(),
        actualDate: day.optional(),
        notes: note.optional(),
      })
      .parse(req.body);
    const where = { companyId: c.companyId, projectId: p.id, id: id.parse(req.params.milestoneId) };
    const row = await tx.milestone.findFirst({ where });
    if (!row) fail(404, "NOT_FOUND");
    version(row, v);
    if (row.actualDate || (row.startedDate && input.startedDate)) fail(409, "INVALID_TRANSITION");
    const started = input.startedDate ?? row.startedDate;
    if (input.actualDate && (!started || input.actualDate < started)) fail(400, "DATE_RANGE");
    const result = await tx.milestone.update({
      where: { ...where, version: v },
      data: { ...input, version: { increment: 1 } },
    });
    await audit(tx, c, "milestone.update", "Milestone", row.id, { projectId: p.id });
    return result;
  }),
);

// A budget revision is a complete snapshot. Its stable line codes reconcile
// historical expenses with the current limit, even after a new approval.
const line = z.strictObject({
  code: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9_-]{1,40}$/)
    .toUpperCase(),
  category: title,
  description: note.optional(),
  quantity: quantity.optional(),
  unit: title.optional(),
  unitCost: money.optional(),
  evidenceId: id.optional(),
  amount: money,
  siteId: id.nullish(),
});

projects.get(
  "/projects/:id/budget-lines",
  route(async (tx, c, req) => {
    const p = await checkProject(tx, c, id.parse(req.params.id));
    requireRole(c, "PROJECT_MANAGER", "ACCOUNTANT", "SITE_ENGINEER");
    const q = z.strictObject(pagination).parse(req.query);
    if (c.role !== "SITE_ENGINEER" && !full(c, p.id)) fail(403, "FORBIDDEN");
    return tx.budgetLine.findMany({
      where: {
        companyId: c.companyId,
        projectId: p.id,
        budget: { companyId: c.companyId, projectId: p.id, status: "APPROVED" },
        OR: full(c, p.id) ? undefined : [{ siteId: null }, { siteId: { in: c.siteIds } }],
      },
      select: { id: true, code: true, category: true, siteId: true },
      orderBy: { code: "asc" },
      ...windowFor(q),
    });
  }),
);

projects.get(
  "/projects/:id/budgets",
  route(async (tx, c, req) => {
    const p = await checkProject(tx, c, id.parse(req.params.id));
    requireRole(c, "PROJECT_MANAGER", "ACCOUNTANT");
    if (!full(c, p.id)) fail(403, "FORBIDDEN");
    const q = z.strictObject(pagination).parse(req.query);
    const scope = { companyId: c.companyId, projectId: p.id };
    return tx.budgetRevision.findMany({
      where: scope,
      include: { lines: { where: scope, orderBy: { code: "asc" } } },
      ...windowFor(q),
      orderBy: { revision: "desc" },
    });
  }),
);

projects.post(
  "/projects/:id/budgets",
  route(async (tx, c, req) => {
    const p = await checkProject(tx, c, id.parse(req.params.id));
    manage(c, p.id);
    if (c.role === "OWNER") fail(403, "INDEPENDENT_PREPARER_REQUIRED");
    mutable(p);
    const input = z
      .strictObject({ reason, lines: z.array(line).min(1).max(100), previousId: id.nullish() })
      .parse(req.body);
    if (new Set(input.lines.map((l) => l.code)).size !== input.lines.length) fail(400, "DUPLICATE_LINE");
    for (const item of input.lines) {
      if (!item.unit && !item.quantity && !item.unitCost) continue;
      if (!item.quantity || !item.unit || !item.unitCost) fail(400, "INCOMPLETE_CALCULATION");
      if (!new D(item.quantity).times(item.unitCost).toDecimalPlaces(2).eq(item.amount))
        fail(400, "INCORRECT_ESTIMATE");
    }
    const scope = { companyId: c.companyId, projectId: p.id };
    const siteIds = Array.from(new Set(input.lines.flatMap((l) => (l.siteId ? [l.siteId] : []))));
    if (
      siteIds.length &&
      (await tx.site.count({ where: { ...scope, id: { in: siteIds } } })) !== siteIds.length
    )
      fail(404, "NOT_FOUND");
    const current = await tx.budgetRevision.findFirst({
      where: { ...scope, status: "APPROVED" },
      include: { lines: { where: scope } },
    });
    if ((input.previousId ?? null) !== (current?.id ?? null)) fail(409, "STALE_VERSION");
    if (await tx.budgetRevision.count({ where: { ...scope, status: { in: ["DRAFT", "SUBMITTED"] } } }))
      fail(409, "PENDING_BUDGET");
    for (const old of current?.lines ?? []) {
      const next = input.lines.find((l) => l.code === old.code);
      if (!next || old.siteId !== (next.siteId ?? null)) fail(409, "KEEP_LINE_SCOPE");
    }
    const latest = await tx.budgetRevision.findFirst({ where: scope, orderBy: { revision: "desc" } });
    const row = await tx.budgetRevision.create({
      data: {
        ...scope,
        revision: (latest?.revision ?? 0) + 1,
        previousId: current?.id,
        reason: input.reason,
        requesterId: c.userId,
      },
    });
    const lines = input.lines.map((l) => ({ ...l, ...scope, id: randomUUID(), budgetRevisionId: row.id }));
    for (const item of lines) {
      if (item.evidenceId)
        await claimFile(
          tx,
          c.companyId,
          c.userId,
          p.id,
          item.siteId ?? null,
          "BUDGET",
          item.id,
          item.evidenceId,
        );
    }
    await tx.budgetLine.createMany({ data: lines });
    await audit(tx, c, "budget.propose", "BudgetRevision", row.id, {
      projectId: p.id,
      revision: row.revision,
    });
    return row;
  }),
);

for (const action of ["submit", "review", "withdraw"]) {
  projects.post(
    "/budgets/:id/" + action,
    route(async (tx, c, req) => {
      const where = { companyId: c.companyId, id: id.parse(req.params.id) };
      const row = await tx.budgetRevision.findFirst({ where });
      if (!row) fail(404, "NOT_FOUND");
      const p = await checkProject(tx, c, row.projectId);
      if (!full(c, p.id)) fail(403, "FORBIDDEN");
      mutable(p);
      const input = z
        .strictObject({
          expectedVersion,
          reason: reason.optional(),
          decision: z.enum(["RECOMMEND", "REJECT", "CORRECTIONS"]).optional(),
        })
        .parse(req.body);
      if (action !== "review" && input.decision) fail(400, "INVALID_DECISION");
      const decision = input.decision ?? "RECOMMEND";
      version(row, input.expectedVersion);
      if (action === "review") {
        if (c.role !== "ACCOUNTANT" || c.userId === row.requesterId) fail(403, "FORBIDDEN");
        if (row.status !== "SUBMITTED" || row.reviewDecision) fail(409, "INVALID_TRANSITION");
      } else {
        manage(c, p.id);
        if (row.requesterId !== c.userId && !(action === "withdraw" && c.all)) fail(403, "FORBIDDEN");
        if (row.status !== "DRAFT") fail(409, "INVALID_TRANSITION");
      }
      if (action !== "submit" && !input.reason) fail(400, "REASON_REQUIRED");
      const change =
        action === "review"
          ? {
              reviewedBy: c.userId,
              reviewedAt: new Date(),
              reviewNote: input.reason,
              reviewDecision: decision,
              status:
                decision === "RECOMMEND" ? "SUBMITTED" : decision === "REJECT" ? "REJECTED" : "CORRECTIONS",
            }
          : action === "submit"
            ? { status: "SUBMITTED", submittedAt: new Date() }
            : { status: "WITHDRAWN", decidedBy: c.userId, decidedAt: new Date(), decisionNote: input.reason };
      const result = await tx.budgetRevision.update({
        where: { ...where, projectId: p.id, version: input.expectedVersion },
        data: { ...change, version: { increment: 1 } },
      });
      await audit(tx, c, "budget." + action, "BudgetRevision", row.id, {
        projectId: p.id,
        revision: row.revision,
        ...(action === "review" && { decision }),
      });
      return result;
    }),
  );
}
for (const decision of ["approve", "reject"]) {
  projects.post(
    "/budgets/:id/" + decision,
    route(async (tx, c, req) => {
      const row = await tx.budgetRevision.findFirst({
        where: { companyId: c.companyId, id: id.parse(req.params.id) },
      });
      if (!row) fail(404, "NOT_FOUND");
      const p = await checkProject(tx, c, row.projectId);
      if (c.role !== "OWNER") fail(403, "OWNER_REQUIRED");
      mutable(p);
      const input = z.strictObject({ expectedVersion, reason }).parse(req.body);
      version(row, input.expectedVersion);
      if (row.requesterId === c.userId || row.reviewedBy === c.userId) fail(403, "SELF_APPROVAL");
      if (row.status !== "SUBMITTED") fail(409, "INVALID_TRANSITION");
      const scope = { companyId: c.companyId, projectId: p.id };
      if (decision === "approve") {
        if (!row.reviewedAt || row.reviewDecision !== "RECOMMEND") fail(409, "ACCOUNTANT_REVIEW_REQUIRED");
        const current = await tx.budgetRevision.findFirst({ where: { ...scope, status: "APPROVED" } });
        if ((current?.id ?? null) !== row.previousId) fail(409, "STALE_VERSION");
        const lines = await tx.budgetLine.findMany({ where: { ...scope, budgetRevisionId: row.id } });
        const amounts = new Map(lines.map((l) => [l.code, new D(l.amount.toString())]));
        const used = await ledger(tx, c.companyId, p.id);
        for (const [code, { spent, committed }] of used) {
          if (spent.plus(committed).gt(amounts.get(code) ?? 0)) fail(409, "BELOW_COMMITTED_BUDGET");
        }
        if (current)
          await tx.budgetRevision.update({
            where: { ...scope, id: current.id, status: "APPROVED" },
            data: { status: "SUPERSEDED", version: { increment: 1 } },
          });
      }
      const result = await tx.budgetRevision.update({
        where: { ...scope, id: row.id, version: row.version },
        data: {
          status: decision === "approve" ? "APPROVED" : "REJECTED",
          decidedBy: c.userId,
          decisionNote: input.reason,
          decidedAt: new Date(),
          version: { increment: 1 },
        },
      });
      await audit(tx, c, "budget." + decision, "BudgetRevision", row.id, {
        projectId: p.id,
        revision: row.revision,
      });
      return result;
    }),
  );
}

// An approved correction supersedes the earlier day's quantities in the same
// transaction. Until approval the original is still counted, even during review.
const reviewed = ["APPROVED", "PUBLISHED"];
async function quantities(tx: Tx, companyId: string, projectId: string, siteIds?: string[]) {
  const rows = await tx.progressEntry.groupBy({
    by: ["workPackageId"],
    _sum: { qtyDelta: true },
    where: {
      companyId,
      projectId,
      report: {
        companyId,
        projectId,
        status: { in: reviewed },
        supersededAt: null,
        siteId: siteIds ? { in: siteIds } : undefined,
      },
    },
  });
  return new Map(rows.map((r) => [r.workPackageId, new D(r._sum.qtyDelta?.toString() ?? "0")]));
}

// Recheck closeout when the owner signs. New requests, tasks or report
// corrections may have appeared since the manager submitted the handover.
for (const action of ["submit", "approve", "reject"]) {
  projects.post(
    "/projects/:id/completion/" + action,
    route(async (tx, c, req) => {
      const project = await checkProject(tx, c, id.parse(req.params.id));
      const submit = action === "submit";
      if (submit ? c.role !== "PROJECT_MANAGER" || !full(c, project.id) : c.role !== "OWNER")
        fail(403, "FORBIDDEN");
      active(project);
      const body = z.strictObject({ expectedVersion, reason }).parse(req.body);
      version(project, body.expectedVersion);
      if (submit === (project.completionStatus === "SUBMITTED")) fail(409, "INVALID_TRANSITION");
      if (!submit && project.completionRequestedBy === c.userId) fail(403, "SELF_APPROVAL");
      const scope = { companyId: c.companyId, projectId: project.id };
      if (action !== "reject") {
        await ensureResolved(tx, c.companyId, project.id);
        if (await tx.task.count({ where: { ...scope, status: { not: "COMPLETED" } } }))
          fail(409, "UNFINISHED_TASKS");
        if (await tx.milestone.count({ where: { ...scope, actualDate: null } }))
          fail(409, "UNFINISHED_MILESTONES");
        const packages = await tx.workPackage.findMany({ where: scope });
        const verified = await quantities(tx, c.companyId, project.id);
        // Never use a rounded dashboard percentage to authorize completion.
        if (!packages.length || packages.some((w) => !verified.get(w.id)?.eq(w.targetQty.toString())))
          fail(409, "INCOMPLETE_PROGRESS");
      }
      const now = new Date();
      const change = submit
        ? {
            completionStatus: "SUBMITTED",
            completionRequestedAt: now,
            completionRequestedBy: c.userId,
            completionReviewedAt: null,
            completionReviewedBy: null,
          }
        : {
            completionStatus: action === "approve" ? "APPROVED" : "REJECTED",
            completionReviewedAt: now,
            completionReviewedBy: c.userId,
            ...(action === "approve" && { status: "COMPLETED", completedAt: now }),
          };
      const result = await tx.project.update({
        where: { companyId: c.companyId, id: project.id, version: project.version },
        data: { ...change, completionNote: body.reason, version: { increment: 1 } },
      });
      await audit(tx, c, "completion." + action, "Project", project.id, {
        projectId: project.id,
        version: result.version,
        reason: body.reason,
      });
      return result;
    }),
  );
}

export function weightedProgress(
  packages: { id: string; weight: { toString(): string }; targetQty: { toString(): string } }[],
  totals: Map<string, Decimal>,
) {
  let weights = new D(0);
  let progress = new D(0);
  for (const item of packages) {
    const fraction = (totals.get(item.id) ?? new D(0)).div(item.targetQty.toString());
    weights = weights.plus(item.weight.toString());
    progress = progress.plus(fraction.times(item.weight.toString()));
  }
  return weights.eq(100) ? progress.toFixed(2) : null;
}

export async function projectProgress(tx: Tx, companyId: string, projectId: string, siteIds?: string[]) {
  const p = await tx.project.findFirst({
    where: { companyId, id: projectId },
    select: { activatedAt: true, status: true },
  });
  if (!p || p.status === "DRAFT" || (!p.activatedAt && ["CANCELLED", "ARCHIVED"].includes(p.status)))
    return null;
  const packages = await tx.workPackage.findMany({ where: { companyId, projectId } });
  return weightedProgress(packages, await quantities(tx, companyId, projectId, siteIds));
}

projects.get(
  "/projects/:id/work-packages",
  route(async (tx, c, req) => {
    const p = await checkProject(tx, c, id.parse(req.params.id));
    const q = z.strictObject(pagination).parse(req.query);
    const where = { companyId: c.companyId, projectId: p.id };
    const rows = await tx.workPackage.findMany({
      where: { ...where, ...(!full(c, p.id) && { OR: [{ siteId: null }, { siteId: { in: c.siteIds } }] }) },
      ...windowFor(q),
      orderBy: [{ dueDate: "asc" }, { id: "asc" }],
    });
    const totals = await quantities(tx, c.companyId, p.id, full(c, p.id) ? undefined : c.siteIds);
    const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Africa/Dar_es_Salaam" }).format(new Date());
    return rows.map((row) => {
      const done = totals.get(row.id) ?? new D(0);
      const status =
        p.status === "DRAFT"
          ? "DRAFT"
          : done.gte(row.targetQty.toString())
            ? "COMPLETE"
            : row.dueDate.toISOString().slice(0, 10) < today
              ? "OVERDUE"
              : done.gt(0)
                ? "IN_PROGRESS"
                : "NOT_STARTED";
      return { ...row, status, approvedQty: done.toFixed(3) };
    });
  }),
);

const reportRoles = ["PROJECT_MANAGER", "SITE_ENGINEER", "SUPERVISOR"];
const entry = z.strictObject({ workPackageId: id, qtyDelta: quantity });
const daily = z.strictObject({
  projectId: id,
  siteId: id,
  reportDate: day,
  weather: note.optional(),
  workDone: note.min(1),
  materialsUsed: note.optional(),
  manpower: z.int().nonnegative().max(100000),
  safetyNotes: note.optional(),
  blockers: note.optional(),
  entries: z.array(entry).max(100),
  fileIds: z.array(id).max(8).default([]),
  previousId: id.nullish(),
});

projects.get(
  "/daily-reports",
  route(async (tx, c, req) => {
    const q = z.strictObject({ ...pagination, projectId: id, siteId: id.optional() }).parse(req.query);
    await checkProject(tx, c, q.projectId);
    if (q.siteId) await checkSite(tx, c, q.projectId, q.siteId);
    requireRole(c, ...reportRoles);
    const scope = { companyId: c.companyId, projectId: q.projectId };
    const where = { ...scope, siteId: q.siteId ?? (full(c, q.projectId) ? undefined : { in: c.siteIds }) };
    const rows = await tx.dailyReport.findMany({
      where,
      ...windowFor(q),
      orderBy: [{ reportDate: "desc" }, { revision: "desc" }, { id: "asc" }],
      include: { entries: { where: scope } },
    });
    const files = await tx.attachment.findMany({
      where: { ...where, kind: "REPORT", state: "READY", targetId: { in: rows.map((r) => r.id) } },
      select: { id: true, targetId: true, mime: true, bytes: true },
    });
    const authors = await tx.membership.findMany({
      where: { companyId: c.companyId, userId: { in: rows.map((r) => r.authorId) } },
      select: { userId: true, user: { select: { name: true } } },
    });
    const names = new Map(authors.map((a) => [a.userId, a.user.name]));
    return rows.map((r) => ({
      ...r,
      authorName: names.get(r.authorId),
      files: files.filter((f) => f.targetId === r.id),
    }));
  }),
);

projects.post(
  "/daily-reports",
  route(async (tx, c, req) => {
    const { entries, fileIds, previousId, ...fields } = daily.parse(req.body);
    const { projectId, siteId, reportDate } = fields;
    const p = await checkProject(tx, c, projectId);
    await checkSite(tx, c, projectId, siteId);
    requireRole(c, ...reportRoles);
    active(p);
    const scope = { companyId: c.companyId, projectId };
    const ids = entries.map((e) => e.workPackageId);
    if (new Set(ids).size !== ids.length) fail(400, "DUPLICATE_PACKAGE");
    if (
      (await tx.workPackage.count({
        where: { ...scope, id: { in: ids }, OR: [{ siteId: null }, { siteId }] },
      })) !== ids.length
    )
      fail(404, "NOT_FOUND");
    const latest = await tx.dailyReport.findFirst({
      where: { ...scope, siteId, reportDate },
      orderBy: { revision: "desc" },
    });
    if ((previousId ?? null) !== (latest?.id ?? null) || latest?.status === "SUBMITTED")
      fail(409, "REPORT_EXISTS");
    if (latest?.status === "DRAFT") {
      if (latest.authorId !== c.userId) fail(403, "FORBIDDEN");
      await tx.dailyReport.update({
        where: { ...scope, id: latest.id },
        data: { status: "SUPERSEDED", supersededAt: new Date(), version: { increment: 1 } },
      });
    }
    const row = await tx.dailyReport.create({
      data: {
        ...fields,
        companyId: c.companyId,
        revision: (latest?.revision ?? 0) + 1,
        previousId,
        authorId: c.userId,
      },
    });
    if (entries.length)
      await tx.progressEntry.createMany({
        data: entries.map((e) => ({ ...scope, ...e, dailyReportId: row.id })),
      });
    for (const fileId of fileIds)
      await claimFile(tx, c.companyId, c.userId, projectId, siteId, "REPORT", row.id, fileId);
    await audit(tx, c, "report.create", "DailyReport", row.id, { projectId, revision: row.revision });
    return row;
  }),
);

for (const action of ["submit", "approve", "reject", "publish"]) {
  projects.post(
    "/daily-reports/:id/" + action,
    route(async (tx, c, req) => {
      const row = await tx.dailyReport.findFirst({
        where: { companyId: c.companyId, id: id.parse(req.params.id) },
      });
      if (!row) fail(404, "NOT_FOUND");
      const scope = { companyId: c.companyId, projectId: row.projectId };
      const p = await checkProject(tx, c, row.projectId);
      await checkSite(tx, c, p.id, row.siteId);
      requireRole(c, ...reportRoles);
      active(p);
      const input = z.strictObject({ expectedVersion, reason: reason.optional() }).parse(req.body);
      version(row, input.expectedVersion);
      const expected = action === "submit" ? "DRAFT" : action === "publish" ? "APPROVED" : "SUBMITTED";
      if (row.status !== expected || row.supersededAt) fail(409, "INVALID_TRANSITION");
      if (action === "submit") {
        if (row.authorId !== c.userId) fail(403, "FORBIDDEN");
      } else {
        requireRole(c, "PROJECT_MANAGER");
        if (row.authorId === c.userId) fail(403, "SELF_APPROVAL");
      }
      if (action === "reject" && !input.reason) fail(400, "REASON_REQUIRED");
      const now = new Date();
      if (action === "approve") {
        // Remove only the previous approved version of THIS site/day. Rollback on excess.
        await tx.dailyReport.updateMany({
          where: {
            ...scope,
            siteId: row.siteId,
            reportDate: row.reportDate,
            status: { in: reviewed },
            supersededAt: null,
          },
          data: { supersededAt: now, version: { increment: 1 } },
        });
        const totals = await quantities(tx, c.companyId, p.id);
        const additions = await tx.progressEntry.findMany({
          where: { ...scope, dailyReportId: row.id },
          include: { workPackage: { select: { targetQty: true } } },
        });
        for (const e of additions) {
          const cumulative = (totals.get(e.workPackageId) ?? new D(0)).plus(e.qtyDelta.toString());
          if (cumulative.gt(e.workPackage.targetQty.toString())) fail(409, "TARGET_EXCEEDED");
        }
      }
      const change =
        action === "submit"
          ? { status: "SUBMITTED", submittedAt: now }
          : action === "publish"
            ? { status: "PUBLISHED", publishedAt: now, publishedBy: c.userId }
            : {
                status: action === "approve" ? "APPROVED" : "REJECTED",
                decidedAt: now,
                decidedBy: c.userId,
                decisionNote: input.reason,
              };
      const result = await tx.dailyReport.update({
        where: { ...scope, id: row.id, version: row.version },
        data: { ...change, version: { increment: 1 } },
      });
      await audit(tx, c, "report." + action, "DailyReport", row.id, {
        projectId: p.id,
        revision: row.revision,
      });
      return result;
    }),
  );
}
