import { Router } from "express";
import { z } from "zod";
import { audit, checkProject, checkSite, fail, route, type Context, type Tx } from "./core.ts";
import { claimFile } from "./attachments.ts";
import { date, full, id, listQuery, page, text, versioned } from "./operationRules.ts";

export const tasksRouter = Router();
const fieldRoles = ["SITE_ENGINEER", "STOREKEEPER", "SUPERVISOR"];
const statuses = z.enum(["TODO", "IN_PROGRESS", "ON_HOLD", "SUBMITTED", "COMPLETED", "REJECTED"]);
const attachments = z.array(id).max(8).default([]);
const comment = z.string().trim().min(1).max(2000);
const managing = (c: Context, projectId: string) =>
  c.all || (c.role === "PROJECT_MANAGER" && full(c, projectId));

function editable(project: { status: string }) {
  if (!["DRAFT", "ACTIVE"].includes(project.status)) fail(409, "PROJECT_CLOSED");
}

// A manager may add a field worker to one of this project's sites. Never
// disclose the rest of the employee record, grant a role or replace assignments.
tasksRouter.get(
  "/projects/:id/task-team",
  route(async (tx, c, req) => {
    const projectId = id.parse(req.params.id);
    await checkProject(tx, c, projectId);
    if (!managing(c, projectId)) fail(403, "FORBIDDEN");
    const q = listQuery.omit({ projectId: true }).parse(req.query);
    const scope = { companyId: c.companyId, projectId };
    const members = await tx.membership.findMany({
      where: {
        companyId: c.companyId,
        status: "ACTIVE",
        user: { status: "ACTIVE" },
        userId: { not: c.userId },
        NOT: { disabledActions: { has: "TASKS" } },
        OR: [{ role: { in: fieldRoles } }, { assignments: { some: scope } }],
      },
      select: {
        id: true,
        displayName: true,
        version: true,
        role: true,
        user: { select: { name: true } },
        assignments: { where: scope, select: { siteId: true } },
      },
      ...page(q),
      orderBy: [{ user: { name: "asc" } }, { id: "asc" }],
    });
    return members.map(({ displayName, user, ...member }) => ({ ...member, name: displayName || user.name }));
  }),
);

tasksRouter.post(
  "/projects/:id/task-team",
  route(async (tx, c, req) => {
    const project = await checkProject(tx, c, id.parse(req.params.id));
    const scope = { companyId: c.companyId, projectId: project.id };
    if (c.role !== "PROJECT_MANAGER" || !full(c, project.id)) fail(403, "FORBIDDEN");
    editable(project);
    const { membershipId, siteId, expectedVersion } = versioned
      .extend({ membershipId: id, siteId: id })
      .parse(req.body);
    await checkSite(tx, c, project.id, siteId);
    const member = await tx.membership.findFirst({
      where: {
        companyId: c.companyId,
        id: membershipId,
        status: "ACTIVE",
        user: { status: "ACTIVE" },
        role: { in: fieldRoles },
        NOT: { disabledActions: { has: "TASKS" } },
      },
      select: {
        version: true,
        assignments: { where: { ...scope, OR: [{ siteId: null }, { siteId }] }, select: { id: true } },
      },
    });
    if (!member) fail(404, "NOT_FOUND");
    if (member.version !== expectedVersion) fail(409, "STALE_VERSION");
    if (member.assignments.length) fail(409, "ALREADY_ASSIGNED");
    const assignment = await tx.assignment.create({ data: { ...scope, membershipId, siteId } });
    await tx.membership.update({
      where: { companyId: c.companyId, id: membershipId, version: expectedVersion },
      data: { version: { increment: 1 } },
    });
    await audit(tx, c, "member.updated", "Membership", membershipId, {
      projectId: project.id,
      siteId,
      assignmentsChanged: true,
    });
    return assignment;
  }),
);

