BEGIN;
ALTER TABLE "Company" DROP CONSTRAINT "Company_subscriptionStatus_check",
  ADD CONSTRAINT "Company_subscriptionStatus_check" CHECK ("subscriptionStatus" IN ('PENDING','TRIAL','ACTIVE','PAST_DUE','EXPIRED'));
COMMIT;
