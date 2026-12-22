import type { Translate } from "../shared";
import { today } from "../shared";

export const staff = {
  OWNER: ["Neema", "Owner", "Mmiliki"],
  PROJECT_MANAGER: ["Ally", "Project Manager", "Meneja wa Mradi"],
  SITE_ENGINEER: ["Asha", "Site Engineer", "Mhandisi wa Eneo"],
  ACCOUNTANT: ["Baraka", "Accountant", "Mhasibu"],
  PROCUREMENT_OFFICER: ["Magreth", "Procurement Officer", "Afisa Manunuzi"],
  STOREKEEPER: ["Hamisi", "Storekeeper", "Mtunza Ghala"],
  SUPERVISOR: ["Lilian", "Supervisor", "Msimamizi"],
} as const;
export type Role = keyof typeof staff;
export const roles = Object.keys(staff) as Role[];
export const company = "Bahari Construction";
export type Sample = {
  id: string;
  name: string;
  location: string;
  site: string;
  code: string;
  members: Role[];
  packages: { id: string; name: string; weight: number; target: number; unit: string; dueDate: string }[];
  tasks: {
    id: string;
    title: string;
    due: string;
    person: Role;
    status: "TODO" | "SUBMITTED" | "COMPLETED";
    work: string;
  }[];
  entries: {
    id: string;
    author: Role;
    work: string;
    quantity: number;
    status: "SUBMITTED" | "APPROVED";
    date: string;
    manpower: number;
  }[];
  requests: { id: string; quantity: number; status: "SUBMITTED" | "APPROVED" | "ISSUED"; date: string }[];
  funding: number;
  budget: number;
  revision: number;
  change?: { amount: number; stage: "SUBMITTED" | "RECOMMENDED" | "REJECTED" };
  expenses: { description: string; amount: number; status: "APPROVED" | "POSTED"; date: string }[];
  receipts: { quantity: number; date: string }[];
  order?: {
    supplier: string;
    unitPrice: number;
    quantity: number;
    status: "QUOTED" | "VERIFIED" | "APPROVED" | "ORDERED" | "DELIVERED";
  };
  proposals: { name: string; requirements: string; status: "SUBMITTED" | "REJECTED" }[];
  log: { id: string; createdAt: string; action: string; targetType: string }[];
};

export function day(delta: number) {
  const date = new Date(today());
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
}
export function seed(): Sample[] {
  return ["Masaki Residence", "Lakeview Offices"].map((name, i) => ({
    id: "demo-" + i,
    name,
    location: i ? "Mwanza" : "Dar es Salaam",
    site: i ? "Office wing" : "Main building",
    code: "JP-00" + (i + 1),
    members: roles.filter((r) => !i || r !== "SUPERVISOR"),
    packages: [
      { id: "base", name: "Foundation", target: 50, unit: "m³", weight: 30, dueDate: day(-10) },
      { id: "wall", name: "Masonry", target: 200, unit: "m²", weight: 40, dueDate: day(12) },
      { id: "roof", name: "Roofing", target: 150, unit: "m²", weight: 30, dueDate: day(28) },
    ],
    tasks: [
      {
        id: "1",
        title: "Check masonry alignment",
        work: "wall",
        due: day(3),
        person: "SITE_ENGINEER",
        status: "TODO",
      },
      {
        id: "2",
        title: "Review formwork",
        work: "base",
        due: day(-10),
        person: "PROJECT_MANAGER",
        status: "COMPLETED",
      },
    ],
    entries: [
      {
        id: "1",
        author: "SITE_ENGINEER",
        work: "base",
        quantity: 50,
        status: "APPROVED",
        date: day(-11),
        manpower: 10,
      },
      {
        id: "2",
        author: "SITE_ENGINEER",
        work: "wall",
        quantity: i ? 100 : 50,
        status: "APPROVED",
        date: day(-1),
        manpower: 6,
      },
      {
        id: "3",
        author: "SITE_ENGINEER",
        work: "wall",
        quantity: 10,
        status: "SUBMITTED",
        date: day(0),
        manpower: 6,
      },
    ],
    requests: [
      { id: "1", quantity: i ? 20 : 40, status: "ISSUED", date: day(-2) },
      { id: "2", quantity: 15, status: "SUBMITTED", date: day(0) },
    ],
    funding: i ? 15000000 : 20000000,
    budget: i ? 30000000 : 50000000,
    revision: 1,
    expenses: [
      { description: "Cement", amount: i ? 1600000 : 2000000, status: "POSTED", date: day(-3) },
      { description: "Labour", amount: 500000, status: "APPROVED", date: day(-1) },
    ],
    receipts: [{ quantity: i ? 80 : 100, date: day(-3) }],
    proposals: [],
    log: [{ id: "1", createdAt: day(-1), action: "report.approve", targetType: "DailyReport" }],
  }));
}

