import { createHash, randomUUID } from "node:crypto";
import { readFileSync, existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import bcrypt from "bcryptjs";
import { db } from "./src/db.ts";
import { testing } from "./src/env.ts";
import { pdf } from "./src/export.ts";
import { audit } from "./src/core.ts";

// Historical, synthetic examples only. Never alter a pre-existing posting.
export async function demoActivity() {
  if (testing || process.env.NODE_ENV === "production" || !existsSync("../../.local/demo.json")) return;
  const keys = JSON.parse(readFileSync("../../.local/demo.json", "utf8"));
  const company = await db.company.findUnique({ where: { slug: "jenga-demo" } });
  if (company?.name !== "Bahari Construction · Demo") return;
  const companyId = company.id;
  const member = await db.membership.findFirst({
    where: { companyId, role: "OWNER", user: { email: "owner@jenga.test" } },
    include: { user: true },
  });
  if (!member || !(await bcrypt.compare(keys[member.user.email], member.user.passwordHash))) return;
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Company" WHERE id=${companyId}::uuid FOR UPDATE`;
    const p = await tx.project.findFirst({
      where: { companyId, code: "JP-001", status: "ACTIVE", name: "Masaki Residence" },
    });
    if (!p) return;
    const projectId = p.id;
    const scope = { companyId, projectId };
    if ((await tx.expense.count({ where: scope })) || (await tx.funding.count({ where: scope }))) return;
    const staff = await tx.membership.findMany({
      where: { companyId, status: "ACTIVE" },
      include: { user: { select: { email: true } } },
    });
    const user = (role: string) => {
      const member = staff.find((m) => m.user.email === role + "@jenga.test");
      if (!member) throw Error("Demo staff missing");
      return member.userId;
    };
    const siteId = (await tx.site.findFirstOrThrow({ where: { ...scope, name: "Main building" } })).id;
    const lines = await tx.budgetLine.findMany({ where: { ...scope, budget: { status: "APPROVED" } } });
    const accountant = user("accountant"),
      engineer = user("engineer"),
      manager = user("manager");
    const evidence = async (targetId: string, kind: string, by: string, amount: string, title: string) => {
      const id = randomUUID(),
        objectKey = [companyId, projectId, id].join("/");
      const content = await pdf(
        { columns: ["Description", "Amount (TZS)"], rows: [[title, amount]], totals: [], numeric: [1] },
        {
          company: company.name,
          project: p.name,
          title: "SYNTHETIC DEMO",
          filters: kind,
          generated: "Illustrative evidence only",
        },
      );
      const file = resolve("uploads/development", objectKey);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, content, { flag: "wx", mode: 0o600 });
      await tx.attachment.create({
        data: {
          ...scope,
          id,
          uploadedBy: by,
          objectKey,
          targetId,
          kind,
          siteId: kind === "EXPENSE" ? siteId : null,
          bytes: content.length,
          checksum: createHash("sha256").update(content).digest("hex"),
          mime: "application/pdf",
          state: "READY",
        },
      });
      return id;
    };
    const id = randomUUID();
    const date = new Date("2026-01-03T09:00:00Z");
    const amount = "32500000";
    await tx.funding.create({
      data: {
        ...scope,
        id,
        source: "Demo client",
        reference: "DEMO-FUND-001",
        amount,
        date,
        status: "POSTED",
        version: 2,
        createdBy: accountant,
        evidenceId: await evidence(id, "FUNDING", accountant, amount, "Demo funding"),
      },
    });
    await tx.financeEvent.create({
      data: { ...scope, kind: "FUNDING", actorId: accountant, postedAt: date, fundingId: id, amount },
    });
    await audit(tx, { companyId, userId: accountant }, "funding.post", "Funding", id, {
      projectId,
      synthetic: true,
    });
    const samples = [
      ["CEMENT", "1350000", "Foundation cement"],
      ["LABOUR", "2100000", "Foundation crew"],
      ["CEMENT", "1750000", "Concrete and mortar"],
      ["CEMENT", "3280000", "Blockwork materials"],
      ["LABOUR", "2450000", "Masonry crew"],
      ["CEMENT", "3850000", "Slab materials"],
      ["LABOUR", "1240000", "Plastering team"],
      ["CEMENT", "860000", "Cement for annex"],
    ];
    for (const [i, [code, cost, description]] of samples.entries()) {
      const line = lines.find((l) => l.code === code);
      if (!line) throw Error("Demo budget line missing");
      const expenseId = randomUUID(),
        postedAt = new Date(Date.UTC(2026, i + 1, 5, 10));
      const status = i < 6 ? "POSTED" : i === 6 ? "APPROVED" : "SUBMITTED";
      await tx.expense.create({
        data: {
          ...scope,
          siteId,
          id: expenseId,
          budgetLineId: line.id,
          lineCode: code,
          category: line.category,
          payee: "Demo " + line.category,
          description,
          createdBy: engineer,
          amount: cost,
          date: postedAt,
          status,
          version: i < 6 ? 4 : i === 6 ? 3 : 2,
          evidenceId: await evidence(expenseId, "EXPENSE", engineer, cost, description),
        },
      });
      await audit(tx, { companyId, userId: engineer }, "expense.submit", "Expense", expenseId, {
        projectId,
        synthetic: true,
      });
      if (status !== "SUBMITTED") {
        await tx.expenseApproval.create({
          data: {
            ...scope,
            expenseId,
            revision: 1,
            actorId: manager,
            amount: cost,
            decision: "APPROVED",
            reason: "Synthetic budget review",
          },
        });
        await audit(tx, { companyId, userId: manager }, "expense.approve", "Expense", expenseId, {
          projectId,
          synthetic: true,
        });
      }
      if (status === "POSTED") {
        await tx.financeEvent.create({
          data: {
            ...scope,
            expenseId,
            siteId,
            amount: cost,
            kind: "EXPENSE",
            actorId: accountant,
            lineCode: code,
            paymentRef: "DEMO-" + i,
            method: "Bank",
            postedAt,
            proofId: await evidence(expenseId, "EXPENSE", accountant, cost, "Synthetic payment"),
          },
        });
        await audit(tx, { companyId, userId: accountant }, "expense.post", "Expense", expenseId, {
          projectId,
          synthetic: true,
        });
      }
    }
    console.log("Added synthetic financial history to the untouched demo project.");
  });
}
