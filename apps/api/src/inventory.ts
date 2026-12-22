import { randomUUID } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { claimFile } from "./attachments.ts";
import { audit, checkSite, fail, requireRole, route, type Context, type Tx } from "./core.ts";
import { D } from "./ledger.ts";
import { checkDelivery, registerMaterialRequests } from "./materialRequests.ts";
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
  quantity,
  reference,
  scope,
  siteScope,
  text,
  versioned,
} from "./operationRules.ts";

export const inventory = Router();
registerMaterialRequests(inventory);
const catalog = listQuery.omit({ projectId: true }).extend({ q: text.optional() });
const filter = listQuery.extend({ siteId: id.optional(), materialId: id.optional() });
const whereStock = { projectId: id, siteId: id, materialId: id };
const movement = { ...whereStock, date };
const createMovement = z.discriminatedUnion("kind", [
  z.strictObject({
    ...movement,
    kind: z.literal("RECEIPT"),
    materialRequestId: id.optional(),
    supplierId: id,
    quantity: positiveQuantity,
    unitCost: money,
    reference,
    evidenceId: id,
  }),
  z.strictObject({
    ...movement,
    kind: z.literal("ISSUE"),
    materialRequestId: id,
    quantity: positiveQuantity,
    workPackageId: id,
    recipient: text,
    reason: note,
  }),
  z.strictObject({
    ...movement,
    kind: z.literal("RETURN"),
    quantity: positiveQuantity,
    issueId: id,
    reason: note,
  }),
  z.strictObject({
    ...movement,
    kind: z.literal("ADJUSTMENT"),
    counted: quantity,
    reason: note,
    evidenceId: id,
    correctionOfId: id.optional(),
  }),
]);
const transfer = z.strictObject({
  projectId: id,
  sourceSiteId: id,
  destinationSiteId: id,
  materialId: id,
  quantity: positiveQuantity,
  reason: note,
});
type StockKey = { companyId: string; projectId: string; siteId: string; materialId: string };

function canRead(c: Context) {
  requireRole(c, "STOREKEEPER", "PROJECT_MANAGER", "ACCOUNTANT", "SITE_ENGINEER");
  if (!c.all && !c.projectIds.length) fail(403, "ASSIGNMENT_REQUIRED");
}

function canPost(c: Context) {
  requireRole(c, "STOREKEEPER", "PROJECT_MANAGER");
  if (!c.all && !c.projectIds.length) fail(403, "ASSIGNMENT_REQUIRED");
}

async function material(tx: Tx, c: Context, materialId: string) {
  return (await tx.material.findFirst({ where: { companyId: c.companyId, id: materialId } })) ?? missing();
}

inventory.get(
  "/materials",
  route(async (tx, c, req) => {
    canRead(c);
    const q = catalog.parse(req.query);
    const search = { contains: q.q, mode: "insensitive" as const };
    return tx.material.findMany({
      where: { companyId: c.companyId, OR: q.q ? [{ name: search }, { sku: search }] : undefined },
      ...page(q),
      orderBy: [{ name: "asc" }, { id: "asc" }],
    });
  }),
);

inventory.post(
  "/materials",
  route(async (tx, c, req) => {
    canPost(c);
    const data = z.strictObject({ sku: reference, name: text, category: text, unit: text }).parse(req.body);
    const row = await tx.material.create({ data: { ...data, companyId: c.companyId, createdBy: c.userId } });
    await audit(tx, c, "material.create", "Material", row.id, { sku: row.sku });
    return row;
  }),
);

inventory.get(
  "/suppliers",
  route(async (tx, c, req) => {
    if (c.role !== "PROCUREMENT_OFFICER") canRead(c);
    else if (!c.fullProjectIds.length) fail(403, "ASSIGNMENT_REQUIRED");
    const q = catalog.parse(req.query);
    return tx.supplier.findMany({
      where: { companyId: c.companyId, name: q.q ? { contains: q.q, mode: "insensitive" } : undefined },
      select: { id: true, name: true, contact: c.role !== "SITE_ENGINEER" },
      ...page(q),
      orderBy: [{ name: "asc" }, { id: "asc" }],
    });
  }),
);

inventory.post(
  "/suppliers",
  route(async (tx, c, req) => {
    if (c.role !== "PROCUREMENT_OFFICER") canPost(c);
    else if (!c.fullProjectIds.length) fail(403, "ASSIGNMENT_REQUIRED");
    const data = z.strictObject({ name: text, contact: text }).parse(req.body);
    const row = await tx.supplier.create({ data: { ...data, companyId: c.companyId, createdBy: c.userId } });
    await audit(tx, c, "supplier.create", "Supplier", row.id);
    return row;
  }),
);

