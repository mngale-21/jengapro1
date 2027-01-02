import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { Router, type RequestHandler } from "express";
import multer from "multer";
import { z } from "zod";
import { audit, checkProject, checkSite, fail, requireRole, route, type Context, type Tx } from "./core.ts";
import { testing, training } from "./env.ts";
import { full, id } from "./operationRules.ts";

export const attachments = Router();
const kinds = z.enum(["EXPENSE", "FUNDING", "MOVEMENT", "REPORT", "BUDGET", "QUOTE", "TASK"]);
type Kind = z.infer<typeof kinds>;
const fields = z.strictObject({ projectId: id, siteId: id.optional(), kind: kinds });
const receive = multer({
  storage: multer.memoryStorage(),
  limits: { files: 1, fileSize: 10 * 1024 * 1024, fields: 3, fieldSize: 128, parts: 6 },
}).single("file");

function signature(b: Buffer) {
  if (
    b.length > 36 &&
    b.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex")) &&
    b.toString("ascii", 12, 16) === "IHDR" &&
    b.toString("ascii", -8 + b.length, b.length - 4) === "IEND"
  )
    return "image/png";
  if (b.length > 16 && b.readUIntBE(0, 3) === 0xffd8ff && b.readUInt16BE(b.length - 2) === 0xffd9)
    return "image/jpeg";
  if (
    b.length > 14 &&
    /^%PDF-(1\.[0-7]|2\.0)/.test(b.toString("latin1", 0, 8)) &&
    /%%EOF\s*$/.test(b.subarray(-1024).toString("latin1"))
  )
    return "application/pdf";
  return null;
}
function checksum(b: Buffer) {
  return createHash("sha256").update(b).digest("hex");
}

