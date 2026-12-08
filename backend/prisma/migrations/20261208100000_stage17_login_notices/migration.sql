-- Stage 17: sign-in notices to the Super Admin, and their list across every hospital.
ALTER TABLE "LoginEvent" ADD COLUMN "ownerEmailedAt" TIMESTAMP(3);
CREATE INDEX "LoginEvent_createdAt_idx" ON "LoginEvent"("createdAt");
