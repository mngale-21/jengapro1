import type { Context, Tx } from "./core.ts";
import { D } from "./ledger.ts";
import { full } from "./operationRules.ts";

// An action is derived from the same record that the destination edits.
// The command endpoint rechecks permissions and version at the time of the decision.
type Task = { id: string; projectId: string; kind: string; title: string; createdAt: Date };
export async function tasks(tx: Tx, c: Context) {
  const { companyId, userId, role } = c;
  const projects = await tx.project.findMany({
    where: {
      companyId,
      id: c.all ? undefined : { in: c.projectIds },
      status: { in: ["DRAFT", "ACTIVE", "ON_HOLD"] },
    },
    select: {
      id: true,
      status: true,
      name: true,
      baselineStatus: true,
      completionStatus: true,
      baselineSubmittedBy: true,
      updatedAt: true,
    },
  });
  const active = projects.filter((p) => p.status === "ACTIVE");
  const entire = projects.filter((p) => full(c, p.id));
  const siteScope = {
    companyId,
    projectId: { in: active.map((p) => p.id) },
    ...(!c.all && { OR: [{ projectId: { in: c.fullProjectIds } }, { siteId: { in: c.siteIds } }] }),
  };
  const projectScope = {
    companyId,
    projectId: { in: entire.filter((p) => p.status === "ACTIVE").map((p) => p.id) },
  };
  const planningScope = { companyId, projectId: { in: entire.map((p) => p.id) } };
  const pending: Task[] = [];
  const basic = { id: true, projectId: true, createdAt: true } as const;
  const manager = c.all || role === "PROJECT_MANAGER";
  if (role === "OWNER") {
    for (const p of projects)
      if (p.completionStatus === "SUBMITTED")
        pending.push({
          id: p.id,
          projectId: p.id,
          title: p.name,
          kind: "completion",
          createdAt: p.updatedAt,
        });
    for (const p of projects)
      if (p.status === "DRAFT" && p.baselineStatus === "SUBMITTED" && p.baselineSubmittedBy !== userId)
        pending.push({ id: p.id, projectId: p.id, title: p.name, kind: "baseline", createdAt: p.updatedAt });
  }
  if (c.all || role === "ACCOUNTANT" || role === "PROJECT_MANAGER") {
    const revisions = await tx.budgetRevision.findMany({
      where: {
        ...planningScope,
        ...(role === "PROJECT_MANAGER"
          ? { requesterId: userId, status: "DRAFT" }
          : {
              status: "SUBMITTED",
              requesterId: { not: userId },
              ...(role === "ACCOUNTANT" ? { reviewDecision: null } : { reviewDecision: "RECOMMEND" }),
            }),
      },
      select: { ...basic, reason: true },
    });
    if (role !== "COMPANY_ADMIN")
      for (const { reason, ...b } of revisions)
        pending.push({
          ...b,
          title: reason,
          kind: c.all ? "budget" : role === "ACCOUNTANT" ? "checkBudget" : "submitBudget",
        });
    const expenses = await tx.expense.findMany({
      where: {
        ...projectScope,
        ...(manager ? { status: "SUBMITTED", createdBy: { not: userId } } : { status: "APPROVED" }),
      },
      select: { ...basic, description: true },
    });
    for (const { description, ...e } of expenses)
      pending.push({ ...e, title: description, kind: manager ? "expense" : "pay" });
  }
  if (role === "PROJECT_MANAGER") {
    const proposals = await tx.planProposal.findMany({
      where: {
        companyId,
        projectId: { in: entire.filter((p) => p.status === "DRAFT").map((p) => p.id) },
        status: "SUBMITTED",
        authorId: { not: userId },
      },
      select: { ...basic, name: true },
    });
    for (const { name, ...p } of proposals) pending.push({ ...p, title: name, kind: "proposal" });
  }
  if (manager || role === "STOREKEEPER") {
    const requests = await tx.materialRequest.findMany({
      where: {
        ...siteScope,
        ...(manager ? { status: "SUBMITTED", createdBy: { not: userId } } : { status: "APPROVED" }),
      },
      select: { ...basic, reason: true },
    });
    for (const { reason, ...r } of requests)
      pending.push({ ...r, title: reason, kind: manager ? "material" : "issue" });
    const counts = await tx.movement.findMany({
      where: {
        ...siteScope,
        kind: "ADJUSTMENT",
        ...(manager ? { status: "DRAFT", createdBy: { not: userId } } : { status: "APPROVED" }),
      },
      select: { ...basic, reason: true },
    });
    for (const { reason, ...m } of counts)
      pending.push({ ...m, title: reason ?? "", kind: manager ? "count" : "postCount" });
  }
  if (role === "STOREKEEPER") {
    const transfers = await tx.transfer.findMany({
      where: {
        companyId,
        projectId: { in: active.map((p) => p.id) },
        status: "IN_TRANSIT",
        OR: [
          { projectId: { in: c.fullProjectIds } },
          { sourceSiteId: { in: c.siteIds }, destinationSiteId: { in: c.siteIds } },
        ],
      },
      select: { ...basic, reason: true },
    });
    for (const { reason, ...r } of transfers) pending.push({ ...r, title: reason, kind: "receive" });
  }
  if (manager || role === "SUPERVISOR" || role === "SITE_ENGINEER") {
    const drafts = await tx.dailyReport.findMany({
      where: {
        ...siteScope,
        supersededAt: null,
        ...(manager
          ? { status: "SUBMITTED", authorId: { not: userId } }
          : { authorId: userId, status: "DRAFT" }),
      },
      select: { ...basic, workDone: true },
    });
    for (const { workDone, ...r } of drafts)
      pending.push({ ...r, title: workDone, kind: manager ? "report" : "submitReport" });
  }
  if (role === "SITE_ENGINEER") {
    const drafts = await tx.expense.findMany({
      where: { ...siteScope, status: "DRAFT", createdBy: userId },
      select: { ...basic, description: true },
    });
    for (const { description, ...e } of drafts)
      pending.push({ ...e, title: description, kind: "submitExpense" });
  }
  if (role === "ACCOUNTANT") {
    const funds = await tx.funding.findMany({
      where: { ...projectScope, status: "DRAFT" },
      select: { ...basic, source: true },
    });
    for (const { source, ...f } of funds) pending.push({ ...f, title: source, kind: "funding" });
  }
  if (!c.disabledActions.includes("TASKS")) {
    const assigned = await tx.task.findMany({
      where: {
        companyId,
        OR: [
          {
            projectId: { in: active.map((x) => x.id) },
            assigneeId: c.membershipId,
            status: { in: ["TODO", "IN_PROGRESS", "ON_HOLD", "REJECTED"] },
            ...(!c.all && {
              OR: [
                { projectId: { in: c.fullProjectIds } },
                { workPackage: { OR: [{ siteId: null }, { siteId: { in: c.siteIds } }] } },
              ],
            }),
          },
          ...(manager ? [{ ...projectScope, status: "SUBMITTED", assigneeId: { not: c.membershipId } }] : []),
        ],
      },
      select: { ...basic, title: true, status: true, dueDate: true },
    });
    const today = new Date(new Date(Date.now() + 10800000).toISOString().slice(0, 10));
    for (const { status, dueDate, ...item } of assigned)
      pending.push({
        ...item,
        kind: status === "SUBMITTED" ? "reviewTask" : dueDate < today ? "overdueTask" : "myTask",
      });
  }
  const rules: Record<string, string[]> = {
    FINANCE: ["expense", "submitExpense", "budget", "checkBudget", "pay", "funding", "submitBudget"],
    INVENTORY: ["material", "issue", "count", "postCount", "receive"],
    PROGRESS: ["report", "submitReport"],
    PLANNING: ["baseline", "completion", "proposal"],
  };
  const denied = c.disabledActions.flatMap((key) => rules[key] ?? []);
  return pending
    .filter((x) => !denied.includes(x.kind))
    .sort((a, b) => +a.createdAt - +b.createdAt || a.id.localeCompare(b.id));
}

