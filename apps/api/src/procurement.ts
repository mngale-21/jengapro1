import { randomUUID } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { claimFile } from "./attachments.ts";
import { audit, checkSite, fail, requireRole, route, type Context, type Tx } from "./core.ts";
import type { Table } from "./export.ts";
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
  positiveQuantity,
  reference,
  scope,
  siteScope,
  versioned,
} from "./operationRules.ts";

export const procurement = Router();
const states = ["REQUESTED", "QUOTED", "VERIFIED", "APPROVED", "ORDERED", "DELIVERED"] as const;

// Procurement has its own routes, but verification and decisions affect the budget.
function canReviewFinance(c: Context) {
  return (c.all || c.role === "ACCOUNTANT") && !c.disabledActions.includes("FINANCE");
}

async function selection(tx: Tx, c: Context, projectId: string) {
  requireRole(c, "PROCUREMENT_OFFICER", "ACCOUNTANT", "STOREKEEPER");
  if (c.role !== "STOREKEEPER" && !full(c, projectId)) missing();
  return siteScope(tx, c, projectId);
}

async function catalog(
  tx: Tx,
  companyId: string,
  projectId: string,
  records: { siteId: string; materialRequest: { materialId: string } }[],
) {
  const materials = await tx.material.findMany({
    where: { companyId, id: { in: records.map((r) => r.materialRequest.materialId) } },
    select: { id: true, name: true, sku: true, unit: true },
  });
  const sites = await tx.site.findMany({
    where: { companyId, projectId, id: { in: records.map((r) => r.siteId) } },
    select: { id: true, name: true },
  });
  return {
    materials: new Map(materials.map((m) => [m.id, m])),
    sites: new Map(sites.map((s) => [s.id, s.name])),
  };
}

// Check the same line codes and outstanding commitments as the expense ledger.
// Verification does not reserve money. Approval rechecks current availability.
async function availability(tx: Tx, companyId: string, projectId: string) {
  const project = { companyId, projectId };
  const usage = await ledger(tx, companyId, projectId);
  const summary = await financeSummary(tx, companyId, projectId, usage);
  const lines = await tx.budgetLine.findMany({
    where: { ...project, budget: { ...project, status: "APPROVED" } },
    select: { id: true, siteId: true, code: true, category: true, amount: true },
    orderBy: { code: "asc" },
  });
  return lines.map((line) => {
    const used = usage.get(line.code);
    const free = new D(line.amount.toString()).minus(used?.spent ?? 0).minus(used?.committed ?? 0);
    return { ...line, available: D.min(free, summary.available).toFixed(2) };
  });
}

type Location = { companyId: string; projectId: string; siteId: string };
async function checkBudget(tx: Tx, request: Location, lineId: string, amount: string) {
  const lines = await availability(tx, request.companyId, request.projectId);
  const line = lines.find((l) => l.id === lineId && (!l.siteId || l.siteId === request.siteId));
  if (!line) fail(409, "CURRENT_BUDGET_LINE_REQUIRED");
  if (new D(line.available).lt(amount)) fail(409, "OVER_BUDGET");
  return line;
}

