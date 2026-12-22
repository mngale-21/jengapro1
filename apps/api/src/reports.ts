import { Router } from "express";
import { z } from "zod";
import { route, checkProject, fail, requireRole, type Tx, type Context } from "./core.ts";
import { id, full, siteScope } from "./operationRules.ts";
import { financeSummary, ledger, D } from "./ledger.ts";
import { projectProgress } from "./projects.ts";
import { excel, pdf, type Table, type Cell } from "./export.ts";

import { procurementReport } from "./procurement.ts";
import { roleView, tasks, workProgress } from "./dashboard.ts";

export const reports = Router();
const localDay = () => new Date(new Date(Date.now() + 10800000).toISOString().slice(0, 10));
const finance = (c: Context, p: string) =>
  !c.disabledActions.includes("FINANCE") &&
  full(c, p) &&
  (c.all || ["PROJECT_MANAGER", "ACCOUNTANT"].includes(c.role));
const daily = (c: Context) =>
  !c.disabledActions.includes("PROGRESS") &&
  !["ACCOUNTANT", "STOREKEEPER", "PROCUREMENT_OFFICER"].includes(c.role);
const progress = (tx: Tx, c: Context, p: string) =>
  projectProgress(tx, c.companyId, p, full(c, p) ? undefined : c.siteIds);
const MAX = 5000;
const plus = (a: string, b: string) => new D(a).plus(b).toFixed(2);

function lookup<T>(map: Map<string, T>, key: string) {
  return map.get(key) ?? fail(404, "NOT_FOUND");
}
async function balances(tx: Tx, c: Context, p: string) {
  const scope = await siteScope(tx, c, p);
  const rows = await tx.stockBalance.findMany({
    where: scope,
    orderBy: [{ siteId: "asc" }, { materialId: "asc" }],
    take: MAX + 1,
  });
  if (rows.length > MAX) fail(422, "REPORT_TOO_LARGE");
  const materials = await tx.material.findMany({
    where: { companyId: c.companyId, id: { in: rows.map((x) => x.materialId) } },
  });
  const sites = await tx.site.findMany({
    where: { companyId: c.companyId, projectId: p, id: { in: rows.map((x) => x.siteId) } },
  });
  const inventory = new Map(materials.map((m) => [m.id, m]));
  const locations = new Map(sites.map((s) => [s.id, s.name]));
  return rows.map((r) => ({
    site: lookup(locations, r.siteId),
    material: lookup(inventory, r.materialId).name,
    unit: lookup(inventory, r.materialId).unit,
    onHand: r.onHand.toFixed(3),
    threshold: r.threshold.toFixed(3),
    low: r.onHand.lte(r.threshold),
  }));
}

async function categories(tx: Tx, companyId: string, projectId: string) {
  const lines = await tx.budgetLine.findMany({
    where: { companyId, projectId, budget: { companyId, status: "APPROVED" } },
  });
  const usage = await ledger(tx, companyId, projectId);
  const result = new Map<string, { name: string; budget: string; spent: string; committed: string }>();
  function add(name: string, code: string, amount: string) {
    const row = result.get(name) ?? { name, budget: "0.00", spent: "0.00", committed: "0.00" };
    const costs = usage.get(code);
    row.budget = plus(row.budget, amount);
    row.spent = plus(row.spent, costs?.spent.toString() ?? "0");
    row.committed = plus(row.committed, costs?.committed.toString() ?? "0");
    result.set(name, row);
    usage.delete(code);
  }
  for (const l of lines) add(l.category, l.code, l.amount.toString());
  for (const code of usage.keys()) add(code, code, "0");
  return [...result.values()];
}
reports.get(
  "/dashboard",
  route(async (tx, c, req) => {
    const { projectId } = z.strictObject({ projectId: id }).parse(req.query);
    const p = await checkProject(tx, c, projectId);
    const companyId = c.companyId;
    const global = { companyId, projectId };
    const scope = await siteScope(tx, c, projectId);
    const money = finance(c, projectId);
    const numbers = money ? await financeSummary(tx, companyId, projectId) : undefined;
    const recent = daily(c)
      ? await tx.dailyReport.findMany({
          where: { ...scope, status: { in: ["APPROVED", "PUBLISHED"] }, supersededAt: null },
          orderBy: { reportDate: "desc" },
          take: 5,
          select: { id: true, site: { select: { name: true } }, workDone: true, reportDate: true },
        })
      : [];
    const pending = await tasks(tx, c);
    const roleData = await roleView(tx, c, projectId, localDay());
    const stock =
      c.disabledActions.includes("INVENTORY") ||
      c.role === "PROCUREMENT_OFFICER" ||
      c.role === "SUPERVISOR" ||
      c.role === "ACCOUNTANT"
        ? []
        : await balances(tx, c, projectId);
    const points = new Map<string, string>();
    if (money) {
      const entries = await tx.financeEvent.findMany({
        where: { ...global, expenseId: { not: null } },
        select: { amount: true, kind: true, postedAt: true },
        orderBy: { postedAt: "asc" },
      });
      for (const event of entries) {
        const label = new Date(+event.postedAt + 10800000).toISOString().slice(0, 10);
        points.set(
          label,
          plus(
            points.get(label) ?? "0",
            (event.kind === "EXPENSE" ? event.amount : event.amount.negated()).toString(),
          ),
        );
      }
    }
    return {
      asOf: new Date(),
      projects: [
        {
          id: p.id,
          name: p.name,
          code: p.code,
          status: p.status,
          blockers: daily(c) ? p.blockers : undefined,
          baselineStatus: daily(c) ? p.baselineStatus : undefined,
          progress: await progress(tx, c, projectId),
          ...(numbers
            ? {
                ...numbers,
                commitments: numbers.committed,
              }
            : {}),
        },
      ],
      ...roleData,
      lowStock: stock.filter((row) => row.low),
      balances: c.role === "STOREKEEPER" ? stock : undefined,
      pending,
      recent: recent.map((r) => ({ ...r, site: r.site.name })),
      categories: money ? await categories(tx, companyId, projectId) : [],
      trend: [...points].slice(-30).map(([date, amount]) => ({ date, amount })),
    };
  }),
);

