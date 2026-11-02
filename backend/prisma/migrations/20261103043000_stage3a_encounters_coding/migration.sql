-- CreateEnum
CREATE TYPE "CodingStatus" AS ENUM ('NOT_READY', 'READY_FOR_CODING', 'IN_REVIEW', 'QUERY_OPEN', 'CODED');

-- CreateEnum
CREATE TYPE "FollowUpStatus" AS ENUM ('OPEN', 'SCHEDULED', 'COMPLETED', 'CANCELLED');

-- AlterTable
ALTER TABLE "Encounter" ADD COLUMN     "assessment" TEXT,
ADD COLUMN     "chiefComplaint" TEXT,
ADD COLUMN     "codedAt" TIMESTAMP(3),
ADD COLUMN     "codedById" TEXT,
ADD COLUMN     "codingStatus" "CodingStatus" NOT NULL DEFAULT 'NOT_READY',
ADD COLUMN     "plan" TEXT,
ADD COLUMN     "signedById" TEXT;

-- AlterTable
ALTER TABLE "EncounterDiagnosis" ADD COLUMN     "source" TEXT NOT NULL DEFAULT 'CLINICIAN';

-- CreateTable
CREATE TABLE "EncounterProcedure" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "encounterId" TEXT NOT NULL,
    "codeSystem" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "units" DECIMAL(8,2) NOT NULL DEFAULT 1,
    "modifiers" TEXT[],
    "diagnosisPointers" INTEGER[],
    "source" TEXT NOT NULL DEFAULT 'CLINICIAN',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EncounterProcedure_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EncounterAmendment" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "encounterId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "previous" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EncounterAmendment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CodingQuery" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "encounterId" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "askedById" TEXT NOT NULL,
    "answer" TEXT,
    "answeredById" TEXT,
    "answeredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CodingQuery_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FollowUp" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "providerId" TEXT NOT NULL,
    "encounterId" TEXT,
    "appointmentId" TEXT,
    "dueDate" DATE NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "FollowUpStatus" NOT NULL DEFAULT 'OPEN',
    "createdById" TEXT NOT NULL,
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FollowUp_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CodeSetEntry" (
    "system" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "billable" BOOLEAN NOT NULL,
    "version" TEXT NOT NULL,
    "terminated" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CodeSetEntry_pkey" PRIMARY KEY ("system","code")
);

-- CreateIndex
CREATE INDEX "EncounterProcedure_organizationId_encounterId_idx" ON "EncounterProcedure"("organizationId", "encounterId");

-- CreateIndex
CREATE INDEX "EncounterProcedure_codeSystem_code_idx" ON "EncounterProcedure"("codeSystem", "code");

-- CreateIndex
CREATE INDEX "EncounterAmendment_organizationId_encounterId_createdAt_idx" ON "EncounterAmendment"("organizationId", "encounterId", "createdAt");

-- CreateIndex
CREATE INDEX "CodingQuery_organizationId_encounterId_createdAt_idx" ON "CodingQuery"("organizationId", "encounterId", "createdAt");

-- CreateIndex
CREATE INDEX "FollowUp_organizationId_status_dueDate_idx" ON "FollowUp"("organizationId", "status", "dueDate");

-- CreateIndex
CREATE INDEX "FollowUp_organizationId_patientId_idx" ON "FollowUp"("organizationId", "patientId");

-- CreateIndex
CREATE INDEX "CodeSetEntry_system_billable_idx" ON "CodeSetEntry"("system", "billable");

-- CreateIndex
CREATE INDEX "Encounter_organizationId_codingStatus_serviceAt_idx" ON "Encounter"("organizationId", "codingStatus", "serviceAt");

-- CreateIndex
CREATE UNIQUE INDEX "EncounterDiagnosis_encounterId_sequence_key" ON "EncounterDiagnosis"("encounterId", "sequence");

-- AddForeignKey
ALTER TABLE "Encounter" ADD CONSTRAINT "Encounter_signedById_organizationId_fkey" FOREIGN KEY ("signedById", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Encounter" ADD CONSTRAINT "Encounter_codedById_organizationId_fkey" FOREIGN KEY ("codedById", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EncounterProcedure" ADD CONSTRAINT "EncounterProcedure_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EncounterProcedure" ADD CONSTRAINT "EncounterProcedure_encounterId_organizationId_fkey" FOREIGN KEY ("encounterId", "organizationId") REFERENCES "Encounter"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EncounterAmendment" ADD CONSTRAINT "EncounterAmendment_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EncounterAmendment" ADD CONSTRAINT "EncounterAmendment_encounterId_organizationId_fkey" FOREIGN KEY ("encounterId", "organizationId") REFERENCES "Encounter"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EncounterAmendment" ADD CONSTRAINT "EncounterAmendment_authorId_organizationId_fkey" FOREIGN KEY ("authorId", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CodingQuery" ADD CONSTRAINT "CodingQuery_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CodingQuery" ADD CONSTRAINT "CodingQuery_encounterId_organizationId_fkey" FOREIGN KEY ("encounterId", "organizationId") REFERENCES "Encounter"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CodingQuery" ADD CONSTRAINT "CodingQuery_askedById_organizationId_fkey" FOREIGN KEY ("askedById", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CodingQuery" ADD CONSTRAINT "CodingQuery_answeredById_organizationId_fkey" FOREIGN KEY ("answeredById", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FollowUp" ADD CONSTRAINT "FollowUp_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FollowUp" ADD CONSTRAINT "FollowUp_patientId_organizationId_fkey" FOREIGN KEY ("patientId", "organizationId") REFERENCES "Patient"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FollowUp" ADD CONSTRAINT "FollowUp_providerId_organizationId_fkey" FOREIGN KEY ("providerId", "organizationId") REFERENCES "Provider"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FollowUp" ADD CONSTRAINT "FollowUp_encounterId_organizationId_fkey" FOREIGN KEY ("encounterId", "organizationId") REFERENCES "Encounter"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FollowUp" ADD CONSTRAINT "FollowUp_appointmentId_organizationId_fkey" FOREIGN KEY ("appointmentId", "organizationId") REFERENCES "Appointment"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FollowUp" ADD CONSTRAINT "FollowUp_createdById_organizationId_fkey" FOREIGN KEY ("createdById", "organizationId") REFERENCES "User"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