export function totals(project: Sample) {
  const packages = project.packages.map((w) => {
    const entries = project.entries.filter((e) => e.work === w.id);
    const done = entries.filter((e) => e.status === "APPROVED").reduce((sum, e) => sum + e.quantity, 0);
    const left = w.target - entries.reduce((sum, e) => sum + e.quantity, 0);
    return { ...w, done, left, percent: (100 * done) / w.target };
  });
  const progress = Number(packages.reduce((sum, w) => sum + (w.weight * w.done) / w.target, 0).toFixed(2));
  const issued = project.requests.filter((r) => r.status === "ISSUED");
  const stock =
    project.receipts.reduce((sum, r) => sum + r.quantity, 0) - issued.reduce((sum, r) => sum + r.quantity, 0);
  const spent = project.expenses.filter((e) => e.status === "POSTED").reduce((sum, e) => sum + e.amount, 0);
  const reserved =
    project.order && ["APPROVED", "ORDERED"].includes(project.order.status)
      ? project.order.quantity * project.order.unitPrice
      : 0;
  const commitments = project.expenses
    .filter((e) => e.status === "APPROVED")
    .reduce((sum, e) => sum + e.amount, reserved);
  const remaining = project.budget - spent;
  return {
    packages,
    progress,
    stock,
    spent,
    commitments,
    remaining,
    cash: project.funding - spent,
    available: remaining - commitments,
  };
}

