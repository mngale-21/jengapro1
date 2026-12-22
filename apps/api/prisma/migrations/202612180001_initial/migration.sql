-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "Expense" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "siteId" UUID NOT NULL,
    "budgetLineId" UUID NOT NULL,
    "lineCode" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "payee" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'TZS',
    "date" DATE NOT NULL,
    "evidenceId" UUID NOT NULL,
    "createdBy" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "version" INTEGER NOT NULL DEFAULT 1,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "previousId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Expense_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExpenseApproval" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "expenseId" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "actorId" UUID NOT NULL,
    "decision" TEXT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "reason" TEXT NOT NULL,
    "budgetOverride" TEXT,
    "cashOverride" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExpenseApproval_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Funding" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "source" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'TZS',
    "date" DATE NOT NULL,
    "evidenceId" UUID NOT NULL,
    "createdBy" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Funding_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FinanceEvent" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "siteId" UUID,
    "expenseId" UUID,
    "fundingId" UUID,
    "lineCode" TEXT,
    "kind" TEXT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "paymentRef" TEXT,
    "method" TEXT,
    "proofId" UUID,
    "reversalOfId" UUID,
    "reason" TEXT,
    "actorId" UUID NOT NULL,
    "postedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FinanceEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Material" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "sku" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "createdBy" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Material_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Supplier" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "contact" TEXT NOT NULL,
    "createdBy" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Supplier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockBalance" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "siteId" UUID NOT NULL,
    "materialId" UUID NOT NULL,
    "onHand" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "threshold" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StockBalance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Movement" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "siteId" UUID NOT NULL,
    "materialId" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "quantity" DECIMAL(18,3) NOT NULL,
    "date" DATE NOT NULL,
    "supplierId" UUID,
    "unitCost" DECIMAL(18,2),
    "reference" TEXT,
    "evidenceId" UUID,
    "workPackageId" UUID,
    "recipient" TEXT,
    "reason" TEXT,
    "issueId" UUID,
    "transferId" UUID,
    "counted" DECIMAL(18,3),
    "countedVersion" INTEGER,
    "correctionOfId" UUID,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdBy" UUID NOT NULL,
    "decidedBy" UUID,
    "decisionReason" TEXT,
    "decidedAt" TIMESTAMP(3),
    "postedBy" UUID,
    "postedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Movement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Transfer" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "sourceSiteId" UUID NOT NULL,
    "destinationSiteId" UUID NOT NULL,
    "materialId" UUID NOT NULL,
    "quantity" DECIMAL(18,3) NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdBy" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Transfer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Project" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "clientRef" TEXT NOT NULL DEFAULT '',
    "location" TEXT NOT NULL,
    "plannedStart" DATE NOT NULL,
    "plannedEnd" DATE NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'TZS',
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "notes" TEXT NOT NULL DEFAULT '',
    "blockers" TEXT NOT NULL DEFAULT '',
    "cancelReason" TEXT,
    "activatedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Project_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Site" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "location" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Site_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkPackage" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "description" TEXT NOT NULL,
    "ownerId" UUID NOT NULL,
    "unit" TEXT NOT NULL,
    "targetQty" DECIMAL(18,3) NOT NULL,
    "weight" DECIMAL(5,2) NOT NULL,
    "dueDate" DATE NOT NULL,
    "baselineVersion" INTEGER NOT NULL DEFAULT 1,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkPackage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Milestone" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "plannedDate" DATE NOT NULL,
    "startedDate" DATE,
    "actualDate" DATE,
    "notes" TEXT NOT NULL DEFAULT '',
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Milestone_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BudgetRevision" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "previousId" UUID,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "reason" TEXT NOT NULL,
    "requesterId" UUID NOT NULL,
    "decidedBy" UUID,
    "decisionNote" TEXT,
    "decidedAt" TIMESTAMP(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BudgetRevision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BudgetLine" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "siteId" UUID,
    "budgetRevisionId" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BudgetLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DailyReport" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "siteId" UUID NOT NULL,
    "reportDate" DATE NOT NULL,
    "revision" INTEGER NOT NULL,
    "previousId" UUID,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "authorId" UUID NOT NULL,
    "weather" TEXT NOT NULL DEFAULT '',
    "workDone" TEXT NOT NULL,
    "manpower" INTEGER NOT NULL,
    "safetyNotes" TEXT NOT NULL DEFAULT '',
    "blockers" TEXT NOT NULL DEFAULT '',
    "submittedAt" TIMESTAMP(3),
    "decidedAt" TIMESTAMP(3),
    "decidedBy" UUID,
    "decisionNote" TEXT,
    "publishedAt" TIMESTAMP(3),
    "publishedBy" UUID,
    "supersededAt" TIMESTAMP(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DailyReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProgressEntry" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "workPackageId" UUID NOT NULL,
    "dailyReportId" UUID NOT NULL,
    "qtyDelta" DECIMAL(18,3) NOT NULL,

    CONSTRAINT "ProgressEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Attachment" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "siteId" UUID,
    "uploadedBy" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "targetId" UUID,
    "objectKey" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "bytes" INTEGER NOT NULL,
    "checksum" TEXT NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Attachment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Company" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "currency" TEXT NOT NULL DEFAULT 'TZS',
    "timezone" TEXT NOT NULL DEFAULT 'Africa/Dar_es_Salaam',
    "plan" TEXT NOT NULL DEFAULT 'Trial',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Company_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "User" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "platform" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Membership" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "role" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Membership_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Assignment" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "membershipId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "siteId" UUID,

    CONSTRAINT "Assignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Session" (
    "id" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "userId" UUID NOT NULL,
    "companyId" UUID,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "lastSeen" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Invite" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Invite_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Reset" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),

    CONSTRAINT "Reset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" UUID NOT NULL,
    "companyId" UUID,
    "actorId" UUID NOT NULL,
    "action" TEXT NOT NULL,
    "targetType" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "details" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IdempotencyRecord" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "route" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "result" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IdempotencyRecord_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Expense_previousId_key" ON "Expense"("previousId");

-- CreateIndex
CREATE INDEX "Expense_companyId_projectId_status_date_idx" ON "Expense"("companyId", "projectId", "status", "date");

-- CreateIndex
CREATE INDEX "Expense_companyId_siteId_status_idx" ON "Expense"("companyId", "siteId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Expense_companyId_projectId_id_key" ON "Expense"("companyId", "projectId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ExpenseApproval_expenseId_key" ON "ExpenseApproval"("expenseId");

-- CreateIndex
CREATE INDEX "ExpenseApproval_companyId_projectId_createdAt_idx" ON "ExpenseApproval"("companyId", "projectId", "createdAt");

-- CreateIndex
CREATE INDEX "Funding_companyId_projectId_status_date_idx" ON "Funding"("companyId", "projectId", "status", "date");

-- CreateIndex
CREATE UNIQUE INDEX "Funding_companyId_projectId_id_key" ON "Funding"("companyId", "projectId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Funding_companyId_source_reference_key" ON "Funding"("companyId", "source", "reference");

-- CreateIndex
CREATE UNIQUE INDEX "FinanceEvent_reversalOfId_key" ON "FinanceEvent"("reversalOfId");

-- CreateIndex
CREATE INDEX "FinanceEvent_companyId_projectId_postedAt_idx" ON "FinanceEvent"("companyId", "projectId", "postedAt");

-- CreateIndex
CREATE UNIQUE INDEX "FinanceEvent_companyId_projectId_id_key" ON "FinanceEvent"("companyId", "projectId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "FinanceEvent_companyId_expenseId_kind_key" ON "FinanceEvent"("companyId", "expenseId", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "FinanceEvent_companyId_fundingId_kind_key" ON "FinanceEvent"("companyId", "fundingId", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "FinanceEvent_companyId_paymentRef_key" ON "FinanceEvent"("companyId", "paymentRef");

-- CreateIndex
CREATE UNIQUE INDEX "Material_companyId_id_key" ON "Material"("companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Material_companyId_sku_key" ON "Material"("companyId", "sku");

-- CreateIndex
CREATE UNIQUE INDEX "Supplier_companyId_id_key" ON "Supplier"("companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Supplier_companyId_name_key" ON "Supplier"("companyId", "name");

-- CreateIndex
CREATE INDEX "StockBalance_companyId_projectId_materialId_idx" ON "StockBalance"("companyId", "projectId", "materialId");

-- CreateIndex
CREATE UNIQUE INDEX "StockBalance_companyId_siteId_materialId_key" ON "StockBalance"("companyId", "siteId", "materialId");

-- CreateIndex
CREATE INDEX "Movement_companyId_projectId_status_date_idx" ON "Movement"("companyId", "projectId", "status", "date");

-- CreateIndex
CREATE INDEX "Movement_companyId_siteId_materialId_date_idx" ON "Movement"("companyId", "siteId", "materialId", "date");

-- CreateIndex
CREATE INDEX "Movement_companyId_issueId_idx" ON "Movement"("companyId", "issueId");

-- CreateIndex
CREATE UNIQUE INDEX "Movement_companyId_projectId_id_key" ON "Movement"("companyId", "projectId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Movement_companyId_transferId_kind_key" ON "Movement"("companyId", "transferId", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "Movement_companyId_supplierId_reference_key" ON "Movement"("companyId", "supplierId", "reference");

-- CreateIndex
CREATE INDEX "Transfer_companyId_projectId_status_createdAt_idx" ON "Transfer"("companyId", "projectId", "status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Transfer_companyId_projectId_id_key" ON "Transfer"("companyId", "projectId", "id");

-- CreateIndex
CREATE INDEX "Project_companyId_status_createdAt_idx" ON "Project"("companyId", "status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Project_companyId_id_key" ON "Project"("companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Project_companyId_code_key" ON "Project"("companyId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "Site_companyId_projectId_id_key" ON "Site"("companyId", "projectId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Site_companyId_id_key" ON "Site"("companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Site_companyId_projectId_name_key" ON "Site"("companyId", "projectId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "WorkPackage_companyId_projectId_id_key" ON "WorkPackage"("companyId", "projectId", "id");

-- CreateIndex
CREATE INDEX "Milestone_companyId_projectId_plannedDate_idx" ON "Milestone"("companyId", "projectId", "plannedDate");

-- CreateIndex
CREATE INDEX "BudgetRevision_companyId_projectId_status_idx" ON "BudgetRevision"("companyId", "projectId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "BudgetRevision_companyId_projectId_revision_key" ON "BudgetRevision"("companyId", "projectId", "revision");

-- CreateIndex
CREATE UNIQUE INDEX "BudgetRevision_companyId_projectId_id_key" ON "BudgetRevision"("companyId", "projectId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "BudgetLine_companyId_projectId_id_key" ON "BudgetLine"("companyId", "projectId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "BudgetLine_companyId_projectId_budgetRevisionId_code_key" ON "BudgetLine"("companyId", "projectId", "budgetRevisionId", "code");

-- CreateIndex
CREATE INDEX "DailyReport_companyId_projectId_status_reportDate_idx" ON "DailyReport"("companyId", "projectId", "status", "reportDate");

-- CreateIndex
CREATE UNIQUE INDEX "DailyReport_companyId_projectId_id_key" ON "DailyReport"("companyId", "projectId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "DailyReport_companyId_siteId_reportDate_revision_key" ON "DailyReport"("companyId", "siteId", "reportDate", "revision");

-- CreateIndex
CREATE UNIQUE INDEX "ProgressEntry_companyId_projectId_dailyReportId_workPackage_key" ON "ProgressEntry"("companyId", "projectId", "dailyReportId", "workPackageId");

-- CreateIndex
CREATE UNIQUE INDEX "Attachment_objectKey_key" ON "Attachment"("objectKey");

-- CreateIndex
CREATE INDEX "Attachment_companyId_projectId_kind_targetId_idx" ON "Attachment"("companyId", "projectId", "kind", "targetId");

-- CreateIndex
CREATE UNIQUE INDEX "Attachment_companyId_projectId_id_key" ON "Attachment"("companyId", "projectId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Company_slug_key" ON "Company"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "Membership_companyId_userId_key" ON "Membership"("companyId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "Membership_companyId_id_key" ON "Membership"("companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Assignment_companyId_membershipId_projectId_siteId_key" ON "Assignment"("companyId", "membershipId", "projectId", "siteId");

-- CreateIndex
CREATE UNIQUE INDEX "Session_tokenHash_key" ON "Session"("tokenHash");

-- CreateIndex
CREATE INDEX "Session_userId_idx" ON "Session"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "Invite_tokenHash_key" ON "Invite"("tokenHash");

-- CreateIndex
CREATE INDEX "Invite_companyId_email_idx" ON "Invite"("companyId", "email");

-- CreateIndex
CREATE UNIQUE INDEX "Reset_tokenHash_key" ON "Reset"("tokenHash");

-- CreateIndex
CREATE INDEX "AuditLog_companyId_createdAt_idx" ON "AuditLog"("companyId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "IdempotencyRecord_companyId_actorId_route_key_key" ON "IdempotencyRecord"("companyId", "actorId", "route", "key");

-- AddForeignKey
ALTER TABLE "Site" ADD CONSTRAINT "Site_companyId_projectId_fkey" FOREIGN KEY ("companyId", "projectId") REFERENCES "Project"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkPackage" ADD CONSTRAINT "WorkPackage_companyId_projectId_fkey" FOREIGN KEY ("companyId", "projectId") REFERENCES "Project"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Milestone" ADD CONSTRAINT "Milestone_companyId_projectId_fkey" FOREIGN KEY ("companyId", "projectId") REFERENCES "Project"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BudgetRevision" ADD CONSTRAINT "BudgetRevision_companyId_projectId_fkey" FOREIGN KEY ("companyId", "projectId") REFERENCES "Project"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BudgetLine" ADD CONSTRAINT "BudgetLine_companyId_projectId_budgetRevisionId_fkey" FOREIGN KEY ("companyId", "projectId", "budgetRevisionId") REFERENCES "BudgetRevision"("companyId", "projectId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BudgetLine" ADD CONSTRAINT "BudgetLine_companyId_projectId_siteId_fkey" FOREIGN KEY ("companyId", "projectId", "siteId") REFERENCES "Site"("companyId", "projectId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DailyReport" ADD CONSTRAINT "DailyReport_companyId_projectId_siteId_fkey" FOREIGN KEY ("companyId", "projectId", "siteId") REFERENCES "Site"("companyId", "projectId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProgressEntry" ADD CONSTRAINT "ProgressEntry_companyId_projectId_dailyReportId_fkey" FOREIGN KEY ("companyId", "projectId", "dailyReportId") REFERENCES "DailyReport"("companyId", "projectId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProgressEntry" ADD CONSTRAINT "ProgressEntry_companyId_projectId_workPackageId_fkey" FOREIGN KEY ("companyId", "projectId", "workPackageId") REFERENCES "WorkPackage"("companyId", "projectId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Attachment" ADD CONSTRAINT "Attachment_companyId_projectId_fkey" FOREIGN KEY ("companyId", "projectId") REFERENCES "Project"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Attachment" ADD CONSTRAINT "Attachment_companyId_projectId_siteId_fkey" FOREIGN KEY ("companyId", "projectId", "siteId") REFERENCES "Site"("companyId", "projectId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Membership" ADD CONSTRAINT "Membership_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Membership" ADD CONSTRAINT "Membership_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Assignment" ADD CONSTRAINT "Assignment_companyId_membershipId_fkey" FOREIGN KEY ("companyId", "membershipId") REFERENCES "Membership"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invite" ADD CONSTRAINT "Invite_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Reset" ADD CONSTRAINT "Reset_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

