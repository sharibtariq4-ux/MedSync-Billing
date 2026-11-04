-- CreateEnum
CREATE TYPE "DenialCategory" AS ENUM ('ELIGIBILITY', 'AUTHORIZATION', 'CODING', 'MEDICAL_NECESSITY', 'MISSING_INFO', 'TIMELY_FILING', 'DUPLICATE', 'BUNDLING', 'OTHER');

-- AlterTable
ALTER TABLE "Denial" ADD COLUMN     "categoryOverride" "DenialCategory",
ADD COLUMN     "recoveredAmount" DECIMAL(12,2);

-- CreateTable
CREATE TABLE "DenialReasonCode" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "category" "DenialCategory" NOT NULL,
    "label" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DenialReasonCode_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DenialReasonCode_organizationId_code_key" ON "DenialReasonCode"("organizationId", "code");

-- AddForeignKey
ALTER TABLE "DenialReasonCode" ADD CONSTRAINT "DenialReasonCode_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