// This adapter feeds the real dashboard exclusively from this tab's synthetic records.
export function overview(all: Sample[], p: Sample, role: Role, t: Translate) {
  const { packages, progress, stock, spent, cash, commitments, remaining, available } = totals(p);
  const asOf = today();
  const siteId = p.id;
  const issued = p.requests.filter((r) => r.status === "ISSUED");
  const financial = ["OWNER", "PROJECT_MANAGER", "ACCOUNTANT"].includes(role);
  const owner = role === "OWNER",
    manager = role === "PROJECT_MANAGER",
    accountant = role === "ACCOUNTANT";
  const material = t("Cement", "Saruji"),
    unit = t("bags", "mifuko");
  const balances = [{ site: p.site, material, onHand: String(stock), unit }];
  const title = (id: string) => p.packages.find((w) => w.id === id)?.name ?? "";
  const reports = p.entries
    .map((e) => ({
      id: e.id,
      siteId,
      reportDate: e.date,
      workDone: title(e.work) + " +" + e.quantity,
      manpower: e.manpower,
      status: e.status,
      author: e.author,
    }))
    .reverse();
  const mine = reports.filter((r) => r.author === role);
  const pending: { id: string; kind: string; projectId: string; title: string; createdAt: string }[] = [];
  function add(kind: string, title: string) {
    pending.push({ id: String(pending.length + 1), projectId: p.id, title, kind, createdAt: asOf });
  }
  for (const task of p.tasks) {
    if (task.status === "TODO" && task.person === role) add("myTask", task.title);
    if (task.status === "SUBMITTED" && (manager || owner) && task.person !== role)
      add("reviewTask", task.title);
  }
  for (const r of reports) if (manager && r.status === "SUBMITTED") add("report", r.workDone);
  for (const r of p.requests) {
    if ((manager || owner) && r.status === "SUBMITTED") add("material", material + " · " + r.quantity);
    if (role === "STOREKEEPER" && r.status === "APPROVED") add("issue", material + " · " + r.quantity);
  }
  if (accountant && p.change?.stage === "SUBMITTED") add("checkBudget", p.name);
  if (owner && p.change?.stage === "RECOMMENDED") add("budget", p.name);
  for (const e of p.expenses) if (accountant && e.status === "APPROVED") add("pay", e.description);
  const posted = p.expenses.filter((e) => e.status === "POSTED");
  const data = {
    asOf,
    projects: [
      {
        id: p.id,
        name: p.name,
        code: p.code,
        status: "ACTIVE",
        baselineStatus: "APPROVED",
        progress: String(progress),
        ...(financial
          ? {
              budget: String(p.budget),
              spent: String(spent),
              cash: String(cash),
              commitments: String(commitments),
              remaining: String(remaining),
              available: String(available),
              funding: String(p.funding),
            }
          : {}),
      },
    ],
    pending,
    lowStock: stock < 25 ? balances : [],
    balances,
    recent: reports.filter((r) => r.status === "APPROVED").map((r) => ({ ...r, site: p.site })),
    categories: financial
      ? [{ name: t("Construction", "Ujenzi"), budget: String(p.budget), spent: String(spent) }]
      : [],
    trend: posted.map((e) => ({ date: e.date, amount: String(e.amount) })),
    portfolio: owner
      ? {
          active: all.length,
          completed: 0,
          team: roles.length,
          budget: String(all.reduce((sum, x) => sum + x.budget, 0)),
          spent: String(all.reduce((sum, x) => sum + totals(x).spent, 0)),
          projects: all.map((x) => ({
            id: x.id,
            name: x.name,
            status: "ACTIVE",
            budget: String(x.budget),
            spent: String(totals(x).spent),
            late: false,
            blocked: false,
            over: false,
          })),
          activity: all
            .flatMap((x) => x.log.map((row) => ({ ...row, id: x.id + row.id })))
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
            .slice(0, 5),
        }
      : undefined,
    work: packages.map((w) => ({
      ...w,
      assigned: role === "SITE_ENGINEER",
      scheduled: w.done < w.target,
      percent: String(w.percent),
      siteId,
      completed: String(w.done),
      target: String(w.target),
      status: w.done === w.target ? "COMPLETED" : w.done ? "IN_PROGRESS" : "NOT_STARTED",
    })),
    manager: manager
      ? {
          budget: { status: p.change?.stage ?? "APPROVED", revision: p.revision },
          milestones: packages
            .filter((w) => w.done < w.target)
            .map((w) => ({
              id: w.id,
              name: w.name,
              plannedDate: w.dueDate,
              status: w.done ? "IN_PROGRESS" : "NOT_STARTED",
            })),
        }
      : undefined,
    reports: mine,
    today: mine.filter((r) => r.reportDate === asOf).length,
    pendingReports: mine.filter((r) => r.status === "SUBMITTED").length,
    engineer:
      role === "SITE_ENGINEER"
        ? {
            proposals: p.proposals.map((r, i) => ({ ...r, id: String(i) })),
            requirements: p.requests.map((r) => ({
              id: r.id,
              reason: material + " · " + r.quantity,
              status: r.status,
            })),
            expenses: [],
            pendingRequests: p.requests.filter((r) => r.status === "SUBMITTED").length,
          }
        : undefined,
    history: accountant
      ? [
          ...posted.map((e, i) => ({
            id: String(i),
            kind: "EXPENSE",
            date: e.date,
            reference: e.description,
            amount: String(e.amount),
          })),
          { id: "F", kind: "FUNDING", date: day(-14), reference: p.code, amount: String(p.funding) },
        ]
      : undefined,
    stock:
      role === "STOREKEEPER"
        ? {
            received: p.receipts.length,
            issued: issued.length,
            inTransit: 0,
            transactions: [
              ...issued.map((r) => ({
                id: "i" + r.id,
                date: r.date,
                kind: "ISSUE",
                quantity: String(r.quantity),
                siteId,
                product: { name: material, unit },
              })),
              ...p.receipts.map((r, i) => ({
                id: "r" + i,
                date: r.date,
                kind: "RECEIPT",
                quantity: String(r.quantity),
                siteId,
                product: { name: material, unit },
              })),
            ].sort((a, b) => b.date.localeCompare(a.date)),
          }
        : undefined,
  };
  return data;
}
