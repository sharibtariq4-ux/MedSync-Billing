-- AlterTable
ALTER TABLE "PatientDocument" ADD COLUMN     "messageId" TEXT;

-- CreateIndex
CREATE INDEX "PatientDocument_organizationId_messageId_idx" ON "PatientDocument"("organizationId", "messageId");

