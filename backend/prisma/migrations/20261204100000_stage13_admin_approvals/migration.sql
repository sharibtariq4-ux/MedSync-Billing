-- Stage 13: ID expiry and notes, rejection reasons, asking for changes, soft delete,
-- terms acceptance time, short typed QR codes and hospital sign-up settings.

ALTER TABLE "MemberId"
  ALTER COLUMN "firstName" DROP NOT NULL,
  ALTER COLUMN "lastName" DROP NOT NULL,
  ADD COLUMN "note" TEXT,
  ADD COLUMN "expiresAt" TIMESTAMP(3),
  ADD COLUMN "claimedAt" TIMESTAMP(3);

ALTER TABLE "Organization"
  ADD COLUMN "idExpiryDays" INTEGER NOT NULL DEFAULT 14,
  ADD COLUMN "emailNewSignUps" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Organization" ADD CONSTRAINT "Organization_idExpiryDays_check" CHECK ("idExpiryDays" BETWEEN 1 AND 365);

ALTER TABLE "User"
  ADD COLUMN "rejectionReason" TEXT,
  ADD COLUMN "changesNote" TEXT,
  ADD COLUMN "changesRequestedAt" TIMESTAMP(3),
  ADD COLUMN "termsAcceptedAt" TIMESTAMP(3),
  ADD COLUMN "deletedAt" TIMESTAMP(3);

ALTER TABLE "EnrollmentCode" ADD COLUMN "shortCodeHash" TEXT;
CREATE UNIQUE INDEX "EnrollmentCode_shortCodeHash_key" ON "EnrollmentCode"("shortCodeHash");