tasksRouter.get(
  "/tasks",
  route(async (tx, c, req) => {
    const q = listQuery
      .extend({ q: text.optional(), mine: z.enum(["true", "false"]).optional(), status: statuses.optional() })
      .parse(req.query);
    const { projectId } = q;
    await checkProject(tx, c, projectId);
    const scope = { companyId: c.companyId, projectId };
    const manager = managing(c, projectId);
    const match = { contains: q.q, mode: "insensitive" as const };
    const tasks = await tx.task.findMany({
      where: {
        ...scope,
        status: q.status,
        assigneeId: !manager || q.mine === "true" ? c.membershipId : undefined,
        ...(!full(c, projectId) && {
          workPackage: { OR: [{ siteId: null }, { siteId: { in: c.siteIds } }] },
        }),
        ...(q.q && {
          OR: [
            { title: match },
            { description: match },
            { workPackage: { name: match } },
            { assignee: { user: { name: match } } },
            { assignee: { displayName: match } },
          ],
        }),
      },
      ...page(q),
      orderBy: [{ dueDate: "asc" }, { id: "asc" }],
      include: {
        assignee: { select: { displayName: true, user: { select: { name: true } } } },
        workPackage: { select: { siteId: true, name: true, description: true } },
        comments: { where: scope, orderBy: { createdAt: "asc" } },
        dependencies: {
          where: scope,
          select: { predecessor: { select: { id: true, title: true, status: true } } },
        },
      },
    });
    const files = await tx.attachment.findMany({
      where: { ...scope, kind: "TASK", state: "READY", targetId: { in: tasks.map((t) => t.id) } },
      select: { id: true, targetId: true, mime: true, bytes: true },
    });
    const authors = await tx.membership.findMany({
      where: {
        companyId: c.companyId,
        userId: { in: tasks.flatMap((t) => t.comments.map((n) => n.authorId)) },
      },
      select: { userId: true, displayName: true, user: { select: { name: true } } },
    });
    const names = new Map(authors.map((a) => [a.userId, a.displayName || a.user.name]));
    const rows = tasks.map(({ assignee, comments, dependencies, ...task }) => ({
      ...task,
      mine: task.assigneeId === c.membershipId,
      assignedTo: assignee.displayName || assignee.user.name,
      comments: comments.map(({ authorId, ...entry }) => ({ ...entry, author: names.get(authorId) })),
      attachments: files.filter((f) => f.targetId === task.id),
      predecessors: dependencies.map(({ predecessor }) =>
        manager ? predecessor : { status: predecessor.status },
      ),
    }));
    return { managing: manager, rows };
  }),
);

async function checkAssignee(
  tx: Tx,
  c: Context,
  projectId: string,
  siteId: string | null,
  assigneeId: string,
) {
  const employee = await tx.membership.findFirst({
    where: {
      companyId: c.companyId,
      id: assigneeId,
      status: "ACTIVE",
      user: { status: "ACTIVE" },
      NOT: { disabledActions: { has: "TASKS" } },
      assignments: {
        some: { companyId: c.companyId, projectId, ...(siteId && { OR: [{ siteId: null }, { siteId }] }) },
      },
    },
    select: { userId: true },
  });
  if (!employee) fail(404, "NOT_FOUND");
  if (employee.userId === c.userId) fail(403, "SELF_ASSIGNMENT");
}

const create = z.strictObject({
  projectId: id,
  workPackageId: id,
  assigneeId: id,
  title: text,
  description: comment,
  plannedStart: date,
  dueDate: date,
  priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]),
  predecessors: z.array(id).max(32).default([]),
  attachments,
});
tasksRouter.post(
  "/tasks",
  route(async (tx, c, req) => {
    const { predecessors, attachments, ...data } = create.parse(req.body);
    const { projectId, workPackageId, assigneeId } = data;
    const scope = { companyId: c.companyId, projectId };
    const project = await checkProject(tx, c, projectId);
    if (!managing(c, projectId)) fail(403, "FORBIDDEN");
    editable(project);
    const work = await tx.workPackage.findFirst({ where: { ...scope, id: workPackageId } });
    if (!work) fail(404, "NOT_FOUND");
    if (
      data.dueDate < data.plannedStart ||
      data.plannedStart < (work.plannedStart ?? project.plannedStart) ||
      data.dueDate > work.dueDate
    )
      fail(400, "DATE_RANGE");
    await checkAssignee(tx, c, projectId, work.siteId, assigneeId);
    // Only earlier tasks can be prerequisites. No edit can introduce a cycle.
    if (
      predecessors.length &&
      (await tx.task.count({ where: { ...scope, id: { in: predecessors } } })) !== predecessors.length
    )
      fail(404, "NOT_FOUND");
    const task = await tx.task.create({ data: { ...data, companyId: c.companyId, createdBy: c.userId } });
    if (predecessors.length)
      await tx.taskDependency.createMany({
        data: predecessors.map((predecessorId) => ({ ...scope, taskId: task.id, predecessorId })),
      });
    for (const fileId of attachments)
      await claimFile(tx, c.companyId, c.userId, projectId, work.siteId, "TASK", task.id, fileId);
    await audit(tx, c, "task.create", "Task", task.id, { projectId, assigneeId });
    return task;
  }),
);

