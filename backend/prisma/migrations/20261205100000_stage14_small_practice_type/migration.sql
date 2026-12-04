-- Stage 14: a third clinic package between Solo Doctor and Hospital.
-- On its own, because a new enum value can't be used in the same migration that adds it.
ALTER TYPE "AccountType" ADD VALUE IF NOT EXISTS 'SMALL_PRACTICE';