// Portfolio totals include the entire company and use signed, posted ledger
// events. Only owners and company administrators can request this projection.
export async function portfolio(tx: Tx, c: Context, day: Date) {
  if (!c.all) return;
  const companyId = c.companyId;
  const current = await tx.project.findMany({
    where: { companyId },
    orderBy: { createdAt: "desc" },
    select: { id: true, name: true, plannedEnd: true, blockers: true, status: true },
  });
  const limits = await tx.budgetLine.groupBy({
    by: ["projectId"],
    where: { companyId, budget: { companyId, status: "APPROVED" } },
    _sum: { amount: true },
  });
  const events = await tx.financeEvent.groupBy({
    by: ["projectId", "kind"],
    where: { companyId, expenseId: { not: null } },
    _sum: { amount: true },
  });
  const budgets = new Map(limits.map((b) => [b.projectId, new D(b._sum.amount?.toString() ?? "0")]));
  const spend = new Map<string, InstanceType<typeof D>>();
  for (const e of events) {
    const amount = new D(e._sum.amount?.toString() ?? "0");
    spend.set(
      e.projectId,
      (spend.get(e.projectId) ?? new D(0)).plus(e.kind === "EXPENSE" ? amount : amount.neg()),
    );
  }
  const sums = (values: typeof spend) =>
    Array.from(values.values())
      .reduce((acc, n) => acc.plus(n), new D(0))
      .toFixed(2);
  const projectRows = current.map((p) => {
    const budget = budgets.get(p.id) ?? new D(0),
      spent = spend.get(p.id) ?? new D(0);
    return {
      id: p.id,
      name: p.name,
      status: p.status,
      budget: budget.toFixed(2),
      spent: spent.toFixed(2),
      late: p.status === "ACTIVE" && p.plannedEnd < day,
      blocked: !!p.blockers && ["ACTIVE", "ON_HOLD"].includes(p.status),
      over: spent.gt(budget),
    };
  });
  return {
    budget: sums(budgets),
    spent: sums(spend),
    projects: projectRows,
    active: current.filter((p) => p.status === "ACTIVE").length,
    completed: current.filter((p) => p.status === "COMPLETED").length,
    team: await tx.membership.count({ where: { companyId, status: "ACTIVE" } }),
    activity: await tx.auditLog.findMany({
      where: { companyId },
      orderBy: { createdAt: "desc" },
      take: 6,
      select: { id: true, createdAt: true, action: true, targetType: true },
    }),
  };
}