procurement.get(
  "/procurement",
  route(async (tx, c, req) => {
    const q = listQuery.extend({ status: z.enum(states).optional() }).parse(req.query);
    const where = await selection(tx, c, q.projectId);
    const finance = canReviewFinance(c);
    const showQuotes = finance || c.role === "PROCUREMENT_OFFICER";
    const counts = await tx.procurementRequest.groupBy({ by: ["status"], where, _count: true });
    const quotations = await tx.supplierQuote.count({ where });
    const rows = await tx.procurementRequest.findMany({
      where: { ...where, status: q.status },
      select: {
        id: true,
        version: true,
        status: true,
        shortage: true,
        createdAt: true,
        siteId: true,
        selectedQuoteId: showQuotes,
        checkNote: showQuotes,
        decisionNote: showQuotes,
        budgetLineId: finance,
        materialRequest: { select: { materialId: true, quantity: true, reason: true } },
        quotes: showQuotes && {
          orderBy: { createdAt: "desc" },
          select: {
            id: true,
            reference: true,
            supplier: { select: { name: true } },
            evidenceId: true,
            quantity: true,
            unitCost: true,
            amount: true,
          },
        },
        order: { select: { reference: true, deliveryDate: true } },
        expense: finance && { select: { status: true } },
      },
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      ...page(q),
    });
    const { materials, sites } = await catalog(tx, c.companyId, q.projectId, rows);
    return {
      counts: Object.fromEntries(counts.map((r) => [r.status, r._count])),
      quotations,
      lines: finance ? await availability(tx, c.companyId, q.projectId) : [],
      requests: rows.map((row) => ({
        id: row.id,
        version: row.version,
        status: row.status,
        shortage: row.shortage,
        createdAt: row.createdAt,
        site: sites.get(row.siteId),
        siteId: row.siteId,
        material: materials.get(row.materialRequest.materialId),
        requested: row.materialRequest.quantity,
        reason: row.materialRequest.reason,
        quotes: row.quotes ?? [],
        order: row.order,
        ...(finance && { budgetLineId: row.budgetLineId, payment: row.expense?.status }),
        ...(showQuotes && {
          selectedQuoteId: row.selectedQuoteId,
          checkNote: row.checkNote,
          decisionNote: row.decisionNote,
        }),
      })),
    };
  }),
);

procurement.post(
  "/procurement",
  route(async (tx, c, req) => {
    if (c.role !== "STOREKEEPER") fail(403, "STOREKEEPER_REQUIRED");
    const input = versioned.extend({ materialRequestId: id }).parse(req.body);
    const row =
      (await tx.materialRequest.findFirst({
        where: { companyId: c.companyId, id: input.materialRequestId },
        include: { procurement: { select: { id: true } } },
      })) ?? missing();
    const { companyId, projectId, siteId, materialId } = row;
    await scope(tx, c, projectId, true);
    await checkSite(tx, c, projectId, siteId);
    expectState(row, input.expectedVersion, "APPROVED");
    const link = { companyId, projectId, siteId, materialRequestId: row.id };
    if (row.procurement || (await tx.expense.count({ where: { ...link, status: { not: "REJECTED" } } })))
      fail(409, "PURCHASE_EXISTS");
    if (await tx.movement.count({ where: { ...link, status: { in: ["DRAFT", "POSTED"] } } }))
      fail(409, "MOVEMENT_EXISTS");
    const balance = await tx.stockBalance.findFirst({ where: { companyId, projectId, siteId, materialId } });
    const shortage = new D(row.quantity.toString()).minus(balance?.onHand.toString() ?? "0");
    if (shortage.lte(0)) fail(409, "STOCK_AVAILABLE");
    const request = await tx.procurementRequest.create({
      data: { ...link, shortage: shortage.toFixed(3), createdBy: c.userId },
    });
    await audit(tx, c, "procurement.submit", "ProcurementRequest", request.id, {
      projectId,
      siteId,
      materialRequestId: row.id,
    });
    return request;
  }),
);

async function getRequest(tx: Tx, c: Context, requestId: unknown) {
  const request =
    (await tx.procurementRequest.findFirst({
      where: { companyId: c.companyId, id: id.parse(requestId) },
      include: {
        materialRequest: { select: { createdBy: true, status: true } },
        selectedQuote: { include: { supplier: { select: { name: true } } } },
      },
    })) ?? missing();
  const { projectId, siteId } = request;
  if (!full(c, projectId)) missing();
  await scope(tx, c, projectId, true);
  await checkSite(tx, c, projectId, siteId);
  if (request.materialRequest.status !== "APPROVED") fail(409, "REQUEST_NOT_APPROVED");
  return request;
}
type Purchase = Awaited<ReturnType<typeof getRequest>>;
function transition(r: Purchase, expectedVersion: number, ...allowed: string[]) {
  if (r.version !== expectedVersion || !allowed.includes(r.status)) fail(409, "STALE_VERSION");
  return { id: r.id, companyId: r.companyId, version: expectedVersion, status: r.status };
}