// Authentication and CSRF validation run before the multipart parser. Include
// content in the replay hash even though the multipart boundary can change.
const validate: RequestHandler = (req, res, next) => {
  receive(req, res, (error) => {
    try {
      if (error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE")
        fail(413, "FILE_TOO_LARGE");
      if (error || !req.file) fail(400, "INVALID_UPLOAD");
      const mime = signature(req.file.buffer);
      if (!mime || req.file.mimetype !== mime) fail(400, "INVALID_FILE_TYPE");
      req.body = { ...fields.parse(req.body), checksum: checksum(req.file.buffer), mime };
      next();
    } catch (err) {
      next(err);
    }
  });
};

const access: Record<Kind, string> = {
  TASK: "TASKS",
  QUOTE: "PROCUREMENT",
  REPORT: "PROGRESS",
  EXPENSE: "FINANCE",
  FUNDING: "FINANCE",
  MOVEMENT: "INVENTORY",
  BUDGET: "FINANCE",
};
function authorizeKind(c: Context, projectId: string, kind: Kind) {
  if (c.disabledActions.includes(access[kind])) fail(403, "FORBIDDEN");
  switch (kind) {
    case "QUOTE":
      requireRole(c, "PROCUREMENT_OFFICER", "ACCOUNTANT", "PROJECT_MANAGER");
      if (!full(c, projectId)) fail(404, "NOT_FOUND");
      break;
    case "EXPENSE":
      requireRole(c, "SITE_ENGINEER", "PROJECT_MANAGER", "ACCOUNTANT");
      if (c.role !== "SITE_ENGINEER" && !full(c, projectId)) fail(404, "NOT_FOUND");
      break;
    case "BUDGET":
    case "FUNDING":
      requireRole(c, "ACCOUNTANT", "PROJECT_MANAGER");
      if (!full(c, projectId)) fail(404, "NOT_FOUND");
      break;
    case "REPORT":
      requireRole(c, "SITE_ENGINEER", "PROJECT_MANAGER", "SUPERVISOR");
      break;
    case "MOVEMENT":
      requireRole(c, "STOREKEEPER", "PROJECT_MANAGER");
      break;
  }
}

const localRoot = resolve("uploads", training ? "training" : testing ? "test" : "development");
function objectKey(companyId: string, projectId: string, fileId: string) {
  return [companyId, projectId, fileId].join("/");
}
const r2 = !testing && !training && process.env.STORAGE_DRIVER === "r2";

attachments.post(
  "/attachments",
  validate,
  route(async (tx, c, req) => {
    // Data from the validation middleware only, with no original path or filename.
    const {
      projectId,
      siteId,
      kind,
      mime,
      checksum: hash,
    } = req.body as z.infer<typeof fields> & { mime: string; checksum: string };
    const project = await checkProject(tx, c, projectId);
    if (kind === "TASK") {
      if (!["DRAFT", "ACTIVE"].includes(project.status)) fail(409, "PROJECT_CLOSED");
    } else if (kind === "BUDGET") {
      if (!["DRAFT", "ACTIVE", "ON_HOLD"].includes(project.status)) fail(409, "PROJECT_CLOSED");
      requireRole(c, "PROJECT_MANAGER");
    } else {
      if (project.status !== "ACTIVE") fail(409, "PROJECT_NOT_ACTIVE");
      if ((kind === "FUNDING") !== (siteId === undefined)) fail(400, "INVALID_SITE");
    }
    if (siteId) await checkSite(tx, c, projectId, siteId);
    if (kind === "QUOTE" && c.role !== "PROCUREMENT_OFFICER") fail(403, "OFFICER_REQUIRED");
    authorizeKind(c, projectId, kind);
    if (kind === "REPORT" && mime === "application/pdf") fail(400, "PHOTO_REQUIRED");
    // Live uploads remain locked until quarantine and scanning are provisioned.
    if (r2 || process.env.NODE_ENV === "production") fail(403, "UPLOAD_REVIEW_REQUIRED");
    const fileId = randomUUID();
    const key = objectKey(c.companyId, projectId, fileId);
    const location = resolve(localRoot, key);
    if (!req.file) fail(400, "INVALID_UPLOAD");
    const bytes = req.file.size;
    await tx.attachment.create({
      data: {
        id: fileId,
        projectId,
        companyId: c.companyId,
        siteId,
        kind,
        mime,
        bytes,
        checksum: hash,
        uploadedBy: c.userId,
        objectKey: key,
      },
    });
    await mkdir(dirname(location), { recursive: true, mode: 0o700 });
    await writeFile(location, req.file.buffer, { flag: "wx", mode: 0o600 });
    await audit(tx, c, "attachment.upload", "Attachment", fileId, { projectId, kind, bytes });
    return { id: fileId, mime, bytes };
  }),
);

// A staged object only becomes readable when linked to a record in the
// originating transaction. The same file cannot be attached a second time.
export async function claimFile(
  tx: Tx,
  companyId: string,
  userId: string,
  projectId: string,
  siteId: string | null,
  kind: Kind,
  targetId: string,
  fileId: string,
) {
  const result = await tx.attachment.updateMany({
    where: {
      companyId,
      projectId,
      siteId,
      kind,
      id: fileId,
      state: "PENDING",
      targetId: null,
      uploadedBy: userId,
    },
    data: { state: "READY", targetId },
  });
  if (result.count !== 1) fail(404, "NOT_FOUND");
}

async function signedDownload(key: string, mime: string, disposition: string) {
  const {
    R2_ACCOUNT_ID: account,
    R2_BUCKET: bucket,
    R2_ACCESS_KEY_ID: accessKeyId,
    R2_SECRET_ACCESS_KEY: secretAccessKey,
  } = process.env;
  if (!account || !bucket || !accessKeyId || !secretAccessKey) fail(503, "STORAGE_UNAVAILABLE");
  const { S3Client, GetObjectCommand } = await import("@aws-sdk/client-s3");
  const { getSignedUrl } = await import("@aws-sdk/s3-request-presigner");
  const client = new S3Client({
    endpoint: "https://" + account + ".r2.cloudflarestorage.com",
    region: "auto",
    credentials: { accessKeyId, secretAccessKey },
  });
  return getSignedUrl(
    client,
    new GetObjectCommand({
      Key: key,
      Bucket: bucket,
      ResponseContentType: mime,
      ResponseContentDisposition: disposition,
      ResponseCacheControl: "private, no-store",
    }),
    { expiresIn: 60 },
  );
}

attachments.get(
  "/attachments/:id/download",
  route(
    async (tx, c, req, res) => {
      const file = await tx.attachment.findFirst({
        where: { companyId: c.companyId, id: id.parse(req.params.id), state: "READY" },
      });
      if (!file?.targetId) fail(404, "NOT_FOUND");
      const { projectId, siteId, targetId } = file;
      await checkProject(tx, c, projectId);
      if (siteId) await checkSite(tx, c, projectId, siteId);
      const kind = kinds.parse(file.kind);
      const verifyReceipt = kind === "MOVEMENT" && c.role === "ACCOUNTANT" && full(c, projectId);
      if (verifyReceipt && c.disabledActions.includes("FINANCE")) fail(403, "FORBIDDEN");
      if (!verifyReceipt) authorizeKind(c, projectId, kind);
      const parent = { companyId: c.companyId, projectId, id: targetId };
      let exists = false;
      if (kind === "TASK") {
        const managing = c.all || (c.role === "PROJECT_MANAGER" && full(c, projectId));
        exists = !!(await tx.task.count({
          where: { ...parent, workPackage: { siteId }, assigneeId: managing ? undefined : c.membershipId },
        }));
      }
      if (kind === "BUDGET")
        exists = !!(await tx.budgetLine.count({ where: { ...parent, siteId, evidenceId: file.id } }));
      if (kind === "FUNDING")
        exists = !!(await tx.funding.count({ where: { ...parent, evidenceId: file.id } }));
      if (siteId) {
        if (verifyReceipt) {
          const receipt = await tx.movement.findFirst({
            where: {
              ...parent,
              siteId,
              evidenceId: file.id,
              kind: "RECEIPT",
              status: "POSTED",
              materialRequestId: { not: null },
            },
            select: { materialRequestId: true },
          });
          exists =
            !!receipt?.materialRequestId &&
            !!(await tx.expense.count({
              where: {
                companyId: c.companyId,
                projectId,
                siteId,
                materialRequestId: receipt.materialRequestId,
              },
            }));
        } else if (kind === "MOVEMENT")
          exists = !!(await tx.movement.count({ where: { ...parent, siteId, evidenceId: file.id } }));
        if (kind === "QUOTE")
          exists = !!(await tx.supplierQuote.count({ where: { ...parent, siteId, evidenceId: file.id } }));
        if (kind === "REPORT") exists = !!(await tx.dailyReport.count({ where: { ...parent, siteId } }));
        if (kind === "EXPENSE") {
          exists = !!(await tx.expense.count({
            where: {
              ...parent,
              siteId,
              ...(c.role === "SITE_ENGINEER" ? { createdBy: c.userId, evidenceId: file.id } : {}),
            },
          }));
        }
      }
      if (!exists || file.objectKey !== objectKey(c.companyId, projectId, file.id)) fail(404, "NOT_FOUND");
      const ext = file.mime === "image/jpeg" ? "jpg" : file.mime === "image/png" ? "png" : "pdf";
      const disposition = 'attachment; filename="evidence-' + file.id + "." + ext + '"';
      res.set({ "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" });
      if (r2) {
        res.redirect(302, await signedDownload(file.objectKey, file.mime, disposition));
        return;
      }
      if (process.env.NODE_ENV === "production") fail(403, "STORAGE_UNAVAILABLE");
      const bytes = await readFile(resolve(localRoot, file.objectKey)).catch(() => null);
      if (!bytes || checksum(bytes) !== file.checksum) fail(404, "NOT_FOUND");
      res.set({ "Content-Type": file.mime, "Content-Disposition": disposition }).send(bytes);
    },
    { raw: true },
  ),
);
