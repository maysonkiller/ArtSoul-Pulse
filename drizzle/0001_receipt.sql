CREATE TABLE pulse_alarm_keys (
  owner TEXT PRIMARY KEY NOT NULL,
  fingerprint TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE pulse_alarm_receipts (
  task_id TEXT PRIMARY KEY NOT NULL,
  owner TEXT NOT NULL,
  ticket TEXT NOT NULL UNIQUE,
  at INTEGER NOT NULL,
  issued INTEGER NOT NULL,
  expires INTEGER NOT NULL,
  purge INTEGER NOT NULL,
  checked INTEGER,
  offset_min INTEGER,
  proof_hash TEXT,
  CHECK (issued < expires AND expires <= purge),
  CHECK ((checked IS NULL AND proof_hash IS NULL AND offset_min IS NULL) OR
         (checked IS NOT NULL AND proof_hash IS NOT NULL AND offset_min IS NOT NULL))
);
--> statement-breakpoint
CREATE INDEX pulse_alarm_purge ON pulse_alarm_receipts(purge);
--> statement-breakpoint
CREATE INDEX pulse_alarm_owner ON pulse_alarm_receipts(owner);
