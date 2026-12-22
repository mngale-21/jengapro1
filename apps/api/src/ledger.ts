import { Decimal } from "decimal.js";
import type { Tx } from "./core.ts";

// Leave enough precision for sums of many numeric(18,2) rows.
export const D = Decimal.clone({ precision: 50 });
type Usage = { spent: Decimal; committed: Decimal };

// A line's code survives a budget revision. Only approved, unpaid requests
// reserve money. Posting releases that reservation and adds one event.
export async function ledger(tx: Tx, companyId: string, projectId: string) {
  const where = { companyId, projectId };
  const events = await tx.financeEvent.groupBy({
    by: ["lineCode", "kind"],
    where: { ...where, expenseId: { not: null } },
    _sum: { amount: true },
  });
  const pending = await tx.expense.groupBy({
    by: ["lineCode"],
    where: { ...where, status: "APPROVED" },
    _sum: { amount: true },
  });
  const lines = new Map<string, Usage>();
  const get = (code: string) => {
    const usage = lines.get(code) ?? { spent: new D(0), committed: new D(0) };
    lines.set(code, usage);
    return usage;
  };
  for (const event of events) {
    if (!event.lineCode) throw Error("Missing expense line");
    const usage = get(event.lineCode);
    const amount = new D(event._sum.amount?.toString() ?? "0");
    usage.spent = usage.spent.plus(event.kind === "EXPENSE" ? amount : amount.neg());
  }
  for (const row of pending) get(row.lineCode).committed = new D(row._sum.amount?.toString() ?? "0");
  return lines;
}

export function totals(budget: Decimal, funding: Decimal, lines: Map<string, Usage>) {
  let spent = new D(0);
  let committed = new D(0);
  for (const usage of lines.values()) {
    spent = spent.plus(usage.spent);
    committed = committed.plus(usage.committed);
  }
  const remaining = budget.minus(spent);
  return {
    budget: budget.toFixed(2),
    funding: funding.toFixed(2),
    spent: spent.toFixed(2),
    committed: committed.toFixed(2),
    remaining: remaining.toFixed(2),
    available: remaining.minus(committed).toFixed(2),
    cash: funding.minus(spent).toFixed(2),
  };
}

export async function financeSummary(
  tx: Tx,
  companyId: string,
  projectId: string,
  lines?: Map<string, Usage>,
) {
  const scope = { companyId, projectId };
  const approved = await tx.budgetLine.aggregate({
    where: { ...scope, budget: { companyId, status: "APPROVED" } },
    _sum: { amount: true },
  });
  const fundingEvents = await tx.financeEvent.groupBy({
    by: ["kind"],
    where: { ...scope, fundingId: { not: null } },
    _sum: { amount: true },
  });
  let funding = new D(0);
  for (const row of fundingEvents) {
    const amount = new D(row._sum.amount?.toString() ?? "0");
    funding = funding.plus(row.kind === "FUNDING" ? amount : amount.neg());
  }
  return totals(
    new D(approved._sum.amount?.toString() ?? "0"),
    funding,
    lines ?? (await ledger(tx, companyId, projectId)),
  );
}
