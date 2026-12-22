import type { Tx } from "./core.ts";

const roles = {
  owner: "OWNER",
  admin: "COMPANY_ADMIN",
  manager: "PROJECT_MANAGER",
  engineer: "SITE_ENGINEER",
  store: "STOREKEEPER",
  accountant: "ACCOUNTANT",
  supervisor: "SUPERVISOR",
  procurement: "PROCUREMENT_OFFICER",
  other: "OWNER",
  platform: "PLATFORM_ADMIN",
};
export type Actor = keyof typeof roles;
export const actors = Object.keys(roles) as Actor[];
export async function sample(tx: Tx, suffix: string, hashes: Record<Actor, string>) {
  const test = !!suffix;
  const company = await tx.company.create({
    data: { slug: "jenga-demo" + suffix, name: "Bahari Construction · Demo" },
  });
  const other = await tx.company.create({
    data: { slug: "jenga-other" + suffix, name: "Kijani Homes · Demo" },
  });
  const companyId = company.id;
  const members = {} as Record<
    Actor,
    { userId: string; membershipId: string; companyId: string | null; email: string }
  >;
  for (const key of actors) {
    const email = key + suffix + "@jenga.test";
    const user = await tx.user.create({
      data: { name: "Demo " + key, email, passwordHash: hashes[key], platform: key === "platform" },
    });
    const tenant = key === "other" ? other.id : key === "platform" ? null : companyId;
    const member = tenant
      ? await tx.membership.create({ data: { userId: user.id, companyId: tenant, role: roles[key] } })
      : null;
    members[key] = { userId: user.id, companyId: tenant, membershipId: member?.id ?? "", email };
  }
  const plannedStart = new Date("2026-01-01"),
    plannedEnd = new Date("2027-06-30");
  const row = {
    companyId,
    plannedStart,
    plannedEnd,
    code: "JP-001",
    location: "Dar es Salaam",
    name: "Masaki Residence",
    clientRef: "Demo",
  };
  const project = await tx.project.create({
    data: { ...row, status: "ACTIVE", baselineStatus: "APPROVED", activatedAt: new Date() },
  });
  const otherProject = await tx.project.create({
    data: { ...row, companyId: other.id, name: "Kijani Cottage" },
  });
  const projectId = project.id;
  const base = { companyId, projectId };
  const site = await tx.site.create({ data: { ...base, name: "Main building" } });
  const second = await tx.site.create({ data: { ...base, name: "Annex" } });
  for (const key of ["manager", "accountant", "store", "engineer", "supervisor", "procurement"] as const) {
    const membershipId = members[key].membershipId;
    for (const siteId of key === "manager" || key === "accountant" || key === "procurement"
      ? [null]
      : [site.id, second.id])
      await tx.assignment.create({ data: { ...base, siteId, membershipId } });
  }
  const work = await tx.workPackage.create({
    data: {
      ...base,
      description: "Masonry",
      ownerId: members.manager.membershipId,
      unit: "m²",
      targetQty: "100",
      weight: "100",
      dueDate: plannedEnd,
    },
  });
  const budget = await tx.budgetRevision.create({
    data: {
      ...base,
      revision: 1,
      reason: "Synthetic baseline",
      status: "APPROVED",
      requesterId: members.manager.userId,
      decidedBy: members.owner.userId,
      decidedAt: new Date(),
    },
  });
  const line = await tx.budgetLine.create({
    data: {
      ...base,
      budgetRevisionId: budget.id,
      code: "CEMENT",
      category: "Cement",
      amount: test ? "1000000" : "32000000",
    },
  });
  if (!test) {
    await tx.budgetLine.create({
      data: { ...base, budgetRevisionId: budget.id, code: "LABOUR", category: "Labour", amount: "18000000" },
    });
    await tx.project.create({ data: { ...row, name: "Mikocheni Apartments", code: "JP-002" } });
    const material = await tx.material.create({
      data: {
        companyId,
        name: "Portland cement",
        sku: "CEM-01",
        category: "Masonry",
        unit: "bag",
        createdBy: members.store.userId,
      },
    });
    await tx.stockBalance.create({
      data: { ...base, siteId: site.id, materialId: material.id, threshold: "20" },
    });
    await tx.supplier.create({
      data: {
        companyId,
        name: "Demo Supplies",
        contact: "supplier@jenga.test",
        createdBy: members.store.userId,
      },
    });
    const report = await tx.dailyReport.create({
      data: {
        ...base,
        siteId: site.id,
        authorId: members.supervisor.userId,
        reportDate: plannedStart,
        revision: 1,
        workDone: "Demo masonry section",
        manpower: 6,
        status: "APPROVED",
        decidedBy: members.manager.userId,
        decidedAt: new Date(),
        submittedAt: new Date(),
      },
    });
    await tx.progressEntry.create({
      data: { ...base, workPackageId: work.id, dailyReportId: report.id, qtyDelta: "30" },
    });
  }
  await tx.auditLog.create({
    data: {
      companyId,
      actorId: members.owner.userId,
      action: "demo.created",
      targetType: "Project",
      targetId: projectId,
      details: { synthetic: true },
    },
  });
  return {
    ...base,
    siteId: site.id,
    secondSiteId: second.id,
    lineId: line.id,
    packageId: work.id,
    otherProjectId: otherProject.id,
    otherCompanyId: other.id,
    members,
  };
}