export async function workProgress(tx: Tx, c: Context, projectId: string, day: Date) {
  const global = { companyId: c.companyId, projectId };
  const whole = full(c, projectId);
  const work = await tx.workPackage.findMany({
    where: { ...global, ...(!whole && { OR: [{ siteId: null }, { siteId: { in: c.siteIds } }] }) },
    orderBy: [{ dueDate: "asc" }, { id: "asc" }],
    select: {
      id: true,
      ownerId: true,
      siteId: true,
      name: true,
      description: true,
      unit: true,
      plannedStart: true,
      dueDate: true,
      weight: true,
      targetQty: true,
    },
  });
  const quantities = await tx.progressEntry.groupBy({
    by: ["workPackageId"],
    where: {
      ...global,
      report: {
        ...global,
        supersededAt: null,
        status: { in: ["APPROVED", "PUBLISHED"] },
        siteId: whole ? undefined : { in: c.siteIds },
      },
    },
    _sum: { qtyDelta: true },
  });
  const approved = new Map(
    quantities.map((e) => [e.workPackageId, new D(e._sum.qtyDelta?.toString() ?? "0")]),
  );
  return work.map((w) => {
    const qty = approved.get(w.id) ?? new D(0);
    const done = qty.gte(w.targetQty.toString());
    return {
      id: w.id,
      siteId: w.siteId,
      assigned: w.ownerId === c.membershipId,
      name: w.name || w.description,
      unit: w.unit,
      plannedStart: w.plannedStart,
      dueDate: w.dueDate,
      weight: w.weight.toFixed(2),
      target: w.targetQty.toFixed(3),
      completed: qty.toFixed(3),
      percent: qty.mul(100).div(w.targetQty.toString()).toFixed(2),
      status: done ? "COMPLETE" : w.dueDate < day ? "OVERDUE" : qty.gt(0) ? "IN_PROGRESS" : "NOT_STARTED",
      scheduled: !done && (!w.plannedStart || w.plannedStart <= day) && w.dueDate >= day,
    };
  });
}

