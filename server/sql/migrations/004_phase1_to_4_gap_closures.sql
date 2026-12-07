-- Phase 3 & 4 Gap Closures: DEC-002 (walk-in/slot ratio) & DEC-003 (patient convenience fee)
ALTER TABLE queue_policies ADD COLUMN IF NOT EXISTS walk_in_ratio_pct INTEGER NOT NULL DEFAULT 40;
ALTER TABLE queue_policies ADD COLUMN IF NOT EXISTS slot_ratio_pct INTEGER NOT NULL DEFAULT 60;
ALTER TABLE queue_policies ADD COLUMN IF NOT EXISTS patient_convenience_fee_inr DOUBLE PRECISION NOT NULL DEFAULT 0;
