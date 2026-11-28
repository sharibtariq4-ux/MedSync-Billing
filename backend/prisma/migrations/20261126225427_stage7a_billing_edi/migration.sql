-- AlterTable
ALTER TABLE "Claim" ADD COLUMN     "cobDetails" JSONB,
ADD COLUMN     "payerSequence" TEXT NOT NULL DEFAULT 'PRIMARY',
ADD COLUMN     "primaryClaimId" TEXT,
ADD COLUMN     "priorAdjustments" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN     "priorAuthNumber" TEXT,
ADD COLUMN     "priorPayerPaid" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN     "submissionBatchId" TEXT,
ADD COLUMN     "transferredToSecondary" DECIMAL(12,2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Organization" ADD COLUMN     "ediControlNumber" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "ediProductionMode" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "ediReceiverId" TEXT,
ADD COLUMN     "ediReceiverName" TEXT,
ADD COLUMN     "ediSubmitterContact" TEXT,
ADD COLUMN     "ediSubmitterId" TEXT,
ADD COLUMN     "ediSubmitterPhone" TEXT;

-- CreateTable
CREATE TABLE "ClaimSubmissionBatch" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "controlNumber" INTEGER NOT NULL,
    "fileName" TEXT NOT NULL,
    "claimCount" INTEGER NOT NULL,
    "totalCharges" DECIMAL(12,2) NOT NULL,
    "content" TEXT NOT NULL,
    "productionMode" BOOLEAN NOT NULL,
    "claimIds" TEXT[],
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClaimSubmissionBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RemittanceFile" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "payerName" TEXT NOT NULL,
    "payerId" TEXT,
    "traceNumber" TEXT NOT NULL,
    "paymentMethod" TEXT NOT NULL,
    "paymentDate" TIMESTAMP(3) NOT NULL,
    "totalPaid" DECIMAL(12,2) NOT NULL,
    "claimCount" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'IMPORTED',
    "summary" JSONB NOT NULL,
    "content" TEXT NOT NULL,
    "paymentId" TEXT,
    "createdById" TEXT NOT NULL,
    "postedById" TEXT,
    "postedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RemittanceFile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PriorAuthorization" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "policyId" TEXT,
    "payerName" TEXT NOT NULL,
    "authNumber" TEXT,
    "status" TEXT NOT NULL DEFAULT 'REQUESTED',
    "serviceCodes" TEXT[],
    "diagnosisCodes" TEXT[],
    "visitsAuthorized" INTEGER,
    "startDate" TIMESTAMP(3),
    "endDate" TIMESTAMP(3),
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMP(3),
    "notes" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PriorAuthorization_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClaimAttachment" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "claimId" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "storageKey" TEXT NOT NULL,
    "reportType" TEXT NOT NULL DEFAULT 'OZ',
    "description" TEXT,
    "uploadedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClaimAttachment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClaimRule" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "ruleType" TEXT NOT NULL,
    "payerId" TEXT,
    "serviceCode" TEXT,
    "value" TEXT,
    "severity" TEXT NOT NULL DEFAULT 'error',
    "message" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ClaimRule_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ClaimSubmissionBatch_organizationId_createdAt_idx" ON "ClaimSubmissionBatch"("organizationId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ClaimSubmissionBatch_organizationId_controlNumber_key" ON "ClaimSubmissionBatch"("organizationId", "controlNumber");

-- CreateIndex
CREATE INDEX "RemittanceFile_organizationId_createdAt_idx" ON "RemittanceFile"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "RemittanceFile_organizationId_traceNumber_idx" ON "RemittanceFile"("organizationId", "traceNumber");

-- CreateIndex
CREATE INDEX "PriorAuthorization_organizationId_patientId_idx" ON "PriorAuthorization"("organizationId", "patientId");

-- CreateIndex
CREATE INDEX "PriorAuthorization_organizationId_status_idx" ON "PriorAuthorization"("organizationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "PriorAuthorization_id_organizationId_key" ON "PriorAuthorization"("id", "organizationId");

-- CreateIndex
CREATE INDEX "ClaimAttachment_organizationId_claimId_idx" ON "ClaimAttachment"("organizationId", "claimId");

-- CreateIndex
CREATE INDEX "ClaimRule_organizationId_active_idx" ON "ClaimRule"("organizationId", "active");

-- AddForeignKey
ALTER TABLE "Claim" ADD CONSTRAINT "Claim_primaryClaimId_organizationId_fkey" FOREIGN KEY ("primaryClaimId", "organizationId") REFERENCES "Claim"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClaimSubmissionBatch" ADD CONSTRAINT "ClaimSubmissionBatch_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RemittanceFile" ADD CONSTRAINT "RemittanceFile_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PriorAuthorization" ADD CONSTRAINT "PriorAuthorization_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PriorAuthorization" ADD CONSTRAINT "PriorAuthorization_patientId_organizationId_fkey" FOREIGN KEY ("patientId", "organizationId") REFERENCES "Patient"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClaimAttachment" ADD CONSTRAINT "ClaimAttachment_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClaimAttachment" ADD CONSTRAINT "ClaimAttachment_claimId_organizationId_fkey" FOREIGN KEY ("claimId", "organizationId") REFERENCES "Claim"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClaimRule" ADD CONSTRAINT "ClaimRule_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
