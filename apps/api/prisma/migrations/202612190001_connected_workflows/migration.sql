BEGIN;
ALTER TABLE "Company" ADD COLUMN "subscriptionStatus" TEXT NOT NULL DEFAULT 'TRIAL'
  CHECK ("subscriptionStatus" IN ('TRIAL','ACTIVE','PAST_DUE','EXPIRED')),
  ADD COLUMN "memberLimit" INTEGER CHECK ("memberLimit" > 0),
  ADD COLUMN "projectLimit" INTEGER CHECK ("projectLimit" > 0);

ALTER TABLE "Project"
  ADD COLUMN "baselineStatus" TEXT NOT NULL DEFAULT 'DRAFT',
  ADD COLUMN "baselineSubmittedBy" UUID, ADD COLUMN "baselineSubmittedAt" TIMESTAMP(3),
  ADD COLUMN "baselineDecidedBy" UUID, ADD COLUMN "baselineDecidedAt" TIMESTAMP(3),
  ADD COLUMN "baselineNote" TEXT;
-- Preserve projects which passed the earlier activation gate.
UPDATE "Project" SET "baselineStatus"='APPROVED' WHERE "activatedAt" IS NOT NULL;

CREATE TABLE "PlanProposal" (
  "id" UUID PRIMARY KEY, "companyId" UUID NOT NULL, "projectId" UUID NOT NULL,
  "siteId" UUID NOT NULL, "authorId" UUID NOT NULL, "name" TEXT NOT NULL,
  "description" TEXT NOT NULL, "unit" TEXT NOT NULL,
  "targetQty" DECIMAL(18,3) NOT NULL CHECK ("targetQty" > 0),
  "requirements" TEXT NOT NULL, "estimatedCost" DECIMAL(18,2) NOT NULL CHECK ("estimatedCost" >= 0),
  "status" TEXT NOT NULL DEFAULT 'SUBMITTED', "version" INTEGER NOT NULL DEFAULT 1,
  "reviewedBy" UUID, "reviewedAt" TIMESTAMP(3), "decisionNote" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE ("companyId","projectId","id"),
  FOREIGN KEY ("companyId","projectId","siteId") REFERENCES "Site" ("companyId","projectId","id"),
  CHECK ("authorId" <> "reviewedBy")
);
CREATE INDEX "PlanProposal_companyId_projectId_status_idx" ON "PlanProposal" ("companyId","projectId","status");

ALTER TABLE "WorkPackage" ADD COLUMN "siteId" UUID, ADD COLUMN "proposalId" UUID,
  ADD COLUMN "name" TEXT NOT NULL DEFAULT '', ADD COLUMN "plannedStart" DATE,
  ADD UNIQUE ("companyId","projectId","proposalId"),
  ADD FOREIGN KEY ("companyId","projectId","siteId") REFERENCES "Site" ("companyId","projectId","id"),
  ADD FOREIGN KEY ("companyId","projectId","proposalId") REFERENCES "PlanProposal" ("companyId","projectId","id"),
  ADD CHECK ("plannedStart" <= "dueDate");
ALTER TABLE "BudgetRevision" ADD COLUMN "submittedAt" TIMESTAMP(3), ADD COLUMN "reviewedBy" UUID,
  ADD COLUMN "reviewedAt" TIMESTAMP(3), ADD COLUMN "reviewNote" TEXT;
CREATE UNIQUE INDEX one_budget_proposal ON "BudgetRevision" ("companyId","projectId")
  WHERE status IN ('DRAFT','SUBMITTED');
ALTER TABLE "BudgetLine" ADD COLUMN "description" TEXT NOT NULL DEFAULT '', ADD COLUMN "quantity" DECIMAL(18,3),
  ADD COLUMN "unit" TEXT, ADD COLUMN "unitCost" DECIMAL(18,2), ADD COLUMN "evidenceId" UUID,
  ADD FOREIGN KEY ("companyId","projectId","evidenceId") REFERENCES "Attachment" ("companyId","projectId","id");
ALTER TABLE "DailyReport" ADD COLUMN "materialsUsed" TEXT NOT NULL DEFAULT '';

CREATE TABLE "MaterialRequest" (
  "id" UUID PRIMARY KEY, "companyId" UUID NOT NULL, "projectId" UUID NOT NULL, "siteId" UUID NOT NULL,
  "materialId" UUID NOT NULL, "workPackageId" UUID NOT NULL, "createdBy" UUID NOT NULL,
  "quantity" DECIMAL(18,3) NOT NULL CHECK ("quantity" > 0), "reason" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'SUBMITTED', "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
  "decidedAt" TIMESTAMP(3), "decidedBy" UUID, "decisionReason" TEXT,
  UNIQUE ("companyId","projectId","id"),
  UNIQUE ("companyId","projectId","siteId","id"),
  FOREIGN KEY ("companyId","projectId","siteId") REFERENCES "Site" ("companyId","projectId","id"),
  FOREIGN KEY ("companyId","materialId") REFERENCES "Material" ("companyId","id"),
  FOREIGN KEY ("companyId","projectId","workPackageId") REFERENCES "WorkPackage" ("companyId","projectId","id"),
  CHECK ("createdBy" <> "decidedBy")
);
CREATE INDEX "MaterialRequest_companyId_projectId_status_createdAt_idx" ON "MaterialRequest" ("companyId","projectId","status","createdAt");
CREATE INDEX "MaterialRequest_companyId_siteId_status_idx" ON "MaterialRequest" ("companyId","siteId","status");

ALTER TABLE "Expense" ADD COLUMN "materialRequestId" UUID,
  ADD FOREIGN KEY ("companyId","projectId","siteId","materialRequestId") REFERENCES "MaterialRequest" ("companyId","projectId","siteId","id");
ALTER TABLE "Movement" ADD COLUMN "materialRequestId" UUID,
  ADD FOREIGN KEY ("companyId","projectId","siteId","materialRequestId") REFERENCES "MaterialRequest" ("companyId","projectId","siteId","id");
CREATE INDEX "Expense_companyId_projectId_materialRequestId_idx" ON "Expense" ("companyId","projectId","materialRequestId");
CREATE INDEX "Movement_companyId_projectId_materialRequestId_idx" ON "Movement" ("companyId","projectId","materialRequestId");
CREATE UNIQUE INDEX one_material_post ON "Movement" ("materialRequestId",kind)
  WHERE status='POSTED' AND "materialRequestId" IS NOT NULL;
CREATE UNIQUE INDEX one_material_expense ON "Expense" ("materialRequestId")
  WHERE status IN ('DRAFT','SUBMITTED','APPROVED','POSTED') AND "materialRequestId" IS NOT NULL;
COMMIT;
