import { randomUUID } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { claimFile } from "./attachments.ts";
import { audit, checkSite, fail, requireRole, route, type Context, type Tx } from "./core.ts";
import { D, financeSummary, ledger } from "./ledger.ts";
import {
  date,
  expectState,
  full,
  id,
  listQuery,
  missing,
  money,
  note,
  page,
  reference,
  scope,
  siteScope,
  text,
  versioned,
} from "./operationRules.ts";
import { inventory } from "./inventory.ts";

export const operations = Router();
operations.use(inventory);

const base = z.strictObject({
  projectId: id,
  date,
  currency: z.literal("TZS"),
  amount: money,
  evidenceId: id,
});
const draft = base.extend({
  siteId: id,
  budgetLineId: id,
  payee: text,
  description: note,
  materialRequestId: id.optional(),
});
const funding = base.extend({ source: reference, reference });
const decision = versioned.extend({ reason: note });
const approval = decision.extend({ budgetOverride: note.optional(), cashOverride: note.optional() });
const payment = versioned.extend({ reference, method: text, proofId: id });
const query = listQuery.extend({
  status: z.enum(["DRAFT", "SUBMITTED", "REJECTED", "APPROVED", "POSTED", "CANCELLED"]).optional(),
});

function requireFinance(c: Context, projectId: string) {
  requireRole(c, "PROJECT_MANAGER", "ACCOUNTANT");
  if (!full(c, projectId)) missing();
}

function requireAccountant(c: Context) {
  if (c.role !== "ACCOUNTANT") fail(403, "ACCOUNTANT_REQUIRED");
}

// Filter by the active tenant and assigned resources even for direct ID requests.
async function expenseById(tx: Tx, c: Context, expenseId: string, active = true) {
  requireRole(c, "PROJECT_MANAGER", "SITE_ENGINEER", "ACCOUNTANT");
  const item =
    (await tx.expense.findFirst({
      where: {
        id: expenseId,
        companyId: c.companyId,
        ...(c.role === "SITE_ENGINEER" && { createdBy: c.userId }),
        ...(!c.all && { OR: [{ projectId: { in: c.fullProjectIds } }, { siteId: { in: c.siteIds } }] }),
      },
    })) ?? missing();
  if (c.role !== "SITE_ENGINEER") requireFinance(c, item.projectId);
  await scope(tx, c, item.projectId, active);
  await checkSite(tx, c, item.projectId, item.siteId);
  return item;
}

async function fundingById(tx: Tx, c: Context, fundingId: string) {
  requireRole(c, "ACCOUNTANT", "PROJECT_MANAGER");
  const item =
    (await tx.funding.findFirst({
      where: {
        id: fundingId,
        companyId: c.companyId,
        ...(!c.all && { projectId: { in: c.fullProjectIds } }),
      },
    })) ?? missing();
  await scope(tx, c, item.projectId, true);
  return item;
}

operations.get(
  "/finance/summary",
  route(async (tx, c, req) => {
    const { projectId } = z.strictObject({ projectId: id }).parse(req.query);
    requireFinance(c, projectId);
    await scope(tx, c, projectId);
    return financeSummary(tx, c.companyId, projectId);
  }),
);

