-- The public demo hospital: one-click demo accounts on the sign-in pages. Off for every
-- existing organization.
ALTER TABLE "Organization" ADD COLUMN "isPublicDemo" BOOLEAN NOT NULL DEFAULT false;