inventory.get(
  "/inventory/balances",
  route(async (tx, c, req) => {
    canRead(c);
    const q = filter.parse(req.query);
    const selection = await siteScope(tx, c, q.projectId, q.siteId);
    if (q.materialId) await material(tx, c, q.materialId);
    const rows = await tx.stockBalance.findMany({
      where: { ...selection, materialId: q.materialId },
      ...page(q),
      orderBy: [{ siteId: "asc" }, { materialId: "asc" }],
    });
    return rows.map((row) => ({ ...row, lowStock: row.onHand.lte(row.threshold) }));
  }),
);

inventory.patch(
  "/inventory/threshold",
  route(async (tx, c, req) => {
    canPost(c);
    const { expectedVersion, threshold, ...data } = z
      .strictObject({
        ...whereStock,
        threshold: quantity,
        expectedVersion: z.int().nonnegative(),
      })
      .parse(req.body);
    await scope(tx, c, data.projectId, true);
    await checkSite(tx, c, data.projectId, data.siteId);
    await material(tx, c, data.materialId);
    const where = { companyId: c.companyId, ...data };
    const current = await tx.stockBalance.findFirst({ where });
    if ((current?.version ?? 0) !== expectedVersion) fail(409, "STALE_VERSION");
    const row = current
      ? await tx.stockBalance.update({
          where: { ...where, id: current.id, version: expectedVersion },
          data: { threshold, version: { increment: 1 } },
        })
      : await tx.stockBalance.create({ data: { ...where, threshold } });
    await audit(tx, c, "stock.threshold", "StockBalance", row.id, { ...data, threshold });
    return row;
  }),
);

