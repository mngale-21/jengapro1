import { z } from "zod";
import { checkProject, checkSite, fail, type Context, type Tx } from "./core.ts";

export const id = z.uuid();
export const text = z.string().trim().min(1).max(160);
export const note = z.string().trim().min(3).max(1000);
export const reference = text.transform((value) => value.replace(/\s+/gu, " ").toUpperCase());
export const date = z.iso.date().transform((d) => new Date(d + "T00:00:00.000Z"));
export { money, quantity, positiveQuantity } from "@jengapro/contracts";
export const versioned = z.strictObject({ expectedVersion: z.int().positive() });
export const listQuery = z.strictObject({
  projectId: id,
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export function page(q: { page: number; pageSize: number }) {
  return { skip: (q.page - 1) * q.pageSize, take: q.pageSize };
}

export function expectState(row: { version: number; status: string }, version: number, status: string) {
  if (row.version !== version || row.status !== status) fail(409, "STALE_VERSION");
}

export const missing = () => fail(404, "NOT_FOUND");
export function full(c: Context, projectId: string) {
  return c.all || c.fullProjectIds.includes(projectId);
}

export async function scope(tx: Tx, c: Context, projectId: string, active = false) {
  const project = await checkProject(tx, c, projectId);
  if (active && project.status !== "ACTIVE") fail(409, "PROJECT_NOT_ACTIVE");
  return { companyId: c.companyId, projectId };
}

export async function siteScope(tx: Tx, c: Context, projectId: string, siteId?: string) {
  const project = await scope(tx, c, projectId);
  if (siteId) {
    await checkSite(tx, c, projectId, siteId);
    return { ...project, siteId };
  }
  return { ...project, ...(!full(c, projectId) && { siteId: { in: c.siteIds } }) };
}
