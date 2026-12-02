-- AlterTable
ALTER TABLE "Subscription" ADD COLUMN     "trial" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "planTrial" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "planUntil" TIMESTAMP(3);



-- ---------------------------------------------------------------------------
-- Every new patient login gets 30 free days, whichever way it's created.
-- A person's other hospital profiles use the plan on their main profile.
-- ---------------------------------------------------------------------------
CREATE FUNCTION medsync_patient_trial() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."role" = 'PATIENT' AND NEW."primaryUserId" IS NULL AND NEW."planUntil" IS NULL THEN
    NEW."planUntil" := (now() AT TIME ZONE 'UTC') + interval '30 days';
    NEW."planTrial" := true;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER medsync_patient_trial BEFORE INSERT ON "User"
  FOR EACH ROW EXECUTE FUNCTION medsync_patient_trial();

-- Existing patients get the same 30 days, from today.
UPDATE "User" SET "planUntil" = (now() AT TIME ZONE 'UTC') + interval '30 days', "planTrial" = true
  WHERE "role" = 'PATIENT' AND "primaryUserId" IS NULL;
