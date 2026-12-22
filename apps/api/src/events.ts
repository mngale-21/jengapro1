import type { Tx } from "./core.ts";
import { enqueue, subjects, type Kind } from "./mail.ts";

const groups: Record<string, [Kind, string, string[]]> = {
  budget: ["BUDGET", "FINANCE", ["PROJECT_MANAGER", "ACCOUNTANT"]],
  material: ["MATERIAL", "INVENTORY", ["PROJECT_MANAGER", "STOREKEEPER", "SITE_ENGINEER"]],
  task: ["TASK", "TASKS", ["PROJECT_MANAGER"]],
  procurement: ["PROCUREMENT", "PROCUREMENT", ["STOREKEEPER", "ACCOUNTANT", "PROCUREMENT_OFFICER"]],
  completion: ["COMPLETION", "PLANNING", ["PROJECT_MANAGER"]],
  expense: ["EXPENSE", "FINANCE", ["PROJECT_MANAGER", "ACCOUNTANT"]],
  report: ["PROGRESS", "PROGRESS", ["PROJECT_MANAGER"]],
};
// This runs within the originating transaction. Rollback also rolls back the outbox.
export async function publish(
  tx: Tx,
  companyId: string,
  action: string,
  id: string,
  d: Record<string, string | number | boolean>,
) {
  const group = action.split(".")[0];
  let kind: Kind;
  let projectId: string | undefined, siteId: string | undefined;
  let membershipId: string | undefined;
  let roles: string[] = [];
  let permission = "";
  if (action === "member.joined" || action === "member.updated") {
    membershipId = id;
    if (action === "member.joined") kind = "ACTIVATED";
    else if (d.statusChanged) kind = d.status === "ACTIVE" ? "REACTIVATED" : "SUSPENDED";
    else if (d.assignmentsChanged) kind = "PROJECT";
    else return;
  } else if (action === "company.updated" && d.status) {
    kind = d.status === "ACTIVE" ? "REACTIVATED" : "SUSPENDED";
    roles = ["OWNER"];
  } else {
    if (
      !groups[group] ||
      typeof d.projectId !== "string" ||
      ["material.create", "expense.create", "expense.edit", "report.create", "budget.propose"].includes(
        action,
      )
    )
      return;
    [kind, permission, roles] = groups[group];
    roles = [...roles, "OWNER", "COMPANY_ADMIN"];
    projectId = d.projectId;
    if (typeof d.siteId === "string" && d.siteId) siteId = d.siteId;
    if (group === "task" && typeof d.assigneeId === "string") membershipId = d.assigneeId;
  }
  const members = await tx.membership.findMany({
    where: {
      companyId,
      ...(kind === "SUSPENDED" && membershipId ? {} : { status: "ACTIVE" }),
      OR: [...(membershipId ? [{ id: membershipId }] : []), { role: { in: roles } }],
    },
    include: { user: { select: { email: true } }, assignments: { where: { companyId, projectId } } },
  });
  for (const m of members) {
    if (m.disabledActions.includes(permission)) continue;
    if (
      projectId &&
      !["OWNER", "COMPANY_ADMIN"].includes(m.role) &&
      !m.assignments.some((a) => !a.siteId || a.siteId === siteId || (!siteId && m.id === membershipId))
    )
      continue;
    await tx.notification.create({
      data: { companyId, membershipId: m.id, projectId, siteId, kind, title: subjects[kind][0] },
    });
    if (kind === "TASK" && (m.id !== membershipId || !["task.create", "task.reassign"].includes(action)))
      continue;
    if (["EXPENSE", "PROGRESS"].includes(kind)) continue;
    await enqueue(tx, { companyId, userId: m.userId, recipient: m.user.email, kind });
  }
}
