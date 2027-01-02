import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import type { Tx } from "./core.ts";
import { training } from "./env.ts";
import { D } from "./ledger.ts";
import type { sample } from "./sample.ts";
import { makeEvidence } from "./trainingEvidence.ts";

type Fixture = Awaited<ReturnType<typeof sample>>;
const day = (date: string) => new Date(date + "T00:00:00Z");

// Called only in the transaction that creates both synthetic companies.
export async function trainingActivity(tx: Tx, fixture: Fixture) {
  if (!training) throw Error("Training data requires the dedicated local demo database.");
  const { companyId, projectId, siteId, secondSiteId, members, packageId: workPackageId } = fixture;
  const scope = { companyId, projectId };
  const project = { companyId, targetType: "Project", targetId: projectId };
  await tx.company.findFirstOrThrow({
    where: { id: companyId, slug: "jenga-demo", name: "Bahari Construction · Demo" },
  });
  await tx.company.findFirstOrThrow({
    where: { id: fixture.otherCompanyId, slug: "jenga-other", name: "Kijani Homes · Demo" },
  });
  await tx.project.findFirstOrThrow({
    where: { id: projectId, companyId, code: "JP-001", name: "Masaki Residence", status: "ACTIVE" },
  });
  await tx.auditLog.findFirstOrThrow({
    where: {
      ...project,
      action: "demo.created",
      actorId: members.owner.userId,
      details: { path: ["synthetic"], equals: true },
    },
  });
  if (await tx.auditLog.count({ where: { ...project, action: "demo.training" } })) return;

  // Keep history and relevant inbox alerts, without queuing external mail to demo accounts.
  const history: Prisma.AuditLogCreateManyInput[] = [];
  function event(
    actorId: string,
    action: string,
    targetType: string,
    targetId: string,
    details: Record<string, string | number> = {},
  ) {
    history.push({
      companyId,
      actorId,
      action,
      targetType,
      targetId,
      details: { projectId, synthetic: true, ...details },
    });
  }

  const manager = members.manager.userId;
  const store = members.store.userId;
  const officer = members.procurement.userId;
  const engineer = members.engineer.userId;
  const supervisor = members.supervisor.userId;
  const visits = [
    ["Ground floor handover", "2026-12-04", "2026-12-01", "2026-12-04"],
    ["First floor wall inspection", "2027-01-08", "2026-12-15", null],
    ["Annex handover", "2027-03-19", null, null],
  ] as const;
  for (const [name, planned, started, finished] of visits) {
    const row = await tx.milestone.create({
      data: {
        ...scope,
        name,
        plannedDate: day(planned),
        startedDate: started && day(started),
        actualDate: finished && day(finished),
        version: started ? 2 : 1,
      },
    });
    event(manager, "milestone.create", "Milestone", row.id);
    if (started) event(manager, "milestone.update", "Milestone", row.id);
  }

  const assignments = [
    [
      "engineer",
      "Check lintel alignment",
      "Measure each opening before laying the next course.",
      "2026-12-23",
      "2026-12-28",
      "HIGH",
      "COMPLETED",
      100,
    ],
    [
      "supervisor",
      "Inspect scaffolding",
      "Check handrails, access ladders and working platforms.",
      "2026-12-29",
      "2026-12-31",
      "URGENT",
      "SUBMITTED",
      100,
    ],
    [
      "engineer",
      "Measure first floor walls",
      "Record the net wall area excluding window and door openings.",
      "2026-12-29",
      "2027-01-07",
      "HIGH",
      "IN_PROGRESS",
      60,
    ],
    [
      "store",
      "Count cement bags",
      "Reconcile unopened bags with the store ledger at the main building.",
      "2027-01-02",
      "2027-01-04",
      "NORMAL",
      "TODO",
      0,
    ],
  ] as const;
  for (const [actor, title, description, start, due, priority, status, progress] of assignments) {
    const assigneeId = members[actor].membershipId;
    const task = await tx.task.create({
      data: {
        ...scope,
        workPackageId,
        assigneeId,
        createdBy: manager,
        title,
        description,
        plannedStart: day(start),
        dueDate: day(due),
        priority,
        status,
        progress,
        version: status === "TODO" ? 1 : status === "COMPLETED" ? 3 : 2,
      },
    });
    event(manager, "task.create", "Task", task.id, { assigneeId });
    if (status === "TODO") continue;
    const update = status === "COMPLETED" ? "SUBMITTED" : status;
    const comment = { ...scope, taskId: task.id };
    await tx.taskComment.create({
      data: {
        ...comment,
        authorId: members[actor].userId,
        action: "update",
        body: progress === 100 ? "Checks complete. Ready for review." : "North and east walls measured.",
      },
    });
    event(members[actor].userId, "task.update", "Task", task.id, { assigneeId, status: update, progress });
    if (status === "COMPLETED") {
      await tx.taskComment.create({
        data: { ...comment, authorId: manager, action: "approve", body: "Opening dimensions confirmed." },
      });
      event(manager, "task.approve", "Task", task.id, { assigneeId, status, progress });
    }
  }

  const report = await tx.dailyReport.create({
    data: {
      ...scope,
      siteId,
      authorId: supervisor,
      reportDate: day("2026-12-30"),
      revision: 1,
      version: 2,
      weather: "Dry morning",
      manpower: 9,
      status: "SUBMITTED",
      submittedAt: new Date(),
      workDone: "Built ten square metres of first floor blockwork along the east wall.",
      materialsUsed: "Concrete blocks and cement mortar",
      safetyNotes: "Access ladders secured before work started.",
      blockers: "Awaiting cement delivery for the annex.",
    },
  });
  await tx.progressEntry.create({
    data: { ...scope, dailyReportId: report.id, workPackageId, qtyDelta: "10" },
  });
  event(supervisor, "report.create", "DailyReport", report.id, { siteId, revision: 1 });
  event(supervisor, "report.submit", "DailyReport", report.id, { siteId, revision: 1 });

  const cement = await tx.material.findFirstOrThrow({ where: { companyId, sku: "CEM-01", unit: "bag" } });
  const blocks = await tx.material.create({
    data: {
      companyId,
      sku: "BLK-06",
      unit: "piece",
      name: "Concrete block 150 mm",
      category: "Masonry",
      createdBy: store,
    },
  });
  event(store, "material.create", "Material", blocks.id, { sku: blocks.sku });
  const supplier = await tx.supplier.findFirstOrThrow({ where: { companyId, name: "Demo Supplies" } });
  const alternative = await tx.supplier.create({
    data: { companyId, name: "Kaskazi Materials · Demo", contact: "sales@kaskazi.test", createdBy: officer },
  });
  event(officer, "supplier.create", "Supplier", alternative.id);

  // These deliveries were received into general stock. Only an issue is tied to
  // the corresponding approved material request. Neither posts an expense.
  const main = { ...scope, siteId, materialId: cement.id };
  const annex = { ...scope, siteId: secondSiteId, materialId: blocks.id };
  const stock = { createdBy: store, postedBy: store, status: "POSTED", version: 2 };
  await tx.stockBalance.create({ data: { ...annex, threshold: "50" } });
  await tx.stockBalance.create({
    data: { ...scope, siteId: secondSiteId, materialId: cement.id, threshold: "15" },
  });
  for (const [key, quantity, unitCost, reference, label] of [
    [main, "100", "17500", "DEMO-GRN-01", "Portland cement bags"],
    [annex, "240", "1400", "DEMO-GRN-02", "Concrete blocks"],
  ] as const) {
    const id = randomUUID();
    const evidenceId = await makeEvidence(tx, {
      ...scope,
      siteId: key.siteId,
      targetId: id,
      kind: "MOVEMENT",
      uploadedBy: store,
      title: "Delivery note " + reference,
      details: `${supplier.name}: ${quantity} ${label} at TZS ${unitCost} each, 18 December 2026.`,
    });
    await tx.movement.create({
      data: {
        ...key,
        ...stock,
        id,
        kind: "RECEIPT",
        quantity,
        unitCost,
        reference,
        evidenceId,
        date: day("2026-12-18"),
        postedAt: new Date("2026-12-18T08:00:00Z"),
        supplierId: supplier.id,
      },
    });
    const balance = await tx.stockBalance.updateMany({
      where: { ...key, version: 1, onHand: "0" },
      data: { onHand: { increment: quantity }, version: { increment: 1 } },
    });
    if (balance.count !== 1) throw Error("Training stock must start at zero.");
    event(store, "stock.post", "Movement", id, { ...key, kind: "RECEIPT", quantity });
  }

  async function request(
    key: typeof main,
    quantity: string,
    reason: string,
    status: "SUBMITTED" | "APPROVED" | "ISSUED",
  ) {
    const approved = status !== "SUBMITTED";
    const row = await tx.materialRequest.create({
      data: {
        ...key,
        workPackageId,
        quantity,
        reason,
        status,
        createdBy: engineer,
        version: status === "ISSUED" ? 3 : approved ? 2 : 1,
        ...(approved && {
          decidedBy: manager,
          decidedAt: new Date(),
          decisionReason: "Checked against the masonry plan.",
        }),
      },
    });
    event(engineer, "material.request", "MaterialRequest", row.id, { ...key, quantity });
    if (approved) event(manager, "material.approve", "MaterialRequest", row.id, key);
    return row;
  }
  const issued = await request(main, "40", "Cement for first floor blockwork", "ISSUED");
  const issue = await tx.movement.create({
    data: {
      ...main,
      ...stock,
      kind: "ISSUE",
      quantity: issued.quantity,
      materialRequestId: issued.id,
      workPackageId,
      date: day("2026-12-29"),
      postedAt: new Date("2026-12-29T06:00:00Z"),
      recipient: "Masonry supervisor",
      reason: issued.reason,
    },
  });
  const updated = await tx.stockBalance.updateMany({
    where: { ...main, version: 2, onHand: { gte: issued.quantity } },
    data: { onHand: { decrement: issued.quantity }, version: { increment: 1 } },
  });
  if (updated.count !== 1) throw Error("Training issue exceeds available stock.");
  event(store, "material.issue", "MaterialRequest", issued.id, main);
  event(store, "stock.post", "Movement", issue.id, {
    ...main,
    kind: "ISSUE",
    quantity: issued.quantity.toString(),
  });
  await request(main, "15", "Finish the staircase enclosure", "APPROVED");
  await request(annex, "120", "Blocks for the annex perimeter wall", "SUBMITTED");

  // The annex has zero cement on hand. Its entire request needs purchasing.
  const shortage = await request({ ...main, siteId: secondSiteId }, "80", "Annex wall mortar", "APPROVED");
  const purchase = await tx.procurementRequest.create({
    data: {
      ...scope,
      siteId: secondSiteId,
      materialRequestId: shortage.id,
      shortage: shortage.quantity,
      createdBy: store,
      status: "QUOTED",
      version: 3,
    },
  });
  event(store, "procurement.submit", "ProcurementRequest", purchase.id, {
    siteId: secondSiteId,
    materialRequestId: shortage.id,
  });
  for (const [vendor, unitCost, reference] of [
    [supplier, "17800", "DEMO-QUO-01"],
    [alternative, "17250", "DEMO-QUO-02"],
  ] as const) {
    const id = randomUUID();
    const quantity = purchase.shortage.toString();
    const amount = new D(quantity).times(unitCost).toFixed(2);
    const evidenceId = await makeEvidence(tx, {
      ...scope,
      siteId: secondSiteId,
      targetId: id,
      kind: "QUOTE",
      uploadedBy: officer,
      title: "Supplier quotation " + reference,
      details: `${vendor.name}: ${quantity} bags of Portland cement at TZS ${unitCost} each. Total TZS ${amount}.`,
    });
    await tx.supplierQuote.create({
      data: {
        ...scope,
        siteId: secondSiteId,
        id,
        requestId: purchase.id,
        supplierId: vendor.id,
        createdBy: officer,
        quantity,
        unitCost,
        amount,
        evidenceId,
        reference,
      },
    });
    event(officer, "procurement.quote", "ProcurementRequest", purchase.id, {
      siteId: secondSiteId,
      quoteId: id,
    });
  }
  await tx.notification.createMany({
    data: [
      {
        ...scope,
        siteId,
        membershipId: members.manager.membershipId,
        kind: "PROGRESS",
        title: "Site report awaiting review",
      },
      {
        ...scope,
        siteId,
        membershipId: members.store.membershipId,
        kind: "MATERIAL",
        title: "Cement issue approved",
      },
      {
        ...scope,
        siteId: secondSiteId,
        membershipId: members.accountant.membershipId,
        kind: "PROCUREMENT",
        title: "Compare two cement quotations",
      },
    ],
  });
  event(members.owner.userId, "demo.training", "Project", projectId);
  await tx.auditLog.createMany({ data: history });
}