export async function roleView(tx: Tx, c: Context, projectId: string, day: Date) {
  const { companyId, role, userId } = c;
  const global = { companyId, projectId };
  const whole = full(c, projectId);
  const scope = { ...global, ...(!whole && { siteId: { in: c.siteIds } }) };
  if (
    (role === "ACCOUNTANT" && c.disabledActions.includes("FINANCE")) ||
    (role === "STOREKEEPER" && c.disabledActions.includes("INVENTORY")) ||
    role === "PROCUREMENT_OFFICER"
  )
    return {};
  if (c.all) return { portfolio: await portfolio(tx, c, day) };
  if (role === "ACCOUNTANT") {
    if (!whole) return {};
    const history = await tx.financeEvent.findMany({
      where: global,
      orderBy: [{ postedAt: "desc" }, { id: "asc" }],
      take: 8,
      select: {
        id: true,
        kind: true,
        postedAt: true,
        paymentRef: true,
        lineCode: true,
        amount: true,
        reversalOfId: true,
      },
    });
    return {
      history: history.map((e) => ({
        id: e.id,
        kind: e.kind,
        date: e.postedAt,
        reference: e.paymentRef || e.lineCode,
        amount: new D(e.amount.toString()).mul(e.reversalOfId ? -1 : 1).toFixed(2),
      })),
    };
  }
  if (role === "STOREKEEPER") {
    const summary = await tx.movement.groupBy({
      by: ["kind"],
      where: { ...scope, status: "POSTED" },
      _count: true,
    });
    const transactions = await tx.movement.findMany({
      where: { ...scope, status: "POSTED" },
      orderBy: [{ postedAt: "desc" }, { id: "asc" }],
      take: 10,
      select: { id: true, kind: true, materialId: true, siteId: true, date: true, quantity: true },
    });
    const products = await tx.material.findMany({
      where: { companyId, id: { in: transactions.map((e) => e.materialId) } },
      select: { id: true, name: true, unit: true },
    });
    const lookup = new Map(products.map((p) => [p.id, p]));
    const transfers = await tx.transfer.groupBy({
      by: ["status"],
      where: {
        ...global,
        ...(!whole && { sourceSiteId: { in: c.siteIds }, destinationSiteId: { in: c.siteIds } }),
      },
      _count: true,
    });
    return {
      stock: {
        received: summary.find((g) => g.kind === "RECEIPT")?._count ?? 0,
        issued: summary.find((g) => g.kind === "ISSUE")?._count ?? 0,
        inTransit: transfers.find((g) => g.status === "IN_TRANSIT")?._count ?? 0,
        transactions: transactions.map((e) => ({
          ...e,
          quantity: e.quantity.toFixed(3),
          product: lookup.get(e.materialId),
        })),
      },
    };
  }
  const work = await workProgress(tx, c, projectId, day);
  const observations = c.disabledActions.includes("PROGRESS")
    ? []
    : await tx.dailyReport.findMany({
        where: {
          ...scope,
          supersededAt: null,
          blockers: { not: "" },
          status: { in: ["SUBMITTED", "APPROVED", "PUBLISHED"] },
        },
        orderBy: [{ reportDate: "desc" }, { id: "asc" }],
        take: 5,
        select: { id: true, siteId: true, reportDate: true, blockers: true },
      });
  if (role === "PROJECT_MANAGER") {
    const milestones = await tx.milestone.findMany({
      where: { ...global, actualDate: null },
      orderBy: [{ plannedDate: "asc" }, { id: "asc" }],
      take: 12,
      select: { id: true, name: true, plannedDate: true, startedDate: true },
    });
    const budget =
      whole && !c.disabledActions.includes("FINANCE")
        ? await tx.budgetRevision.findFirst({
            where: global,
            orderBy: { revision: "desc" },
            select: { revision: true, status: true },
          })
        : undefined;
    return {
      work,
      observations,
      manager: {
        budget,
        milestones: milestones.map((m) => ({
          ...m,
          status: m.plannedDate < day ? "OVERDUE" : m.startedDate ? "IN_PROGRESS" : "NOT_STARTED",
        })),
      },
    };
  }
  const mine = {
    ...scope,
    supersededAt: null,
    authorId: userId,
    ...(c.disabledActions.includes("PROGRESS") ? { id: { in: [] } } : {}),
  };
  const reports = await tx.dailyReport.findMany({
    where: mine,
    orderBy: [{ reportDate: "desc" }, { revision: "desc" }],
    take: 8,
    select: {
      id: true,
      reportDate: true,
      workDone: true,
      manpower: true,
      siteId: true,
      status: true,
      decisionNote: true,
    },
  });
  const pendingReports = await tx.dailyReport.count({ where: { ...mine, status: "SUBMITTED" } });
  const today = await tx.dailyReport.count({
    where: { ...mine, reportDate: day, status: { in: ["SUBMITTED", "APPROVED", "PUBLISHED"] } },
  });
  const field = { work, observations, reports, pendingReports, today };
  if (role === "SUPERVISOR") return field;
  if (role !== "SITE_ENGINEER") return {};
  const expenses = c.disabledActions.includes("FINANCE")
    ? []
    : await tx.expense.findMany({
        where: { ...scope, createdBy: userId },
        orderBy: { updatedAt: "desc" },
        take: 8,
        select: { id: true, description: true, status: true, updatedAt: true },
      });
  const requirements = c.disabledActions.includes("INVENTORY")
    ? []
    : await tx.materialRequest.findMany({
        where: { ...scope, createdBy: userId },
        orderBy: { updatedAt: "desc" },
        take: 8,
        select: { id: true, reason: true, status: true, updatedAt: true, decisionReason: true },
      });
  const proposals = await tx.planProposal.findMany({
    where: { ...scope, authorId: userId },
    orderBy: { createdAt: "desc" },
    take: 8,
    select: { id: true, name: true, status: true, requirements: true, decisionNote: true },
  });
  const pendingRequests =
    (c.disabledActions.includes("INVENTORY")
      ? 0
      : await tx.materialRequest.count({ where: { ...scope, createdBy: userId, status: "SUBMITTED" } })) +
    (c.disabledActions.includes("FINANCE")
      ? 0
      : await tx.expense.count({ where: { ...scope, createdBy: userId, status: "SUBMITTED" } }));
  return { ...field, engineer: { proposals, expenses, requirements, pendingRequests } };
}