procurement.post(
  "/procurement/:id/quotes",
  route(async (tx, c, req) => {
    if (c.role !== "PROCUREMENT_OFFICER") fail(403, "OFFICER_REQUIRED");
    const { expectedVersion, ...input } = versioned
      .extend({ quantity: positiveQuantity, unitCost: money, reference, supplierId: id, evidenceId: id })
      .parse(req.body);
    const r = await getRequest(tx, c, req.params.id);
    const where = transition(r, expectedVersion, "REQUESTED", "QUOTED");
    const { companyId, projectId, siteId } = r;
    if (r.shortage.gt(input.quantity)) fail(409, "QUOTE_BELOW_SHORTAGE");
    if (!(await tx.supplier.count({ where: { companyId, id: input.supplierId } }))) missing();
    const amount = money.parse(new D(input.quantity).times(input.unitCost).toFixed(2));
    const quoteId = randomUUID();
    await claimFile(tx, companyId, c.userId, projectId, siteId, "QUOTE", quoteId, input.evidenceId);
    const quote = await tx.supplierQuote.create({
      data: {
        ...input,
        companyId,
        projectId,
        siteId,
        id: quoteId,
        requestId: r.id,
        amount,
        createdBy: c.userId,
      },
    });
    await tx.procurementRequest.update({ where, data: { version: { increment: 1 }, status: "QUOTED" } });
    await audit(tx, c, "procurement.quote", "ProcurementRequest", r.id, { projectId, siteId, quoteId });
    return quote;
  }),
);

procurement.post(
  "/procurement/:id/verify",
  route(async (tx, c, req) => {
    if (c.role !== "ACCOUNTANT") fail(403, "ACCOUNTANT_REQUIRED");
    if (!canReviewFinance(c)) fail(403, "PERMISSION_DISABLED");
    const input = versioned.extend({ quoteId: id, budgetLineId: id, reason: note }).parse(req.body);
    const r = await getRequest(tx, c, req.params.id);
    const where = transition(r, input.expectedVersion, "QUOTED", "VERIFIED");
    const { companyId, projectId, siteId } = r;
    const quote =
      (await tx.supplierQuote.findFirst({
        where: { companyId, projectId, siteId, requestId: r.id, id: input.quoteId },
      })) ?? missing();
    if ([r.createdBy, quote.createdBy].includes(c.userId)) fail(403, "SELF_APPROVAL");
    const line = await checkBudget(tx, r, input.budgetLineId, quote.amount.toString());
    await audit(tx, c, "procurement.verify", "ProcurementRequest", r.id, {
      projectId,
      siteId,
      quoteId: quote.id,
      budgetLineId: line.id,
      available: line.available,
      reason: input.reason,
    });
    return tx.procurementRequest.update({
      where,
      data: {
        version: { increment: 1 },
        status: "VERIFIED",
        selectedQuoteId: quote.id,
        budgetLineId: line.id,
        checkedBy: c.userId,
        checkedAt: new Date(),
        checkNote: input.reason,
      },
    });
  }),
);

for (const action of ["approve", "return"]) {
  procurement.post(
    "/procurement/:id/" + action,
    route(async (tx, c, req) => {
      if (!c.all) fail(403, "OWNER_REQUIRED");
      if (!canReviewFinance(c)) fail(403, "PERMISSION_DISABLED");
      const input = versioned.extend({ reason: note }).parse(req.body);
      const r = await getRequest(tx, c, req.params.id);
      const where = transition(r, input.expectedVersion, "VERIFIED");
      const { companyId, projectId, siteId, materialRequestId } = r;
      const quote = r.selectedQuote ?? missing();
      if ([r.createdBy, r.materialRequest.createdBy, r.checkedBy, quote.createdBy].includes(c.userId))
        fail(403, "SELF_APPROVAL");
      const decision = {
        version: { increment: 1 },
        decidedAt: new Date(),
        decidedBy: c.userId,
        decisionNote: input.reason,
      };
      await audit(tx, c, "procurement." + action, "ProcurementRequest", r.id, {
        projectId,
        siteId,
        quoteId: quote.id,
        reason: input.reason,
      });
      if (action === "return") {
        return tx.procurementRequest.update({
          where,
          data: {
            ...decision,
            status: "REQUESTED",
            selectedQuoteId: null,
            budgetLineId: null,
            checkedAt: null,
            checkedBy: null,
            checkNote: null,
          },
        });
      }
      const line = await checkBudget(tx, r, r.budgetLineId ?? missing(), quote.amount.toString());
      // Create the single commitment under the same company lock as the approval.
      // Neither the purchase order nor the receipt posts a second expense.
      const expense = await tx.expense.create({
        data: {
          companyId,
          projectId,
          siteId,
          materialRequestId,
          budgetLineId: line.id,
          lineCode: line.code,
          category: line.category,
          description: "Material purchase · " + quote.reference,
          payee: quote.supplier.name,
          amount: quote.amount,
          evidenceId: quote.evidenceId,
          createdBy: quote.createdBy,
          status: "APPROVED",
          date: new Date(),
        },
      });
      await tx.expenseApproval.create({
        data: {
          companyId,
          projectId,
          expenseId: expense.id,
          revision: expense.revision,
          actorId: c.userId,
          decision: "APPROVED",
          amount: expense.amount,
          reason: input.reason,
        },
      });
      await audit(tx, c, "expense.approve", "Expense", expense.id, {
        projectId,
        siteId,
        procurementId: r.id,
      });
      return tx.procurementRequest.update({
        where,
        data: { ...decision, status: "APPROVED", expenseId: expense.id },
      });
    }),
  );
}

