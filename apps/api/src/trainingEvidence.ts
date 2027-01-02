import { createHash, randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import type { Tx } from "./core.ts";
import { testing, training, preview } from "./env.ts";
import { pdf } from "./export.ts";

type Example = {
  companyId: string;
  projectId: string;
  siteId: string | null;
  targetId: string;
  kind: string;
  uploadedBy: string;
  title: string;
  details: string;
};

// Used only by the local synthetic data scripts. Store outside the web export.
export async function makeEvidence(tx: Tx, example: Example) {
  if (testing || preview || process.env.NODE_ENV === "production" || process.env.RENDER)
    throw Error("Synthetic files require local development or training.");
  const { title, details, ...record } = example;
  const company = await tx.company.findFirstOrThrow({
    where: { id: record.companyId, slug: "jenga-demo" },
  });
  const project = await tx.project.findFirstOrThrow({
    where: { id: record.projectId, companyId: company.id },
    select: { name: true },
  });
  const id = randomUUID();
  const objectKey = [record.companyId, record.projectId, id].join("/");
  const content = await pdf(
    { columns: ["Description", "Details"], rows: [[title, details]], totals: [], numeric: [] },
    {
      company: company.name,
      project: project.name,
      title: "SYNTHETIC DEMO",
      filters: record.kind,
      generated: "Illustrative evidence only",
    },
  );
  const file = resolve("uploads", training ? "training" : "development", objectKey);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, content, { flag: "wx", mode: 0o600 });
  await tx.attachment.create({
    data: {
      ...record,
      id,
      objectKey,
      bytes: content.length,
      checksum: createHash("sha256").update(content).digest("hex"),
      mime: "application/pdf",
      state: "READY",
    },
  });
  return id;
}
