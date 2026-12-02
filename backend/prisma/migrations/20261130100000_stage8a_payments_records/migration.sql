-- AlterTable
ALTER TABLE "IntegrationConnection" ADD COLUMN     "encryptedConfig" TEXT;

-- AlterTable
ALTER TABLE "Patient" ADD COLUMN     "mergedIntoId" TEXT;

-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "refundedUnapplied" DECIMAL(12,2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Refund" ADD COLUMN     "paymentId" TEXT,
ALTER COLUMN "createdById" DROP NOT NULL;

-- AlterTable
ALTER TABLE "Review" ADD COLUMN     "handledAt" TIMESTAMP(3),
ADD COLUMN     "repliedAt" TIMESTAMP(3),
ADD COLUMN     "repliedById" TEXT,
ADD COLUMN     "staffReply" TEXT;

-- CreateTable
CREATE TABLE "OnlinePayment" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "saleId" TEXT,
    "amount" DECIMAL(12,2) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "account" TEXT NOT NULL,
    "sessionId" TEXT,
    "checkoutUrl" TEXT,
    "paymentIntentId" TEXT,
    "paymentId" TEXT,
    "saleAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "returnedAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "disputeStatus" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "paidAt" TIMESTAMP(3),

    CONSTRAINT "OnlinePayment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OnlineReturn" (
    "id" TEXT NOT NULL,
    "account" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "paymentIntentId" TEXT,
    "onlinePaymentId" TEXT,
    "amount" DECIMAL(12,2) NOT NULL,
    "status" TEXT NOT NULL,
    "unappliedAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "saleAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OnlineReturn_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClinicalItem" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "code" TEXT,
    "severity" TEXT,
    "reaction" TEXT,
    "dose" TEXT,
    "route" TEXT,
    "frequency" TEXT,
    "prescriber" TEXT,
    "lotNumber" TEXT,
    "manufacturer" TEXT,
    "site" TEXT,
    "startDate" DATE,
    "endDate" DATE,
    "notes" TEXT,
    "recordedById" TEXT NOT NULL,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ClinicalItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LabOrder" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "orderedById" TEXT NOT NULL,
    "labName" TEXT,
    "tests" TEXT[],
    "diagnosisCodes" TEXT[],
    "instructions" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ORDERED',
    "results" JSONB NOT NULL DEFAULT '[]',
    "resultedAt" TIMESTAMP(3),
    "reviewedAt" TIMESTAMP(3),
    "reviewedById" TEXT,
    "reviewNote" TEXT,
    "sharedWithPatient" BOOLEAN NOT NULL DEFAULT false,
    "cancelReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LabOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Disclosure" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "disclosedOn" DATE NOT NULL,
    "recipient" TEXT NOT NULL,
    "recipientAddress" TEXT,
    "purpose" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "voidReason" TEXT,
    "voidedAt" TIMESTAMP(3),
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Disclosure_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlanCheckIn" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "progress" INTEGER NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlanCheckIn_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "OnlinePayment_sessionId_key" ON "OnlinePayment"("sessionId");

-- CreateIndex
CREATE INDEX "OnlinePayment_organizationId_patientId_status_idx" ON "OnlinePayment"("organizationId", "patientId", "status");

-- CreateIndex
CREATE INDEX "OnlinePayment_organizationId_paymentId_idx" ON "OnlinePayment"("organizationId", "paymentId");

-- CreateIndex
CREATE UNIQUE INDEX "OnlinePayment_account_paymentIntentId_key" ON "OnlinePayment"("account", "paymentIntentId");

-- CreateIndex
CREATE INDEX "OnlineReturn_account_paymentIntentId_idx" ON "OnlineReturn"("account", "paymentIntentId");

-- CreateIndex
CREATE UNIQUE INDEX "OnlineReturn_account_externalId_key" ON "OnlineReturn"("account", "externalId");

-- CreateIndex
CREATE INDEX "ClinicalItem_organizationId_patientId_kind_idx" ON "ClinicalItem"("organizationId", "patientId", "kind");

-- CreateIndex
CREATE INDEX "LabOrder_organizationId_patientId_createdAt_idx" ON "LabOrder"("organizationId", "patientId", "createdAt");

-- CreateIndex
CREATE INDEX "LabOrder_organizationId_status_idx" ON "LabOrder"("organizationId", "status");

-- CreateIndex
CREATE INDEX "Disclosure_organizationId_patientId_disclosedOn_idx" ON "Disclosure"("organizationId", "patientId", "disclosedOn");

-- CreateIndex
CREATE INDEX "PlanCheckIn_organizationId_planId_createdAt_idx" ON "PlanCheckIn"("organizationId", "planId", "createdAt");

-- AddForeignKey
ALTER TABLE "OnlinePayment" ADD CONSTRAINT "OnlinePayment_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OnlinePayment" ADD CONSTRAINT "OnlinePayment_patientId_organizationId_fkey" FOREIGN KEY ("patientId", "organizationId") REFERENCES "Patient"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicalItem" ADD CONSTRAINT "ClinicalItem_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClinicalItem" ADD CONSTRAINT "ClinicalItem_patientId_organizationId_fkey" FOREIGN KEY ("patientId", "organizationId") REFERENCES "Patient"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LabOrder" ADD CONSTRAINT "LabOrder_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LabOrder" ADD CONSTRAINT "LabOrder_patientId_organizationId_fkey" FOREIGN KEY ("patientId", "organizationId") REFERENCES "Patient"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Disclosure" ADD CONSTRAINT "Disclosure_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Disclosure" ADD CONSTRAINT "Disclosure_patientId_organizationId_fkey" FOREIGN KEY ("patientId", "organizationId") REFERENCES "Patient"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanCheckIn" ADD CONSTRAINT "PlanCheckIn_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanCheckIn" ADD CONSTRAINT "PlanCheckIn_patientId_organizationId_fkey" FOREIGN KEY ("patientId", "organizationId") REFERENCES "Patient"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