procurement.post(
  "/procurement/:id/order",
  route(async (tx, c, req) => {
    if (c.role !== "PROCUREMENT_OFFICER") fail(403, "OFFICER_REQUIRED");
    const { expectedVersion, ...input } = versioned.extend({ reference, deliveryDate: date }).parse(req.body);
    const r = await getRequest(tx, c, req.params.id);
    const where = transition(r, expectedVersion, "APPROVED");
    const { companyId, projectId, siteId } = r;
    const order = await tx.purchaseOrder.create({
      data: { ...input, companyId, projectId, siteId, createdBy: c.userId, requestId: r.id },
    });
    await tx.procurementRequest.update({ where, data: { version: { increment: 1 }, status: "ORDERED" } });
    await audit(tx, c, "procurement.order", "ProcurementRequest", r.id, {
      projectId,
      siteId,
      orderId: order.id,
    });
    return order;
  }),
);

export async function procurementReport(
  tx: Tx,
  c: Context,
  projectId: string,
  lang: "sw" | "en",
  from?: string,
  to?: string,
): Promise<Table> {
  const where = await selection(tx, c, projectId);
  const finance = canReviewFinance(c);
  const rows = await tx.procurementRequest.findMany({
    where: {
      ...where,
      createdAt: {
        gte: from ? new Date(from + "T00:00:00+03:00") : undefined,
        lt: to ? new Date(Date.parse(to + "T00:00:00+03:00") + 86400000) : undefined,
      },
    },
    select: {
      siteId: true,
      status: true,
      shortage: true,
      expenseId: finance,
      materialRequest: { select: { materialId: true } },
      selectedQuote: { select: { supplier: { select: { name: true } }, quantity: true, amount: finance } },
      order: { select: { reference: true } },
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 5001,
  });
  if (rows.length > 5000) fail(400, "REPORT_TOO_LARGE");
  const { materials, sites } = await catalog(tx, c.companyId, projectId, rows);
  const sw = lang === "sw";
  const columns = sw
    ? ["Eneo", "Nyenzo", "Upungufu", "Muuzaji", "Agizo", "Kiasi", "Hali"]
    : ["Site", "Material", "Shortfall", "Supplier", "PO", "Quantity", "Status"];
  if (finance) columns.push(sw ? "Imeidhinishwa (TZS)" : "Approved (TZS)");
  let approved = new D(0);
  return {
    columns,
    rows: rows.map((r) => {
      const material = materials.get(r.materialRequest.materialId) ?? missing();
      const quote = r.selectedQuote;
      const amount = finance && r.expenseId && quote ? quote.amount.toFixed(2) : null;
      if (amount) approved = approved.plus(amount);
      return [
        sites.get(r.siteId) ?? missing(),
        material.name + " (" + material.unit + ")",
        r.shortage.toString(),
        quote?.supplier.name ?? null,
        r.order?.reference ?? null,
        quote?.quantity.toString() ?? null,
        r.status,
        ...(finance ? [amount] : []),
      ];
    }),
    totals: finance ? [sw ? "Jumla" : "Total", null, null, null, null, null, null, approved.toFixed(2)] : [],
    numeric: finance ? [2, 5, 7] : [2, 5],
  };
}
