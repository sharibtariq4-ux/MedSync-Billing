-- AlterTable
ALTER TABLE "AiConversation" ADD COLUMN     "state" JSONB NOT NULL DEFAULT '{}';

-- AlterTable
ALTER TABLE "AiMessage" ADD COLUMN     "extras" JSONB NOT NULL DEFAULT '{}';

-- AlterTable
ALTER TABLE "OnlinePayment" ADD COLUMN     "currency" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "Organization" ADD COLUMN     "pkrPerUsd" DECIMAL(12,4),
ADD COLUMN     "pkrRateAt" TIMESTAMP(3),
ADD COLUMN     "pkrRateSource" TEXT;

-- AlterTable
ALTER TABLE "PatientStatement" ADD COLUMN     "currency" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "pkrPerUsd" DECIMAL(12,4),
ADD COLUMN     "pkrRateAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "KnowledgeArticle" (
    "id" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "aliases" TEXT[],
    "body" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "importedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KnowledgeArticle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiAction" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "input" JSONB NOT NULL,
    "summary" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "result" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "AiAction_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "KnowledgeArticle_source_kind_idx" ON "KnowledgeArticle"("source", "kind");

-- CreateIndex
CREATE INDEX "AiAction_organizationId_userId_status_idx" ON "AiAction"("organizationId", "userId", "status");

-- CreateIndex
CREATE INDEX "AiAction_conversationId_idx" ON "AiAction"("conversationId");

-- AddForeignKey
ALTER TABLE "AiAction" ADD CONSTRAINT "AiAction_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------
-- Currency rules, whichever screen or script adds the record.
-- ---------------------------------------------------------------------------
UPDATE "PatientStatement" s SET "currency" = o."currency" FROM "Organization" o WHERE o."id" = s."organizationId";
UPDATE "OnlinePayment" p SET "currency" = o."currency" FROM "Organization" o WHERE o."id" = p."organizationId";

ALTER TABLE "Organization" ADD CONSTRAINT "Organization_currency_known" CHECK ("currency" IN ('USD', 'PKR'));
ALTER TABLE "Organization" ADD CONSTRAINT "Organization_rate_valid" CHECK ("pkrPerUsd" IS NULL OR ("pkrPerUsd" >= 10 AND "pkrPerUsd" <= 10000));

-- A statement keeps the currency and rate from the day it was issued.
CREATE FUNCTION medsync_statement_currency() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  SELECT "currency", "pkrPerUsd", "pkrRateAt" INTO NEW."currency", NEW."pkrPerUsd", NEW."pkrRateAt"
    FROM "Organization" WHERE "id" = NEW."organizationId";
  RETURN NEW;
END $$;
CREATE TRIGGER medsync_statement_currency BEFORE INSERT ON "PatientStatement"
  FOR EACH ROW EXECUTE FUNCTION medsync_statement_currency();

-- A card payment keeps the currency it was started in.
CREATE FUNCTION medsync_online_payment_currency() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  SELECT "currency" INTO NEW."currency" FROM "Organization" WHERE "id" = NEW."organizationId";
  RETURN NEW;
END $$;
CREATE TRIGGER medsync_online_payment_currency BEFORE INSERT ON "OnlinePayment"
  FOR EACH ROW EXECUTE FUNCTION medsync_online_payment_currency();

-- Amounts are saved as plain numbers, so a new currency would turn $100 into PKR 100.
CREATE FUNCTION medsync_lock_currency() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."currency" IS DISTINCT FROM OLD."currency" AND (
    coalesce(OLD."noShowFee", 0) > 0 OR coalesce(OLD."lateCancelFee", 0) > 0
    OR EXISTS (SELECT 1 FROM "Claim" WHERE "organizationId" = OLD."id")
    OR EXISTS (SELECT 1 FROM "Payment" WHERE "organizationId" = OLD."id")
    OR EXISTS (SELECT 1 FROM "Sale" WHERE "organizationId" = OLD."id")
    OR EXISTS (SELECT 1 FROM "PatientStatement" WHERE "organizationId" = OLD."id")
    OR EXISTS (SELECT 1 FROM "OnlinePayment" WHERE "organizationId" = OLD."id")
    OR EXISTS (SELECT 1 FROM "PaymentPlan" WHERE "organizationId" = OLD."id")
    OR EXISTS (SELECT 1 FROM "FeeScheduleItem" WHERE "organizationId" = OLD."id")
    OR EXISTS (SELECT 1 FROM "PayerContractRate" WHERE "organizationId" = OLD."id")
    OR EXISTS (SELECT 1 FROM "Product" WHERE "organizationId" = OLD."id")
    OR EXISTS (SELECT 1 FROM "PackageOffer" WHERE "organizationId" = OLD."id")
    OR EXISTS (SELECT 1 FROM "GiftCard" WHERE "organizationId" = OLD."id")
    OR EXISTS (SELECT 1 FROM "CreditMemo" WHERE "organizationId" = OLD."id")
    OR EXISTS (SELECT 1 FROM "Provider" WHERE "organizationId" = OLD."id" AND "consultationFee" > 0)
  ) THEN
    RAISE EXCEPTION 'MEDSYNC_LIMIT:CURRENCY';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER medsync_lock_currency BEFORE UPDATE OF "currency" ON "Organization"
  FOR EACH ROW EXECUTE FUNCTION medsync_lock_currency();
