BEGIN;

ALTER TABLE "BudgetRevision" ADD COLUMN     "reviewDecision" TEXT;

ALTER TABLE "Invite" ADD COLUMN     "name" TEXT,
ADD COLUMN     "phone" TEXT,
ADD COLUMN     "revokedAt" TIMESTAMP(3);

ALTER TABLE "Membership" ADD COLUMN     "disabledActions" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "displayName" TEXT,
ADD COLUMN     "lastLoginAt" TIMESTAMP(3),
ADD COLUMN     "phone" TEXT;

ALTER TABLE "Project" ADD COLUMN     "completionNote" TEXT,
ADD COLUMN     "completionRequestedAt" TIMESTAMP(3),
ADD COLUMN     "completionRequestedBy" UUID,
ADD COLUMN     "completionReviewedAt" TIMESTAMP(3),
ADD COLUMN     "completionReviewedBy" UUID,
ADD COLUMN     "completionStatus" TEXT NOT NULL DEFAULT 'OPEN';

ALTER TABLE "User" ADD COLUMN     "lastLoginAt" TIMESTAMP(3),
ADD COLUMN     "status" TEXT NOT NULL DEFAULT 'ACTIVE';

CREATE TABLE "EmailDelivery" (
    "id" UUID NOT NULL,
    "companyId" UUID,
    "userId" UUID NOT NULL,
    "recipient" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "failureReason" TEXT,
    "referenceId" UUID,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "acceptedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmailDelivery_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Notification" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "membershipId" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "projectId" UUID,
    "siteId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "readAt" TIMESTAMP(3),

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ProcurementRequest" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "siteId" UUID NOT NULL,
    "createdBy" UUID NOT NULL,
    "materialRequestId" UUID NOT NULL,
    "selectedQuoteId" UUID,
    "budgetLineId" UUID,
    "expenseId" UUID,
    "checkedBy" UUID,
    "decidedBy" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "shortage" DECIMAL(18,3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'REQUESTED',
    "version" INTEGER NOT NULL DEFAULT 1,
    "checkedAt" TIMESTAMP(3),
    "checkNote" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProcurementRequest_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SupplierQuote" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "siteId" UUID NOT NULL,
    "createdBy" UUID NOT NULL,
    "requestId" UUID NOT NULL,
    "supplierId" UUID NOT NULL,
    "evidenceId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reference" TEXT NOT NULL,
    "quantity" DECIMAL(18,3) NOT NULL,
    "unitCost" DECIMAL(18,2) NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,

    CONSTRAINT "SupplierQuote_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PurchaseOrder" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "siteId" UUID NOT NULL,
    "createdBy" UUID NOT NULL,
    "requestId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reference" TEXT NOT NULL,
    "deliveryDate" DATE NOT NULL,

    CONSTRAINT "PurchaseOrder_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Task" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "workPackageId" UUID NOT NULL,
    "assigneeId" UUID NOT NULL,
    "createdBy" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "priority" TEXT NOT NULL,
    "plannedStart" DATE NOT NULL,
    "dueDate" DATE NOT NULL,
    "progress" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'TODO',
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Task_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "TaskDependency" (
    "companyId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "taskId" UUID NOT NULL,
    "predecessorId" UUID NOT NULL,

    CONSTRAINT "TaskDependency_pkey" PRIMARY KEY ("companyId","projectId","taskId","predecessorId")
);

CREATE TABLE "TaskComment" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "taskId" UUID NOT NULL,
    "authorId" UUID NOT NULL,
    "body" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TaskComment_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "EmailDelivery_companyId_createdAt_idx" ON "EmailDelivery"("companyId", "createdAt");

CREATE INDEX "EmailDelivery_status_updatedAt_idx" ON "EmailDelivery"("status", "updatedAt");

CREATE INDEX "Notification_companyId_membershipId_createdAt_idx" ON "Notification"("companyId", "membershipId", "createdAt");

CREATE INDEX "ProcurementRequest_companyId_projectId_status_createdAt_idx" ON "ProcurementRequest"("companyId", "projectId", "status", "createdAt");

CREATE UNIQUE INDEX "ProcurementRequest_companyId_projectId_siteId_id_key" ON "ProcurementRequest"("companyId", "projectId", "siteId", "id");

CREATE UNIQUE INDEX "ProcurementRequest_companyId_projectId_siteId_materialReque_key" ON "ProcurementRequest"("companyId", "projectId", "siteId", "materialRequestId");

CREATE UNIQUE INDEX "ProcurementRequest_companyId_projectId_expenseId_key" ON "ProcurementRequest"("companyId", "projectId", "expenseId");

CREATE INDEX "SupplierQuote_companyId_projectId_siteId_requestId_idx" ON "SupplierQuote"("companyId", "projectId", "siteId", "requestId");

CREATE UNIQUE INDEX "SupplierQuote_companyId_projectId_requestId_id_key" ON "SupplierQuote"("companyId", "projectId", "requestId", "id");

CREATE UNIQUE INDEX "SupplierQuote_companyId_supplierId_reference_key" ON "SupplierQuote"("companyId", "supplierId", "reference");

CREATE UNIQUE INDEX "PurchaseOrder_companyId_projectId_siteId_requestId_key" ON "PurchaseOrder"("companyId", "projectId", "siteId", "requestId");

CREATE UNIQUE INDEX "PurchaseOrder_companyId_reference_key" ON "PurchaseOrder"("companyId", "reference");

CREATE INDEX "Task_companyId_projectId_status_dueDate_idx" ON "Task"("companyId", "projectId", "status", "dueDate");

CREATE INDEX "Task_companyId_assigneeId_status_idx" ON "Task"("companyId", "assigneeId", "status");

CREATE UNIQUE INDEX "Task_companyId_projectId_id_key" ON "Task"("companyId", "projectId", "id");

CREATE INDEX "TaskDependency_companyId_projectId_predecessorId_idx" ON "TaskDependency"("companyId", "projectId", "predecessorId");

CREATE INDEX "TaskComment_companyId_projectId_taskId_createdAt_idx" ON "TaskComment"("companyId", "projectId", "taskId", "createdAt");

ALTER TABLE "EmailDelivery" ADD CONSTRAINT "EmailDelivery_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "EmailDelivery" ADD CONSTRAINT "EmailDelivery_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Notification" ADD CONSTRAINT "Notification_companyId_membershipId_fkey" FOREIGN KEY ("companyId", "membershipId") REFERENCES "Membership"("companyId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ProcurementRequest" ADD CONSTRAINT "ProcurementRequest_companyId_projectId_siteId_materialRequ_fkey" FOREIGN KEY ("companyId", "projectId", "siteId", "materialRequestId") REFERENCES "MaterialRequest"("companyId", "projectId", "siteId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "ProcurementRequest" ADD CONSTRAINT "ProcurementRequest_companyId_projectId_budgetLineId_fkey" FOREIGN KEY ("companyId", "projectId", "budgetLineId") REFERENCES "BudgetLine"("companyId", "projectId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "ProcurementRequest" ADD CONSTRAINT "ProcurementRequest_companyId_projectId_expenseId_fkey" FOREIGN KEY ("companyId", "projectId", "expenseId") REFERENCES "Expense"("companyId", "projectId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "ProcurementRequest" ADD CONSTRAINT "ProcurementRequest_companyId_projectId_id_selectedQuoteId_fkey" FOREIGN KEY ("companyId", "projectId", "id", "selectedQuoteId") REFERENCES "SupplierQuote"("companyId", "projectId", "requestId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "SupplierQuote" ADD CONSTRAINT "SupplierQuote_companyId_supplierId_fkey" FOREIGN KEY ("companyId", "supplierId") REFERENCES "Supplier"("companyId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "SupplierQuote" ADD CONSTRAINT "SupplierQuote_companyId_projectId_siteId_requestId_fkey" FOREIGN KEY ("companyId", "projectId", "siteId", "requestId") REFERENCES "ProcurementRequest"("companyId", "projectId", "siteId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "SupplierQuote" ADD CONSTRAINT "SupplierQuote_companyId_projectId_evidenceId_fkey" FOREIGN KEY ("companyId", "projectId", "evidenceId") REFERENCES "Attachment"("companyId", "projectId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "PurchaseOrder" ADD CONSTRAINT "PurchaseOrder_companyId_projectId_siteId_requestId_fkey" FOREIGN KEY ("companyId", "projectId", "siteId", "requestId") REFERENCES "ProcurementRequest"("companyId", "projectId", "siteId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "Task" ADD CONSTRAINT "Task_companyId_projectId_workPackageId_fkey" FOREIGN KEY ("companyId", "projectId", "workPackageId") REFERENCES "WorkPackage"("companyId", "projectId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "Task" ADD CONSTRAINT "Task_companyId_assigneeId_fkey" FOREIGN KEY ("companyId", "assigneeId") REFERENCES "Membership"("companyId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "TaskDependency" ADD CONSTRAINT "TaskDependency_companyId_projectId_taskId_fkey" FOREIGN KEY ("companyId", "projectId", "taskId") REFERENCES "Task"("companyId", "projectId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "TaskDependency" ADD CONSTRAINT "TaskDependency_companyId_projectId_predecessorId_fkey" FOREIGN KEY ("companyId", "projectId", "predecessorId") REFERENCES "Task"("companyId", "projectId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "TaskComment" ADD CONSTRAINT "TaskComment_companyId_projectId_taskId_fkey" FOREIGN KEY ("companyId", "projectId", "taskId") REFERENCES "Task"("companyId", "projectId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "Membership" ADD CONSTRAINT "Membership_role_allowed" CHECK (role IN ('OWNER','COMPANY_ADMIN','PROJECT_MANAGER','SITE_ENGINEER','STOREKEEPER','ACCOUNTANT','SUPERVISOR','PROCUREMENT_OFFICER'));
ALTER TABLE "Membership" DROP CONSTRAINT "Membership_role_check";
ALTER TABLE "Task" ADD CHECK (progress BETWEEN 0 AND 100 AND "dueDate" >= "plannedStart");
ALTER TABLE "ProcurementRequest" ADD CHECK (shortage > 0);
ALTER TABLE "SupplierQuote" ADD CHECK (quantity > 0 AND "unitCost" > 0 AND amount > 0);
ALTER TABLE "Notification" ADD FOREIGN KEY ("companyId","projectId") REFERENCES "Project"("companyId",id);
ALTER TABLE "Notification" ADD FOREIGN KEY ("companyId","projectId","siteId") REFERENCES "Site"("companyId","projectId",id);
COMMIT;
