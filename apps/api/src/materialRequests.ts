import type { Router } from "express";
import { z } from "zod";
import { audit, checkSite, fail, requireRole, route, type Context, type Tx } from "./core.ts";
import { D } from "./ledger.ts";
import {
  expectState,
  id,
  listQuery,
  missing,
  note,
  page,
  positiveQuantity,
  scope,
  siteScope,
  versioned,
} from "./operationRules.ts";

const request = z.strictObject({
  projectId: id,
  siteId: id,
  materialId: id,
  workPackageId: id,
  quantity: positiveQuantity,
  reason: note,
});
const query = listQuery.extend({
  materialId: id.optional(),
  siteId: id.optional(),
  status: z.enum(["SUBMITTED", "APPROVED", "REJECTED", "ISSUED"]).optional(),
});

export function registerMaterialRequests(router: Router) {
  router.get(
    "/material-requests",
    route(async (tx, c, req) => {
      requireRole(c, "SITE_ENGINEER", "PROJECT_MANAGER", "STOREKEEPER", "ACCOUNTANT");
      const q = query.parse(req.query);
      const selection = await siteScope(tx, c, q.projectId, q.siteId);
      const records = await tx.materialRequest.findMany({
        where: {
          ...selection,
          status: q.status,
          materialId: q.materialId,
          ...(c.role === "SITE_ENGINEER" && { createdBy: c.userId }),
        },
        ...page(q),
        include: {
          procurement: {
            select: {
              status: true,
              order: { select: { reference: true } },
              selectedQuote: c.role === "STOREKEEPER" && {
                select: {
                  quantity: true,
                  unitCost: true,
                  supplierId: true,
                  supplier: { select: { name: true } },
                },
              },
            },
          },
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      });
      if (!records.length) return [];
      const linked = { ...selection, materialRequestId: { in: records.map((r) => r.id) } };
      const [balances, purchases, moves, packages] = await Promise.all([
        tx.stockBalance.findMany({
          where: { ...selection, OR: records.map(({ siteId, materialId }) => ({ siteId, materialId })) },
          select: { siteId: true, materialId: true, onHand: true },
        }),
        tx.expense.findMany({
          where: { ...linked, status: { not: "REJECTED" } },
          select: { id: true, materialRequestId: true, status: true },
        }),
        tx.movement.findMany({
          where: { ...linked, status: { in: ["DRAFT", "POSTED"] } },
          select: { id: true, materialRequestId: true, kind: true, status: true },
        }),
        tx.workPackage.findMany({
          where: {
            companyId: c.companyId,
            projectId: q.projectId,
            id: { in: records.map((r) => r.workPackageId) },
          },
          select: { id: true, description: true },
        }),
      ]);
      return records.map((r) => {
        const onHand =
          balances.find((b) => b.siteId === r.siteId && b.materialId === r.materialId)?.onHand.toString() ??
          "0";
        const purchase = purchases.find((e) => e.materialRequestId === r.id);
        const receipt = moves.find((m) => m.materialRequestId === r.id && m.kind === "RECEIPT");
        const issue = moves.find((m) => m.materialRequestId === r.id && m.kind === "ISSUE");
        return {
          ...r,
          onHand,
          shortage: new D(r.quantity.toString()).gt(onHand),
          workDescription: packages.find((w) => w.id === r.workPackageId)?.description,
          purchaseStatus: purchase?.status,
          receiptStatus: receipt?.status,
          issueStatus: issue?.status,
        };
      });
    }),
  );

  router.post(
    "/material-requests",
    route(async (tx, c, req) => {
      if (c.role !== "SITE_ENGINEER") fail(403, "ENGINEER_REQUIRED");
      const input = request.parse(req.body);
      const project = await scope(tx, c, input.projectId, true);
      await checkSite(tx, c, input.projectId, input.siteId);
      if (!(await tx.material.count({ where: { companyId: c.companyId, id: input.materialId } }))) missing();
      if (
        !(await tx.workPackage.count({
          where: { ...project, id: input.workPackageId, OR: [{ siteId: null }, { siteId: input.siteId }] },
        }))
      )
        missing();
      const row = await tx.materialRequest.create({
        data: { ...input, companyId: c.companyId, createdBy: c.userId },
      });
      await audit(tx, c, "material.request", "MaterialRequest", row.id, input);
      return row;
    }),
  );
  for (const action of ["approve", "reject"]) {
    router.post(
      "/material-requests/:id/" + action,
      route(async (tx, c, req) => {
        requireRole(c, "PROJECT_MANAGER");
        const row =
          (await tx.materialRequest.findFirst({
            where: { id: id.parse(req.params.id), companyId: c.companyId },
          })) ?? missing();
        await scope(tx, c, row.projectId, true);
        await checkSite(tx, c, row.projectId, row.siteId);
        if (row.createdBy === c.userId) fail(403, "SELF_APPROVAL");
        const input = versioned.extend({ reason: note }).parse(req.body);
        expectState(row, input.expectedVersion, "SUBMITTED");
        const status = action === "approve" ? "APPROVED" : "REJECTED";
        await audit(tx, c, "material." + action, "MaterialRequest", row.id, {
          projectId: row.projectId,
          siteId: row.siteId,
        });
        return tx.materialRequest.update({
          where: { id: row.id, companyId: c.companyId, version: row.version },
          data: {
            status,
            decidedBy: c.userId,
            decidedAt: new Date(),
            decisionReason: input.reason,
            version: { increment: 1 },
          },
        });
      }),
    );
  }
}

type Link = { companyId: string; projectId: string; siteId: string; materialRequestId: string };

// Validate on creation AND on posting. Both operations run under the company lock.
export async function checkDelivery(
  tx: Tx,
  c: Context,
  key: Omit<Link, "materialRequestId"> & { materialId: string },
  movement: {
    materialRequestId?: string | null;
    kind: string;
    workPackageId?: string | null;
    supplierId?: string | null;
    quantity: { toString(): string };
    unitCost?: { toString(): string } | null;
  },
  posting = false,
) {
  const { kind, materialRequestId } = movement;
  if (kind !== "ISSUE" && (kind !== "RECEIPT" || !materialRequestId)) return;
  if (c.role !== "STOREKEEPER") fail(403, "STOREKEEPER_REQUIRED");
  if (!materialRequestId) fail(409, "REQUEST_REQUIRED");
  const row = (await tx.materialRequest.findFirst({ where: { ...key, id: materialRequestId } })) ?? missing();
  if (row.status !== "APPROVED") fail(409, "REQUEST_NOT_APPROVED");
  const link = { companyId: key.companyId, projectId: key.projectId, siteId: key.siteId, materialRequestId };
  if (
    !posting &&
    (await tx.movement.count({ where: { ...link, kind, status: { in: ["DRAFT", "POSTED"] } } }))
  )
    fail(409, "MOVEMENT_EXISTS");
  const purchase = await tx.expense.findFirst({ where: { ...link, status: { not: "REJECTED" } } });
  const request = await tx.procurementRequest.findFirst({ where: link, include: { selectedQuote: true } });
  if (kind === "RECEIPT") {
    if (!purchase || !["APPROVED", "POSTED"].includes(purchase.status))
      fail(409, "APPROVED_PURCHASE_REQUIRED");
    if (
      await tx.financeEvent.count({
        where: {
          companyId: key.companyId,
          projectId: key.projectId,
          expenseId: purchase.id,
          kind: "EXPENSE_REVERSAL",
        },
      })
    )
      fail(409, "PURCHASE_REVERSED");
    const total = new D(movement.quantity.toString()).times(movement.unitCost?.toString() ?? "0").toFixed(2);
    if (!purchase.amount.equals(total))
      fail(409, "RECEIPT_TOTAL_MISMATCH", "Quantity times unit cost must match the approved expense.");
    // Preserve pre-procurement purchases. New orders must match each approved term.
    if (request) {
      const quote = request.selectedQuote;
      if (request.status !== "ORDERED" || request.expenseId !== purchase.id || !quote)
        fail(409, "ORDER_REQUIRED");
      if (
        quote.supplierId !== movement.supplierId ||
        !quote.quantity.equals(movement.quantity.toString()) ||
        !quote.unitCost.equals(movement.unitCost?.toString() ?? "0")
      )
        fail(409, "ORDER_MISMATCH");
      if (posting) {
        await tx.procurementRequest.update({
          where: { ...link, id: request.id, version: request.version, status: "ORDERED" },
          data: { status: "DELIVERED", version: { increment: 1 } },
        });
        await audit(tx, c, "procurement.deliver", "ProcurementRequest", request.id, {
          projectId: key.projectId,
          siteId: key.siteId,
          expenseId: purchase.id,
        });
      }
    }
    return;
  }
  if (row.workPackageId !== movement.workPackageId || !row.quantity.equals(movement.quantity.toString()))
    fail(409, "ISSUE_MISMATCH", "Issue the exact approved quantity against its work package.");
  if (request && request.status !== "DELIVERED") fail(409, "DELIVERY_REQUIRED");
  if (purchase && !(await tx.movement.count({ where: { ...link, kind: "RECEIPT", status: "POSTED" } })))
    fail(409, "DELIVERY_REQUIRED", "Post the linked delivery before issuing stock.");
  if (posting) {
    await tx.materialRequest.update({
      where: { id: row.id, companyId: c.companyId, version: row.version, status: "APPROVED" },
      data: { status: "ISSUED", version: { increment: 1 } },
    });
    await audit(tx, c, "material.issue", "MaterialRequest", row.id, key);
  }
}
