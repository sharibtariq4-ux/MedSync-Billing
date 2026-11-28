-- AlterTable
ALTER TABLE "ClaimSubmissionBatch" ADD COLUMN     "ackAt" TIMESTAMP(3),
ADD COLUMN     "ackDetails" JSONB,
ADD COLUMN     "ackStatus" TEXT,
ADD COLUMN     "kind" TEXT NOT NULL DEFAULT '837P';

-- AlterTable
ALTER TABLE "Patient" ADD COLUMN     "collectionsAgency" TEXT,
ADD COLUMN     "collectionsAt" TIMESTAMP(3),
ADD COLUMN     "collectionsStatus" TEXT;

-- CreateTable
CREATE TABLE "EdiInboundFile" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "summary" JSONB NOT NULL,
    "content" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EdiInboundFile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentPlan" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "totalAmount" DECIMAL(12,2) NOT NULL,
    "installmentAmount" DECIMAL(12,2) NOT NULL,
    "frequency" TEXT NOT NULL,
    "startDate" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "notes" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PaymentPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayerContractRate" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "payerId" TEXT NOT NULL,
    "codeSystem" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "allowedAmount" DECIMAL(12,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PayerContractRate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EdiInboundFile_organizationId_createdAt_idx" ON "EdiInboundFile"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "PaymentPlan_organizationId_status_idx" ON "PaymentPlan"("organizationId", "status");

-- CreateIndex
CREATE INDEX "PaymentPlan_organizationId_patientId_idx" ON "PaymentPlan"("organizationId", "patientId");

-- CreateIndex
CREATE UNIQUE INDEX "PayerContractRate_organizationId_payerId_codeSystem_code_key" ON "PayerContractRate"("organizationId", "payerId", "codeSystem", "code");

-- AddForeignKey
ALTER TABLE "EdiInboundFile" ADD CONSTRAINT "EdiInboundFile_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentPlan" ADD CONSTRAINT "PaymentPlan_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentPlan" ADD CONSTRAINT "PaymentPlan_patientId_organizationId_fkey" FOREIGN KEY ("patientId", "organizationId") REFERENCES "Patient"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayerContractRate" ADD CONSTRAINT "PayerContractRate_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

