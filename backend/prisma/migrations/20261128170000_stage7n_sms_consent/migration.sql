-- AlterTable
ALTER TABLE "Patient" ADD COLUMN     "smsConsentAt" TIMESTAMP(3),
ADD COLUMN     "smsOptIn" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "smsOptedOutAt" TIMESTAMP(3);

