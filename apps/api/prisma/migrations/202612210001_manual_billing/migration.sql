BEGIN;
ALTER TABLE "User" ADD COLUMN "emailVerifiedAt" TIMESTAMP(3);
-- Legacy subscriptions retain their status and have no automatic expiry.
ALTER TABLE "Company" ADD COLUMN "ownerEmail" TEXT,
    ADD COLUMN "subscriptionExpiresAt" TIMESTAMP(3);

CREATE TABLE "SubscriptionPayment" (
    "id" UUID PRIMARY KEY,
    "companyId" UUID NOT NULL REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    "companyName" TEXT NOT NULL,
    "plan" TEXT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL CHECK ("amount" > 0),
    "method" TEXT NOT NULL CHECK ("method" IN ('MPESA','AIRTEL_MONEY','MIXX_BY_YAS','BANK_TRANSFER','CASH','OTHER')),
    "reference" TEXT NOT NULL UNIQUE CHECK ("reference" = upper(trim("reference")) AND length("reference") BETWEEN 1 AND 100),
    "paymentDate" DATE NOT NULL,
    "durationMonths" INTEGER NOT NULL CHECK ("durationMonths" BETWEEN 1 AND 120),
    "notes" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'PENDING' CHECK ("status" IN ('PENDING','VERIFIED','REJECTED','REVERSED')),
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" UUID NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    "verifiedAt" TIMESTAMP(3),
    "verifiedBy" UUID REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    "receiptNumber" TEXT UNIQUE,
    "subscriptionStartsAt" TIMESTAMP(3),
    "subscriptionExpiresAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "cancelledBy" UUID REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    "reason" TEXT,
    CHECK (CASE WHEN "status" IN ('VERIFIED','REVERSED')
        THEN "verifiedAt" IS NOT NULL AND "verifiedBy" IS NOT NULL AND "receiptNumber" IS NOT NULL
             AND "subscriptionStartsAt" IS NOT NULL AND "subscriptionExpiresAt" IS NOT NULL
             AND "subscriptionExpiresAt" > "subscriptionStartsAt"
        ELSE "verifiedAt" IS NULL AND "verifiedBy" IS NULL AND "receiptNumber" IS NULL
             AND "subscriptionStartsAt" IS NULL AND "subscriptionExpiresAt" IS NULL END),
    CHECK (CASE WHEN "status" IN ('REJECTED','REVERSED')
        THEN "cancelledAt" IS NOT NULL AND "cancelledBy" IS NOT NULL AND "reason" IS NOT NULL AND length(trim("reason")) > 0
        ELSE "cancelledAt" IS NULL AND "cancelledBy" IS NULL AND "reason" IS NULL END)
);

CREATE INDEX "SubscriptionPayment_companyId_createdAt_idx" ON "SubscriptionPayment"("companyId","createdAt");
CREATE INDEX "SubscriptionPayment_status_createdAt_idx" ON "SubscriptionPayment"("status","createdAt");

-- Only transition metadata changes. A reversal preserves the entire original receipt.
CREATE FUNCTION preserve_subscription_payment() RETURNS trigger AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'Subscription payments cannot be deleted';
    END IF;
    IF TG_OP = 'INSERT' THEN
        IF NEW.status <> 'PENDING' OR NEW.version <> 1 THEN
            RAISE EXCEPTION 'New payments must start pending';
        END IF;
        RETURN NEW;
    END IF;
    IF NEW.version <> OLD.version + 1 OR
       NOT ((OLD.status = 'PENDING' AND NEW.status IN ('VERIFIED','REJECTED')) OR
            (OLD.status = 'VERIFIED' AND NEW.status = 'REVERSED')) THEN
        RAISE EXCEPTION 'Invalid payment transition';
    END IF;
    IF (NEW.id, NEW."companyId", NEW."companyName", NEW.plan, NEW.amount, NEW.method, NEW.reference,
        NEW."paymentDate", NEW."durationMonths", NEW.notes, NEW."createdBy", NEW."createdAt")
       IS DISTINCT FROM
       (OLD.id, OLD."companyId", OLD."companyName", OLD.plan, OLD.amount, OLD.method, OLD.reference,
        OLD."paymentDate", OLD."durationMonths", OLD.notes, OLD."createdBy", OLD."createdAt") THEN
        RAISE EXCEPTION 'Payment details are immutable';
    END IF;
    IF OLD.status = 'VERIFIED' AND
       (NEW."verifiedBy", NEW."verifiedAt", NEW."receiptNumber", NEW."subscriptionStartsAt", NEW."subscriptionExpiresAt")
       IS DISTINCT FROM
       (OLD."verifiedBy", OLD."verifiedAt", OLD."receiptNumber", OLD."subscriptionStartsAt", OLD."subscriptionExpiresAt") THEN
        RAISE EXCEPTION 'Verified receipts are immutable';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER immutable_subscription_payment
    BEFORE INSERT OR UPDATE OR DELETE ON "SubscriptionPayment"
    FOR EACH ROW EXECUTE FUNCTION preserve_subscription_payment();

COMMIT;