const filters = z.strictObject({
  projectId: id,
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  lang: z.enum(["en", "sw"]).default("en"),
  format: z.enum(["pdf", "xlsx"]).optional(),
});
const types = z.enum([
  "summary",
  "budget",
  "finance",
  "inventory",
  "movements",
  "progress",
  "work",
  "audit",
  "employees",
  "completion",
  "procurement",
]);
const titles = {
  procurement: "Procurement|Manunuzi",
  employees: "Employee activity|Shughuli za wafanyakazi",
  completion: "Project completion|Kukamilika kwa mradi",
  summary: "Project summary|Muhtasari wa mradi",
  budget: "Budget and commitments|Bajeti na ahadi",
  finance: "Finance ledger|Daftari la fedha",
  inventory: "Inventory|Salio la vifaa",
  movements: "Stock movements|Mienendo ya vifaa",
  progress: "Daily reports|Ripoti za kila siku",
  work: "Work package progress|Maendeleo ya vifurushi vya kazi",
  audit: "Audit|Ukaguzi",
};
async function report(tx: Tx, c: Context, type: z.infer<typeof types>, q: z.infer<typeof filters>) {
  const { projectId, from, to } = q;
  if (from && to && from > to) fail(400, "INVALID_RANGE");
  const p = await checkProject(tx, c, projectId);
  const { companyId } = c;
  const global = { companyId, projectId };
  const scope = await siteScope(tx, c, projectId);
  const money = finance(c, projectId);
  const tr = (s: string) => s.split("|")[q.lang === "sw" ? 1 : 0];
  const range = (local: boolean) => {
    const offset = local ? 10800000 : 0;
    return {
      ...(from ? { gte: new Date(+new Date(from) - offset) } : {}),
      ...(to ? { lt: new Date(+new Date(to) + 86400000 - offset) } : {}),
    };
  };
  const total = tr("Total|Jumla");
  function table(labels: string[], rows: Cell[][], numeric: number[] = [], totals: Cell[] = []): Table {
    if (rows.length > MAX) fail(422, "REPORT_TOO_LARGE", "Reduce the date range to at most 5000 entries.");
    return { columns: labels.map(tr), rows, numeric, totals };
  }
  const site = "Site|Eneo",
    date = "Date|Tarehe",
    material = "Material|Kifaa",
    unit = "Unit|Kipimo",
    kind = "Type|Aina";
  const amounts = ["Budget|Bajeti", "Posted|Matumizi", "Committed|Ahadi", "Available|Inayopatikana"];
  if (type === "procurement") {
    if (c.disabledActions.includes("PROCUREMENT")) fail(403, "FORBIDDEN");
    return procurementReport(tx, c, projectId, q.lang, from, to);
  }
  if (type === "completion") {
    if (!daily(c) || !full(c, projectId)) fail(403, "FORBIDDEN");
    return table(
      [
        "Project|Mradi",
        "Status|Hali",
        "Progress %|Maendeleo %",
        "Completion review|Uhakiki",
        "Requested|Iliombwa",
        "Decision|Uamuzi",
      ],
      [
        [
          p.name,
          p.status,
          await progress(tx, c, projectId),
          p.completionStatus,
          p.completionRequestedAt,
          p.completionReviewedAt,
        ],
      ],
      [2],
    );
  }
  if (
    ["inventory", "movements"].includes(type) &&
    (c.disabledActions.includes("INVENTORY") || c.role === "PROCUREMENT_OFFICER")
  )
    fail(403, "FORBIDDEN");
  if (type === "summary") {
    const cols = ["Project|Mradi", "Progress %|Maendeleo %"];
    const row: Cell[] = [p.name, await progress(tx, c, projectId)];
    if (money) {
      const n = await financeSummary(tx, companyId, projectId);
      cols.push(...amounts, "Cash|Fedha", "Funding|Mapato", "Remaining|Bajeti iliyobaki");
      row.push(n.budget, n.spent, n.committed, n.available, n.cash, n.funding, n.remaining);
    }
    return table(cols, [row], money ? [1, 2, 3, 4, 5, 6, 7, 8] : [1]);
  }
  if (type === "work") {
    if (!daily(c)) fail(403, "FORBIDDEN");
    const items = await workProgress(tx, c, projectId, localDay());
    const approved = await progress(tx, c, projectId);
    return table(
      [
        "Package|Kifurushi",
        unit,
        "Target|Lengo",
        "Approved|Imeidhinishwa",
        "Weight %|Uzito %",
        "Complete %|Imekamilika %",
        "Weighted %|Kwa uzito %",
      ],
      items.map((w) => [
        w.name,
        w.unit,
        w.target,
        w.completed,
        w.weight,
        w.percent,
        approved === null ? null : new D(w.completed).mul(w.weight).div(w.target).toFixed(2),
      ]),
      [2, 3, 4, 5, 6],
      [total, null, null, null, null, null, approved],
    );
  }
  if (type === "budget") {
    if (!money) fail(403, "FORBIDDEN");
    const rows = await categories(tx, companyId, projectId);
    const n = await financeSummary(tx, companyId, projectId);
    return table(
      ["Category|Kundi", ...amounts],
      rows.map((b) => [
        b.name,
        b.budget,
        b.spent,
        b.committed,
        new D(b.budget).minus(b.spent).minus(b.committed).toFixed(2),
      ]),
      [1, 2, 3, 4],
      [total, n.budget, n.spent, n.committed, n.available],
    );
  }
  if (type === "finance") {
    if (!money) fail(403, "FORBIDDEN");
    const events = await tx.financeEvent.findMany({
      where: { ...global, postedAt: range(true) },
      orderBy: [{ postedAt: "asc" }, { id: "asc" }],
      take: MAX + 1,
    });
    const funding = await tx.funding.findMany({
      where: { ...global, id: { in: events.flatMap((e) => (e.fundingId ? [e.fundingId] : [])) } },
    });
    const refs = new Map(funding.map((f) => [f.id, f.reference]));
    let funds = new D(0),
      spent = new D(0);
    const rows = events.map((e) => {
      const val = new D(e.amount.toString()).times(e.reversalOfId ? -1 : 1);
      if (e.fundingId) funds = funds.plus(val);
      else spent = spent.plus(val);
      return [
        new Date(+e.postedAt + 10800000),
        e.kind,
        e.paymentRef ?? refs.get(e.fundingId ?? "") ?? e.lineCode ?? "",
        e.fundingId ? val.toFixed(2) : null,
        e.expenseId ? val.toFixed(2) : null,
      ];
    });
    return table(
      [date, kind, "Reference|Kumbukumbu", "Funding|Mapato", "Spend|Matumizi"],
      rows,
      [3, 4],
      [total, null, null, funds.toFixed(2), spent.toFixed(2)],
    );
  }
  if (type === "audit" || type === "employees") {
    requireRole(c);
    const rows = await tx.auditLog.findMany({
      where: {
        companyId,
        createdAt: range(true),
        OR: [{ targetId: projectId }, { details: { path: ["projectId"], equals: projectId } }],
      },
      orderBy: { createdAt: "desc" },
      take: MAX + 1,
    });
    if (type === "employees") {
      const members = await tx.membership.findMany({
        where: { companyId, userId: { in: [...new Set(rows.map((r) => r.actorId))] } },
        select: { userId: true, displayName: true, user: { select: { name: true } } },
      });
      const names = new Map(members.map((m) => [m.userId, m.displayName || m.user.name]));
      return table(
        [date, "Employee|Mfanyakazi", "Activity|Shughuli", "Record|Rekodi"],
        rows
          .filter((r) => names.has(r.actorId))
          .map((r) => [
            new Date(+r.createdAt + 10800000),
            names.get(r.actorId) ?? "",
            r.action,
            r.targetType,
          ]),
      );
    }
    return table(
      [date, "Actor ID|Mtumiaji", "Action|Kitendo", "Target|Rekodi"],
      rows.map((r) => [new Date(+r.createdAt + 10800000), r.actorId, r.action, r.targetId]),
    );
  }
  if (type === "progress") {
    if (!daily(c)) fail(403, "FORBIDDEN");
    const rows = await tx.dailyReport.findMany({
      where: {
        ...scope,
        status: { in: ["APPROVED", "PUBLISHED"] },
        supersededAt: null,
        reportDate: range(false),
      },
      include: {
        site: true,
        entries: {
          where: global,
          include: { workPackage: { select: { name: true, description: true, unit: true } } },
        },
      },
      orderBy: [{ reportDate: "desc" }, { id: "asc" }],
      take: MAX + 1,
    });
    return table(
      [
        date,
        site,
        "Work completed|Kazi",
        "Workers|Wafanyakazi",
        "Quantities|Kiasi",
        "Materials used|Vifaa vilivyotumika",
        "Blockers|Vikwazo",
      ],
      rows.map((r) => [
        r.reportDate,
        r.site.name,
        r.workDone,
        r.manpower,
        r.entries
          .map((e) =>
            [e.workPackage.name || e.workPackage.description, e.qtyDelta.toFixed(3), e.workPackage.unit].join(
              " ",
            ),
          )
          .join("\n"),
        r.materialsUsed,
        r.blockers,
      ]),
      [3],
    );
  }
  if (c.role === "SUPERVISOR") fail(403, "FORBIDDEN");
  if (type === "inventory") {
    const rows = await balances(tx, c, projectId);
    return table(
      [site, material, unit, "On hand|Zilizopo", "Threshold|Kiwango"],
      rows.map((r) => [r.site, r.material, r.unit, r.onHand, r.threshold]),
      [3, 4],
    );
  }
  const moves = await tx.movement.findMany({
    where: { ...scope, status: "POSTED", date: range(false) },
    orderBy: [{ date: "asc" }, { id: "asc" }],
    take: MAX + 1,
  });
  const items = await tx.material.findMany({
    where: { companyId, id: { in: moves.map((m) => m.materialId) } },
  });
  const sites = await tx.site.findMany({ where: { ...global, id: { in: moves.map((m) => m.siteId) } } });
  const materials = new Map(items.map((m) => [m.id, m])),
    locations = new Map(sites.map((s) => [s.id, s.name]));
  return table(
    [date, site, material, kind, unit, "Quantity|Kiasi"],
    moves.map((m) => [
      m.date,
      lookup(locations, m.siteId),
      lookup(materials, m.materialId).name,
      m.kind,
      lookup(materials, m.materialId).unit,
      m.quantity.toFixed(3),
    ]),
    [5],
  );
}
reports.get(
  "/reports/:type",
  route(async (tx, c, req) => report(tx, c, types.parse(req.params.type), filters.parse(req.query))),
);
reports.post(
  "/reports/:type/export",
  route(
    async (tx, c, req, res) => {
      const q = filters.parse(req.query);
      const type = types.parse(req.params.type);
      if (!q.format) fail(400, "FORMAT_REQUIRED");
      const data = await report(tx, c, type, q);
      const company = await tx.company.findUniqueOrThrow({ where: { id: c.companyId } });
      const project = await checkProject(tx, c, q.projectId);
      const info = {
        company: company.name,
        project: project.name,
        generated: new Date().toISOString(),
        filters:
          q.from || q.to
            ? [q.from || "...", q.to || "..."].join(" - ")
            : q.lang === "sw"
              ? "Tarehe zote"
              : "All dates",
        title: titles[type].split("|")[q.lang === "sw" ? 1 : 0],
      };
      const bytes = q.format === "pdf" ? await pdf(data, info) : await excel(data, info);
      res.attachment("JengaPro-" + type + "." + q.format).send(bytes);
    },
    { raw: true },
  ),
);