operations.get(
  "/expenses",
  route(async (tx, c, req) => {
    requireRole(c, "PROJECT_MANAGER", "SITE_ENGINEER", "ACCOUNTANT");
    const q = query.extend({ siteId: id.optional() }).parse(req.query);
    const project = await siteScope(tx, c, q.projectId, q.siteId);
    const own = c.role === "SITE_ENGINEER";
    if (!own) requireFinance(c, q.projectId);
    const expenses = await tx.expense.findMany({
      include: { procurement: { select: { status: true, order: { select: { reference: true } } } } },
      where: { ...project, status: q.status, ...(own && { createdBy: c.userId }) },
      ...page(q),
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    const filter = {
      companyId: c.companyId,
      projectId: q.projectId,
      expenseId: { in: expenses.map((e) => e.id) },
    };
    const decisions = await tx.expenseApproval.findMany({ where: filter });
    const newer = await tx.expense.findMany({
      where: {
        ...project,
        previousId: { in: expenses.map((e) => e.id) },
        ...(own && { createdBy: c.userId }),
      },
      select: { previousId: true },
    });
    const events = own ? [] : await tx.financeEvent.findMany({ where: filter });
    const links = expenses.flatMap((e) =>
      e.materialRequestId && e.status !== "REJECTED" ? [e.materialRequestId] : [],
    );
    const receipts =
      own || !links.length
        ? []
        : await tx.movement.findMany({
            where: { ...project, kind: "RECEIPT", status: "POSTED", materialRequestId: { in: links } },
            select: { materialRequestId: true, evidenceId: true, reference: true },
          });
    return expenses.map((e) => {
      const review = decisions.find((a) => a.expenseId === e.id);
      return {
        ...e,
        receipt:
          e.status === "REJECTED"
            ? undefined
            : receipts.find((r) => r.materialRequestId === e.materialRequestId),
        revised: newer.some((r) => r.previousId === e.id),
        approval: own ? review && { reason: review.reason } : review,
        posted: events.find((a) => a.expenseId === e.id && a.kind === "EXPENSE"),
        reversal: events.find((a) => a.expenseId === e.id && a.reversalOfId),
      };
    });
  }),
);

operations.get(
  "/expenses/:id",
  route(async (tx, c, req) => expenseById(tx, c, id.parse(req.params.id), false)),
);

async function createExpense(
  tx: Tx,
  c: Context,
  data: z.infer<typeof draft>,
  previousId?: string,
  revision = 1,
) {
  requireRole(c, "SITE_ENGINEER", "PROJECT_MANAGER", "ACCOUNTANT");
  const project = await scope(tx, c, data.projectId, true);
  await checkSite(tx, c, data.projectId, data.siteId);
  if (c.role !== "SITE_ENGINEER") requireFinance(c, data.projectId);
  if (data.materialRequestId) fail(409, "PROCUREMENT_REQUIRED");
  const line =
    (await tx.budgetLine.findFirst({
      where: {
        ...project,
        id: data.budgetLineId,
        budget: { ...project, status: "APPROVED" },
        OR: [{ siteId: data.siteId }, { siteId: null }],
      },
    })) ?? missing();
  const expenseId = randomUUID();
  await claimFile(
    tx,
    c.companyId,
    c.userId,
    data.projectId,
    data.siteId,
    "EXPENSE",
    expenseId,
    data.evidenceId,
  );
  const row = await tx.expense.create({
    data: {
      ...data,
      ...project,
      id: expenseId,
      createdBy: c.userId,
      previousId,
      revision,
      lineCode: line.code,
      category: line.category,
    },
  });
  await audit(tx, c, previousId ? "expense.revise" : "expense.create", "Expense", row.id, {
    ...(row.materialRequestId && { materialRequestId: row.materialRequestId }),
    revision,
    projectId: row.projectId,
  });
  return row;
}

operations.post(
  "/expenses",
  route(async (tx, c, req) => createExpense(tx, c, draft.parse(req.body))),
);
operations.patch(
  "/expenses/:id",
  route(async (tx, c, req) => {
    const current = await expenseById(tx, c, id.parse(req.params.id));
    const { expectedVersion, ...data } = versioned
      .extend({
        amount: money,
        payee: text,
        description: note,
        date,
        budgetLineId: id,
      })
      .parse(req.body);
    expectState(current, expectedVersion, "DRAFT");
    if (current.createdBy !== c.userId) fail(403, "REQUESTER_REQUIRED");
    const { companyId, projectId, siteId } = current;
    const line =
      (await tx.budgetLine.findFirst({
        where: {
          companyId,
          projectId,
          id: data.budgetLineId,
          budget: { companyId, projectId, status: "APPROVED" },
          OR: [{ siteId }, { siteId: null }],
        },
      })) ?? missing();
    await audit(tx, c, "expense.edit", "Expense", current.id, { projectId, version: current.version });
    return tx.expense.update({
      where: { id: current.id, companyId, version: current.version },
      data: { ...data, category: line.category, lineCode: line.code, version: { increment: 1 } },
    });
  }),
);
operations.post(
  "/expenses/:id/revise",
  route(async (tx, c, req) => {
    const current = await expenseById(tx, c, id.parse(req.params.id));
    const { expectedVersion, ...data } = draft.extend(versioned.shape).parse(req.body);
    expectState(current, expectedVersion, "REJECTED");
    if (current.createdBy !== c.userId) fail(403, "REQUESTER_REQUIRED");
    if (current.projectId !== data.projectId || current.siteId !== data.siteId) missing();
    if (data.materialRequestId && current.materialRequestId !== data.materialRequestId) missing();
    data.materialRequestId = current.materialRequestId ?? undefined;
    return createExpense(tx, c, data, current.id, current.revision + 1);
  }),
);

operations.post(
  "/expenses/:id/submit",
  route(async (tx, c, req) => {
    const row = await expenseById(tx, c, id.parse(req.params.id));
    const input = versioned.parse(req.body);
    if (row.createdBy !== c.userId) fail(403, "REQUESTER_REQUIRED");
    expectState(row, input.expectedVersion, "DRAFT");
    await audit(tx, c, "expense.submit", "Expense", row.id, { projectId: row.projectId });
    return tx.expense.update({
      where: { id: row.id, companyId: c.companyId, version: row.version },
      data: { status: "SUBMITTED", version: { increment: 1 } },
    });
  }),
);

// Run under the same company write lock used by budget approvals. At posting
// this request already occupies one reservation, so do not subtract it twice.
async function impact(tx: Tx, row: Awaited<ReturnType<typeof expenseById>>) {
  const { companyId, projectId, siteId, lineCode } = row;
  const line = await tx.budgetLine.findFirst({
    where: {
      companyId,
      projectId,
      code: lineCode,
      OR: [{ siteId }, { siteId: null }],
      budget: { companyId, projectId, status: "APPROVED" },
    },
  });
  if (!line) return fail(409, "BUDGET_CHANGED");
  const lines = await ledger(tx, companyId, projectId);
  const summary = await financeSummary(tx, companyId, projectId, lines);
  const usage = lines.get(lineCode);
  const cost = new D(row.amount.toString());
  const extra = row.status === "APPROVED" ? new D(0) : cost;
  const lineAfter = new D(line.amount.toString())
    .minus(usage?.spent ?? 0)
    .minus(usage?.committed ?? 0)
    .minus(extra);
  const availableAfter = new D(summary.available).minus(extra);
  const projected = new D(summary.cash).minus(cost);
  return {
    cashAfter: projected.toFixed(2),
    availableAfter: availableAfter.toFixed(2),
    lineAfter: lineAfter.toFixed(2),
    overBudget: lineAfter.lt(0) || availableAfter.lt(0),
    insufficientCash: projected.lt(0),
  };
}

operations.get(
  "/expenses/:id/impact",
  route(async (tx, c, req) => {
    const row = await expenseById(tx, c, id.parse(req.params.id), false);
    requireFinance(c, row.projectId);
    if (!["SUBMITTED", "APPROVED"].includes(row.status)) fail(409, "INVALID_STATE");
    return impact(tx, row);
  }),
);

for (const action of ["approve", "reject"]) {
  operations.post(
    "/expenses/:id/" + action,
    route(async (tx, c, req) => {
      requireRole(c, "PROJECT_MANAGER");
      const row = await expenseById(tx, c, id.parse(req.params.id));
      const input =
        action === "approve"
          ? approval.parse(req.body)
          : { ...decision.parse(req.body), budgetOverride: undefined, cashOverride: undefined };
      expectState(row, input.expectedVersion, "SUBMITTED");
      if (row.createdBy === c.userId) fail(403, "SELF_APPROVAL");
      if (input.budgetOverride && !c.all) fail(403, "ADMIN_REQUIRED");
      if (input.cashOverride && c.role !== "OWNER") fail(403, "OWNER_REQUIRED");
      if (action === "approve") {
        const after = await impact(tx, row);
        if (after.overBudget && !input.budgetOverride) fail(409, "OVER_BUDGET");
        if (!after.overBudget && input.budgetOverride) fail(409, "OVERRIDE_NOT_NEEDED");
        if (!after.insufficientCash && input.cashOverride) fail(409, "OVERRIDE_NOT_NEEDED");
      }
      const status = action === "approve" ? "APPROVED" : "REJECTED";
      await tx.expenseApproval.create({
        data: {
          companyId: c.companyId,
          projectId: row.projectId,
          expenseId: row.id,
          revision: row.revision,
          actorId: c.userId,
          decision: status,
          amount: row.amount,
          reason: input.reason,
          budgetOverride: input.budgetOverride,
          cashOverride: input.cashOverride,
        },
      });
      await audit(tx, c, "expense." + action, "Expense", row.id, {
        projectId: row.projectId,
        revision: row.revision,
        budgetOverride: !!input.budgetOverride,
        cashOverride: !!input.cashOverride,
      });
      return tx.expense.update({
        where: { id: row.id, companyId: c.companyId, version: row.version },
        data: { status, version: { increment: 1 } },
      });
    }),
  );
}

operations.post(
  "/expenses/:id/post",
  route(async (tx, c, req) => {
    requireAccountant(c);
    const row = await expenseById(tx, c, id.parse(req.params.id));
    const input = payment.parse(req.body);
    expectState(row, input.expectedVersion, "APPROVED");
    const project = { companyId: c.companyId, projectId: row.projectId };
    if (
      row.materialRequestId &&
      (await tx.procurementRequest.count({
        where: { ...project, expenseId: row.id, status: { not: "DELIVERED" } },
      }))
    )
      fail(409, "DELIVERY_REQUIRED");
    const accepted =
      (await tx.expenseApproval.findFirst({
        where: {
          ...project,
          expenseId: row.id,
          decision: "APPROVED",
          revision: row.revision,
          amount: row.amount,
        },
      })) ?? missing();
    const after = await impact(tx, row);
    if (after.overBudget && !accepted.budgetOverride) fail(409, "OVER_BUDGET");
    if (after.insufficientCash && !accepted.cashOverride) fail(409, "INSUFFICIENT_CASH");
    await claimFile(tx, c.companyId, c.userId, row.projectId, row.siteId, "EXPENSE", row.id, input.proofId);
    const event = await tx.financeEvent.create({
      data: {
        ...project,
        siteId: row.siteId,
        expenseId: row.id,
        kind: "EXPENSE",
        lineCode: row.lineCode,
        amount: row.amount,
        paymentRef: input.reference,
        method: input.method,
        proofId: input.proofId,
        actorId: c.userId,
      },
    });
    await audit(tx, c, "expense.post", "Expense", row.id, {
      projectId: row.projectId,
      eventId: event.id,
      amount: row.amount.toString(),
    });
    return tx.expense.update({
      where: { id: row.id, ...project, version: row.version },
      data: { status: "POSTED", version: { increment: 1 } },
    });
  }),
);

operations.get(
  "/funding",
  route(async (tx, c, req) => {
    const q = query.parse(req.query);
    requireFinance(c, q.projectId);
    const project = await scope(tx, c, q.projectId);
    const rows = await tx.funding.findMany({
      where: { ...project, status: q.status },
      ...page(q),
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    const reversals = await tx.financeEvent.findMany({
      where: {
        ...project,
        fundingId: { in: rows.map((f) => f.id) },
        kind: "FUNDING_REVERSAL",
      },
    });
    return rows.map((row) => ({ ...row, reversal: reversals.find((r) => r.fundingId === row.id) }));
  }),
);

operations.post(
  "/funding",
  route(async (tx, c, req) => {
    const data = funding.parse(req.body);
    requireFinance(c, data.projectId);
    const project = await scope(tx, c, data.projectId, true);
    const fundingId = randomUUID();
    await claimFile(tx, c.companyId, c.userId, data.projectId, null, "FUNDING", fundingId, data.evidenceId);
    const row = await tx.funding.create({
      data: { ...data, ...project, id: fundingId, createdBy: c.userId },
    });
    await audit(tx, c, "funding.create", "Funding", row.id, { projectId: row.projectId });
    return row;
  }),
);

operations.post(
  "/funding/:id/post",
  route(async (tx, c, req) => {
    requireAccountant(c);
    const row = await fundingById(tx, c, id.parse(req.params.id));
    expectState(row, versioned.parse(req.body).expectedVersion, "DRAFT");
    const event = await tx.financeEvent.create({
      data: {
        companyId: c.companyId,
        projectId: row.projectId,
        fundingId: row.id,
        amount: row.amount,
        kind: "FUNDING",
        actorId: c.userId,
      },
    });
    await audit(tx, c, "funding.post", "Funding", row.id, {
      projectId: row.projectId,
      eventId: event.id,
      amount: row.amount.toString(),
    });
    return tx.funding.update({
      where: { companyId: c.companyId, id: row.id, version: row.version },
      data: { status: "POSTED", version: { increment: 1 } },
    });
  }),
);

for (const kind of ["EXPENSE", "FUNDING"]) {
  const path = kind === "EXPENSE" ? "/expenses" : "/funding";
  operations.post(
    path + "/:id/reverse",
    route(async (tx, c, req) => {
      requireAccountant(c);
      const sourceId = id.parse(req.params.id);
      const { expectedVersion, reason } = decision.parse(req.body);
      const row =
        kind === "EXPENSE" ? await expenseById(tx, c, sourceId) : await fundingById(tx, c, sourceId);
      expectState(row, expectedVersion, "POSTED");
      const source = kind === "EXPENSE" ? { expenseId: sourceId } : { fundingId: sourceId };
      const project = { companyId: c.companyId, projectId: row.projectId };
      const original =
        (await tx.financeEvent.findFirst({ where: { ...project, ...source, kind } })) ?? missing();
      const reversal = await tx.financeEvent.create({
        data: {
          ...project,
          ...source,
          siteId: original.siteId,
          lineCode: original.lineCode,
          reversalOfId: original.id,
          amount: original.amount,
          kind: kind + "_REVERSAL",
          reason,
          actorId: c.userId,
        },
      });
      await audit(tx, c, kind.toLowerCase() + ".reverse", "FinanceEvent", reversal.id, {
        projectId: row.projectId,
        originalId: original.id,
        amount: original.amount.toString(),
      });
      return reversal;
    }),
  );
}
