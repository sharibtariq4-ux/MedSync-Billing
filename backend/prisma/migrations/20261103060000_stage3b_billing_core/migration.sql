-- CreateEnum
CREATE TYPE "PayerType" AS ENUM ('COMMERCIAL', 'MEDICARE', 'MEDICAID', 'OTHER_GOVERNMENT', 'WORKERS_COMP', 'OTHER');

-- AlterTable
ALTER TABLE "Claim" ADD COLUMN     "approvedAt" TIMESTAMP(3),
ADD COLUMN     "approvedById" TEXT,
ADD COLUMN     "closedReason" TEXT,
ADD COLUMN     "insurancePolicyId" TEXT,
ADD COLUMN     "payerId" TEXT,
ADD COLUMN     "submissionMethod" TEXT,
ADD COLUMN     "validatedAt" TIMESTAMP(3),
ADD COLUMN     "validationIssues" JSONB;

-- AlterTable
ALTER TABLE "ClaimLine" ADD COLUMN     "lineNumber" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "Denial" ADD COLUMN     "appealSubmittedAt" TIMESTAMP(3),
ADD COLUMN     "groupCode" TEXT,
ADD COLUMN     "notes" TEXT,
ADD COLUMN     "recordedById" TEXT,
ADD COLUMN     "resolvedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "InsurancePolicy" ADD COLUMN     "payerId" TEXT;

-- AlterTable
ALTER TABLE "Organization" ADD COLUMN     "billingNpi" TEXT,
ADD COLUMN     "claimSequence" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "taxId" TEXT;

-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "notes" TEXT,
ADD COLUMN     "patientId" TEXT,
ADD COLUMN     "payerId" TEXT,
ADD COLUMN     "postedAt" TIMESTAMP(3),
ADD COLUMN     "postedById" TEXT,
ADD COLUMN     "reversalReason" TEXT,
ADD COLUMN     "reversedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "PaymentAllocation" ADD COLUMN     "adjustmentGroup" TEXT,
ADD COLUMN     "adjustmentReason" TEXT;

-- CreateTable
CREATE TABLE "Payer" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "PayerType" NOT NULL DEFAULT 'COMMERCIAL',
    "payerCode" TEXT,
    "phone" TEXT,
    "claimsAddress" TEXT,
    "timelyFilingDays" INTEGER NOT NULL DEFAULT 365,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Payer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FeeScheduleItem" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "codeSystem" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FeeScheduleItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Payer_id_organizationId_key" ON "Payer"("id", "organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "Payer_organizationId_name_key" ON "Payer"("organizationId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "FeeScheduleItem_organizationId_codeSystem_code_key" ON "FeeScheduleItem"("organizationId", "codeSystem", "code");

-- CreateIndex
CREATE INDEX "Claim_organizationId_encounterId_idx" ON "Claim"("organizationId", "encounterId");

-- AddForeignKey
ALTER TABLE "InsurancePolicy" ADD CONSTRAINT "InsurancePolicy_payerId_organizationId_fkey" FOREIGN KEY ("payerId", "organizationId") REFERENCES "Payer"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Claim" ADD CONSTRAINT "Claim_insurancePolicyId_organizationId_fkey" FOREIGN KEY ("insurancePolicyId", "organizationId") REFERENCES "InsurancePolicy"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Claim" ADD CONSTRAINT "Claim_payerId_organizationId_fkey" FOREIGN KEY ("payerId", "organizationId") REFERENCES "Payer"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Claim" ADD CONSTRAINT "Claim_approvedById_organizationId_fkey" FOREIGN KEY ("approvedById", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_payerId_organizationId_fkey" FOREIGN KEY ("payerId", "organizationId") REFERENCES "Payer"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_patientId_organizationId_fkey" FOREIGN KEY ("patientId", "organizationId") REFERENCES "Patient"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_postedById_organizationId_fkey" FOREIGN KEY ("postedById", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payer" ADD CONSTRAINT "Payer_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeeScheduleItem" ADD CONSTRAINT "FeeScheduleItem_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