const actionSchema = z.enum(["comment", "update", "reassign", "approve", "reject", "reopen"]);
const message = versioned.extend({ attachments, comment: comment.optional() });
tasksRouter.post(
  "/tasks/:id/:action",
  route(async (tx, c, req) => {
    const action = actionSchema.parse(req.params.action);
    const task = await tx.task.findFirst({
      where: { companyId: c.companyId, id: id.parse(req.params.id) },
      include: { workPackage: { select: { siteId: true } } },
    });
    if (!task) fail(404, "NOT_FOUND");
    const {
      projectId,
      workPackage: { siteId },
    } = task;
    const project = await checkProject(tx, c, projectId);
    if (siteId) await checkSite(tx, c, projectId, siteId);
    const manager = managing(c, projectId);
    const mine = c.membershipId === task.assigneeId;
    if (!manager && !mine) fail(404, "NOT_FOUND");
    editable(project);
    if (project.status !== "ACTIVE" && action !== "comment" && action !== "reassign")
      fail(409, "PROJECT_NOT_ACTIVE");
    const scope = { companyId: c.companyId, projectId };
    let { status, progress, assigneeId } = task;
    if (action === "update") {
      if (!mine) fail(403, "FORBIDDEN");
      if (["SUBMITTED", "COMPLETED"].includes(status)) fail(409, "INVALID_TRANSITION");
      const input = message
        .extend({
          status: z.enum(["IN_PROGRESS", "ON_HOLD", "SUBMITTED"]),
          progress: z.int().min(0).max(100),
        })
        .parse(req.body);
      if ((input.status === "SUBMITTED") !== (input.progress === 100)) fail(400, "PROGRESS_MISMATCH");
      if (
        await tx.taskDependency.count({
          where: { ...scope, taskId: task.id, predecessor: { status: { not: "COMPLETED" } } },
        })
      )
        fail(409, "UNFINISHED_DEPENDENCY");
      status = input.status;
      progress = input.progress;
    } else if (action !== "comment") {
      if (!manager || mine) fail(403, "FORBIDDEN");
      if (action === "reassign") {
        const input = message.extend({ assigneeId: id }).parse(req.body);
        if (status === "COMPLETED" || input.assigneeId === assigneeId) fail(409, "INVALID_TRANSITION");
        await checkAssignee(tx, c, projectId, siteId, input.assigneeId);
        assigneeId = input.assigneeId;
        status = "TODO";
        progress = 0;
      } else if (action === "reopen") {
        if (status !== "COMPLETED") fail(409, "INVALID_TRANSITION");
        if (
          await tx.taskDependency.count({
            where: { ...scope, predecessorId: task.id, task: { status: { not: "TODO" } } },
          })
        )
          fail(409, "DEPENDENT_STARTED");
        status = "IN_PROGRESS";
        progress = 0;
      } else {
        if (status !== "SUBMITTED") fail(409, "INVALID_TRANSITION");
        status = action === "approve" ? "COMPLETED" : "REJECTED";
      }
    }
    const input = (action === "update" || action === "reassign" ? message.strip() : message).parse(req.body);
    if (task.version !== input.expectedVersion) fail(409, "STALE_VERSION");
    if (!input.comment && !["approve", "update"].includes(action)) fail(400, "REASON_REQUIRED");
    const result = await tx.task.update({
      where: { ...scope, id: task.id, version: input.expectedVersion },
      data: { status, progress, assigneeId, version: { increment: 1 } },
    });
    await tx.taskComment.create({
      data: { ...scope, taskId: task.id, authorId: c.userId, body: input.comment ?? "", action },
    });
    for (const fileId of input.attachments)
      await claimFile(tx, c.companyId, c.userId, projectId, siteId, "TASK", task.id, fileId);
    await audit(tx, c, "task." + action, "Task", task.id, {
      projectId,
      assigneeId,
      from: task.status,
      status,
      progress,
      version: result.version,
    });
    return result;
  }),
);