inventory.get(
  "/inventory/movements",
  route(async (tx, c, req) => {
    canRead(c);
    const q = filter
      .extend({
        from: date.optional(),
        to: date.optional(),
        kind: z.enum(["RECEIPT", "ISSUE", "RETURN", "ADJUSTMENT", "TRANSFER_IN", "TRANSFER_OUT"]).optional(),
        status: z.enum(["DRAFT", "APPROVED", "POSTED", "REJECTED", "CANCELLED"]).optional(),
      })
      .parse(req.query);
    if (q.from && q.to && q.from > q.to) fail(400, "DATE_RANGE");
    const selection = await siteScope(tx, c, q.projectId, q.siteId);
    if (q.materialId) await material(tx, c, q.materialId);
    const rows = await tx.movement.findMany({
      where: {
        ...selection,
        materialId: q.materialId,
        kind: q.kind,
        status: q.status,
        date: { gte: q.from, lte: q.to },
      },
      ...page(q),
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    return c.role === "SITE_ENGINEER"
      ? rows.map(({ id, siteId, materialId, date, kind, status, quantity }) => ({
          id,
          siteId,
          materialId,
          date,
          kind,
          status,
          quantity,
        }))
      : rows;
  }),
);

// Returns always point to an issue at the same location, for the same material.
// Pending returns do not change consumption. Check again inside the posting lock.
async function checkReturn(tx: Tx, key: StockKey, issueId: string, amount: string) {
  const issue =
    (await tx.movement.findFirst({ where: { ...key, id: issueId, status: "POSTED", kind: "ISSUE" } })) ??
    missing();
  const returned = await tx.movement.aggregate({
    where: { ...key, issueId, status: "POSTED", kind: "RETURN" },
    _sum: { quantity: true },
  });
  if (new D(returned._sum.quantity?.toString() ?? 0).plus(amount).gt(issue.quantity.toString())) {
    fail(409, "RETURN_EXCEEDS_ISSUE");
  }
}

inventory.post(
  "/inventory/movements",
  route(async (tx, c, req) => {
    canPost(c);
    const input = createMovement.parse(req.body);
    const { projectId, siteId, materialId, kind } = input;
    const companyId = c.companyId;
    const key = { companyId, projectId, siteId, materialId };
    await scope(tx, c, projectId, true);
    await checkSite(tx, c, projectId, siteId);
    await material(tx, c, materialId);
    const movementId = randomUUID();
    if (kind === "ISSUE" || kind === "RECEIPT") await checkDelivery(tx, c, key, input);
    if ("evidenceId" in input) {
      await claimFile(tx, companyId, c.userId, projectId, siteId, "MOVEMENT", movementId, input.evidenceId);
    }
    if (kind === "RECEIPT") {
      if (!(await tx.supplier.findFirst({ where: { companyId, id: input.supplierId } }))) missing();
    }
    if (kind === "RETURN") await checkReturn(tx, key, input.issueId, input.quantity);
    let adjustment: { countedVersion: number; quantity: string } | undefined;
    if (kind === "ADJUSTMENT") {
      if (
        input.correctionOfId &&
        !(await tx.movement.findFirst({
          where: { ...key, id: input.correctionOfId, status: "POSTED" },
        }))
      )
        missing();
      const current = await tx.stockBalance.findFirst({ where: key });
      adjustment = {
        countedVersion: current?.version ?? 0,
        quantity: new D(input.counted).minus(current?.onHand.toString() ?? 0).toFixed(3),
      };
    }
    const row = await tx.movement.create({
      data: {
        ...input,
        ...adjustment,
        id: movementId,
        companyId,
        createdBy: c.userId,
        quantity:
          input.kind === "ADJUSTMENT" ? (adjustment?.quantity ?? fail(400, "INVALID_COUNT")) : input.quantity,
      },
    });
    await audit(tx, c, "stock.create", "Movement", row.id, { kind, projectId, siteId, materialId });
    return row;
  }),
);

async function movementById(tx: Tx, c: Context, movementId: string) {
  const row =
    (await tx.movement.findFirst({
      where: {
        id: movementId,
        companyId: c.companyId,
        ...(!c.all && { OR: [{ projectId: { in: c.fullProjectIds } }, { siteId: { in: c.siteIds } }] }),
      },
    })) ?? missing();
  await scope(tx, c, row.projectId, true);
  await checkSite(tx, c, row.projectId, row.siteId);
  return row;
}

for (const action of ["approve", "reject", "cancel"]) {
  inventory.post(
    "/inventory/movements/:id/" + action,
    route(async (tx, c, req) => {
      canPost(c);
      const row = await movementById(tx, c, id.parse(req.params.id));
      const data = versioned.extend({ reason: note }).parse(req.body);
      if (action === "cancel") {
        if (row.createdBy !== c.userId && !c.all && c.role !== "PROJECT_MANAGER") fail(403, "FORBIDDEN");
        if (!["DRAFT", "APPROVED"].includes(row.status) || row.version !== data.expectedVersion)
          fail(409, "STALE_VERSION");
      } else {
        requireRole(c, "PROJECT_MANAGER");
        if (row.kind !== "ADJUSTMENT") fail(409, "INVALID_STATE");
        if (row.createdBy === c.userId) fail(403, "SELF_APPROVAL");
        expectState(row, data.expectedVersion, "DRAFT");
      }
      const status = action === "cancel" ? "CANCELLED" : action === "approve" ? "APPROVED" : "REJECTED";
      const updated = await tx.movement.update({
        where: { id: row.id, companyId: c.companyId, version: row.version },
        data: {
          status,
          version: { increment: 1 },
          decidedAt: new Date(),
          decidedBy: c.userId,
          decisionReason: data.reason,
        },
      });
      await audit(tx, c, "stock." + action, "Movement", row.id, {
        projectId: row.projectId,
        siteId: row.siteId,
      });
      return updated;
    }),
  );
}

// The ledger and balance change share one transaction. Even if another writer
// bypassed the company lock, the conditional UPDATE cannot overdraw stock.
async function applyDelta(
  tx: Tx,
  key: StockKey,
  amount: InstanceType<typeof D>,
  countedVersion?: number | null,
) {
  const current = await tx.stockBalance.findFirst({ where: key });
  if (countedVersion != null && countedVersion !== (current?.version ?? 0)) fail(409, "COUNT_OUTDATED");
  const next = new D(current?.onHand.toString() ?? 0).plus(amount);
  if (next.lt(0)) fail(409, "INSUFFICIENT_STOCK");
  if (next.gte("1000000000000000")) fail(409, "QUANTITY_LIMIT");
  if (!current) {
    await tx.stockBalance.create({ data: { ...key, onHand: next.toFixed(3) } });
    return;
  }
  const result = await tx.stockBalance.updateMany({
    where: {
      ...key,
      version: current.version,
      onHand: { gte: amount.lt(0) ? amount.neg().toFixed(3) : "0" },
    },
    data: { onHand: { increment: amount.toFixed(3) }, version: { increment: 1 } },
  });
  if (result.count !== 1) fail(409, "STALE_VERSION");
}

inventory.post(
  "/inventory/movements/:id/post",
  route(async (tx, c, req) => {
    canPost(c);
    const row = await movementById(tx, c, id.parse(req.params.id));
    expectState(
      row,
      versioned.parse(req.body).expectedVersion,
      row.kind === "ADJUSTMENT" ? "APPROVED" : "DRAFT",
    );
    const { companyId, projectId, siteId, materialId, kind } = row;
    const key = { companyId, projectId, siteId, materialId };
    await checkDelivery(tx, c, key, row, true);
    if (kind === "RETURN") await checkReturn(tx, key, row.issueId ?? missing(), row.quantity.toString());
    const qty = new D(row.quantity.toString());
    await applyDelta(tx, key, kind === "ISSUE" ? qty.neg() : qty, row.countedVersion);
    const result = await tx.movement.update({
      where: { companyId, id: row.id, version: row.version },
      data: { status: "POSTED", version: { increment: 1 }, postedAt: new Date(), postedBy: c.userId },
    });
    await audit(tx, c, "stock.post", "Movement", row.id, {
      projectId,
      siteId,
      materialId,
      kind,
      quantity: qty.toFixed(3),
    });
    return result;
  }),
);

inventory.get(
  "/transfers",
  route(async (tx, c, req) => {
    canRead(c);
    const q = listQuery.parse(req.query);
    const project = await scope(tx, c, q.projectId);
    const allowed = full(c, q.projectId) ? undefined : { in: c.siteIds };
    return tx.transfer.findMany({
      where: { ...project, sourceSiteId: allowed, destinationSiteId: allowed },
      ...page(q),
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
  }),
);

async function transferScope(
  tx: Tx,
  c: Context,
  data: { projectId: string; sourceSiteId: string; destinationSiteId: string; materialId: string },
) {
  if (data.sourceSiteId === data.destinationSiteId) fail(400, "SAME_SITE");
  await scope(tx, c, data.projectId, true);
  await checkSite(tx, c, data.projectId, data.sourceSiteId);
  await checkSite(tx, c, data.projectId, data.destinationSiteId);
  await material(tx, c, data.materialId);
}

inventory.post(
  "/transfers",
  route(async (tx, c, req) => {
    canPost(c);
    const data = transfer.parse(req.body);
    await transferScope(tx, c, data);
    const row = await tx.transfer.create({ data: { companyId: c.companyId, createdBy: c.userId, ...data } });
    await audit(tx, c, "transfer.create", "Transfer", row.id, { projectId: row.projectId });
    return row;
  }),
);

for (const action of ["dispatch", "receive", "cancel"]) {
  inventory.post(
    "/transfers/:id/" + action,
    route(async (tx, c, req) => {
      canPost(c);
      const companyId = c.companyId;
      const row =
        (await tx.transfer.findFirst({ where: { companyId, id: id.parse(req.params.id) } })) ?? missing();
      await transferScope(tx, c, row);
      const data = versioned.parse(req.body);
      expectState(row, data.expectedVersion, action === "receive" ? "IN_TRANSIT" : "DRAFT");
      const { projectId, materialId, quantity: qty } = row;
      if (action !== "cancel") {
        const outgoing = action === "dispatch";
        const siteId = outgoing ? row.sourceSiteId : row.destinationSiteId;
        const key = { companyId, projectId, siteId, materialId };
        const amount = new D(qty.toString());
        await applyDelta(tx, key, outgoing ? amount.neg() : amount);
        const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Africa/Dar_es_Salaam" }).format(
          new Date(),
        );
        await tx.movement.create({
          data: {
            ...key,
            transferId: row.id,
            date: new Date(today),
            quantity: qty,
            kind: outgoing ? "TRANSFER_OUT" : "TRANSFER_IN",
            status: "POSTED",
            createdBy: c.userId,
            postedBy: c.userId,
            postedAt: new Date(),
            reason: row.reason,
          },
        });
      }
      const status = action === "cancel" ? "CANCELLED" : action === "dispatch" ? "IN_TRANSIT" : "RECEIVED";
      await audit(tx, c, "transfer." + action, "Transfer", row.id, {
        projectId,
        materialId,
        quantity: qty.toString(),
      });
      return tx.transfer.update({
        where: { companyId, id: row.id, version: row.version },
        data: { status, version: { increment: 1 } },
      });
    }),
  );
}
