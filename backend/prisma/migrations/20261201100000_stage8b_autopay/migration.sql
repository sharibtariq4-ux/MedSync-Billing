-- AlterTable
ALTER TABLE "OnlinePayment" ADD COLUMN     "autopayKey" TEXT,
ADD COLUMN     "failureReason" TEXT,
ADD COLUMN     "savedCardId" TEXT,
ADD COLUMN     "source" TEXT NOT NULL DEFAULT 'CHECKOUT';

-- AlterTable
ALTER TABLE "PatientPackage" ADD COLUMN     "autopayCardId" TEXT,
ADD COLUMN     "autopayConsentAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "PaymentPlan" ADD COLUMN     "autopayCardId" TEXT,
ADD COLUMN     "autopayConsentAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "SavedCard" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "account" TEXT NOT NULL,
    "customerId" TEXT,
    "paymentMethodId" TEXT,
    "brand" TEXT,
    "last4" TEXT,
    "expMonth" INTEGER,
    "expYear" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SavedCard_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SavedCard_organizationId_patientId_status_idx" ON "SavedCard"("organizationId", "patientId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "OnlinePayment_autopayKey_key" ON "OnlinePayment"("autopayKey");

-- AddForeignKey
ALTER TABLE "SavedCard" ADD CONSTRAINT "SavedCard_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SavedCard" ADD CONSTRAINT "SavedCard_patientId_organizationId_fkey" FOREIGN KEY ("patientId", "organizationId") REFERENCES "Patient"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

